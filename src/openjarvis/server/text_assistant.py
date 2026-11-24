"""iMessage assistant features (user, 2026-11-24: "build all of them").

Plain-word commands the owner can text, answered without a model:
  remind me at 6pm to submit the lab / remind me in 20 min to stretch /
  remind me tomorrow at 9 to email Dr. X        -> a reminder text at that time
  reminders / cancel reminder 2                  -> list or cancel
  remember my advisor is Dr. X / what do you remember / forget 3
  status (or usage)                              -> Claude/Codex usage, due soon, reminders
  brief / wrap up                                -> the morning brief or evening wrap-up now
  yes / no (when a question was texted with an ask id) -> recorded for the agent that asked

Plus helpers the bridge and server use: long answers saved to an Obsidian note with a short
summary and link, remembered facts as context, and TextScheduler, which sends reminders,
the morning brief (due today/tomorrow) and the evening wrap-up (due tomorrow heads-up).
State lives in ~/.openjarvis/text_assistant; remembered facts in the vault so they're visible.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Callable, List, Optional, Tuple

logger = logging.getLogger(__name__)

TEXT_CHANNELS = frozenset({"sendblue", "imessage"})
LONG_CHARS = 700  # longer answers go to a note; the text gets a summary and a link
_LOCK = threading.RLock()


# ---------------------------------------------------------------- paths
def state_dir() -> Path:
    d = Path(os.environ.get("JARVIS_TEXT_STATE") or Path.home() / ".openjarvis" / "text_assistant")
    d.mkdir(parents=True, exist_ok=True)
    return d


def vault_dir() -> Path:
    if os.environ.get("JARVIS_TEXT_VAULT"):
        return Path(os.environ["JARVIS_TEXT_VAULT"])
    try:
        raw = (Path.home() / ".openjarvis" / "connectors" / "obsidian.json").read_text(encoding="utf-8")
        return Path(json.loads(raw)["vault_path"])
    except (OSError, ValueError, KeyError):
        return Path.home() / "Documents" / "Jarvis Notes"


def _load(name: str, default):
    try:
        return json.loads((state_dir() / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _save(name: str, data) -> None:
    p = state_dir() / name
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
    tmp.replace(p)


# ---------------------------------------------------------------- reminders
_UNITS = {"m": 1, "min": 1, "mins": 1, "minute": 1, "minutes": 1,
          "h": 60, "hr": 60, "hrs": 60, "hour": 60, "hours": 60}
_TIME = r"(?P<h>\d{1,2})(?::(?P<m>\d{2}))?\s*(?P<ap>am|pm|a\.m\.|p\.m\.)?"
_IN = r"in\s+(?P<n>\d+)\s*(?P<u>minutes?|mins?|m|hours?|hrs?|hr|h)\b"


def _at(now: datetime, h: int, m: int, ap: str, tomorrow: bool) -> Optional[datetime]:
    if m > 59 or h > 23:
        return None
    ap = (ap or "").replace(".", "")
    if ap and not 1 <= h <= 12:
        return None
    if ap == "pm" and h != 12:
        h += 12
    if ap == "am" and h == 12:
        h = 0
    base = now + timedelta(days=1) if tomorrow else now
    cands = [base.replace(hour=h, minute=m, second=0, microsecond=0)]
    if not ap and 1 <= h <= 11:  # "at 6" means the next 6 o'clock, morning or evening
        cands.append(cands[0] + timedelta(hours=12))
    if tomorrow:  # "tomorrow at 6" with no am/pm: 1-6 means evening, 7-11 morning
        return cands[1] if len(cands) == 2 and h < 7 else cands[0]
    for c in cands + [c + timedelta(days=1) for c in cands]:
        if c > now:
            return c
    return None


_WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen twenty".split())}
_WORDS.update({"thirty": "30", "forty": "40", "forty-five": "45", "fifty": "50", "sixty": "60"})


def _spoken(t: str) -> str:
    """Voice memos spell numbers out: 'in five minutes', 'half an hour', 'at six thirty'."""
    t = re.sub(r"(?i)\bhalf an? hour\b", "30 minutes", t)
    t = re.sub(r"(?i)\ban? hour\b", "1 hour", t)
    t = re.sub(r"(?i)\b(o'?clock)\b", "", t)
    t = re.sub(r"(?i)\b(twenty|thirty|forty|fifty)[- ](one|two|three|four|five|six|seven|eight|nine)\b",
               lambda m: str(int(_WORDS[m.group(1).lower()]) + int(_WORDS[m.group(2).lower()])), t)
    t = re.sub(r"(?i)\b(" + "|".join(sorted(_WORDS, key=len, reverse=True)) + r")\b",
               lambda m: _WORDS[m.group(1).lower()], t)
    t = re.sub(r"\b(\d{1,2}) (\d{2})\b(?=\s*(?:am|pm|a\.m\.|p\.m\.|to\b|tomorrow\b|$))", r"\1:\2", t)
    return re.sub(r"\s+", " ", t)


def parse_reminder(text: str, now: Optional[datetime] = None) -> Optional[Tuple[datetime, str]]:
    """'remind me ...' -> (when, what) or None when the time can't be read."""
    now = now or datetime.now()
    t = _spoken(re.sub(r"\s+", " ", text.strip().rstrip(".!")).strip())
    m = re.match(r"(?i)^remind me\s+(?P<rest>.+)$", t)
    if not m:
        return None
    rest = m.group("rest")
    pats = [
        rf"(?i)^{_IN}\s+(?:to\s+)?(?P<what>.+)$",
        rf"(?i)^(?:to\s+)?(?P<what>.+?)\s+{_IN}$",
        rf"(?i)^(?P<tom>tomorrow\s+)?(?:at|@)\s+{_TIME}(?P<tom2>\s+tomorrow)?\s+(?:to\s+)?(?P<what>.+)$",
        rf"(?i)^(?:to\s+)?(?P<what>.+?)\s+(?P<tom>tomorrow\s+)?(?:at|@)\s+{_TIME}(?P<tom2>\s+tomorrow)?$",
        rf"(?i)^(?:to\s+)?(?P<what>.+?)\s+tomorrow$",
    ]
    for i, p in enumerate(pats):
        mm = re.match(p, rest)
        if not mm:
            continue
        what = mm.group("what").strip()
        what = re.sub(r"(?i)^to\s+", "", what)
        if not what:
            return None
        d = mm.groupdict()
        if d.get("n"):
            unit = _UNITS.get(d["u"].lower().rstrip("s"), _UNITS.get(d["u"].lower(), 1))
            return now + timedelta(minutes=int(d["n"]) * unit), what
        if i == 4:  # "remind me to X tomorrow" -> 9 AM tomorrow
            return (now + timedelta(days=1)).replace(hour=9, minute=0, second=0, microsecond=0), what
        when = _at(now, int(d["h"]), int(d.get("m") or 0), (d.get("ap") or "").lower(),
                   bool(d.get("tom") or d.get("tom2")))
        return (when, what) if when else None
    return None


