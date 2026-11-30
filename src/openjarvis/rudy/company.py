"""RUDY Company Branch: the work each Company seat does when it is due (Army duties: army.py).

The Company Branch runs like a software company building the RUDY desktop app:
roadmap -> sprint planning (CPO) -> refinement (PMs) -> ticket work (designers,
engineers, testers, writers) -> review (leads) -> build (code tickets go to Cody.2, the
CTO, through the task queue) -> done, with a CEO memo, standups, code and security
review, metrics, budget and privacy checks around it. Army seats digest their team's
feeds, scan code, triage missions and watch health.

Local models draft; nothing here edits source code, commits, pushes or sends messages.
Outputs land in the Obsidian vault (Company/, Agents/Army/) and ~/.openjarvis/rudy.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any, Callable

from . import freecloud, llm, org, premium

CHAT: Callable[..., dict] = llm.chat  # tests swap this out
PREMIUM: Callable[..., dict] = premium.chat  # tier 3 (OpenRouter), falls back to FREE
FREE: Callable[..., dict] = freecloud.chat  # free cloud via FreeLLMAPI, falls back to CHAT
NL = chr(10)


def caveman_rules() -> str:
    """Pinned Caveman skill text (JuliusBrussee/caveman @ fe6b12f, prompt only, no hooks).

    Measured 2026-11-20 on RUDY handoffs: qwen3.5:9b -75% output tokens with 100% of facts kept;
    qwen2.5:7b dropped facts, so tier-1 seats never get it (Agents/Tool Evidence - Caveman and RTK).
    Missing file means plain prompts.
    """
    path = Path(os.environ.get("RUDY_CAVEMAN_SKILL", str(Path.home() / ".openjarvis/shared-tools/caveman-fe6b12f/SKILL.md")))
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""
SQUADS = ("frontend", "desktop", "platform", "widget", "mobile", "agents", "release")
KINDS = ("code", "design", "art", "test", "doc")
OPEN = ("backlog", "todo", "doing", "review", "build")
MAX_OPEN = 30
MAX_BUILDS_WAITING = 2
RULES = (
    "RULES: never touch src/openjarvis/engine/nim.py or tests/engine/test_nim.py; don't commit or push (the General "
    "runs the tests and commits); never hardcode phone numbers, emails or secrets (the fork is PUBLIC); never "
    "download models; no outbound messages, accounts or billing. Add 3 lines to C:/Users/Uoza/Documents/Jarvis "
    "Notes/Agents/RUDY Shift Log.md under '### <time> Cody.1'."
)


# ── paths ────────────────────────────────────────────────────────────────────
def vault() -> Path:
    return Path(
        os.environ.get("RUDY_VAULT", Path.home() / "Documents" / "Jarvis Notes")
    )


def company_dir() -> Path:
    return vault() / "Company"


def army_dir() -> Path:
    return vault() / "Agents" / "Army"


def worktree() -> Path:
    return Path(os.environ.get("RUDY_WORKTREE", Path(__file__).resolve().parents[3]))


def tickets_dir() -> Path:
    return org.ops_dir() / "company" / "tickets"


# ── small helpers ────────────────────────────────────────────────────────────
def _now() -> float:
    return time.time()


def _stamp() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M")


def _read(p: Path, limit: int = 4000, tail: bool = False) -> str:
    try:
        t = p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return t[-limit:] if tail else t[:limit]


def _write(p: Path, text: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def append_entry(
    p: Path, title: str, body: str, keep: int = 40, header: str = ""
) -> None:
    """Newest-first log note: insert '## <stamp> · title' after the header, keep `keep` entries."""
    old = _read(p, limit=2_000_000)
    parts = re.split(r"(?m)^(?=## )", old)
    head = "" if not parts or parts[0].startswith("## ") else parts[0].strip()
    entries = [x.rstrip() for x in parts if x.startswith("## ")]
    head = head or header or f"# {p.stem}{NL}{NL}Newest first. Written by RUDY bots."
    body = re.sub(
        r"(?m)^#{1,2} ", "### ", body.strip()
    )  # model headings must not split entries
    entries.insert(0, f"## {_stamp()} · {title}{NL}{body}")
    _write(p, head.rstrip() + NL + NL + (NL + NL).join(entries[:keep]) + NL)


def _git(*args: str, limit: int = 8000) -> str:
    try:
        r = subprocess.run(
            ["git", "-C", str(worktree()), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return r.stdout[:limit]
    except (OSError, subprocess.SubprocessError):
        return ""


def _slug(s: str, n: int = 50) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-")[:n] or "item"


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


# Local models echo their own ticket id ("TK-024: ...") and reword titles,
# which let the same idea through three times. Strip the prefix and compare
# content words against open tickets.
_TK_PREFIX = re.compile(r"^\s*(?:TK-\d+\s*[:\-–]\s*)+", re.I)
_STOP = {"a", "an", "the", "to", "of", "on", "in", "for", "and", "or", "when", "with"}


def _words(s: str) -> set[str]:
    return {w for w in _norm(_TK_PREFIX.sub("", s)).split() if w not in _STOP}


_IDENT = re.compile(r"[\w/.]*\w[._]\w[\w/.]*")  # file paths, snake_case names


def _similar(a: str, b: str, threshold: float = 0.6) -> bool:
    # Titles naming different files or identifiers are different tickets.
    if set(_IDENT.findall(a.lower())) != set(_IDENT.findall(b.lower())):
        return False
    wa, wb = _words(a), _words(b)
    if len(wa) < 3 or len(wb) < 3:
        return False
    return len(wa & wb) / len(wa | wb) >= threshold


def _rot(seat: dict, rec: dict, n: int) -> int:
    """Deterministic rotation: each seat walks its own path through n items."""
    h = int(hashlib.sha1(seat["id"].encode()).hexdigest()[:6], 16)
    return (h + rec.get("runs", 0) * 7) % max(n, 1)


def _json(text: str) -> dict:
    try:
        return json.loads(text)
    except ValueError:
        m = re.search(r"\{.*\}", text, re.S)
        if m:
            try:
                return json.loads(m.group(0))
            except ValueError:
                pass
    return {}


class Job:
    """One seat's run: collects model usage and the note it wrote."""

    def __init__(self, seat: dict, rec: dict) -> None:
        self.seat, self.rec = seat, rec
        self.in_tokens = self.out_tokens = 0
        self.note = ""

    @property
    def tier(self) -> int:
        return 1 if self.seat["engine"] == "local1" else 2

    def ask(
        self,
        task: str,
        context: str,
        *,
        max_tokens: int = 500,
        json_mode: bool = False,
        loopback_only: bool = False,
    ) -> str:
        s = self.seat
        system = (
            f"You are {s['name']}, {s['role']} in the {s['department']} department of the RUDY "
            f"{s['branch']}{' Branch' if s['branch'] == 'Company' else ''}. {s['charter']} Be concrete and "
            "brief. Use only facts from the context; say 'unknown' instead of guessing. Never include "
            "secrets, phone numbers or email addresses."
        )
        if self.tier == 2 and not json_mode and not self.seat["engine"].startswith("premium:"):
            rules = caveman_rules()
            if rules:  # compact worker notes on the 9B tier only (internal notes, not product copy)
                system += NL + NL + rules
        prompt = task + NL + NL + "CONTEXT:" + NL + context[-14000:]
        r = None
        if not loopback_only and self.seat["engine"].startswith("premium:"):
            try:
                r = PREMIUM(
                    prompt,
                    family=self.seat["engine"].split(":", 1)[1],
                    system=system,
                    max_tokens=max_tokens,
                    json_mode=json_mode,
                )
                self.rec["premium_calls"] = self.rec.get("premium_calls", 0) + 1
                self.rec["premium_usd"] = round(
                    self.rec.get("premium_usd", 0.0) + float(r.get("usd") or 0), 6
                )
            except premium.PremiumUnavailable as e:
                self.rec["premium_fallback"] = str(e)[:120]
                r = None
            if r is None:  # same cleared seats, free models (D-037 keeps paid at $0)
                try:
                    r = FREE(
                        prompt,
                        family=self.seat["engine"].split(":", 1)[1],
                        system=system,
                        max_tokens=max_tokens,
                        json_mode=json_mode,
                    )
                    self.rec["free_cloud_calls"] = self.rec.get("free_cloud_calls", 0) + 1
                    self.rec["free_cloud_model"] = r.get("model")
                    self.rec.pop("free_cloud_fallback", None)
                except freecloud.FreeCloudUnavailable as e:
                    self.rec["free_cloud_fallback"] = str(e)[:120]
                    r = None
        if r is None:
            r = CHAT(
                prompt,
                tier=self.tier,
                system=system,
                max_tokens=max_tokens,
                json_mode=json_mode,
                **({"loopback_only": True} if loopback_only else {}),
            )
        self.in_tokens += int(r.get("in_tokens", 0) or 0)
        self.out_tokens += int(r.get("out_tokens", 0) or 0)
        return (r.get("text") or "").strip()

    def sign(self) -> str:
        return f"*{self.seat['name']}, {self.seat['role']}*"


