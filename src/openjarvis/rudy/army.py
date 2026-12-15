"""RUDY Army duties: what the Army's seats do when due (owned by the General).

Digest team feeds, scan code read-only, triage blocked missions, run ops playbooks,
watch health. Read-only toward everything except the Army logs in the vault.
"""

from __future__ import annotations

import hashlib
import json
import re
import socket
import subprocess
from pathlib import Path
from typing import Callable

from . import org
from .company import (
    NL,
    Job,
    _now,
    _read,
    _rot,
    append_entry,
    army_dir,
    company_dir,
    vault,
    worktree,
)


def _army_log(job: Job, title: str, body: str, keep: int = 60) -> None:
    dept = job.seat["department"]
    append_entry(
        army_dir() / f"{dept}.md",
        title,
        body + NL + NL + job.sign(),
        keep=keep,
        header=f"# {dept} log{NL}{NL}Newest first. Written by the {dept} team's bots.",
    )


def duty_army_brief(job: Job) -> None:
    ad = army_dir()
    parts = (
        [
            f"### {p.stem}{NL}{_read(p, 1500)}"
            for p in sorted(ad.glob("*.md"))
            if p.stem != "Daily Brief"
        ]
        if ad.exists()
        else []
    )
    parts.append(
        "### Company CEO memo" + NL + _read(company_dir() / "CEO Memo.md", 1500)
    )
    txt = job.ask(
        "Brief the General: 'Wins', 'Problems' (with the team), 'Asks' (decisions only the General can "
        "make). Max 150 words.",
        (NL + NL).join(parts),
        max_tokens=450,
    )
    append_entry(
        army_dir() / "Daily Brief.md",
        "Chief of Staff brief",
        txt + NL + NL + job.sign(),
        keep=20,
    )
    job.note = "army brief"


def duty_mission_triage(job: Job) -> None:
    items = []
    try:
        from .store import Store

        items += [
            f"mission {m['id']} ({m['playbook']}) blocked: {str(m.get('error') or m.get('blocker') or '')[:300]}"
            for m in Store().missions(status="blocked", limit=20)
        ]
    except Exception as e:  # store optional for triage
        items.append(f"(store unavailable: {type(e).__name__})")
    for p in sorted((org.ops_dir() / "queue").glob("*.json")):
        try:
            t = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if t.get("status") == "failed":
            items.append(
                f"task {t.get('id')} failed: {t.get('title', '')} · "
                + _read(Path(str(t.get("report", "")) + ".err"), 600, tail=True)
            )
    real = [i for i in items if not i.startswith("(")]
    if not real:
        job.note = "nothing blocked"
        return
    pick = real[_rot(job.seat, job.rec, len(real))]
    lens = job.seat["params"].get("lens", "triage")
    txt = job.ask(
        f"Diagnose this ({lens}): 'Likely cause', 'Recommended action' (retry, re-scope, close, or "
        "escalate to the General), 'Evidence needed'. Max 90 words.",
        pick,
        max_tokens=280,
    )
    _army_log(job, pick[:70], txt)
    job.note = f"triaged {pick[:40]}"


def _source_files() -> list[Path]:
    root = worktree() / "src" / "openjarvis"
    return sorted(
        p
        for p in root.rglob("*.py")
        if "__pycache__" not in p.parts
        and p.as_posix().rsplit("src/openjarvis/", 1)[-1] != "engine/nim.py"
    )


def duty_code_scan(job: Job) -> None:
    files = _source_files()
    if not files:
        job.note = "no source"
        return
    f = files[_rot(job.seat, job.rec, len(files))]
    rel = f.relative_to(worktree()).as_posix()
    if job.seat["params"].get("lens") == "security":
        task = (
            "Red-team this file: how could untrusted input (web, email, messages, files) abuse it? Severity, "
            "line, fix; or 'none found'. Max 120 words."
        )
    else:
        task = "Map this file: purpose (1 line), key functions, what it calls and what calls it, risks. Max 110 words."
    txt = job.ask(task, f"FILE {rel}:{NL}{_read(f, 9000)}", max_tokens=380)
    _army_log(job, rel, txt)
    job.note = f"scanned {rel}"


