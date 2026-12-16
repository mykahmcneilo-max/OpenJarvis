"""Worker playbooks. Written so a small local model can follow them: numbered steps,
exact inputs, a definition of done (verify), and escalation by retry/tier.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

from .playbooks_blue import BLUE_PLAYBOOKS
from .playbooks_issue import ISSUE_PLAYBOOKS
from .playbooks_local import LOCAL_PLAYBOOKS
from .playbooks_ops import OPS_PLAYBOOKS
from .store import BLOCKED_DEMO

REPO = Path(__file__).resolve().parents[3]
VAULT = Path.home() / "Documents" / "Jarvis Notes"


# ---------- cartographer: map one code area (Intelligence/App-dev support) ----------
def _gather(ctx: dict) -> dict:
    base = (REPO / "src").resolve()
    root = (REPO / ctx["input"]["target"]).resolve()
    if root != base and base not in root.parents:
        raise KeyError(
            f"target outside repo src/: {ctx['input']['target']}"
        )  # non-retryable
    files = []
    for p in root.rglob("*.py"):  # bounded walk: stop at 60 files, skip big/out-of-tree
        if "__pycache__" in p.parts or not p.resolve().is_relative_to(base):
            continue
        if p.stat().st_size > 400_000:
            continue
        files.append(p)
        if len(files) >= 60:
            break
    files.sort()
    lines = []
    for p in files:
        rel = p.relative_to(REPO).as_posix()
        try:
            tree = ast.parse(p.read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue
        doc = (ast.get_docstring(tree) or "").split("\n")[0][:140]
        names = [
            n.name
            for n in tree.body
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
            and not n.name.startswith("_")
        ][:12]
        routes = re.findall(
            r'@\w+\.(get|post|put|delete)\(\s*"([^"]+)"',
            p.read_text(encoding="utf-8", errors="replace"),
        )[:10]
        lines.append(
            f"- {rel}: {doc} | defs: {', '.join(names)}"
            + (
                f" | routes: {', '.join(m + ' ' + r for m, r in routes)}"
                if routes
                else ""
            )
        )
    return {"facts": "\n".join(lines), "file_count": len(files)}


def _carto_prompt(ctx: dict) -> str:
    return (
        f"You are mapping the code area `{ctx['input']['target']}` of a personal AI assistant (Jarvis) "
        "that will be rebuilt with a new UI. Using ONLY the facts below, write markdown with exactly these sections:\n"
        "## Purpose (2 sentences)\n## User-facing capabilities (bullets; name the file for each)\n"
        "## HTTP endpoints (bullets, or 'none')\n## Reuse in rebuild (3 bullets)\n## Risks (2 bullets)\n"
        "Do not invent files or endpoints that are not in the facts.\n\nFACTS:\n"
        + ctx["facts"]
    )


def _carto_verify(ctx: dict) -> tuple[bool, str]:
    s = ctx.get("summary", "")
    need = ["## Purpose", "## User-facing capabilities", "## Reuse in rebuild"]
    missing = [n for n in need if n not in s]
    cited = re.findall(r"[\w/]+\.py", s)
    real = {ln.split(":")[0][2:] for ln in ctx["facts"].splitlines()}
    fake = [
        c
        for c in cited
        if not any(r.endswith(c) or c.endswith(r.split("/")[-1]) for r in real)
    ]
    if missing:
        return False, f"missing sections {missing}"
    if len(fake) > 2:
        return False, f"cites files not in facts: {fake[:4]}"
    return True, f"ok, {len(cited)} files cited"


# ---------- school.assignments_due (M2 slice) ----------
def _due_rows(tracker: Path, days: int) -> list[dict]:
    import datetime as dt

    today = dt.date.today()
    rows = []
    for ln in tracker.read_text(encoding="utf-8", errors="replace").splitlines():
        c = [x.strip() for x in ln.strip().strip("|").split("|")]
        if (
            len(c) == 4
            and re.match(r"\d{4}-\d{2}-\d{2}$", c[2])
            and c[3].lower() != "done"
        ):
            d = dt.date.fromisoformat(c[2])
            if (d - today).days <= days:
                rows.append(
                    {
                        "due": c[2],
                        "item": c[0],
                        "class": c[1],
                        "status": c[3],
                        "overdue": d < today,
                    }
                )
    return sorted(rows, key=lambda r: r["due"])


def _due_gather(ctx: dict) -> dict:
    tracker = VAULT / "Study" / "Assignments.md"
    rows = _due_rows(tracker, int(ctx["input"].get("days", 7)))
    rep = VAULT / "Study" / "KSU" / "Daily Deadline Report.md"
    checked = (
        re.search(
            r"Checked\s+([0-9T:+-]+)", rep.read_text(encoding="utf-8", errors="replace")
        )
        if rep.exists()
        else None
    )
    return {
        "due": rows,
        "source": tracker.relative_to(VAULT).as_posix(),
        "report_checked": checked.group(1) if checked else None,
    }


def _due_verify(ctx: dict) -> tuple[bool, str]:
    if ctx.get("report_checked") is None:
        return (
            False,
            "school report has no Checked timestamp (report missing or format changed)",
        )
    return (
        True,
        f"{len(ctx['due'])} items from {ctx['source']}, report checked {ctx['report_checked']}",
    )


def _due_answer(ctx: dict) -> dict:
    lines = [
        f"{r['due']} {r['item']} ({r['class']})" + (" OVERDUE" if r["overdue"] else "")
        for r in ctx["due"]
    ]
    return {
        "school_result": {
            "answer": "\n".join(lines) or "Nothing due in the window.",
            "source": ctx["source"],
            "report_checked": ctx["report_checked"],
            "item_count": len(lines),
        },
    }


# ---------- test fixtures (Reliability: prove retry/escalate/block/resume) ----------
FIX_FILE = Path.home() / ".openjarvis-rudy" / "fixture-fixed.txt"
BLOCKED_DEMO_REASON = "Simulated connector dependency deliberately unavailable."


def _count_runs(ctx: dict) -> dict:
    return {"side_effect_runs": ctx.get("side_effect_runs", 0) + 1}


def _needs_fix(ctx: dict) -> tuple[bool, str]:
    if FIX_FILE.exists():
        return True, "operator fix present"
    return False, f"dependency missing: {FIX_FILE} (simulated broken connector)"


def _broken_tier1_prompt(ctx: dict) -> str:
    if ctx.get("_tier1_failed") is None:
        ctx["_tier1_failed"] = True
        raise ConnectionError(
            "simulated route failure on tier 1 (qwen2.5:7b unreachable)"
        )
    return "Reply with exactly: ROUTE OK"


# ---------- repo.triage (Intelligence: draft disposition for one GitHub repo) ----------
REJECTED = [
    "understand-anything",
    "claude-obsidian",
    "obsidian-second-brain",
    "llm_wiki_secondbrain",
    "ccusage",
    "deep-implement",
]
INSTALLED = [
    "rtk-ai/rtk",
    "graphify",
    "skillspector",
    "scrapling",
    "hyperframes",
    "claude-video",
    "agent-reach",
    "ponytail",
    "obsidian-skills",
    "superpowers",
    "emilkowalski/skills",
    "lemo-opuscar",
    "motionsites",
    "taste-skill",
    "karpathy-skills",
    "stop-slop",
    "deep-plan",
    "deep-project",
    "whisper.cpp",
    "ollama",
]
DISPOSITIONS = ["active", "optional", "reference", "overlap", "blocked", "rejected"]
DEPARTMENTS = [
    "intelligence",
    "school",
    "finance",
    "creative",
    "appdev",
    "media",
    "reliability",
    "redteam",
    "blueteam",
    "agentops",
    "study",
    "none",
]
KNOWN = (
    "Installed and verified on this PC: RTK (rtk-ai/rtk), Graphify, SkillSpector (NVIDIA), Scrapling, "
    "HyperFrames, Watch (bradautomates/claude-video) with local WhisperX, Agent Reach, Ponytail, "
    "obsidian-skills, superpowers, emilkowalski/skills, lemo-opuscar, MotionSites, taste-skill, "
    "karpathy-guidelines, stop-slop, deep-plan, deep-project, whisper.cpp, Ollama (local models).\n"
    "Rejected after SkillSpector CRITICAL: Understand-Anything, claude-obsidian, obsidian-second-brain, "
    "LLM_Wiki_SecondBrain, ccusage. deep-implement MEDIUM (not active).\n"
    "RUDY needs: mission orchestration, local LLM routing, research/scraping, school tracking, finance "
    "(read-only), content/video creation, app/UI dev + browser testing, media/photo organizing, "
    "reliability tests, security (red/blue team), agent ops/token savings, product study."
)


def _triage_prompt(ctx: dict) -> str:
    r = ctx["input"]
    return (
        "You triage GitHub tools for RUDY, a local-first AI command center on one Windows PC.\n"
        f"{KNOWN}\n\nREPO: {r['repo']}\nPURPOSE: {r['desc']}\n\n"
        "Return JSON with keys: disposition (one of active, optional, reference, overlap, blocked, "
        "rejected; DEFAULT to optional when unsure), department (one of "
        + ", ".join(DEPARTMENTS)
        + "), job (<=12 words: the distinct "
        "job it would do in RUDY), overlaps_with (installed tool name or empty), reason (<=20 words). "
        "Rules: 'active' only if it fills a distinct RUDY need not covered by installed tools; "
        "'overlap' if an installed tool already does it; 'rejected' only if it was rejected above; "
        "'blocked' if it needs a paid service, account or non-Windows platform; 'reference' for docs, "
        "catalogs or inspiration; otherwise 'optional'."
    )


def _triage_verify(ctx: dict) -> tuple[bool, str]:
    import json

    try:
        d = json.loads(ctx.get("verdict", ""))
    except ValueError:
        return False, "model did not return valid JSON"
    if d.get("disposition") not in DISPOSITIONS:
        return False, f"bad disposition {d.get('disposition')!r}"
    if d.get("department") not in DEPARTMENTS:
        return False, f"bad department {d.get('department')!r}"
    name = ctx["input"]["repo"].lower()
    if any(r in name for r in REJECTED):
        d["disposition"], d["reason"] = (
            "rejected",
            "SkillSpector CRITICAL/MEDIUM in our review (fact, not model call)",
        )
    elif any(t in name for t in INSTALLED):
        d["disposition"], d["reason"] = (
            "active",
            "installed and verified on this PC (fact)",
        )
    ctx["triage"] = d
    return True, f"{d['disposition']} / {d['department']}"


PLAYBOOKS = {
    **BLUE_PLAYBOOKS,
    **LOCAL_PLAYBOOKS,
    **ISSUE_PLAYBOOKS,
    **OPS_PLAYBOOKS,
    "repo.triage": {
        "department": "intelligence",
        "worker": "intel-3 (tool evaluator)",
        "output": "triage",
        "steps": [
            {
                "name": "draft disposition (local llm, json)",
                "kind": "llm",
                "tier": 2,
                "key": "verdict",
                "prompt": _triage_prompt,
                "json": True,
                "max_tokens": 200,
            },
            {"name": "verify enums + json", "kind": "verify", "fn": _triage_verify},
        ],
    },
    "fixture.broken_route": {
        "department": "reliability",
        "worker": "rel-2 (regression)",
        "output": "reply",
        "steps": [
            {
                "name": "local llm call (tier 1 route broken)",
                "kind": "llm",
                "tier": 1,
                "fallbacks": {"tier-2": {"tier": 2}},
                "key": "reply",
                "prompt": _broken_tier1_prompt,
                "max_tokens": 10,
            },
            {
                "name": "verify reply",
                "kind": "verify",
                "fn": lambda c: (
                    "ROUTE OK" in c.get("reply", ""),
                    f"reply={c.get('reply', '')[:40]!r}",
                ),
            },
        ],
    },
    "fixture.blocked": {
        "department": "reliability",
        "worker": "rel-2 (regression)",
        "output": "side_effect_runs",
        "steps": [
            {"name": "do side effect once (script)", "kind": "tool", "fn": _count_runs},
            {"name": "check connector dependency", "kind": "verify", "fn": _needs_fix},
            {
                "name": "finish (script)",
                "kind": "tool",
                "idempotent": True,
                "fn": lambda c: {"finished": True},
            },
        ],
    },
    BLOCKED_DEMO: {
        "department": "reliability",
        "worker": "rel-2 (regression)",
        "steps": [
            {
                "name": "check simulated connector dependency",
                "kind": "verify",
                "fn": lambda _: (False, BLOCKED_DEMO_REASON),
            },
        ],
    },
    "cartographer": {
        "department": "intelligence",
        "worker": "intel-2 (cartographer)",
        "output": "summary",
        "steps": [
            {
                "name": "gather facts (script)",
                "kind": "tool",
                "fn": _gather,
                "idempotent": True,
            },
            {
                "name": "summarize (local llm)",
                "kind": "llm",
                "tier": 1,
                "key": "summary",
                "prompt": _carto_prompt,
                "max_tokens": 700,
            },
            {
                "name": "verify sections + citations",
                "kind": "verify",
                "fn": _carto_verify,
            },
        ],
    },
    "school.assignments_due": {
        "department": "school",
        "worker": "school-1 (assignments)",
        "output": "school_result",
        "steps": [
            {
                "name": "read tracker + report (script)",
                "kind": "tool",
                "idempotent": True,
                "fn": _due_gather,
            },
            {"name": "verify freshness + source", "kind": "verify", "fn": _due_verify},
            {
                "name": "compose answer (script)",
                "kind": "tool",
                "fn": _due_answer,
                "idempotent": True,
            },
        ],
    },
}

from .playbooks_intel import OPS as _INTEL  # noqa: E402

PLAYBOOKS.update(_INTEL)

from .playbooks_find import FIND as _FIND  # noqa: E402

PLAYBOOKS.update(_FIND)

from .playbooks_scout import SCOUT as _SCOUT  # noqa: E402

PLAYBOOKS.update(_SCOUT)

from .playbooks_recruit import RECRUIT as _RECRUIT  # noqa: E402

PLAYBOOKS.update(_RECRUIT)

from .playbooks_jarvis import JARVIS as _JARVIS  # noqa: E402

PLAYBOOKS.update(_JARVIS)

from .playbooks_tiktok import TIKTOK as _TIKTOK  # noqa: E402

PLAYBOOKS.update(_TIKTOK)