# ── tickets ──────────────────────────────────────────────────────────────────
def _normalize(t: dict, p: Path) -> dict | None:
    """Fill fields a hand-written ticket (Codex, a person) may leave out; drop unusable ones."""
    if not isinstance(t, dict) or not t.get("title"):
        return None
    mtime = p.stat().st_mtime
    t.setdefault("id", p.stem)
    t["squad"] = str(t.get("squad", "")).lower()
    t["kind"] = str(t.get("kind", "")).lower()
    if t["squad"] not in SQUADS or t["kind"] not in KINDS:
        return None
    t.setdefault("points", 2)
    t["acceptance"] = [str(a) for a in (t.get("acceptance") or []) if str(a).strip()]
    t.setdefault("status", "todo" if t["acceptance"] else "backlog")
    for k, v in (
        ("assignee", ""),
        ("notes", []),
        ("rejections", 0),
        ("work", ""),
        ("source", ""),
    ):
        t.setdefault(k, v)
    t["created"] = float(t.get("created") or mtime)
    t["updated"] = float(t.get("updated") or t["created"])
    return t


def tickets() -> list[dict]:
    out = []
    for p in sorted(tickets_dir().glob("TK-*.json")):
        try:
            t = _normalize(json.loads(p.read_text(encoding="utf-8")), p)
        except (ValueError, OSError, TypeError):
            continue
        if t:
            out.append(t)
    return out


def save_ticket(t: dict) -> None:
    t["updated"] = _now()
    _write(tickets_dir() / f"{t['id']}.json", json.dumps(t, indent=1))


def new_ticket(
    title: str,
    squad: str,
    kind: str,
    points: int = 2,
    acceptance: list | None = None,
    source: str = "",
) -> dict | None:
    title = _TK_PREFIX.sub("", title or "")
    if squad not in SQUADS or kind not in KINDS or not title.strip():
        return None
    existing = tickets()
    if any(_norm(x["title"]) == _norm(title) for x in existing):
        return None
    if any(x["status"] != "done" and _similar(x["title"], title) for x in existing):
        return None
    n = max([int(x["id"].split("-")[1]) for x in existing] or [0]) + 1
    acc = [str(a) for a in (acceptance or []) if str(a).strip()][:6]
    t = {
        "id": f"TK-{n:03d}",
        "title": title.strip()[:120],
        "squad": squad,
        "kind": kind,
        "points": max(1, min(int(points or 2), 8)),
        "acceptance": acc,
        "status": "todo" if acc else "backlog",
        "assignee": "",
        "notes": [],
        "rejections": 0,
        "created": _now(),
        "work": "",
        "source": source,
    }
    save_ticket(t)
    return t


def _matches(t: dict, params: dict, default_kinds: tuple = ("code",)) -> bool:
    squad, kinds = params.get("squad"), params.get("kinds")
    if squad and t["squad"] != squad:
        return False
    return t["kind"] in (kinds or (default_kinds if squad else KINDS))


def _oldest(status: str, pred: Callable[[dict], bool]) -> dict | None:
    c = [t for t in tickets() if t["status"] == status and pred(t)]
    return min(c, key=lambda t: t["updated"]) if c else None