def add_reminder(when: datetime, what: str) -> dict:
    with _LOCK:
        items = _load("reminders.json", [])
        item = {"id": max([r["id"] for r in items] + [0]) + 1, "at": when.timestamp(), "what": what[:300]}
        items.append(item)
        _save("reminders.json", items)
        return item


def list_reminders() -> List[dict]:
    return sorted(_load("reminders.json", []), key=lambda r: r["at"])


def cancel_reminder(rid: int) -> bool:
    with _LOCK:
        items = _load("reminders.json", [])
        keep = [r for r in items if r["id"] != rid]
        _save("reminders.json", keep)
        return len(keep) != len(items)


def pop_due(now: Optional[float] = None) -> List[dict]:
    now = now or time.time()
    with _LOCK:
        items = _load("reminders.json", [])
        due = [r for r in items if r["at"] <= now]
        if due:
            _save("reminders.json", [r for r in items if r["at"] > now])
        return due


def _when(ts: float, now: Optional[datetime] = None) -> str:
    now = now or datetime.now()
    d = datetime.fromtimestamp(ts)
    day = "today" if d.date() == now.date() else "tomorrow" if d.date() == now.date() + timedelta(days=1) \
        else d.strftime("%a %b %d").replace(" 0", " ")
    return f"{day} at {d.strftime('%I:%M %p').lstrip('0')}"


# ---------------------------------------------------------------- remembered facts
def facts_path() -> Path:
    return vault_dir() / "Memory" / "Texted Facts.md"


