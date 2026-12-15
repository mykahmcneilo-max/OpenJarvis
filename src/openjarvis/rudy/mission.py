"""Armory + Mission Control: never build from scratch, and keep the picture current.

Armory (D-015): indexes everything ready-made we already have (shared tool catalog, the
pinned repo library, installed skills, TikTok intel, scout finds, GitHub notes) and
matches it to every open need: company tickets, Codex backlog items, directives.

Mission Control (D-016): breaks directives into missions, minor missions and tasks
(reuse first), grades finished work, re-plans when the Armory finds a quicker
ready-made path, and rewrites the Picture every 10 minutes (D-017).

Read-only toward everything except: the Armory index and reuse register under
~/.openjarvis/rudy, reuse notes on company tickets, and vault notes under Agents/.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Callable

from . import company, org
from .company import NL, Job, _now, _read, _rot, _stamp, _write, append_entry, vault

STOP = set(
    "the and for with that this from your you are was were have has will into out not but all any can "
    "use using used how what when where who why which them they their its our over more most new one two "
    "make makes made get gets via per each also just like than then there these those about after before "
    "under only into onto rudy task tasks ticket tickets build add adds added file files code page note notes".split()
)
FIT_RANK = {"high": 3, "medium": 2, "low": 1}


def index_path() -> Path:
    return org.ops_dir() / "armory_index.json"


def reuse_path() -> Path:
    return org.ops_dir() / "reuse.json"


def grades_path() -> Path:
    return org.ops_dir() / "grades.json"


def mc_dir() -> Path:
    return vault() / "Agents" / "Mission Control"


def _load(p: Path, default):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def tokens(s: str) -> set[str]:
    return {
        w for w in re.findall(r"[a-z0-9][a-z0-9+.-]{2,}", s.lower()) if w not in STOP
    }


# ── Armory index ─────────────────────────────────────────────────────────────
def _frontmatter_desc(text: str) -> str:
    m = re.search(r"(?m)^description:\s*(.+)$", text[:3000])
    return m.group(1).strip().strip("\"'") if m else ""


def build_index() -> list[dict]:
    home = Path.home()
    shared = org.ops_dir().parent / "shared-tools"
    items: list[dict] = []
    for t in _load(shared / "catalog.json", {}).get("tools", []):
        items.append(
            {
                "name": t.get("name", "?"),
                "kind": f"catalog/{t.get('category', '?')}",
                "where": t.get("guide_path") or t.get("repo") or "",
                "text": f"{t.get('name', '')} {t.get('category', '')} {t.get('note', '')}"[
                    :400
                ],
            }
        )
    lib = shared / "library"
    if lib.exists():
        for repo in sorted(p for p in lib.iterdir() if p.is_dir()):
            readme = next(
                (p for p in (repo / "README.md", repo / "readme.md") if p.exists()),
                None,
            )
            items.append(
                {
                    "name": repo.name,
                    "kind": "repo/library",
                    "where": str(repo),
                    "text": f"{repo.name} {_read(readme, 600) if readme else ''}",
                }
            )
    for base in (home / ".claude" / "skills", home / ".codex" / "skills"):
        if base.exists():
            for sk in sorted(base.glob("*/SKILL.md")):
                txt = _read(sk, 3000)
                items.append(
                    {
                        "name": sk.parent.name,
                        "kind": f"skill/{base.parent.name.strip('.')}",
                        "where": str(sk),
                        "text": f"{sk.parent.name} {_frontmatter_desc(txt)}"[:400],
                    }
                )
    v = vault()
    for folder, kind in (
        ("Research/TikTok Intel", "tiktok"),
        ("Research/Scout Feed", "scout"),
        ("Research/AI Tooling", "research"),
        ("Research/AI Inspiration", "inspiration"),
    ):
        d = v / folder
        if d.exists():
            for p in sorted(d.rglob("*.md")):
                txt = _read(p, 1500)
                link = re.search(r"https?://\S+", txt)
                items.append(
                    {
                        "name": p.stem,
                        "kind": kind,
                        "where": f"[[{p.stem}]]"
                        + (f" {link.group(0)}" if link else ""),
                        "text": f"{p.stem} {re.sub(r'(?s)^---.*?---', '', txt)[:500]}",
                    }
                )
    gh = v / "Research" / "GitHub Repos.md"
    for line in _read(gh, 200_000).splitlines():
        m = re.search(r"github\.com/([\w.-]+/[\w.-]+)", line)
        if m:
            items.append(
                {
                    "name": m.group(1),
                    "kind": "repo/noted",
                    "where": f"https://github.com/{m.group(1)}",
                    "text": line[:400],
                }
            )
    _write(index_path(), json.dumps(items))
    return items


def search(query: str, k: int = 12, items: list[dict] | None = None) -> list[dict]:
    items = items if items is not None else _load(index_path(), [])
    q = tokens(query)
    if not q or not items:
        return []
    df: dict[str, int] = {}
    toks = []
    for it in items:
        t = tokens(it["text"])
        toks.append(t)
        for w in t & q:
            df[w] = df.get(w, 0) + 1
    n = len(items)
    scored = []
    for it, t in zip(items, toks):
        hit = t & q
        if not hit:
            continue
        s = sum(math.log(1 + n / df[w]) for w in hit) + (
            2.0 if tokens(it["name"]) & q else 0.0
        )
        scored.append((s, it))
    scored.sort(key=lambda x: -x[0])
    return [dict(it, score=round(s, 2)) for s, it in scored[:k]]


def duty_armory_index(job: Job) -> None:
    items = build_index()
    kinds: dict[str, int] = {}
    for it in items:
        k = it["kind"].split("/")[0]
        kinds[k] = kinds.get(k, 0) + 1
    state = f"{len(items)} ready-made items indexed: " + ", ".join(
        f"{k} {v}" for k, v in sorted(kinds.items())
    )
    if job.rec.get("seen") != state:
        job.rec["seen"] = state
        append_entry(
            vault() / "Agents" / "Army" / "Armory.md",
            "index",
            state + NL + NL + job.sign(),
            keep=60,
            header="# Armory log"
            + NL
            + NL
            + "Newest first. Ready-made first, never from scratch.",
        )
    job.note = state[:120]


# ── needs ────────────────────────────────────────────────────────────────────
def directives() -> list[dict]:
    out = []
    for line in _read(vault() / "Agents" / "RUDY Directives.md", 200_000).splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 5 and re.fullmatch(r"D-\d{3}", cells[0]):
            out.append(
                {
                    "id": cells[0],
                    "text": cells[1],
                    "owner": cells[2],
                    "pipeline": cells[3],
                    "status": cells[4],
                }
            )
    return out


def needs(target: str) -> list[dict]:
    if target == "directives":
        return [
            {
                "id": d["id"],
                "kind": "directive",
                "text": f"{d['text']}. {d['pipeline']}",
            }
            for d in directives()
            if "✅" not in d["status"]
        ]
    out = [
        {
            "id": t["id"],
            "kind": "ticket",
            "text": f"{t['title']}. " + " ".join(t["acceptance"]),
        }
        for t in company.tickets()
        if t["status"] in ("backlog", "todo", "doing")
    ]
    for x in _load(org.ops_dir() / "backlog.json", []):
        if isinstance(x, dict) and x.get("id"):
            out.append(
                {
                    "id": x["id"],
                    "kind": "backlog",
                    "text": f"{x.get('title', '')}. {x.get('prompt', '')[:600]}",
                }
            )
    return out


def duty_reuse_scan(job: Job) -> None:
    reg = _load(reuse_path(), {})
    fresh = _now() - 86400
    todo = [
        n
        for n in needs(job.seat["params"].get("target", "work"))
        if reg.get(n["id"], {}).get("t", 0) < fresh
    ]
    if not todo:
        job.note = "every open need already matched"
        return
    need = todo[_rot(job.seat, job.rec, len(todo))]
    cands = search(need["text"], 12)
    entry = {
        "t": _now(),
        "kind": need["kind"],
        "need": need["text"][:240],
        "matches": [],
        "by": job.seat["name"],
    }
    if cands:
        listing = NL.join(
            f"{i}. [{c['kind']}] {c['name']} :: {c['text'][:220]}"
            for i, c in enumerate(cands)
        )
        raw = job.ask(
            "Which of these READY-MADE things could this need be built from, instead of starting from "
            'scratch? Use only the numbered candidates. Reply JSON: {"matches":[{"n":0,"fit":"high|medium|low",'
            '"how":"one line: how to reuse it for this need"}]} (empty list if none fits).',
            f"NEED {need['id']} ({need['kind']}): {need['text'][:900]}{NL}{NL}CANDIDATES:{NL}{listing}",
            max_tokens=400,
            json_mode=True,
        )
        for m in (company._json(raw).get("matches") or [])[:3]:
            try:
                c = cands[int(m.get("n"))]
            except (TypeError, ValueError, IndexError):
                continue
            fit = str(m.get("fit", "low")).lower()
            entry["matches"].append(
                {
                    "name": c["name"],
                    "kind": c["kind"],
                    "where": c["where"],
                    "fit": fit if fit in FIT_RANK else "low",
                    "how": str(m.get("how", ""))[:200],
                }
            )
    reg[need["id"]] = entry
    _write(reuse_path(), json.dumps(reg, indent=1))
    if need["kind"] == "ticket":
        t = next((x for x in company.tickets() if x["id"] == need["id"]), None)
        if t is not None:
            t["reuse"] = entry["matches"]
            t["notes"].append(
                f"{_stamp()} Armory ({job.seat['name']}): "
                + (
                    "; ".join(f"{m['name']} ({m['fit']})" for m in entry["matches"])
                    or "no ready-made match"
                )
            )
            company.save_ticket(t)
    body = (
        NL.join(
            f"- **{m['fit']}** · {m['name']} ({m['kind']}) → {m['how']} · `{m['where'][:120]}`"
            for m in entry["matches"]
        )
        or "- no ready-made match found; building new is justified"
    )
    append_entry(
        vault() / "Agents" / "Reuse Register.md",
        f"{need['id']} {need['text'][:70]}",
        body + NL + NL + job.sign(),
        keep=200,
        header="# 🛡️ Reuse Register"
        + NL
        + NL
        + "The Armory's ready-made matches for every open need. "
        "Newest first. High fits are applied by Mission Control's re-planner.",
    )
    job.note = f"{need['id']}: {len(entry['matches'])} match(es)"


# ── Mission Control ──────────────────────────────────────────────────────────
def duty_mission_plan(job: Job) -> None:
    open_d = [d for d in directives() if "✅" not in d["status"]]
    todo = [d for d in open_d if not (mc_dir() / f"{d['id']}.md").exists()]
    if not todo:
        job.note = "every open directive has a plan"
        return
    d = todo[_rot(job.seat, job.rec, len(todo))]
    reuse = _load(reuse_path(), {}).get(d["id"], {}).get("matches", [])
    cands = search(d["text"] + " " + d["pipeline"], 8)
    ctx = (
        f"DIRECTIVE {d['id']} from the user: {d['text']}{NL}OWNER HEAD: {d['owner']}{NL}CURRENT PIPELINE: {d['pipeline']}"
        f"{NL}STATUS: {d['status']}{NL}{NL}ARMORY MATCHES:{NL}"
        + NL.join(f"- {m['name']} ({m['fit']}): {m['how']}" for m in reuse)
        + NL
        + "OTHER READY-MADE CANDIDATES:"
        + NL
        + NL.join(f"- [{c['kind']}] {c['name']}: {c['text'][:160]}" for c in cands)
        + NL
        + NL
        + "STATUS BOARD:"
        + NL
        + _read(vault() / "Agents" / "RUDY Status Board.md", 1800)
    )
    txt = job.ask(
        "Break this directive into 'Missions' (2-4), each with 'Minor missions' and 'Tasks' (each task under "
        "1 hour, with the owner: a head, team or bot). REUSE FIRST: every task starts from a named ready-made "
        "thing above when one fits; say 'new' only when nothing fits. End with 'Definition of done' (3 checks) "
        "and 'Grade on' (how we'll know it worked). Max 260 words.",
        ctx,
        max_tokens=800,
    )
    _write(
        mc_dir() / f"{d['id']}.md",
        f'---{NL}tags: [rudy, mission-control]{NL}directive: {d["id"]}{NL}planner: "{job.seat["name"]}"{NL}'
        f'updated: "{_stamp()}"{NL}---{NL}# {d["id"]} {d["text"]}{NL}{NL}Owner: {d["owner"]} · Status: {d["status"]}'
        f"{NL}{NL}{txt}{NL}{NL}{job.sign()}{NL}",
    )
    job.note = f"planned {d['id']}"


def _finished() -> list[dict]:
    out = []
    for p in sorted((org.ops_dir() / "queue").glob("*.json")):
        t = _load(p, {})
        if t.get("status") == "done" and t.get("report"):
            out.append(
                {
                    "id": t.get("id", p.stem),
                    "kind": "codex-task",
                    "title": t.get("title", ""),
                    "brief": t.get("prompt", "")[:1500],
                    "result": _read(Path(t["report"]), 5000, tail=True),
                    "minutes": round(
                        (p.stat().st_mtime - t.get("started", p.stat().st_mtime)) / 60
                    ),
                }
            )
    for t in company.tickets():
        if t["status"] in ("done", "build") and t.get("work"):
            out.append(
                {
                    "id": t["id"],
                    "kind": "ticket",
                    "title": t["title"],
                    "brief": "Acceptance: " + "; ".join(t["acceptance"]),
                    "result": _read(company.company_dir() / t["work"], 5000),
                    "minutes": round((t["updated"] - t["created"]) / 60),
                }
            )
    return out


def duty_grade(job: Job) -> None:
    grades = _load(grades_path(), {})
    todo = [f for f in _finished() if f["id"] not in grades]
    if not todo:
        job.note = "nothing new to grade"
        return
    f = todo[0]
    reuse = _load(reuse_path(), {}).get(f["id"], {}).get("matches", [])
    raw = job.ask(
        "Grade this finished work 1-5 on each: goal (met the brief), reuse (built on ready-made things instead "
        'of from scratch), speed, quality (evidence, tests). Reply JSON: {"goal":n,"reuse":n,"speed":n,'
        '"quality":n,"verdict":"one line","faster_way":"a quicker ready-made path, or none"}',
        f"{f['kind'].upper()} {f['id']}: {f['title']}{NL}TOOK: {f['minutes']} min{NL}BRIEF:{NL}{f['brief']}{NL}"
        f"ARMORY MATCHES: {[m['name'] for m in reuse] or 'none'}{NL}RESULT:{NL}{f['result']}",
        max_tokens=300,
        json_mode=True,
    )
    g = company._json(raw)

    def score(k: str) -> int:
        try:
            return max(1, min(5, int(g.get(k))))
        except (TypeError, ValueError):
            return 0

    rec = {
        "t": _now(),
        "title": f["title"][:100],
        "kind": f["kind"],
        "by": job.seat["name"],
        **{k: score(k) for k in ("goal", "reuse", "speed", "quality")},
        "verdict": str(g.get("verdict", ""))[:200],
        "faster_way": str(g.get("faster_way", ""))[:200],
    }
    rec["overall"] = round(
        sum(rec[k] for k in ("goal", "reuse", "speed", "quality")) / 4, 1
    )
    grades[f["id"]] = rec
    _write(grades_path(), json.dumps(grades, indent=1))
    p = mc_dir() / "Grades.md"
    head = (
        "# 🎯 Grades"
        + NL
        + NL
        + "Mission Control grades every finished task 1-5. Low reuse = we built from scratch "
        "when something ready-made existed."
        + NL
        + NL
        + "| When | Item | Goal | Reuse | Speed | Quality | Overall | "
        "Verdict | Faster way |" + NL + "|---|---|---|---|---|---|---|---|---|"
    )
    rows = [ln for ln in _read(p, 500_000).splitlines() if ln.startswith("| 20")]
    row = (
        f"| {_stamp()} | {f['id']} {f['title'][:50]} | {rec['goal']} | {rec['reuse']} | {rec['speed']} | "
        f"{rec['quality']} | **{rec['overall']}** | {rec['verdict'][:90]} | {rec['faster_way'][:90]} |"
    )
    _write(p, head + NL + NL.join([row, *rows][:300]) + NL)
    job.note = f"graded {f['id']} {rec['overall']}"


def duty_replan(job: Job) -> None:
    reg = _load(reuse_path(), {})
    open_ids = {n["id"]: n for n in needs("work") + needs("directives")}
    todo = [
        (k, v)
        for k, v in reg.items()
        if k in open_ids
        and not v.get("applied")
        and any(m.get("fit") == "high" for m in v.get("matches", []))
    ]
    if not todo:
        job.note = "no high-fit ready-made path waiting"
        return
    nid, entry = todo[0]
    best = [m for m in entry["matches"] if m.get("fit") == "high"]
    line = "; ".join(
        f"start from {m['name']} ({m['where'][:80]}): {m['how']}" for m in best
    )
    kind = open_ids[nid]["kind"]
    if kind == "ticket":
        t = next(x for x in company.tickets() if x["id"] == nid)
        crit = f"Builds on {best[0]['name']} instead of from scratch"
        if crit not in t["acceptance"]:
            t["acceptance"].append(crit)
        t["notes"].append(
            f"{_stamp()} RE-PLAN (Mission Control, {job.seat['name']}): {line}"
        )
        company.save_ticket(t)
    elif kind == "directive":
        p = mc_dir() / f"{nid}.md"
        if p.exists():
            _write(
                p,
                _read(p, 200_000).rstrip()
                + NL
                + NL
                + f"## Re-plan {_stamp()}"
                + NL
                + f"Quicker ready-made path: {line}"
                + NL,
            )
    # backlog items: the watch officer adds applied matches to the Codex prompt at dispatch
    entry["applied"] = _now()
    entry["applied_by"] = job.seat["name"]
    reg[nid] = entry
    _write(reuse_path(), json.dumps(reg, indent=1))
    append_entry(
        vault() / "Agents" / "Army" / "Mission Control.md",
        f"re-plan {nid}",
        line + NL + NL + job.sign(),
        keep=80,
        header="# Mission Control log" + NL + NL + "Newest first.",
    )
    job.note = f"re-planned {nid}"


def duty_mission_picture(job: Job) -> None:
    ds, reg, grades = directives(), _load(reuse_path(), {}), _load(grades_path(), {})
    open_needs = needs("work") + needs("directives")
    matched = [n for n in open_needs if n["id"] in reg]
    high = [
        n
        for n in matched
        if any(m.get("fit") == "high" for m in reg[n["id"]].get("matches", []))
    ]
    applied = [k for k, v in reg.items() if v.get("applied")]
    overall = [g["overall"] for g in grades.values() if g.get("overall")]
    reuse_g = [g["reuse"] for g in grades.values() if g.get("reuse")]
    ops = org.ops_dir()

    def age(p: Path) -> str:
        try:
            return f"{int((_now() - p.stat().st_mtime) / 60)} min ago"
        except OSError:
            return "never"

    tik = (
        sorted(
            (ops / "intake" / "tiktok").glob("*.json"), key=lambda p: p.stat().st_mtime
        )
        if (ops / "intake" / "tiktok").exists()
        else []
    )
    lines = [
        "---",
        "tags: [rudy, mission-control]",
        "---",
        "# 🗺️ The Picture",
        "",
        f"Rewritten every 10 minutes by Mission Control. Updated {_stamp()}.",
        "",
        "## Turnaround (target: we know within 10 minutes)",
        f"- Watch officer ran {age(ops / 'watch.last')} · org worker {age(ops / 'org.log')} · newest TikTok intake {age(tik[-1]) if tik else 'never'}",
        "",
        "## Reuse first",
        f"- Open needs: {len(open_needs)} · matched by the Armory: {len(matched)} · high-fit ready-made paths: {len(high)} · re-planned: {len(applied)}",
        f"- Average grade: {round(sum(overall) / len(overall), 1) if overall else '—'} / 5 · average reuse score: "
        f"{round(sum(reuse_g) / len(reuse_g), 1) if reuse_g else '—'} / 5 ({len(grades)} graded)",
        "",
        "## Directives",
        "",
        "| # | Direction | Owner | Status | Plan | Ready-made matches |",
        "|---|---|---|---|---|---|",
    ]
    for d in ds:
        plan = f"[[{d['id']}]]" if (mc_dir() / f"{d['id']}.md").exists() else "—"
        ms = reg.get(d["id"], {}).get("matches", [])
        lines.append(
            f"| {d['id']} | {d['text'][:70]} | {d['owner']} | {d['status']} | {plan} | "
            + (", ".join(f"{m['name']} ({m['fit']})" for m in ms[:3]) or "—")
            + " |"
        )
    lines += [
        "",
        "## Latest grades",
        "",
        "| Item | Overall | Reuse | Faster way |",
        "|---|---|---|---|",
    ]
    for k, g in sorted(grades.items(), key=lambda kv: -kv[1].get("t", 0))[:10]:
        lines.append(
            f"| {k} {g.get('title', '')[:50]} | {g.get('overall')} | {g.get('reuse')} | {g.get('faster_way', '')[:80]} |"
        )
    _write(mc_dir() / "Picture.md", NL.join(lines) + NL)
    job.note = (
        f"picture: {len(matched)}/{len(open_needs)} matched, {len(grades)} graded"
    )


MISSION_DUTIES: dict[str, Callable[[Job], None]] = {
    "armory_index": duty_armory_index,
    "reuse_scan": duty_reuse_scan,
    "mission_plan": duty_mission_plan,
    "grade": duty_grade,
    "replan": duty_replan,
    "mission_picture": duty_mission_picture,
}
