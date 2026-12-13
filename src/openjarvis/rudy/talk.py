"""Talk to RUDY: answer a question on the cheapest tier that can handle it (user, 2026-11-24).

Ladder, cheapest first, climbing only when a tier can't do the job:
  1. local         qwen3.5:9b   (Ollama, $0, private). Scoreboard 2026-11-24: 90%, 0.35s;
                                 qwen2.5:7b was faster but only 75%, so talk skips it.
  2. (local strong: same model today, so the rung is skipped rather than asked twice)
  3. free cloud    big free models through the FreeLLMAPI gateway ($0, redacted)
  4. paid          OpenRouter via premium.py, only within the daily cap
                   (RUDY_PREMIUM_DAILY_USD; $0 under D-037, so it is skipped today)

Where a question starts depends on a quick script estimate of how hard it is; each tier
may also hand the question up by answering ESCALATE when it can't do it well. Questions
marked private (or with private=True) never leave the PC. Swappable module-level callables
(LOCAL, FREE, PAID) keep tests off the network.
"""

from __future__ import annotations

import json
import re
import time

from . import freecloud, llm, premium
from .scoreboard import TALK_LOG

LOG = TALK_LOG
LOCAL = llm.chat
FREE = freecloud.chat
PAID = premium.chat

TIERS = ("local-small", "local", "free-cloud", "paid")
# llm.LADDER level each local rung uses; equal levels are asked once (user, 2026-11-24).
LOCAL_TIER = {"local-small": 2, "local": 2}
ESCALATE = "ESCALATE"
SYSTEM = (
    "You are RUDY, the user's assistant. Answer clearly and briefly.\n"
    "If you cannot answer this well (it needs facts you don't know, current events, long or "
    "tricky code, or deep multi-step reasoning beyond you), reply with exactly ESCALATE and "
    "nothing else. Never guess just to avoid escalating."
)

HARD = re.compile(
    r"\b(architect\w*|design|refactor|optimi[sz]e|prove|proof|derive|algorithm|complexity|"
    r"trade-?offs?|compare|analy[sz]e|strategy|debug|stack ?trace|implement|write (?:a|the) "
    r"(?:program|script|function|class|app)|step[- ]by[- ]step|plan|essay|research)\b",
    re.I,
)
CODE = re.compile(r"```|\bdef |\bclass |\bfunction\b|=>|;\s*$|\bimport\b|\bSELECT\b|Traceback", re.M)
CURRENT = re.compile(r"\b(latest|today|this week|news|current(?:ly)?|price of|right now|2026)\b", re.I)
PRIVATE = re.compile(r"\b(my (?:password|ssn|grades?|gpa|bank|address|health|medical)|private|secret)\b", re.I)
# Texts about the user's own stuff need Jarvis's tools (vault, calendar, D2L, mail), so Jarvis keeps them.
PERSONAL = re.compile(
    r"\b(my|mine|remind|schedule|calendar|due|deadline|assignment|homework|class(?:es)?|"
    r"email|inbox|text(?:ed)?|notes?|vault|obsidian|d2l|owl|kennesaw|ksu|rudy|jarvis|cody)\b", re.I)
# Saying hello to RUDY by name is small talk, not a request for the user's data (QA 2026-12-13: "Hi Rudy"
# went to the research agent). The name is dropped before the personal check; greetings get a plain reply.
ADDRESS = re.compile(r"^\s*(?:(?:hey|hi|hello|yo|ok(?:ay)?)\s+)?(?:rudy|jarvis)\b[\s,:!.?-]*", re.I)
SMALL_TALK = re.compile(r"^\s*(?:hi+|hey+|hello|yo|sup|what'?s up|how are you|how'?s it going|good (?:morning|afternoon|evening|night)|"
                        r"thanks?(?: you)?|thx|ty|ok(?:ay)?|cool|nice|lol|bye|gn)\b[\s\w,!.?']{0,20}$", re.I)
PHONE = ("(Answering by iMessage: plain text, short, no tables, headings or code fences; "
         "keep code to a line or two.)\n")
HEDGES = re.compile(r"^\s*(i'?m not sure|i don'?t know|i cannot|i can'?t|as an ai)", re.I)


def difficulty(question: str) -> int:
    """0 easy, 1 medium, 2 hard: decides which tier tries first."""
    score = 0
    words = len(question.split())
    score += 1 if words > 60 else 0
    score += 1 if words > 250 else 0
    score += 1 if HARD.search(question) else 0
    score += 1 if CODE.search(question) else 0
    score += 1 if CURRENT.search(question) else 0
    return min(2, score)


def is_private(question: str) -> bool:
    return bool(PRIVATE.search(question))


def _weak(text: str, level: int) -> bool:
    t = (text or "").strip()
    if not t or t.upper().startswith(ESCALATE) or HEDGES.match(t):
        return True
    return level == 2 and len(t) < 40  # a hard question deserves more than a line


def _prompt(question: str, history: list[dict] | None) -> str:
    turns = [f"{h.get('role', 'user')}: {h.get('text', '')}" for h in (history or [])[-6:]]
    return ("Conversation so far:\n" + "\n".join(turns) + "\n\nNew question: " if turns else "") + question