def facts() -> List[str]:
    try:
        lines = facts_path().read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    return [re.sub(r"^- (\d{4}-\d{2}-\d{2} · )?", "", ln).strip() for ln in lines if ln.startswith("- ")]


def remember(fact: str) -> None:
    p = facts_path()
    with _LOCK:
        p.parent.mkdir(parents=True, exist_ok=True)
        if not p.exists():
            p.write_text("# Texted Facts\n\nThings you told Jarvis to remember by text. Edit freely.\n\n",
                         encoding="utf-8")
        with p.open("a", encoding="utf-8") as f:
            f.write(f"- {date.today().isoformat()} · {fact.strip()[:400]}\n")


def forget(n: int) -> Optional[str]:
    p = facts_path()
    with _LOCK:
        try:
            lines = p.read_text(encoding="utf-8").splitlines()
        except OSError:
            return None
        idx = [i for i, ln in enumerate(lines) if ln.startswith("- ")]
        if not 1 <= n <= len(idx):
            return None
        gone = lines.pop(idx[n - 1])
        p.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return re.sub(r"^- (\d{4}-\d{2}-\d{2} · )?", "", gone)


def facts_context(limit: int = 40) -> str:
    f = facts()[-limit:]
    return ("Facts the user told you to remember:\n" + "\n".join(f"- {x}" for x in f)) if f else ""


# ---------------------------------------------------------------- long answers
def _slug(text: str) -> str:
    s = re.sub(r"[^A-Za-z0-9 ]+", "", text).strip()[:50].strip()
    return s or "Answer"


def obsidian_link(path: Path) -> str:
    vault = vault_dir()
    rel = path.relative_to(vault).with_suffix("").as_posix()
    return ("obsidian://open?vault=" + urllib.parse.quote(vault.name)
            + "&file=" + urllib.parse.quote(rel))


def summarize(text: str, limit: int = 320) -> str:
    plain = re.sub(r"[#*_`>|]+", "", text)
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", plain) if p.strip()] or [plain.strip()]
    first = paras[0]
    for nxt in paras[1:]:  # "Here's what happens:" alone says nothing; keep going
        if len(first) >= 120 and not first.endswith(":"):
            break
        first = f"{first} {nxt}"
    if len(first) <= limit:
        return first
    cut = first[:limit]
    end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
    return (cut[: end + 1] if end > limit // 2 else cut.rsplit(" ", 1)[0] + "…")


def long_answer(question: str, answer: str, now: Optional[datetime] = None) -> str:
    """Save a long answer to the vault; return the short text to send instead."""
    now = now or datetime.now()
    folder = vault_dir() / "Texts" / now.strftime("%Y-%m")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{now.strftime('%Y-%m-%d %H%M')} {_slug(question)}.md"
    path.write_text(f"# {question.strip()[:120] or 'Answer'}\n\n*Texted {now:%Y-%m-%d %H:%M}*\n\n{answer.strip()}\n",
                    encoding="utf-8")
    return f"{summarize(answer)}\n\nFull answer: {obsidian_link(path)}"


# ---------------------------------------------------------------- approvals by text
_YES = re.compile(r"(?i)^\s*(yes|yeah|yep|yup|y|ok|okay|sure|do it|go ahead)\b")
_NO = re.compile(r"(?i)^\s*(no|nah|naw|nope|n|don'?t|stop|skip)\b")


def open_ask(ask_id: str, question: str) -> None:
    with _LOCK:
        asks = _load("asks.json", {})
        asks[ask_id] = {"question": question[:300], "at": time.time()}
        _save("asks.json", asks)


def answer_ask(text: str) -> Optional[str]:
    """If an ask is open (newest within 48 h), record a yes/no reply to it."""
    yes, no = _YES.match(text), _NO.match(text)
    if not (yes or no):
        return None
    with _LOCK:
        asks = {k: v for k, v in _load("asks.json", {}).items() if time.time() - v["at"] < 48 * 3600}
        if not asks:
            return None
        m = re.search(r"\b([A-Za-z]+-?\d+[A-Za-z0-9-]*)\b", text)
        ask_id = m.group(1) if m and m.group(1) in asks else max(asks, key=lambda k: asks[k]["at"])
        q = asks.pop(ask_id)
        _save("asks.json", asks)
        with (state_dir() / "answers.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps({"ask": ask_id, "answer": "yes" if yes else "no", "text": text[:200],
                                "at": time.time()}) + "\n")
    return f"Got it: {'yes' if yes else 'no'} on “{q['question'][:80]}”."


