"""Intelligence: score TikTok favorites against the user's interests and file them in Obsidian.

Intake: ~/.openjarvis/rudy/intake/tiktok/*.json, each a list of
{"id", "url", "author", "caption"} collected read-only from the user's Favorites page.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

VAULT = Path.home() / "Documents" / "Jarvis Notes"
OUT = VAULT / "Research" / "TikTok Intel"
PROFILE = Path.home() / ".openjarvis" / "USER.md"
KINDS = ["skill", "tool", "inspiration", "info", "opportunity", "entertainment"]
AREAS = [
    "cyber-career",
    "school",
    "digital-closet",
    "money-home",
    "ai-setup",
    "content-gaming",
    "fitness",
    "social-events",
    "other",
]


def _profile() -> str:
    try:
        return PROFILE.read_text(encoding="utf-8")[:2500]
    except OSError:
        return "Army 17C cyber operator, online KSU cybersecurity student, building Digital Closet app, AI setup (Jarvis), gaming/anime content, fitness, Atlanta events."


def _prompt(ctx: dict) -> str:
    it = ctx["input"]
    return (
        "You curate a person's saved TikTok videos. Their profile:\n"
        + _profile()
        + "\n\n"
        f"VIDEO by @{it.get('author', '')}: {it.get('caption', '')[:600]}\n"
        + (
            f"WHAT THE VIDEO SAYS (audio transcript): {it['deep'].get('transcript', '')[:1800]}\n"
            f"ON SCREEN: {it['deep'].get('on_screen', '')[:600]}\n"
            if it.get("deep")
            else ""
        )
        + "\nJudge from the transcript and on-screen text, not just the caption. "
        "Return JSON: score (0-10: how much THIS person would value it given their goals and past interests; "
        "10 = directly advances a top goal), kind (one of "
        + ", ".join(KINDS)
        + "), area (one of "
        + ", ".join(AREAS)
        + "), takeaway (<=20 words, the useful idea itself), why_you (<=20 words, why it "
        "matters to them specifically), action (<=12 words, a concrete next step, or 'none'). "
        "SCORING RUBRIC (be strict; most videos are 3-6): 9-10 = names a specific tool/repo/technique "
        "the person can use this week for a TOP goal (cyber career, Digital Closet, KSU, their AI setup); "
        "7-8 = specific and relevant but not urgent; 5-6 = relevant topic, little concrete info; "
        "3-4 = vague, hype, teaser, 'comment X/DM me/link in bio' with no substance; 0-2 = irrelevant. "
        "At most 1 in 5 videos deserves 9+."
    )


BAIT = re.compile(
    r"\b(dm me|link in (my )?bio|comment [A-Z\"']|wait until the end)\b", re.I
)


def _verify(ctx: dict) -> tuple[bool, str]:
    try:
        d = json.loads(ctx.get("verdict", ""))
        d["score"] = int(d.get("score"))
    except (ValueError, TypeError):
        return False, "not valid JSON with an integer score"
    if (
        not 0 <= d["score"] <= 10
        or d.get("kind") not in KINDS
        or d.get("area") not in AREAS
    ):
        return (
            False,
            f"out-of-range fields: score={d.get('score')} kind={d.get('kind')} area={d.get('area')}",
        )
    cap = ctx["input"].get("caption", "")
    if (
        BAIT.search(cap)
        and d["score"] > 4
        and "github" not in cap.lower()
        and "http" not in cap.lower()
    ):
        d["score"], d["capped"] = 4, "engagement bait without a named tool or link"
    ctx["intel"] = d
    return True, f"score {d['score']} {d['kind']}/{d['area']}"


def _write(ctx: dict) -> dict:
    it, d = ctx["input"], ctx["intel"]
    OUT.mkdir(parents=True, exist_ok=True)
    title = (
        re.sub(
            r'[\\/:*?"<>|#^\[\]]', "", " ".join(it.get("caption", "").split()[:7])
        ).strip(" .,")
        or it["id"]
    )
    path = OUT / f"{title[:60]} - {it['id'][-6:]}.md"
    esc = lambda s: str(s).replace('"', "'")  # noqa: E731
    path.write_text(
        f"""---
score: {d["score"]}
kind: "{d["kind"]}"
area: "{d["area"]}"
creator: "@{esc(it.get("author", ""))}"
link: "{it["url"]}"
status: "new"
tags: [tiktok-intel]
---
> [!tip] {d["score"]}/10 · {d["kind"]} · {d["area"]}
> **Takeaway:** {esc(d.get("takeaway", ""))}
> **Why it matters to you:** {esc(d.get("why_you", ""))}
> **Next step:** {esc(d.get("action", "none"))}

{it.get("caption", "")}
{("## What the video says" + chr(10) + it["deep"]["transcript"][:900] + ("…" if len(it["deep"]["transcript"]) > 900 else "") + chr(10) + chr(10) + "**On screen:** " + it["deep"].get("on_screen", "")[:400]) if it.get("deep") and it["deep"].get("transcript") else ""}

[Watch on TikTok]({it["url"]}) · Back to [[TikTok Intel Board]]
""",
        encoding="utf-8",
    )
    return {"note": path.name}


OPS = {
    "intel.tiktok_score": {
        "department": "intelligence",
        "worker": "intel-1 (tiktok scout)",
        "output": "intel",
        "steps": [
            {
                "name": "score vs interests (local llm, json)",
                "kind": "llm",
                "tier": 2,
                "key": "verdict",
                "prompt": _prompt,
                "json": True,
                "max_tokens": 220,
            },
            {"name": "verify fields", "kind": "verify", "fn": _verify},
            {
                "name": "file card in Obsidian (overwrite-safe)",
                "kind": "tool",
                "fn": _write,
                "idempotent": True,
            },
        ],
    },
}