# ── seed ─────────────────────────────────────────────────────────────────────
ROADMAP = """# 🗺️ RUDY Desktop App Roadmap

Owner: the CEO and CPO of the RUDY Company Branch. The product is the desktop app the user opens every day to command their AI workforce. It is built on the existing Tauri app in the OpenJarvis repo (frontend/ + frontend/src-tauri), talking only to the local RUDY server on 127.0.0.1:8765.

## Now: v0.1 Command
- Command page: every team, how many bots, missions, step n of N, progress and usage (GET /api/report, /api/missions).
- Org view: the 200-seat org chart with branch, department, role, engine and last run (GET /api/org).
- Status Board and Cody Reports readable in the app.
- Offline and empty states; loopback-only CSP.

## Next: v0.2 The General
- Always-on-top General tent widget window (soldiers drop reports, the General steps out when fixing an issue).
- Ask the General anything; type or say "report".
- Reduced-motion fallback.

## Later: v0.3 Everywhere
- Installable PWA for the phone (needs the owner's approval for any remote access).
- Mac build.
- Bot factory: create a new bot (role, model, cadence, duty) from the app.

## Rules
- Loopback only. No secrets, phone numbers or emails in code (the fork is public).
- Local models draft; Cody.2 (CTO) writes the code; the General verifies and commits.
"""

SEED = [
    (
        "Org API: GET /api/org returns seats, departments and last runs from org_state.json",
        "platform",
        "code",
        3,
        [
            "Returns branch, department, role, engine, cadence and last run for all 200 seats",
            "Same Host/Origin checks as the other GET routes",
            "pytest covers an empty state file",
        ],
    ),
    (
        "Command page design: team cards with bot counts, mission step and usage strip",
        "frontend",
        "design",
        2,
        [
            "Covers empty, loading, offline and error states",
            "Uses the dark Jarvis OS look",
            "Lists the exact data fields from /api/report",
        ],
    ),
    (
        "Org chart view in the desktop app (branch > department > seats)",
        "frontend",
        "code",
        3,
        [
            "Reads GET /api/org",
            "Filter by branch and department",
            "Shows seat name, role, engine and last run",
        ],
    ),
    (
        "Tauri second window for the General widget: frameless, always on top, remembers position",
        "desktop",
        "code",
        3,
        [
            "Defined in tauri.conf.json without breaking the main window",
            "Capability limited to what it needs",
            "Can be toggled from the tray or main window",
        ],
    ),
    (
        "General tent widget storyboard: frames and states",
        "widget",
        "design",
        2,
        [
            "States: idle, report drop, fixing (General steps out), asking",
            "Frame list per animation",
            "Reduced-motion version described",
        ],
    ),
    (
        "Sprite list for the tent widget from the Blender studio",
        "widget",
        "art",
        2,
        [
            "Tent, General idle/walk/shoot (stylised), soldier walk-in/drop/walk-out",
            "Sizes and frame counts",
            "Which existing studio sprites can be reused",
        ],
    ),
    (
        "Test plan for the Command page and org API",
        "platform",
        "test",
        2,
        [
            "pytest cases for /api/org and /api/report",
            "Vitest cases for the Command page states",
            "Commands the General can run locally",
        ],
    ),
    (
        "CSP and capability review for talking to 127.0.0.1:8765 from Tauri",
        "desktop",
        "test",
        1,
        [
            "Lists the exact CSP connect-src change",
            "No wildcard origins",
            "Notes any capability that is too broad",
        ],
    ),
    (
        "User guide: how to read the RUDY report and the org chart",
        "agents",
        "doc",
        1,
        [
            "Explains branches, departments, seats, engines and usage",
            "Under 400 words",
            "Plain language",
        ],
    ),
    (
        "Bot factory spec: add a seat (role, model, cadence, duty) without editing code",
        "agents",
        "design",
        3,
        [
            "Seat fields and validation rules",
            "Where new seats are stored",
            "How the org total stays honest",
        ],
    ),
]


def seed_company() -> int:
    cd = company_dir()
    if not (cd / "Roadmap.md").exists():
        _write(cd / "Roadmap.md", ROADMAP)
    made = 0
    if not tickets():
        for title, squad, kind, pts, acc in SEED:
            made += bool(new_ticket(title, squad, kind, pts, acc, source="seed"))
    return made


# ── Company duties ───────────────────────────────────────────────────────────
def _ticket_lines(ts: list[dict], limit: int = 40) -> str:
    return NL.join(
        f"- {t['id']} [{t['status']}] ({t['squad']}/{t['kind']}, {t['points']}pt) {t['title']}"
        + (f" · {t['assignee']}" if t.get("assignee") else "")
        for t in ts[:limit]
    )


def duty_ceo_memo(job: Job) -> None:
    ts = tickets()
    counts = {s: sum(t["status"] == s for t in ts) for s in (*OPEN, "done")}
    ctx = (
        f"TICKETS BY STATUS: {counts}{NL}{_ticket_lines([t for t in ts if t['status'] != 'done'])}{NL}{NL}"
        f"ROADMAP:{NL}{_read(company_dir() / 'Roadmap.md', 3000)}{NL}{NL}"
        f"LATEST STANDUP:{NL}{_latest_standup()[:2000]}{NL}{NL}"
        f"ARMY STATUS BOARD:{NL}{_read(vault() / 'Agents' / 'RUDY Status Board.md', 2500)}"
    )
    txt = job.ask(
        "Write today's CEO memo for the company building the RUDY desktop app: 'Top 3 priorities' "
        "(name ticket ids), 'Risks' (2-3), 'Decisions for the owner' (only if truly needed, else 'none'). "
        "Max 160 words.",
        ctx,
        max_tokens=450,
    )
    append_entry(
        company_dir() / "CEO Memo.md", "CEO memo", txt + NL + NL + job.sign(), keep=20
    )
    job.note = "CEO memo"


def _latest_standup() -> str:
    d = company_dir() / "Standups"
    files = sorted(d.glob("*.md")) if d.exists() else []
    return _read(files[-1], 3000) if files else ""