def duty_team_digest(job: Job) -> None:
    p = job.seat["params"]
    src = vault() / p["source"]
    if p.get("lens") == "deadlines":
        files = [
            x
            for x in (src / "Assignments.md", src / "KSU" / "Daily Deadline Report.md")
            if x.exists()
        ]
    else:
        files = (
            sorted(
                (x for x in src.rglob("*.md")),
                key=lambda x: x.stat().st_mtime,
                reverse=True,
            )[:40]
            if src.exists()
            else []
        )
    if not files:
        job.note = f"no notes in {p['source']}"
        return
    if p.get("lead") or p.get("lens") == "deadlines":
        pick = files[:3]
    else:
        pick = [files[_rot(job.seat, job.rec, min(len(files), 12))]]
    key = hashlib.sha1(
        "|".join(f"{x}:{x.stat().st_mtime}" for x in pick).encode()
    ).hexdigest()[:10]
    if job.rec.get("seen") == key:
        job.note = "nothing new"
        return
    job.rec["seen"] = key
    lens = p.get("lens")
    task = {
        "deadlines": "List what is due in the next 7 days with dates and one prep step each. Never suggest "
        "submitting work for the user. Max 100 words.",
        "models": "Name models that would beat qwen2.5:7b / qwen3.5:9b on a 16 GB GPU for coding, vision or "
        "reasoning; mark flagship vendors with ⭐. Never download anything. Max 100 words.",
    }.get(
        lens,
        "Summarise the useful items: tool or idea, why it matters to the user's AI command center, next action. "
        "Max 100 words."
        if not p.get("lead")
        else "Rank the 3 most valuable items across these notes with the next action for each. Max 110 words.",
    )
    ctx = (NL + NL).join(
        f"NOTE {x.relative_to(vault()).as_posix()}:{NL}{_read(x, 4000)}" for x in pick
    )
    txt = job.ask(task, ctx, max_tokens=350)
    _army_log(job, ", ".join(x.stem for x in pick)[:80], txt)
    job.note = f"digested {len(pick)} note(s)"


def duty_run_playbook(job: Job) -> None:
    cycle = job.seat["params"]["cycle"]
    name = cycle[_rot(job.seat, job.rec, len(cycle))]
    from .playbooks import PLAYBOOKS
    from .runner import run
    from .store import Store

    st = Store()
    # Retry the open incident for this check instead of opening a new one every hour,
    # so a stale source shows as one incident that recovers in place.
    open_row = st.db.execute(
        "select id from missions where playbook=? and worker=? and status='blocked'"
        " and not paused order by updated desc limit 1",
        (name, job.seat["id"]),
    ).fetchone()
    mid = open_row["id"] if open_row else st.create(
        name,
        {},
        idem_key=f"org-{job.seat['id']}-{int(_now() // 3600)}",
        department=PLAYBOOKS[name].get("department", ""),
        worker=job.seat["id"],
    )
    m = run(st, mid, PLAYBOOKS)
    status = m.get("status")
    if job.rec.get("last_status", {}).get(name) != status:
        _army_log(
            job,
            name,
            f"{name}: **{status}**"
            + (f" · {str(m.get('error') or '')[:200]}" if status != "done" else ""),
        )
    job.rec.setdefault("last_status", {})[name] = status
    job.note = f"{name} {status}"


PORTS = {"Jarvis API": 8000, "Jarvis 8001": 8001, "RUDY server": 8765, "Ollama": 11434}


def _port_up(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1.5):
            return True
    except OSError:
        return False