def ask(question: str, history: list[dict] | None = None, *, private: bool | None = None,
        max_tier: str = "paid", max_tokens: int = 800, style: str = "") -> dict:
    """Answer on the lowest tier that can. Returns text, route, model, usd and the trail tried."""
    question = (question or "").strip()
    if not question:
        raise ValueError("empty question")
    level = difficulty(question)
    private = is_private(question) if private is None else private
    stop = TIERS.index(max_tier) if max_tier in TIERS else len(TIERS) - 1
    if private:
        stop = min(stop, 1)  # private questions never leave the PC
    start = {0: 0, 1: 1, 2: 2}[level]
    start = min(start, stop)
    family = "kimi" if CODE.search(question) or re.search(r"\bcode|program|bug\b", question, re.I) else "deepseek"
    prompt = style + _prompt(question, history)  # style is added after routing so it can't skew it
    trail: list[dict] = []
    best: dict | None = None
    t0 = time.time()
    asked_local: set[int] = set()
    for i in range(start, stop + 1):
        tier = TIERS[i]
        try:
            if tier in LOCAL_TIER:
                level_ = LOCAL_TIER[tier]
                if level_ in asked_local:
                    continue  # same model as the rung below; asking again won't help
                asked_local.add(level_)
                r = LOCAL(prompt, tier=level_, system=SYSTEM, max_tokens=max_tokens)
            elif tier == "free-cloud":
                r = FREE(prompt, family=family, system=SYSTEM, max_tokens=max_tokens)
            else:
                r = PAID(prompt, family=family, system=SYSTEM, max_tokens=max_tokens)
        except Exception as e:  # a tier being down/off just means: try the next one
            trail.append({"tier": tier, "ok": False, "why": f"{type(e).__name__}: {str(e)[:120]}"})
            continue
        weak = _weak(r.get("text", ""), level)
        trail.append({"tier": tier, "model": r.get("model"), "ok": not weak,
                      "why": "escalated" if weak else "answered", "seconds": r.get("seconds")})
        if not weak:
            return _result(r, tier, level, private, trail, t0)
        if (r.get("text") or "").strip() and not r["text"].strip().upper().startswith(ESCALATE):
            best = best or {**r, "_tier": tier}  # keep a real-but-short answer as a fallback
    if best:
        return _result(best, best.pop("_tier"), level, private, trail, t0, note="best available; higher tiers unavailable")
    out = {"text": "I couldn't get an answer from any tier right now: "
           + "; ".join(f"{t['tier']}: {t['why']}" for t in trail),
           "route": "none", "model": None, "tier": None, "difficulty": level, "private": private,
           "usd": 0.0, "trail": trail, "seconds": round(time.time() - t0, 2)}
    _log(out)
    return out


def _result(r: dict, tier: str, level: int, private: bool, trail: list, t0: float, note: str = "") -> dict:
    out = {"text": r.get("text", "").strip(), "route": tier, "model": r.get("model"),
           "tier": TIERS.index(tier), "difficulty": level, "private": private,
           "usd": float(r.get("usd") or 0.0), "trail": trail, "note": note,
           "seconds": round(time.time() - t0, 2)}
    _log(out)
    return out


def _log(out: dict) -> None:
    """Outcome only (never the question or answer text) for the scoreboard's live stats."""
    row = {"at": round(time.time()), "route": out["route"], "model": out["model"], "difficulty": out["difficulty"],
           "private": out["private"], "usd": out["usd"], "seconds": out["seconds"],
           "trail": [{k: s.get(k) for k in ("tier", "model", "ok", "why")} for s in out["trail"]]}
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
    except OSError:
        pass


def for_text(question: str, history: list[dict] | None = None) -> dict:
    """iMessage entry (user, 2026-11-24, "Texts use the ladder"). Jarvis already answers texts locally
    with qwen3.5:9b plus the user's tools; general questions go up this ladder instead, so weak local
    answers move to free cloud. Personal or private texts come back handled=False and Jarvis keeps them."""
    q = (question or "").strip()
    if not q:
        return {"handled": False, "reason": "empty"}
    if is_private(q):
        return {"handled": False, "reason": "private"}
    rest = ADDRESS.sub("", q).strip()  # "Rudy, what's 2+2" -> "what's 2+2"
    if not rest or SMALL_TALK.match(rest) or SMALL_TALK.match(q):
        r = ask(q, history, max_tokens=120, style=PHONE + "(This is small talk: reply in one friendly line. Don't search.)\n")
        if r["route"] == "none" or not r["text"]:
            return {"handled": True, "text": "Hey! I'm here. What do you need?", "route": "canned", "model": None,
                    "usd": 0.0, "seconds": 0.0, "private": False}
        return {"handled": True, **r}
    if PERSONAL.search(rest):
        return {"handled": False, "reason": "personal"}
    r = ask(q, history, max_tokens=500, style=PHONE)
    if r["route"] == "none" or not r["text"]:
        return {"handled": False, "reason": "no tier answered"}
    return {"handled": True, **r}