def _design_vote_lines() -> str:
    path = org.ops_dir() / "design_votes.json"
    try:
        votes = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    if not isinstance(votes, dict):
        return ""

    ranked = []
    for draft_id, tally in votes.items():
        if not re.fullmatch(r"[A-Z0-9-]+", draft_id) or not isinstance(tally, dict):
            continue
        up, down = tally.get("up"), tally.get("down")
        if type(up) is int and type(down) is int and up > down >= 0:
            ranked.append((up - down, draft_id))
    if not ranked:
        return ""

    # The stream's headings map generated vote IDs to targets and direction slugs.
    labels = dict(
        re.findall(
            r"(?m)^### ([A-Z0-9-]+) · (.+)$",
            _read(company_dir() / "Design Votes.md", 100_000),
        )
    )
    return NL.join(
        f"- {draft_id} ({score:+d})"
        + (f" · {labels[draft_id][:200]}" if draft_id in labels else "")
        for score, draft_id in sorted(ranked, reverse=True)[:8]
    )


def duty_plan_sprint(job: Job) -> None:
    ts = tickets()
    open_n = sum(t["status"] in OPEN for t in ts)
    if open_n >= MAX_OPEN:
        job.note = f"sprint full ({open_n} open)"
        return
    plan = worktree() / "docs" / "rudy" / "desktop-app-plan.md"
    brief = _read(company_dir() / "Design Brief.md", 10_000)
    directions = re.search(r"(?ms)^## Directions[ \t]*\n(.*?)(?=^## |\Z)", brief)
    design_directions = directions[1].strip()[:6000] if directions else ""
    ctx = (
        f"ROADMAP:{NL}{_read(company_dir() / 'Roadmap.md', 3500)}{NL}{NL}"
        f"DESKTOP APP PLAN:{NL}{_read(plan, 3500) or '(not written yet)'}{NL}{NL}"
        f"VOICE OF THE USER:{NL}{_read(company_dir() / 'Voice of the User.md', 2500)}{NL}{NL}"
        f"EXISTING TICKETS (do not duplicate):{NL}{_ticket_lines(ts, 80)}{NL}{NL}"
        f"DESIGN DIRECTIONS:{NL}{design_directions or '(no directions yet)'}{NL}{NL}"
        f"TOP DESIGN VOTES (net positive, highest first):{NL}"
        f"{_design_vote_lines() or '(no winners yet)'}"
    )
    raw = job.ask(
        "Propose up to 4 NEW tickets for the next sprint, each under one hour of work. "
        "Prioritize implementing the highest-ranked UI drafts with a known target "
        "and direction. Apply the design brief and cite the vote ID in acceptance criteria. "
        "Skip work an existing ticket already covers. Reply JSON: "
        '{"tickets":[{"title":"...","squad":"'
        + "|".join(SQUADS)
        + '","kind":"'
        + "|".join(KINDS)
        + '","points":1-5,"acceptance":["3 checkable criteria"]}]}',
        ctx,
        max_tokens=700,
        json_mode=True,
    )
    made = [
        t
        for t in (
            new_ticket(
                x.get("title", ""),
                str(x.get("squad", "")).lower(),
                str(x.get("kind", "")).lower(),
                x.get("points", 2),
                x.get("acceptance"),
                source=job.seat["id"],
            )
            for x in (_json(raw).get("tickets") or [])[:4]
            if isinstance(x, dict)
        )
        if t
    ]
    job.note = (
        f"planned {len(made)} ticket(s): " + ", ".join(t["id"] for t in made)
        if made
        else "no new tickets"
    )


def duty_refine(job: Job) -> None:
    t = _oldest("backlog", lambda t: True)
    if not t:
        job.note = "backlog empty"
        return
    raw = job.ask(
        "Write 3-5 acceptance criteria a reviewer can check, and an estimate. Reply JSON: "
        '{"acceptance":["..."],"points":1-5}',
        f"TICKET {t['id']}: {t['title']} ({t['squad']}/{t['kind']}){NL}NOTES:{NL}"
        + NL.join(t["notes"][-5:]),
        max_tokens=350,
        json_mode=True,
    )
    d = _json(raw)
    acc = [str(a) for a in (d.get("acceptance") or []) if str(a).strip()][:6]
    if acc:
        t.update(
            acceptance=acc,
            status="todo",
            points=max(1, min(int(d.get("points") or t["points"]), 8)),
        )
        t["notes"].append(f"{_stamp()} refined by {job.seat['name']}")
        save_ticket(t)
        job.note = f"refined {t['id']}"
    else:
        job.note = f"could not refine {t['id']}"


def duty_standup(job: Job) -> None:
    ts = tickets()
    if job.seat["params"].get("scope") == "engineering":
        ts = [t for t in ts if t["kind"] == "code"]
    now = _now()
    moved = [t for t in ts if now - t["updated"] < 3 * 3600]
    stuck = [
        t
        for t in ts
        if t["status"] in ("doing", "review", "build") and now - t["updated"] > 6 * 3600
    ]
    by = {}
    for t in ts:
        by.setdefault(t["squad"], {}).setdefault(t["status"], 0)
        by[t["squad"]][t["status"]] += 1
    ctx = (
        f"BY SQUAD: {by}{NL}MOVED IN LAST 3H:{NL}{_ticket_lines(moved)}{NL}STUCK > 6H:{NL}{_ticket_lines(stuck)}{NL}"
        f"OPEN:{NL}{_ticket_lines([t for t in ts if t['status'] != 'done'])}"
    )
    txt = job.ask(
        "Write the standup: 'Moved' (what changed), 'Stuck' (and who should unblock it), 'Next' (3 tickets "
        "to pull). Max 120 words, bullets.",
        ctx,
        max_tokens=350,
    )
    title = "Engineering sync" if job.seat["params"].get("scope") else "Standup"
    append_entry(
        company_dir() / "Standups" / f"{dt.date.today()}.md",
        title,
        txt + NL + NL + job.sign(),
        keep=50,
        header=f"# Standups {dt.date.today()}",
    )
    job.note = title.lower()


REPO_CONTEXT = {
    "frontend": [("frontend/package.json", 1500), ("frontend/src", 0)],
    "desktop": [
        ("frontend/src-tauri/tauri.conf.json", 2500),
        ("frontend/src-tauri/capabilities", 0),
        ("frontend/src-tauri/src", 0),
    ],
    "platform": [
        ("src/openjarvis/rudy/server.py", 4000),
        ("src/openjarvis/rudy/store.py", 2500),
        ("src/openjarvis/rudy/org.py", 2000),
        ("src/openjarvis/rudy", 0),
    ],
    "widget": [
        ("docs/rudy/general-widget.md", 3000),
        ("frontend/src-tauri/tauri.conf.json", 1500),
    ],
    "mobile": [("frontend/index.html", 1200), ("frontend/public", 0)],
    "agents": [("src/openjarvis/rudy/org.py", 3000), ("src/openjarvis/rudy", 0)],
    "release": [("frontend/src-tauri/tauri.conf.json", 2500), ("Makefile", 1500)],
}

