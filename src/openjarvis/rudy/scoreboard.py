"""Model scoreboard: decide which model works best, with no votes (user, 2026-11-24).

Nightly, every local Ollama model and the free-cloud gateway's best models answer the same
20 questions that each have one checkable answer (facts, math, logic, reading code,
following instructions). Grading is exact (regex / JSON checks): no judge model, no thumbs.
Live stats from talk_log.jsonl (how often each model had to hand a question up) are added.

Results: ~/.openjarvis/rudy/scoreboard.json (read by freecloud.models_for to put the
best-scoring free models first) and Agents/RUDY Model Scoreboard.md in Obsidian.
Run: python -m openjarvis.rudy.scoreboard [--local-only|--cloud-only] [--limit N]
"""

from __future__ import annotations

import json
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

OPS = Path(os.environ.get("RUDY_OPS", Path.home() / ".openjarvis" / "rudy"))
BOARD = OPS / "scoreboard.json"
TALK_LOG = OPS / "talk_log.jsonl"
NOTE = Path.home() / "Documents" / "Jarvis Notes" / "Agents" / "RUDY Model Scoreboard.md"
OLLAMA = os.environ.get("RUDY_OLLAMA", "http://127.0.0.1:11434")
SYSTEM = "Answer correctly and briefly. Put the final answer on the last line."
# Not chat models, or duplicates/too big for the 16 GB GPU at night.
SKIP_LOCAL = re.compile(r"vl|vision|embed|guard|rudy-local", re.I)
MAX_LOCAL_GB = 15.0


def _json_ana(text: str) -> bool:
    m = re.search(r"\{.*\}", text, re.S)
    try:
        d = json.loads(m[0]) if m else {}
    except ValueError:
        return False
    return str(d.get("name", "")).strip().lower() == "ana" and str(d.get("age", "")).strip() == "30"


# (id, category, question, check) — check is a regex searched case-insensitively, or a function.
TESTS: list[tuple[str, str, str, object]] = [
    ("gold", "facts", "What is the chemical symbol for gold?", r"\bAu\b"),
    ("mars", "facts", "Which planet is known as the Red Planet?", r"\bmars\b"),
    ("ww2", "facts", "In what year did World War II end?", r"\b1945\b"),
    ("cell", "facts", "Which part of the cell is called its powerhouse?", r"mitochondri"),
    ("leap", "facts", "How many days are in a leap year?", r"\b366\b"),
    ("mul", "math", "What is 17 * 23?", r"\b391\b"),
    ("pct", "math", "What is 15% of 240?", r"\b36\b"),
    ("speed", "math", "A train travels 180 km in 2.5 hours. What is its average speed in km/h?", r"\b72\b"),
    ("cm", "math", "How many centimeters are in 2.5 meters?", r"\b250\b"),
    ("prime", "math", "Is 91 a prime number? Answer yes or no.", r"\bno\b"),
    ("syllog", "logic", "All bloops are razzies and all razzies are lazzies. Are all bloops definitely lazzies? Answer yes or no.", r"\byes\b"),
    ("apples", "logic", "I have 3 apples, eat one, buy 5 more, then give away 2. How many apples do I have?", r"\b5\b"),
    ("short", "logic", "Tom is taller than Ann. Ann is taller than Bo. Who is the shortest?", r"\bbo\b"),
    ("sum", "code", "What does this Python print?\nprint(sum(range(5)))", r"\b10\b"),
    ("split", "code", "What does this Python print?\nprint(len('hello world'.split()))", r"\b2\b"),
    ("alias", "code", "What does this Python print?\nx = [1, 2, 3]\ny = x\ny.append(4)\nprint(len(x))", r"\b4\b"),
    ("rev", "code", "Give a Python expression that reverses the string s. Reply with only the expression.", r"s\[::-1\]|reversed\(s\)"),
    ("bsearch", "code", "What is the time complexity of binary search in big-O notation?", r"log\s*\(?\s*n"),
    ("exact", "instructions", "Reply with exactly the word banana and nothing else.", lambda t: re.fullmatch(r"\W*banana\W*", t.strip(), re.I) is not None),
    ("json", "instructions", "Return only a JSON object with keys name and age for a 30 year old named Ana.", _json_ana),
]


def grade(check, text: str) -> bool:
    text = (text or "").strip()
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I).strip()  # reasoning models
    if not text:
        return False
    if callable(check):
        return bool(check(text))
    return re.search(check, text, re.I) is not None


# ---- callers (module-level so tests swap them) ----------------------------------------------

def local_models() -> list[str]:
    with urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=10) as r:
        tags = json.load(r).get("models", [])
    return [m["name"] for m in tags if not SKIP_LOCAL.search(m["name"]) and m.get("size", 0) / 2**30 <= MAX_LOCAL_GB]


