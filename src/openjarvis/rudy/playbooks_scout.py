"""Scouts: niche + inspiration research from Reddit, Pinterest (and future platforms).

Each found item is graded by a local model against the user's interests AND the missions
of the departments it could help, then routed: an Obsidian card plus a line in each
receiving department's inbox (~/.openjarvis/rudy/inbox/<dept>.jsonl).
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path

from .playbooks_intel import _profile

VAULT = Path.home() / "Documents" / "Jarvis Notes"
FEED = VAULT / "Research" / "Scout Feed"
INBOX = Path.home() / ".openjarvis" / "rudy" / "inbox"
MISSIONS = {
    "appdev": "App Dev & UI: RUDY command center, Digital Closet iPhone app UI/UX, widgets",
    "creative": "Creative: content, video, 3D (Blender), visual style, gaming/anime content",
    "media": "Media & Org: photo/file organizing, Obsidian boards, curation",
    "intelligence": "Intelligence: AI tools, repos, agents, local models",
    "school": "School & Ops: KSU cybersecurity coursework, study methods, planning",
    "finance": "Finance: budgeting, home buying (VA loan, Augusta), side income (read-only research)",
    "redteam": "Red Team: offensive security techniques for testing own systems",
    "blueteam": "Blue Team: detection, hardening, malware defense",
    "agentops": "Agent Ops: making AI agents cheaper, faster, better organized",
    "study": "Product Study: interaction patterns from great apps and sites",
}


def _prompt(ctx: dict) -> str:
    it = ctx["input"]
    depts = "\n".join(f"- {k}: {v}" for k, v in MISSIONS.items())
    return (
        "You are a scout. Grade one item found on "
        + it.get("platform", "?")
        + " for a person and their AI teams.\n"
        "PERSON:\n"
        + _profile()[:1500]
        + "\n\nTEAMS (route to those it helps):\n"
        + depts
        + "\n\n"
        f"ITEM: {it.get('title', '')}\n{it.get('text', '')[:900]}\nSIGNAL: {it.get('signal', '')}\n\n"
        "Return JSON: {score: 0-10 (strict: most items 3-6; 9+ only if concrete and directly useful), "
        "routes: list of team keys it would help (0-3), concept: <=25 words - the idea/pattern worth taking, "
        "why_you: <=18 words, apply: <=15 words - how a team could use it}."
    )


def _verify(ctx: dict) -> tuple[bool, str]:
    try:
        d = json.loads(ctx.get("grade", ""))
        d["score"] = int(d.get("score"))
    except (ValueError, TypeError):
        return False, "not JSON with integer score"
    d["routes"] = [r for r in (d.get("routes") or []) if r in MISSIONS][:3]
    hint = ctx["input"].get("hint") or []
    if hint:  # the source declares which teams it serves; the model may only choose among them
        d["routes"] = [r for r in d["routes"] if r in hint] or hint[:2]
    if not 0 <= d["score"] <= 10:
        return False, "score out of range"
    ctx["scout"] = d
    return True, f"{d['score']} -> {d['routes']}"


def _route(ctx: dict) -> dict:
    it, d = ctx["input"], ctx["scout"]
    FEED.mkdir(parents=True, exist_ok=True)
    INBOX.mkdir(parents=True, exist_ok=True)
    title = (
        re.sub(r'[\\/:*?"<>|#^\[\]]', "", it.get("title", "item"))[:70].strip()
        or "item"
    )
    path = FEED / f"{it.get('platform', 'web')} - {title} - {it['id'][-6:]}.md"
    q = lambda s: str(s).replace('"', "'")  # noqa: E731
    path.write_text(
        f'---\nscore: {d["score"]}\nplatform: "{it.get("platform", "")}"\nroutes: {json.dumps(d["routes"])}\n'
        f'link: "{it.get("url", "")}"\nstatus: "new"\ntags: [scout-feed]\n---\n'
        f"> [!idea] {d['score']}/10 · {', '.join(d['routes']) or 'no team'}\n> **Concept:** {q(d.get('concept', ''))}\n"
        f"> **Why you:** {q(d.get('why_you', ''))}\n> **Apply:** {q(d.get('apply', ''))}\n\n"
        f"[{q(it.get('title', ''))}]({it.get('url', '')}) · {it.get('signal', '')}\n\nBack to [[Scout Feed Board]]\n",
        encoding="utf-8",
    )
    if d["score"] >= 6:  # only useful info reaches team inboxes
        for team in d["routes"]:
            with (INBOX / f"{team}.jsonl").open("a", encoding="utf-8") as f:
                f.write(
                    json.dumps(
                        {
                            "ts": int(time.time()),
                            "score": d["score"],
                            "concept": d.get("concept"),
                            "apply": d.get("apply"),
                            "url": it.get("url"),
                            "platform": it.get("platform"),
                        }
                    )
                    + "\n"
                )
    return {"card": path.name}


SCOUT = {
    "scout.grade": {
        "department": "scouts",
        "worker": "scout-1 (grader)",
        "output": "scout",
        "steps": [
            {
                "name": "grade vs interests + team missions (local llm)",
                "kind": "llm",
                "tier": 1,
                "key": "grade",
                "prompt": _prompt,
                "json": True,
                "max_tokens": 220,
            },
            {"name": "verify + clean routes", "kind": "verify", "fn": _verify},
            {
                "name": "card + route to team inboxes",
                "kind": "tool",
                "fn": _route,
                "idempotent": True,
            },
        ],
    },
}