# Audit fix: drafts were cut off at 1100 tokens, so reviewers could never approve them.
DRAFT_TOKENS = {"code": 2500, "test": 2500, "design": 2000, "doc": 1800, "art": 1200}

WORK_ASK = {
    "code": "Write an IMPLEMENTATION BRIEF for Cody.2 (the CTO), who will write the real code: 'Files' (real paths "
    "from the context only; mark new files NEW), 'Approach' (numbered steps), 'Draft' (the core code, max 60 "
    "lines), 'Tests' (cases), 'Risks'.",
    "design": "Write a DESIGN SPEC: 'Layout', 'Components', 'States' (empty, loading, error, offline), 'Tokens' "
    "(colours, type, spacing), 'Interactions', 'Accessibility'.",
    "art": "Write an ASSET LIST: each asset with size, frame count, loop/once, and Blender notes; mark reusable ones.",
    "test": "Write a TEST PLAN: numbered cases with input and expected result, file where each test lives, and the "
    "exact command to run them.",
    "doc": "Write the DRAFT document in Markdown, ready to publish.",
}


def _repo_context(squad: str) -> str:
    root, parts = worktree(), []
    for rel, n in REPO_CONTEXT.get(squad, []):
        p = root / rel
        if p.is_dir():
            files = sorted(
                x.relative_to(root).as_posix()
                for x in p.rglob("*")
                if x.is_file()
                and "node_modules" not in x.parts
                and "__pycache__" not in x.parts
            )[:60]
            parts.append(f"FILES UNDER {rel}:{NL}" + NL.join(files))
        elif p.exists():
            parts.append(f"{rel} (first {n} chars):{NL}{_read(p, n)}")
    return (NL + NL).join(parts)


def duty_ticket_work(job: Job) -> None:
    params = job.seat["params"]
    t = _oldest("todo", lambda t: _matches(t, params))
    if not t:
        job.note = "no matching ticket"
        return
    t.update(status="doing", assignee=job.seat["name"])
    save_ticket(t)
    ctx = (
        f"TICKET {t['id']}: {t['title']}{NL}SQUAD: {t['squad']} · KIND: {t['kind']}{NL}ACCEPTANCE:{NL}"
        + NL.join(f"- {a}" for a in t["acceptance"])
        + NL
        + "READY-MADE FIRST (Armory matches; build on these, don't start from scratch):"
        + NL
        + NL.join(
            f"- {m['name']} ({m['fit']}): {m['how']} · {m['where']}"
            for m in t.get("reuse", [])
        )
        + NL
        + "REVIEW NOTES:"
        + NL
        + NL.join(t["notes"][-4:])
        + NL
        + NL
        + _repo_context(t["squad"])
        + NL
        + NL
        + "ROADMAP:"
        + NL
        + _read(company_dir() / "Roadmap.md", 1500)
    )
    body = job.ask(
        WORK_ASK[t["kind"]] + " Meet every acceptance criterion.",
        ctx,
        max_tokens=DRAFT_TOKENS.get(t["kind"], 2000),
    )
    rel = f"Work/{t['id']} {_slug(t['title'])}.md"
    _write(
        company_dir() / rel,
        f'---{NL}ticket: {t["id"]}{NL}squad: {t["squad"]}{NL}kind: {t["kind"]}{NL}author: "{job.seat["name"]} '
        f'({job.seat["role"]})"{NL}updated: "{_stamp()}"{NL}---{NL}# {t["id"]} {t["title"]}{NL}{NL}'
        f"**Acceptance**{NL}"
        + NL.join(f"- [ ] {a}" for a in t["acceptance"])
        + NL
        + NL
        + body
        + NL,
    )
    t.update(status="review", work=rel)
    t["notes"].append(f"{_stamp()} {job.seat['name']} submitted for review")
    save_ticket(t)
    job.note = f"{t['id']} → review"


REVIEWS_PER_RUN = 3


def _review_one(job: Job, t: dict) -> str:
    work = _read(company_dir() / t["work"], 9000) if t.get("work") else ""
    files = _repo_context(t["squad"])[:3000]
    raw = job.ask(
        "Review this work against EACH acceptance criterion. Approve when every criterion is met; Cody.2 "
        "verifies exact file paths and APIs before building, so judge the substance, not path spelling. "
        'Reply JSON: {"verdict":"approve"|"changes","reasons":["..."]}',
        f"TICKET {t['id']}: {t['title']}{NL}ACCEPTANCE:{NL}"
        + NL.join(f"- {a}" for a in t["acceptance"])
        + NL
        + NL
        + "REPO FILES (for reference):"
        + NL
        + files
        + NL
        + NL
        + "WORK:"
        + NL
        + work,
        max_tokens=350,
        json_mode=True,
    )
    d = _json(raw)
    reasons = "; ".join(str(r) for r in (d.get("reasons") or []))[:400]
    if str(d.get("verdict", "")).lower().startswith("approve"):
        t["status"] = "build" if t["kind"] == "code" else "done"
        t["notes"].append(f"{_stamp()} approved by {job.seat['name']}: {reasons}")
    else:
        t["rejections"] = t.get("rejections", 0) + 1
        t["status"] = "backlog" if t["rejections"] >= 3 else "todo"
        t["notes"].append(
            f"{_stamp()} changes requested by {job.seat['name']}: {reasons}"
        )
    save_ticket(t)
    return f"{t['id']} → {t['status']}"


def duty_review(job: Job) -> None:
    """Audit fix: reviews were the bottleneck (17 waiting), so a lead clears up to 3 per run."""
    params = job.seat["params"]
    done = []
    for _ in range(REVIEWS_PER_RUN):
        t = _oldest("review", lambda t: _matches(t, params))
        if not t:
            break
        done.append(_review_one(job, t))
    job.note = ", ".join(done) if done else "nothing to review"


