"""Worker playbooks. Written so a small local model can follow them: numbered steps,
exact inputs, a definition of done (verify), and escalation by retry/tier.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
VAULT = Path.home() / "Documents" / "Jarvis Notes"


# ---------- cartographer: map one code area (Intelligence/App-dev support) ----------
def _gather(ctx: dict) -> dict:
    root = REPO / ctx["input"]["target"]
    files = sorted(p for p in root.rglob("*.py") if "__pycache__" not in p.parts)[:60]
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
def _due_gather(ctx: dict) -> dict:
    import datetime as dt

    days = int(ctx["input"].get("days", 7))
    today = dt.date.today()
    rows = []
    tracker = VAULT / "Study" / "Assignments.md"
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
    rep = VAULT / "Study" / "KSU" / "Daily Deadline Report.md"
    checked = (
        re.search(
            r"Checked\s+([0-9T:\-]+)", rep.read_text(encoding="utf-8", errors="replace")
        )
        if rep.exists()
        else None
    )
    return {
        "due": sorted(rows, key=lambda r: r["due"]),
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
        for r in ctx["due"][:8]
    ]
    return {
        "answer": "\n".join(lines) or "Nothing due in the window.",
        "evidence": f"source {ctx['source']}; school report checked {ctx['report_checked']}",
    }


# ---------- test fixtures (Reliability: prove retry/escalate/block/resume) ----------
FIX_FILE = Path.home() / ".openjarvis-rudy" / "fixture-fixed.txt"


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


PLAYBOOKS = {
    "fixture.broken_route": {
        "department": "reliability",
        "worker": "rel-2 (regression)",
        "output": "reply",
        "steps": [
            {
                "name": "local llm call (tier 1 route broken)",
                "kind": "llm",
                "tier": 1,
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
                "fn": lambda c: {"finished": True},
            },
        ],
    },
    "cartographer": {
        "department": "intelligence",
        "worker": "intel-2 (cartographer)",
        "output": "summary",
        "steps": [
            {"name": "gather facts (script)", "kind": "tool", "fn": _gather},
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
        "output": "answer",
        "steps": [
            {
                "name": "read tracker + report (script)",
                "kind": "tool",
                "fn": _due_gather,
            },
            {"name": "verify freshness + source", "kind": "verify", "fn": _due_verify},
            {"name": "compose answer (script)", "kind": "tool", "fn": _due_answer},
        ],
    },
}