def duty_health_check(job: Job) -> None:
    if job.seat["params"].get("lens") == "blue":
        try:
            r = subprocess.run(
                ["netstat", "-ano", "-p", "TCP"],
                capture_output=True,
                text=True,
                timeout=20,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            listen = sorted(
                {
                    ln.split()[1]
                    for ln in r.stdout.splitlines()
                    if "LISTENING" in ln
                    and ln.split()[1].startswith(("0.0.0.0:", "[::]:"))
                }
            )
        except (OSError, subprocess.SubprocessError, IndexError):
            listen = ["(netstat unavailable)"]
        state = "open to the network: " + (", ".join(listen) if listen else "none")
    else:
        up = {k: _port_up(v) for k, v in PORTS.items()}
        warns = _read(vault() / "Agents" / "RUDY Shift Log.md", 6000, tail=True).count(
            "⚠️"
        )
        state = (
            " · ".join(f"{k} {'🟢' if v else '🔴'}" for k, v in up.items())
            + f" · watch warnings (recent): {warns}"
        )
    dept_key = f"health:{job.seat['department']}"
    st = org.load_state().get(dept_key, {})
    if st.get("state") != state or _now() - st.get("t", 0) > 6 * 3600:
        _army_log(job, "health", state)
        job.rec["_dept_state"] = {dept_key: {"state": state, "t": _now()}}
        job.note = "health changed"
    else:
        job.note = "health unchanged"


def duty_vault_tidy(job: Job) -> None:
    v = vault()
    if job.seat["params"].get("lens") == "reports":
        n = _read(v / "Agents" / "Cody Reports.md", 2_000_000).count(
            "- [ ] General checked"
        )
        state = f"{n} Cody report(s) unchecked"
    else:
        folders = (
            sorted(p for p in v.iterdir() if p.is_dir() and not p.name.startswith("."))
            if v.exists()
            else []
        )
        if not folders:
            job.note = "no vault"
            return
        folder = folders[_rot(job.seat, job.rec, len(folders))]
        orphans = []
        for p in list(folder.rglob("*.md"))[:300]:
            t = _read(p, 20000)
            if (
                "[[" not in t
                and "tags:" not in t
                and not re.search(r"(?<![\w&])#[A-Za-z]", t)
            ):
                orphans.append(p.relative_to(v).as_posix())
        state = f"{folder.name}: {len(orphans)} note(s) with no links or tags" + (
            NL + NL.join(f"- [[{o[:-3]}]]" for o in orphans[:10]) if orphans else ""
        )
    if job.rec.get("seen") != state:
        job.rec["seen"] = state
        _army_log(
            job, "vault tidy", state + NL + "(suggestions only; nothing was edited)"
        )
        job.note = "tidy report"
    else:
        job.note = "unchanged"


def duty_library_study(job: Job) -> None:
    lib = org.ops_dir().parent / "shared-tools" / "library"
    repos = sorted(p for p in lib.iterdir() if p.is_dir()) if lib.exists() else []
    if not repos:
        job.note = "no library"
        return
    repo = repos[_rot(job.seat, job.rec, len(repos))]
    readme = next(
        (
            p
            for p in (repo / "README.md", repo / "readme.md", repo / "README.MD")
            if p.exists()
        ),
        None,
    )
    skills = sorted(repo.rglob("SKILL.md"))[:200]
    skill = skills[_rot(job.seat, job.rec, len(skills))] if skills else None
    ctx = (
        f"REPO {repo.name}{NL}README:{NL}{_read(readme, 4000) if readme else '(none)'}{NL}{NL}"
        + (
            f"SKILL {skill.relative_to(repo).as_posix()}:{NL}{_read(skill, 3000)}"
            if skill
            else ""
        )
    )
    txt = job.ask(
        "Pull ONE multi-agent / swarm / orchestration idea from this repo and say how RUDY (200 bots, local "
        "models, Claude General, Codex CTO, task queue, watch officer) should use it. 'Idea', 'Source', "
        "'Use in RUDY', 'Adopt now / later / skip'. Max 110 words.",
        ctx,
        max_tokens=360,
    )
    _army_log(job, repo.name, txt)
    job.note = f"studied {repo.name}"


ARMY_DUTIES: dict[str, Callable[[Job], None]] = {
    "army_brief": duty_army_brief,
    "mission_triage": duty_mission_triage,
    "code_scan": duty_code_scan,
    "team_digest": duty_team_digest,
    "run_playbook": duty_run_playbook,
    "health_check": duty_health_check,
    "vault_tidy": duty_vault_tidy,
    "library_study": duty_library_study,
}

from .mission import MISSION_DUTIES  # noqa: E402  (Armory + Mission Control)

ARMY_DUTIES.update(MISSION_DUTIES)