def duty_code_review(job: Job) -> None:
    stat = _git("diff", "--stat", limit=3000)
    if not stat.strip():
        job.note = "no uncommitted diff"
        return
    diff = _git("diff", limit=12000)
    h = hashlib.sha1(diff.encode()).hexdigest()[:12]
    if job.rec.get("diff_hash") == h:
        job.note = "diff unchanged"
        return
    job.rec["diff_hash"] = h
    txt = job.ask(
        "Review this uncommitted diff: 'Bugs' (file:line and why), 'Missing tests', 'Risky changes'. Say "
        "'none found' where true. Max 150 words.",
        f"STAT:{NL}{stat}{NL}DIFF:{NL}{diff}",
        max_tokens=450,
    )
    append_entry(
        company_dir() / "Code Review.md",
        f"diff {h}",
        txt + NL + NL + job.sign(),
        keep=30,
    )
    job.note = f"reviewed diff {h}"


SECURITY_FILES = [
    "frontend/src-tauri/tauri.conf.json",
    "src/openjarvis/rudy/server.py",
    "src/openjarvis/rudy/runner.py",
    "src/openjarvis/rudy/store.py",
    "src/openjarvis/rudy/company.py",
    "frontend/src-tauri/src/main.rs",
    "frontend/src-tauri/src/lib.rs",
]


def duty_security_review(job: Job) -> None:
    root = worktree()
    cands = [f for f in SECURITY_FILES if (root / f).exists()]
    cands += (
        [
            c
            for c in (
                str(x.relative_to(root).as_posix())
                for x in (root / "frontend/src-tauri/capabilities").glob("*.json")
            )
            if c not in cands
        ]
        if (root / "frontend/src-tauri/capabilities").exists()
        else []
    )
    if not cands:
        job.note = "no files"
        return
    f = cands[_rot(job.seat, job.rec, len(cands))]
    txt = job.ask(
        "Security review of this file for a loopback-only personal app: list concrete issues (severity, "
        "line, why, fix) or 'none found'. Max 140 words.",
        f"FILE {f}:{NL}{_read(root / f, 9000)}",
        max_tokens=420,
    )
    append_entry(
        company_dir() / "Security Review.md", f, txt + NL + NL + job.sign(), keep=30
    )
    job.note = f"security review {f}"


def duty_release_notes(job: Job) -> None:
    log = _git("log", "--oneline", "-20", limit=3000)
    done = [t for t in tickets() if t["status"] == "done"][-20:]
    txt = job.ask(
        "Draft the changelog for the next RUDY desktop app release: 'Added', 'Changed', 'Fixed'. Only "
        "items in the context. Max 140 words.",
        f"COMMITS:{NL}{log}{NL}DONE TICKETS:{NL}{_ticket_lines(done)}",
        max_tokens=400,
    )
    append_entry(
        company_dir() / "Changelog (draft).md",
        "release notes draft",
        txt + NL + NL + job.sign(),
        keep=15,
    )
    job.note = "changelog draft"


def duty_metrics(job: Job) -> None:
    ts, now = tickets(), _now()
    counts = {s: sum(t["status"] == s for t in ts) for s in (*OPEN, "done")}
    done_24 = sum(t["status"] == "done" and now - t["updated"] < 86400 for t in ts)
    ages = [now - t["created"] for t in ts if t["status"] in OPEN]
    avg_h = round(sum(ages) / len(ages) / 3600, 1) if ages else 0
    line = (
        f"| {_stamp()} | "
        + " | ".join(str(counts[s]) for s in (*OPEN, "done"))
        + f" | {done_24} | {avg_h} |"
    )
    p = company_dir() / "Metrics.md"
    old = _read(p, 200_000)
    head = (
        "# 📈 Company Metrics"
        + NL
        + NL
        + "| Time | "
        + " | ".join(s.title() for s in (*OPEN, "Done"))
        + " | Done 24h | Avg open age (h) |"
        + NL
        + "|"
        + "---|" * (len(OPEN) + 4)
    )
    rows = [ln for ln in old.splitlines() if ln.startswith("| 20")][-200:]
    _write(p, head + NL + NL.join([*rows, line]) + NL)
    job.note = f"metrics {counts}"


def duty_ux_research(job: Job) -> None:
    tdir = vault() / "Agents" / "Transcripts"
    files = (
        sorted(tdir.glob("*.md"), key=lambda p: p.stat().st_mtime)
        if tdir.exists()
        else []
    )
    if not files:
        job.note = "no transcripts"
        return
    text = _read(files[-1], 600_000)
    asks = re.findall(r"### 🧑 User[^\n]*\n(.*?)(?=\n### |\Z)", text, re.S)
    sample = NL.join(f"- {a.strip()[:400]}" for a in asks[-25:])
    h = hashlib.sha1(sample.encode()).hexdigest()[:10]
    if job.rec.get("asks_hash") == h:
        job.note = "no new user messages"
        return
    job.rec["asks_hash"] = h
    focus = job.seat["params"].get("focus")
    task = (
        "List what frustrated the user or what they had to repeat, and the product fix for each. Max 8 bullets."
        if focus == "complaints"
        else "Turn the user's requests into product requirements for the RUDY desktop app: 'Must', 'Should', 'Later'. "
        "Quote the ask briefly for each. Max 10 bullets."
    )
    txt = job.ask(task, "USER MESSAGES (newest last):" + NL + sample, max_tokens=500)
    append_entry(
        company_dir() / "Voice of the User.md",
        "complaints" if focus else "requirements",
        txt + NL + NL + job.sign(),
        keep=15,
    )
    job.note = "voice of the user"


def duty_roster_health(job: Job) -> None:
    st, now, rows = org.load_state(), _now(), []
    for s in org.seats():
        if s["cadence_min"] <= 0 or s["engine"] in ("claude", "codex"):
            continue
        rec = st.get(s["id"], {})
        if rec.get("failures", 0) >= 3:
            rows.append(
                f"| {s['id']} | {s['role']} | failing ×{rec['failures']} | {rec.get('last_error', '')[:80]} |"
            )
        elif rec.get("last") and now - rec["last"] > 3 * s["cadence_min"] * 60:
            rows.append(
                f"| {s['id']} | {s['role']} | overdue | last ran {int((now - rec['last']) / 3600)}h ago |"
            )
    _write(
        company_dir() / "People Ops.md",
        f"# 👥 People Ops: seat health{NL}{NL}Updated {_stamp()}. {len(rows)} seat(s) need attention.{NL}{NL}"
        f"| Seat | Role | Problem | Detail |{NL}|---|---|---|---|{NL}"
        + NL.join(rows)
        + NL,
    )
    job.note = f"{len(rows)} seat(s) flagged"


