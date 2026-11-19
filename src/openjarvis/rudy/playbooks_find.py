"""Pathfinders: a shared support team that identifies tools/repos nobody could pin down.

Any worker (any department) creates a ``find.resolve`` mission with a clue
({"clue": text, "context": text, "requester": worker}). Pathfinders extract name
candidates (incl. OCR misreads), search GitHub read-only via the gh CLI, have the local
model pick the best match with a confidence, verify the repo exists, and record the
answer in a shared registry everyone reuses.
"""

from __future__ import annotations

import difflib
import json
import re
import subprocess
import time
from pathlib import Path

REGISTRY = Path.home() / ".openjarvis" / "rudy" / "resolved.json"
NOTE = Path.home() / "Documents" / "Jarvis Notes" / "Research" / "Pathfinders.md"
STOP = {
    "claude",
    "code",
    "github",
    "the",
    "this",
    "free",
    "open",
    "source",
    "ai",
    "agent",
    "agents",
    "comment",
    "link",
    "bio",
    "follow",
    "save",
    "skill",
    "skills",
    "mcp",
    "mcps",
    "plugin",
    "plugins",
    "opus",
    "gpt",
}


def _gh(args: list[str]) -> list[dict]:
    try:
        r = subprocess.run(
            ["gh", *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=40,
        )
        return json.loads(r.stdout or "[]")
    except Exception:
        return []


def _candidates(ctx: dict) -> dict:
    text = f"{ctx['input'].get('clue', '')}\n{ctx['input'].get('context', '')}"
    direct = sorted(set(re.findall(r"github\.com/([\w.-]+/[\w.-]+)", text, re.I)))
    words = re.findall(r"\b([A-Z][\w-]{2,}(?:\s[A-Z][\w-]{2,})?)\b", text)
    named = []
    for w in words:
        if w.lower() not in STOP and w not in named:
            named.append(w)
    queries = direct + named[:6]
    hits: dict[str, dict] = {}
    for q in queries[:8]:
        for h in _gh(
            [
                "search",
                "repos",
                q,
                "--sort",
                "stars",
                "--limit",
                "4",
                "--json",
                "fullName,description,stargazersCount,pushedAt",
            ]
        ):
            hits.setdefault(h["fullName"], h | {"query": q})
        time.sleep(0.5)  # be polite to the API
    return {"queries": queries, "hits": list(hits.values())[:20]}


def _brainstorm_prompt(ctx: dict) -> str:
    return (
        "A video mentions a software tool/repo but the name may be hidden, misspelled or only described. "
        f"CLUE: {ctx['input'].get('clue', '')[:800]}\nCONTEXT: {ctx['input'].get('context', '')[:1500]}\n"
        "Propose up to 4 short GitHub search queries (2-4 words each) most likely to find it: the real product "
        "name if you recognize the description, corrected spellings, and distinctive feature words. "
        'Return JSON: {"queries": [..]}.'
    )


def _search_more(ctx: dict) -> dict:
    try:
        qs = json.loads(ctx.get("brainstorm", "{}")).get("queries", [])[:4]
    except ValueError:
        qs = []
    known = {h["fullName"] for h in ctx.get("hits", [])}
    hits = list(ctx.get("hits", []))
    for q in qs:
        for h in _gh(
            [
                "search",
                "repos",
                str(q),
                "--sort",
                "stars",
                "--limit",
                "4",
                "--json",
                "fullName,description,stargazersCount,pushedAt",
            ]
        ):
            if h["fullName"] not in known:
                known.add(h["fullName"])
                hits.append(h | {"query": q})
        time.sleep(0.5)
    return {"hits": hits[:28], "queries": ctx.get("queries", []) + qs}


def _pick_prompt(ctx: dict) -> str:
    rows = "\n".join(
        f"- {h['fullName']} (★{h.get('stargazersCount', 0)}, pushed {str(h.get('pushedAt', ''))[:10]}): "
        f"{(h.get('description') or '')[:140]} [found via '{h['query']}']"
        for h in ctx["hits"]
    )
    return (
        "Identify which GitHub repository the clue below refers to. Text may contain OCR or speech-to-text "
        "misspellings (e.g. 'rufio' for 'ruflo', 'Cloud Code' for 'Claude Code').\n\n"
        f"CLUE: {ctx['input'].get('clue', '')[:800]}\nCONTEXT: {ctx['input'].get('context', '')[:1500]}\n\n"
        f"CANDIDATES:\n{rows or '(none found)'}\n\n"
        "Return JSON: {repo: 'owner/name' or '' if none fits, confidence: 0-100, evidence: <=25 words citing which "
        "clue words match, alternatives: list of up to 2 owner/name, next_search: <=8 words to try if not found}."
    )


def _verify(ctx: dict) -> tuple[bool, str]:
    try:
        d = json.loads(ctx.get("pick", ""))
    except ValueError:
        return False, "model did not return JSON"
    repo = (d.get("repo") or "").strip()
    known = {h["fullName"].lower(): h for h in ctx["hits"]}
    if repo and repo.lower() not in known:
        close = difflib.get_close_matches(repo.lower(), list(known), n=1, cutoff=0.8)
        if not close:
            return False, f"picked {repo!r}, which is not among the searched candidates"
        repo = known[close[0]]["fullName"]
    d["repo"] = repo
    d["confidence"] = int(d.get("confidence") or 0) if repo else 0
    ctx["resolution"] = d
    return True, f"{repo or 'not found'} ({d['confidence']}%)"


def _record(ctx: dict) -> dict:
    d = ctx["resolution"]
    reg = json.loads(REGISTRY.read_text(encoding="utf-8")) if REGISTRY.exists() else {}
    key = ctx["input"].get("key") or ctx["input"].get("clue", "")[:80]
    reg[key] = {
        "repo": d.get("repo"),
        "confidence": d.get("confidence"),
        "evidence": d.get("evidence"),
        "alternatives": d.get("alternatives", []),
        "requester": ctx["input"].get("requester", ""),
        "next_search": d.get("next_search", ""),
        "ts": int(time.time()),
    }
    REGISTRY.write_text(json.dumps(reg, indent=1), encoding="utf-8")
    rows = sorted(reg.items(), key=lambda kv: -kv[1]["ts"])
    lines = [
        "---",
        "tags: [rudy, pathfinders]",
        "---",
        "# 🧭 Pathfinders: resolved and unresolved",
        "",
        "Shared registry: when any RUDY worker can't pin down a tool or repo, Pathfinders search GitHub and record the answer here for everyone.",
        "",
        "| Clue | Resolved to | Confidence | Evidence | Asked by |",
        "|---|---|---|---|---|",
    ]
    for k, v in rows[:200]:
        repo = (
            f"[{v['repo']}](https://github.com/{v['repo']})"
            if v.get("repo")
            else f"❓ not found (try: {v.get('next_search', '')})"
        )
        lines.append(
            f"| {k[:70].replace('|', '/')} | {repo} | {v.get('confidence', 0)}% | {(v.get('evidence') or '')[:90].replace('|', '/')} | {v.get('requester', '')} |"
        )
    NOTE.write_text("\n".join(lines), encoding="utf-8")
    return {"registry_key": key}


FIND = {
    "find.resolve": {
        "department": "pathfinders",
        "worker": "pf-1 (resolver)",
        "output": "resolution",
        "steps": [
            {
                "name": "extract clues + search GitHub (script, read-only)",
                "kind": "tool",
                "fn": _candidates,
                "idempotent": True,
            },
            {
                "name": "brainstorm search terms (local llm)",
                "kind": "llm",
                "tier": 1,
                "key": "brainstorm",
                "prompt": _brainstorm_prompt,
                "json": True,
                "max_tokens": 150,
            },
            {
                "name": "search GitHub for brainstormed terms (script)",
                "kind": "tool",
                "fn": _search_more,
                "idempotent": True,
            },
            {
                "name": "pick best match (local llm, json)",
                "kind": "llm",
                "tier": 2,
                "key": "pick",
                "prompt": _pick_prompt,
                "json": True,
                "max_tokens": 250,
            },
            {
                "name": "cross-check pick against candidates",
                "kind": "verify",
                "fn": _verify,
            },
            {
                "name": "record in shared registry",
                "kind": "tool",
                "fn": _record,
                "idempotent": True,
            },
        ],
    },
}