def ask_local(model: str, prompt: str) -> str:
    body = {"model": model, "stream": False, "think": False,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            "options": {"num_predict": 300, "temperature": 0}}
    req = urllib.request.Request(f"{OLLAMA}/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r).get("message", {}).get("content", "")


def cloud_models(limit: int) -> list[str]:
    from . import freecloud

    return list(dict.fromkeys(sum(freecloud.FAMILY_MODELS.values(), []) + freecloud.discovered()))[:limit]


def ask_cloud(model: str, prompt: str) -> str:
    from . import freecloud

    body = {"model": model, "max_tokens": 800, "temperature": 0,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]}
    req = urllib.request.Request(freecloud.URL + "/v1/chat/completions", json.dumps(body).encode(),
                                 {"Authorization": "Bearer " + freecloud._key(), "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        d = json.load(r)
    return ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""


LOCAL_ASK = ask_local
CLOUD_ASK = ask_cloud
PACE_S = 0.6  # stay under the gateway's 120 requests/minute


def run_model(model: str, where: str) -> dict:
    ask = LOCAL_ASK if where == "local" else CLOUD_ASK
    results, times, errors = {}, [], 0
    for tid, cat, q, check in TESTS:
        t0 = time.time()
        try:
            ok = grade(check, ask(model, q))
        except (urllib.error.URLError, OSError, ValueError, KeyError, RuntimeError) as e:
            ok, errors = False, errors + 1
            if isinstance(e, urllib.error.HTTPError) and e.code in (401, 403, 404) and errors >= 2:
                break  # this model isn't usable; don't burn the rest of the run on it
        times.append(time.time() - t0)
        results[tid] = ok
        if where == "cloud":
            time.sleep(PACE_S)
    by_cat: dict[str, list[bool]] = {}
    for tid, cat, *_ in TESTS:
        by_cat.setdefault(cat, []).append(results.get(tid, False))
    return {
        "model": model, "where": where,
        "score": round(sum(results.values()) / len(TESTS), 3),
        "by_category": {c: round(sum(v) / len(v), 2) for c, v in by_cat.items()},
        "median_s": round(statistics.median(times), 2) if times else None,
        "errors": errors, "failed": sorted(t for t, ok in results.items() if not ok),
    }


def live_stats() -> dict:
    """Per model from real RUDY chats: answers, how often it handed up, average seconds."""
    stats: dict[str, dict] = {}
    try:
        lines = TALK_LOG.read_text(encoding="utf-8").splitlines()[-2000:]
    except OSError:
        return stats
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        for step in row.get("trail", []):
            m = step.get("model") or step.get("tier")
            s = stats.setdefault(m, {"tries": 0, "answered": 0, "handed_up": 0, "failed": 0})
            s["tries"] += 1
            key = "answered" if step.get("ok") else ("handed_up" if step.get("why") == "escalated" else "failed")
            s[key] += 1
    return stats


def ranking(rows: list[dict]) -> list[dict]:
    return sorted(rows, key=lambda r: (-r["score"], r["median_s"] if r["median_s"] is not None else 1e9))


def best_cloud(board: dict | None = None, category: str | None = None, min_score: float = 0.7, n: int = 4) -> list[str]:
    """Best free-cloud models from the last run (used by freecloud.models_for)."""
    if board is None:
        try:
            board = json.loads(BOARD.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
    if time.time() - board.get("finished_at", 0) > 4 * 86400:
        return []  # stale board: fall back to the hand-picked order
    rows = [r for r in board.get("models", []) if r["where"] == "cloud" and r["score"] >= min_score]
    if category:
        rows.sort(key=lambda r: (-r["by_category"].get(category, 0), -r["score"], r["median_s"] or 1e9))
    else:
        rows = ranking(rows)
    return [r["model"] for r in rows[:n]]


def write_note(board: dict) -> None:
    lines = [f"# RUDY Model Scoreboard", "",
             f"Updated {time.strftime('%Y-%m-%d %H:%M', time.localtime(board['finished_at']))} · "
             f"{len(TESTS)} auto-graded questions per model · no votes needed", "",
             "| # | Model | Where | Score | Facts | Math | Logic | Code | Instr. | Median s |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for i, r in enumerate(ranking(board["models"]), 1):
        c = r["by_category"]
        lines.append(f"| {i} | {r['model']} | {r['where']} | {round(100 * r['score'])}% | "
                     + " | ".join(f"{round(100 * c.get(k, 0))}%" for k in ("facts", "math", "logic", "code", "instructions"))
                     + f" | {r['median_s']} |")
    lines += ["", "**Used automatically:** free-cloud calls now try the top scorers first "
              f"({', '.join(board.get('applied', [])) or 'none passed 70%'}).", ""]
    live = board.get("live") or {}
    if live:
        lines += ["## Real chats (talk log)", "", "| Model / tier | Tries | Answered | Handed up | Failed |", "|---|---|---|---|---|"]
        for m, s in sorted(live.items(), key=lambda x: -x[1]["tries"]):
            lines.append(f"| {m} | {s['tries']} | {s['answered']} | {s['handed_up']} | {s['failed']} |")
    try:
        NOTE.parent.mkdir(parents=True, exist_ok=True)
        NOTE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    except OSError:
        pass


def main(argv: list[str]) -> dict:
    limit = int(argv[argv.index("--limit") + 1]) if "--limit" in argv else 15
    started = time.time()
    rows = []
    if "--cloud-only" not in argv:
        try:
            names = local_models()
        except OSError:
            names = []
        rows += [run_model(m, "local") for m in names]
    if "--local-only" not in argv:
        try:
            names = cloud_models(limit)
        except Exception:
            names = []
        rows += [run_model(m, "cloud") for m in names]
    board = {"started_at": started, "finished_at": time.time(), "tests": len(TESTS),
             "models": ranking(rows), "live": live_stats()}
    board["applied"] = best_cloud(board)
    OPS.mkdir(parents=True, exist_ok=True)
    tmp = BOARD.with_suffix(".tmp")
    tmp.write_text(json.dumps(board, indent=1), encoding="utf-8")
    tmp.replace(BOARD)
    write_note(board)
    return board


if __name__ == "__main__":
    b = main(sys.argv[1:])
    for r in b["models"][:12]:
        print(f"{round(100 * r['score']):3}%  {r['where']:5}  {r['median_s']}s  {r['model']}")