def duty_usage_watch(job: Job) -> None:
    sm = org.summary()
    rows = [
        f"| {b} | {d} | {v['bots']} | {v['tokens']:,} | {v['ran_1h']} |"
        for b, br in sm["branches"].items()
        for d, v in br["departments"].items()
    ]
    total = sum(
        v["tokens"]
        for br in sm["branches"].values()
        for v in br["departments"].values()
    )
    _write(
        company_dir() / "Budget.md",
        f"# 💰 Budget: local model usage{NL}{NL}Updated {_stamp()}. All seats run on local Ollama models "
        f"(free); total tokens so far: {total:,}. Claude and Codex usage is on the Status Board. Premium API (Gemini/Grok/DeepSeek/Kimi via OpenRouter) today: "
        f"${premium.spent_today()['usd']:.4f} of ${premium.daily_cap():.2f} cap, {premium.spent_today()['calls']} calls.{NL}{NL}"
        f"| Branch | Department | Bots | Tokens | Ran last hour |{NL}|---|---|---|---|---|{NL}"
        + NL.join(rows)
        + NL,
    )
    job.note = f"{total:,} tokens"


PRIVACY = [
    (
        "phone",
        re.compile(r"(?<!\d)\+?1?[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)"),
    ),
    ("email", re.compile(r"[\w.+-]+@(?!example\.)[\w-]+\.[a-z]{2,}", re.I)),
    (
        "key",
        re.compile(r"\b(sk-|ghp_|github_pat_|xox[abp]-|AKIA|AIza)[A-Za-z0-9_-]{12,}"),
    ),
]


def duty_privacy_scan(job: Job) -> None:
    root = worktree()
    changed = set(_git("diff", "--name-only").split()) | set(
        _git("ls-files", "--others", "--exclude-standard").split()
    )
    hits = []
    for rel in sorted(changed):
        p = root / rel
        if not p.is_file() or p.suffix.lower() not in (
            ".py",
            ".ts",
            ".tsx",
            ".js",
            ".json",
            ".md",
            ".toml",
            ".rs",
            ".html",
            ".css",
            ".yml",
            ".yaml",
        ):
            continue
        for i, ln in enumerate(_read(p, 400_000).splitlines(), 1):
            for kind, rx in PRIVACY:
                if (
                    rx.search(ln)
                    and "noreply@" not in ln
                    and "@anthropic.com" not in ln
                ):
                    hits.append(
                        f"| {rel}:{i} | {kind} |"
                    )  # never echo the value itself
    _write(
        company_dir() / "Privacy Scan.md",
        f"# 🔒 Privacy scan (public fork guard){NL}{NL}Updated {_stamp()}. Checked {len(changed)} changed file(s); "
        f"{len(hits)} possible hit(s). Values are not shown; open the file to check.{NL}{NL}| Where | Kind |{NL}"
        f"|---|---|{NL}" + NL.join(hits[:100]) + NL,
    )
    job.note = f"{len(hits)} privacy hit(s) in {len(changed)} file(s)"


def duty_lead(job: Job) -> None:
    job.note = "lead seat (works through the General / Cody's queue)"


DUTIES: dict[str, Callable[[Job], None]] = {
    "ceo_memo": duty_ceo_memo,
    "plan_sprint": duty_plan_sprint,
    "refine": duty_refine,
    "standup": duty_standup,
    "ticket_work": duty_ticket_work,
    "review": duty_review,
    "code_review": duty_code_review,
    "security_review": duty_security_review,
    "release_notes": duty_release_notes,
    "metrics": duty_metrics,
    "ux_research": duty_ux_research,
    "roster_health": duty_roster_health,
    "usage_watch": duty_usage_watch,
    "privacy_scan": duty_privacy_scan,
    "lead": duty_lead,
}


def duties() -> dict[str, Callable[[Job], None]]:
    """Company, Desktop Studio, and Army duties."""
    from .army import ARMY_DUTIES
    from .studio import STUDIO_DUTIES

    return {**DUTIES, **ARMY_DUTIES, **STUDIO_DUTIES}