# ---------------------------------------------------------------- status, brief, wrap-up
def _due(days: int = 2) -> List[dict]:
    try:
        from openjarvis.tools.assignments import AssignmentsDueTool

        res = AssignmentsDueTool().execute(days=days)
        data = json.loads(res.content) if isinstance(res.content, str) else res.content
        items = data.get("items", data) if isinstance(data, dict) else data
        return [i for i in items if isinstance(i, dict) and isinstance(i.get("days_left"), int)]
    except Exception as exc:  # brief still goes out without school data
        logger.warning("assignments unavailable for text brief: %s", type(exc).__name__)
        return []


def _due_lines(items: List[dict], day: int) -> List[str]:
    return [f"• {i['assignment']}" + (f" ({i['class']})" if i.get("class") else "")
            for i in items if i.get("days_left") == day]


def _usage() -> str:
    try:
        s = json.loads((Path.home() / ".openjarvis" / "rudy" / "surge.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    out = []
    for name, key in (("Claude", "claude"), ("Codex", "codex")):
        v = s.get(key) or {}
        five, week = v.get("five_hour"), v.get("weekly")
        if five is not None or week is not None:
            out.append(f"{name} {'' if five is None else f'{five:.0f}% 5h'}"
                       f"{' · ' if five is not None and week is not None else ''}"
                       f"{'' if week is None else f'{week:.0f}% week'}")
    return "Usage: " + ", ".join(out) if out else ""


def status_text() -> str:
    items = _due(3)
    overdue = [i for i in items if i.get("overdue")]
    soon = [i for i in items if not i.get("overdue") and i["days_left"] <= 2]
    rem = list_reminders()
    lines = [_usage() or "Usage: no fresh reading",
             f"Due in 2 days: {len(soon)}" + (f" · overdue: {len(overdue)}" if overdue else ""),
             f"Reminders set: {len(rem)}" + (f" · next {_when(rem[0]['at'])}: {rem[0]['what']}" if rem else "")]
    return "\n".join(lines)


def brief_text(now: Optional[datetime] = None) -> str:
    now = now or datetime.now()
    items = _due(2)
    parts = [f"Good morning. {now:%A, %b} {now.day}."]
    today, tomorrow = _due_lines(items, 0), _due_lines(items, 1)
    overdue = [f"• {i['assignment']}" for i in items if i.get("overdue")]
    if overdue:
        parts.append("Overdue:\n" + "\n".join(overdue))
    parts.append("Due today:\n" + "\n".join(today) if today else "Nothing due today.")
    if tomorrow:
        parts.append("Due tomorrow:\n" + "\n".join(tomorrow))
    todays = [r for r in list_reminders() if datetime.fromtimestamp(r["at"]).date() == now.date()]
    if todays:
        parts.append("Reminders today:\n" + "\n".join(f"• {_when(r['at'], now).split(' at ')[1]} {r['what']}"
                                                         for r in todays))
    return "\n\n".join(parts)


def wrap_text(now: Optional[datetime] = None) -> str:
    now = now or datetime.now()
    items = _due(2)
    tomorrow = _due_lines(items, 1)
    parts = ["Wrap-up."]
    parts.append("Heads-up, due tomorrow:\n" + "\n".join(tomorrow) if tomorrow else "Nothing due tomorrow.")
    nxt = [r for r in list_reminders()
           if datetime.fromtimestamp(r["at"]).date() == now.date() + timedelta(days=1)]
    if nxt:
        parts.append("Reminders tomorrow:\n" + "\n".join(f"• {_when(r['at'], now).split(' at ')[1]} {r['what']}"
                                                            for r in nxt))
    u = _usage()
    if u:
        parts.append(u)
    return "\n\n".join(parts)


# ---------------------------------------------------------------- command router
def handle(text: str) -> Optional[str]:
    """Answer a plain-word texted command, or None to let the normal chat path answer."""
    t = text.strip()
    low = t.lower().rstrip(".!? ")
    if re.match(r"^remind me\b", low):
        parsed = parse_reminder(t)
        if not parsed:
            return ("I couldn't read the time. Try “remind me at 6pm to submit the lab”, "
                    "“remind me in 20 min to stretch” or “remind me tomorrow at 9 to email Dr. X”.")
        when, what = parsed
        item = add_reminder(when, what)
        return f"Got it. I'll text you {_when(item['at'])}: {what} (#{item['id']})"
    if low in ("reminders", "my reminders", "list reminders", "show reminders"):
        rem = list_reminders()
        return "\n".join(f"#{r['id']} {_when(r['at'])}: {r['what']}" for r in rem) if rem else "No reminders set."
    m = re.match(r"^(?:cancel|delete|remove) reminder #?(\d+)$", low)
    if m:
        return f"Cancelled reminder #{m.group(1)}." if cancel_reminder(int(m.group(1))) else \
            f"No reminder #{m.group(1)}."
    m = re.match(r"(?is)^remember(?: that)?[:,]?\s+(.{3,})$", t)
    if m and not re.match(r"(?i)^remember (when|what|how|who|if)\b", t):
        remember(m.group(1))
        return "Saved. I'll keep that in mind."
    if low in ("what do you remember", "what do you remember about me", "memory", "facts"):
        f = facts()
        return "\n".join(f"{i}. {x}" for i, x in enumerate(f[-20:], start=max(1, len(f) - 19))) if f \
            else "Nothing saved yet. Text “remember …” to add something."
    m = re.match(r"^forget #?(\d+)$", low)
    if m:
        gone = forget(int(m.group(1)))
        return f"Forgot: {gone}" if gone else f"No fact #{m.group(1)}."
    if low in ("status", "usage", "stats"):
        return status_text()
    if low in ("brief", "morning brief", "briefing"):
        return brief_text()
    if low in ("wrap up", "wrapup", "wrap-up", "evening wrap up"):
        return wrap_text()
    return answer_ask(t)


# ---------------------------------------------------------------- scheduler
def _hhmm(env: str, default: str) -> Tuple[int, int]:
    raw = os.environ.get(env, default)
    try:
        h, m = (int(x) for x in raw.split(":"))
        return h, m
    except ValueError:
        h, m = (int(x) for x in default.split(":"))
        return h, m


class TextScheduler:
    """Sends due reminders (checked every 30 s), the morning brief and the evening wrap-up.

    Off switch: JARVIS_TEXT_SCHEDULE=0. Times: JARVIS_TEXT_BRIEF_AT (08:00), JARVIS_TEXT_WRAP_AT (21:00).
    A brief/wrap is only sent inside the hour after its time, once per day, so a restart
    in the afternoon doesn't fire a stale morning brief.
    """

    def __init__(self, send: Callable[[str], bool], *, tick: float = 30.0):
        self._send = send
        self._tick = tick
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self) -> "TextScheduler":
        if os.environ.get("JARVIS_TEXT_SCHEDULE", "1") == "0" or self._thread:
            return self
        self._thread = threading.Thread(target=self._loop, name="jarvis-text-scheduler", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.run_once()
            except Exception:
                logger.exception("text scheduler tick failed")
            self._stop.wait(self._tick)

    def run_once(self, now: Optional[datetime] = None) -> List[str]:
        now = now or datetime.now()
        sent: List[str] = []
        for r in pop_due(now.timestamp()):
            msg = f"⏰ Reminder: {r['what']}"
            if self._send(msg):
                sent.append(msg)
            elif now.timestamp() - r["at"] < 3600:  # retry for an hour, then drop
                with _LOCK:
                    items = _load("reminders.json", [])
                    items.append(r)
                    _save("reminders.json", items)
        stamps = _load("schedule.json", {})
        for key, env, default, make in (("brief", "JARVIS_TEXT_BRIEF_AT", "08:00", brief_text),
                                        ("wrap", "JARVIS_TEXT_WRAP_AT", "21:00", wrap_text)):
            h, m = _hhmm(env, default)
            at = now.replace(hour=h, minute=m, second=0, microsecond=0)
            if at <= now < at + timedelta(hours=1) and stamps.get(key) != now.date().isoformat():
                stamps[key] = now.date().isoformat()  # mark first: never double-send on a failure loop
                _save("schedule.json", stamps)
                msg = make(now)
                if self._send(msg):
                    sent.append(msg)
        return sent