# ── build handoff to the CTO (Cody.2) ────────────────────────────────────────
def handoff_builds() -> list[str]:
    ops = org.ops_dir()
    bl_path = ops / "backlog.json"
    try:
        backlog = json.loads(bl_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        backlog = []
    except (OSError, ValueError):
        return []  # unreadable backlog: never overwrite it (it holds the General's queue)
    queue = {}
    for p in (ops / "queue").glob("C-TK-*.json"):
        try:
            queue[p.stem] = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            continue
    handed = []
    for t in tickets():  # close the loop on what Cody finished
        q = queue.get(f"C-{t['id']}")
        if (
            t["status"] == "build"
            and t.get("handed")
            and q
            and q.get("status") in ("done", "failed")
        ):
            t["status"] = "done" if q["status"] == "done" else "todo"
            t["notes"].append(
                f"{_stamp()} Cody.2 build {q['status']} (General verifies and commits)"
            )
            save_ticket(t)
    waiting = sum(1 for x in backlog if str(x.get("id", "")).startswith("C-TK-")) + sum(
        1 for q in queue.values() if q.get("status") in ("pending", "running")
    )
    for t in sorted(
        (t for t in tickets() if t["status"] == "build" and not t.get("handed")),
        key=lambda t: t["updated"],
    ):
        if waiting >= MAX_BUILDS_WAITING:
            break
        brief = (company_dir() / t["work"]).as_posix() if t.get("work") else "(none)"
        backlog.insert(
            min(1, len(backlog)),
            {
                "id": f"C-{t['id']}",
                "owner": "cody2",
                "title": f"Company build {t['id']}: {t['title']}"[:110],
                "sandbox": "workspace-write",
                "cwd": str(worktree()).replace("\\", "/"),
                "add_dirs": [str(ops).replace("\\", "/")],
                "prompt": (
                    f"You are Cody.2 (Codex), CTO of the RUDY Company Branch, building the RUDY desktop app. "
                    f"Implement ticket {t['id']}: {t['title']} (squad {t['squad']}). Acceptance criteria: "
                    + "; ".join(t["acceptance"])
                    + (
                        ". Ready-made first (Armory): "
                        + "; ".join(
                            f"{m['name']} ({m['fit']}): {m['how']} at {m['where']}"
                            for m in t.get("reuse", [])
                        )
                        if t.get("reuse")
                        else ""
                    )
                    + f". The squad's implementation brief is at {brief}: read it, "
                    "but it was drafted by a small local model, so check every file path and API against the real "
                    "code and fix what's wrong. Work in this worktree; add or update tests (the General runs "
                    "them). Keep the change under an hour; if it is bigger, do the first slice and write the rest "
                    "as notes in your report. " + RULES.replace("Cody.1", "Cody.2")
                ),
            },
        )
        t["handed"] = True
        t["notes"].append(f"{_stamp()} handed to Cody.2 (CTO) as C-{t['id']}")
        save_ticket(t)
        handed.append(t["id"])
        waiting += 1
    if handed:
        _write(bl_path, json.dumps(backlog, indent=1, ensure_ascii=False))
    return handed


# ── boards ───────────────────────────────────────────────────────────────────
def write_sprint_board() -> Path:
    ts = tickets()
    cols = [
        ("backlog", "📥 Backlog"),
        ("todo", "📋 To do"),
        ("doing", "🔨 Doing"),
        ("review", "👀 Review"),
        ("build", "🏗️ Build (Cody.2)"),
        ("done", "✅ Done"),
    ]
    lines = [
        "---",
        "tags: [rudy, company]",
        "---",
        "# 🏢 Company Sprint Board",
        "",
        f"Updated {_stamp()}. The Company Branch builds the RUDY desktop app. See [[Roadmap]], [[CEO Memo]], "
        "[[Voice of the User]], [[Code Review]], [[Security Review]], [[Metrics]].",
        "",
    ]
    for key, label in cols:
        group = [t for t in ts if t["status"] == key]
        if key == "done":
            group = sorted(group, key=lambda t: -t["updated"])[:15]
        lines += [f"## {label} ({sum(t['status'] == key for t in ts)})", ""]
        for t in group:
            work = f" · [[{t['work'][:-3]}|work]]" if t.get("work") else ""
            who = f" · {t['assignee']}" if t.get("assignee") else ""
            lines.append(
                f"- **{t['id']}** {t['title']} `{t['squad']}/{t['kind']}` {t['points']}pt{who}{work}"
            )
        lines.append("")
    p = company_dir() / "Sprint Board.md"
    _write(p, NL.join(lines))
    return p


def write_org_chart() -> Path:
    p = vault() / "Agents" / "RUDY Org Chart.md"
    _write(p, org.org_chart_md())
    return p


# ── worker ───────────────────────────────────────────────────────────────────
def _paused() -> bool:
    try:
        from .runner import stop_requested

        if stop_requested():
            return True
    except Exception:
        pass
    return (org.ops_dir() / "org.pause").exists()


def run_seat(seat: dict, st: dict) -> dict:
    rec = dict(st.get(seat["id"], {}))
    job = Job(seat, rec)
    t0 = _now()
    try:
        duties()[seat["duty"]](job)
        rec["failures"] = 0
        rec.pop("last_error", None)
        ok = True
    except Exception as e:
        rec["failures"] = rec.get("failures", 0) + 1
        rec["last_error"] = f"{type(e).__name__}: {str(e)[:160]}"
        job.note = rec["last_error"]
        ok = False
    dept_state = rec.pop("_dept_state", None)
    if dept_state:
        st.update(dept_state)
    rec.update(
        last=_now(),
        runs=rec.get("runs", 0) + 1,
        seconds=round(_now() - t0, 1),
        last_note=job.note[:200],
        in_tokens=rec.get("in_tokens", 0) + job.in_tokens,
        out_tokens=rec.get("out_tokens", 0) + job.out_tokens,
    )
    st[seat["id"]] = rec
    return {"seat": seat["id"], "ok": ok, "note": job.note}


def work(budget_s: float = 200, max_jobs: int = 40) -> dict:
    ops = org.ops_dir()
    ops.mkdir(parents=True, exist_ok=True)
    lock = ops / "org.lock"
    try:
        if lock.exists() and _now() - lock.stat().st_mtime < 15 * 60:
            return {"skipped": "another worker is running"}
    except OSError:
        pass
    lock.write_text(str(os.getpid()))
    t0, ran = _now(), []
    try:
        seed_company()
        seats = org.seats()
        st = org.load_state()
        queue = org.due(seats, st)
        org.save_state(st)  # keep new-seat anchors even if nothing runs this pass
        for seat in queue:
            if len(ran) >= max_jobs or _now() - t0 > budget_s or _paused():
                break
            ran.append(run_seat(seat, st))
            org.save_state(st)
        handed = handoff_builds()
        write_sprint_board()
        write_org_chart()
        left = len(org.due(seats, st))
        log = ops / "org.log"
        with log.open("a", encoding="utf-8") as f:
            f.write(
                f"{_stamp()} ran {len(ran)} ({sum(not r['ok'] for r in ran)} failed), due left {left}, "
                f"handed {handed}{NL}"
            )
        return {
            "ran": len(ran),
            "failed": sum(not r["ok"] for r in ran),
            "due_left": left,
            "handed": handed,
            "jobs": ran,
        }
    finally:
        lock.unlink(missing_ok=True)


def status() -> dict[str, Any]:
    st, now = org.load_state(), _now()
    seats = org.seats()
    ran_1h = sum(1 for s in seats if st.get(s["id"], {}).get("last", 0) > now - 3600)
    ts = tickets()
    return {
        "bots": len(seats),
        "ran_1h": ran_1h,
        "due": len(org.due(seats, st, now)),
        "tickets": {s: sum(t["status"] == s for t in ts) for s in (*OPEN, "done")},
    }
