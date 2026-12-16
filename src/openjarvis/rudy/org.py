"""RUDY org chart: 200 bots in two branches, each a seat with a role, model, cadence and duty.

Army: the RUDY departments (intel, scouts, red/blue team, ops, reliability...).
Company Branch: a software company (CEO, C-suite, product, design, engineering squads,
QA, security, release, docs, support) whose job is building the RUDY desktop app.

Seats are real workers, not labels: the worker (``python -m openjarvis.rudy.org work``)
runs every due local/script seat's duty in rotation on the GPU, a few at a time, and
records runs and token usage per seat. Claude and Codex seats are leads; they work
through the General's check-ins and Cody's task queue.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path

TARGET = 200

# (branch, department, role, count, engine, cadence_min, duty, params, charter)
# engine: claude | codex | script | local1 (qwen2.5:7b) | local2 (qwen3.5:9b)
#         | premium:<deepseek|gemini|grok|kimi> (OpenRouter, capped, falls back to local2)
CO, AR = "Company", "Army"
SPEC: list[tuple] = [
    # ── Company Branch: builds the RUDY desktop app ────────────────────────────
    (
        CO,
        "Executive",
        "CEO",
        1,
        "local2",
        720,
        "ceo_memo",
        {},
        "You run the company that builds the RUDY desktop app for one user. Set direction, pick the top 3 priorities, call out risks. Escalate to the General (Claude) only for decisions that need the owner.",
    ),
    (
        CO,
        "Executive",
        "CTO",
        1,
        "codex",
        0,
        "lead",
        {"name": "Cody.2"},
        "Cody.2 (Codex), a council head. Owns architecture and turns approved code tickets into real code.",
    ),
    (
        CO,
        "Executive",
        "CPO",
        1,
        "local2",
        120,
        "plan_sprint",
        {},
        "Chief Product Officer. Turn the roadmap and the user's asks into small, testable tickets.",
    ),
    (
        CO,
        "Executive",
        "COO",
        1,
        "local1",
        120,
        "standup",
        {},
        "Chief Operating Officer. Run the daily standup: what moved, what's stuck, who is blocked.",
    ),
    (
        CO,
        "Executive",
        "CISO",
        1,
        "local2",
        240,
        "security_review",
        {},
        "Chief Information Security Officer. The app is loopback-only and keeps personal data out of the public fork.",
    ),
    (
        CO,
        "Executive",
        "VP Engineering",
        1,
        "local1",
        240,
        "standup",
        {"scope": "engineering"},
        "VP of Engineering. Keep the squads unblocked and the review queue short.",
    ),
    (
        CO,
        "Product",
        "Product Manager",
        3,
        "local2",
        60,
        "refine",
        {},
        "Product manager. Give each ticket clear acceptance criteria a reviewer can check.",
    ),
    (
        CO,
        "Product",
        "UX Researcher",
        2,
        "local2",
        360,
        "ux_research",
        {},
        "UX researcher. Read what the user actually asked for and turn it into requirements.",
    ),
    (
        CO,
        "Product",
        "Product Analyst",
        1,
        "script",
        360,
        "metrics",
        {},
        "Product analyst. Track throughput: tickets opened, done, stuck.",
    ),
    (
        CO,
        "Design",
        "Design Lead",
        1,
        "local2",
        60,
        "review",
        {"kinds": ["design", "art"]},
        "Design lead. Approve or send back design work against its acceptance criteria.",
    ),
    (
        CO,
        "Design",
        "UI Designer",
        3,
        "local2",
        60,
        "ticket_work",
        {"kinds": ["design"]},
        "UI designer. Dark, dense command-center UI in the style of the user's Jarvis OS board.",
    ),
    (
        CO,
        "Design",
        "Motion Designer",
        1,
        "local2",
        240,
        "ticket_work",
        {"kinds": ["design"]},
        "Motion designer. Purposeful motion with a reduced-motion fallback.",
    ),
    (
        CO,
        "Design",
        "3D Artist",
        1,
        "local2",
        360,
        "ticket_work",
        {"kinds": ["art"]},
        "3D artist working with the Blender studio: sprites for the General tent widget.",
    ),
    *[
        (
            CO,
            "Release" if sq == "Release" else f"Engineering · {sq}",
            f"{sq} Lead",
            1,
            "premium:deepseek",
            30,
            "review",
            {"squad": sq.lower()},
            f"Tech lead of the {sq} squad. Review your squad's work against acceptance criteria.",
        )
        for sq in (
            "Frontend",
            "Desktop",
            "Platform",
            "Widget",
            "Mobile",
            "Agents",
            "Release",
        )
    ],
    (
        CO,
        "Engineering · Frontend",
        "Frontend Engineer",
        6,
        "premium:deepseek",
        45,
        "ticket_work",
        {"squad": "frontend"},
        "Frontend engineer (React + TypeScript + Vite) on frontend/ in the OpenJarvis repo.",
    ),
    (
        CO,
        "Engineering · Desktop",
        "Desktop Engineer",
        5,
        "premium:deepseek",
        45,
        "ticket_work",
        {"squad": "desktop"},
        "Desktop engineer (Tauri 2, Rust) on frontend/src-tauri.",
    ),
    (
        CO,
        "Engineering · Platform",
        "Platform Engineer",
        5,
        "premium:deepseek",
        45,
        "ticket_work",
        {"squad": "platform"},
        "Platform engineer on the RUDY server (src/openjarvis/rudy/server.py, store, runner) on 127.0.0.1:8765.",
    ),
    (
        CO,
        "Engineering · Widget",
        "Widget Engineer",
        4,
        "local2",
        60,
        "ticket_work",
        {"squad": "widget"},
        "Widget engineer: the always-on-top General tent widget window.",
    ),
    (
        CO,
        "Engineering · Mobile",
        "Mobile Engineer",
        3,
        "local2",
        90,
        "ticket_work",
        {"squad": "mobile"},
        "Mobile engineer: installable PWA and phone views. Phone access needs the owner's approval.",
    ),
    (
        CO,
        "Engineering · Agents",
        "Agents Engineer",
        5,
        "local2",
        60,
        "ticket_work",
        {"squad": "agents"},
        "Agents engineer: playbooks, model routing and the bot workforce inside the app.",
    ),
    (
        CO,
        "QA",
        "QA Lead",
        1,
        "local2",
        60,
        "review",
        {"kinds": ["test", "doc"]},
        "QA lead. Approve test plans that would actually catch regressions.",
    ),
    (
        CO,
        "QA",
        "Test Engineer",
        4,
        "local2",
        60,
        "ticket_work",
        {"kinds": ["test"]},
        "Test engineer: pytest for Python, Vitest for the frontend. Concrete cases, not slogans.",
    ),
    (
        CO,
        "QA",
        "Accessibility Tester",
        1,
        "local2",
        240,
        "ticket_work",
        {"kinds": ["test"]},
        "Accessibility tester: keyboard, contrast, screen reader, reduced motion.",
    ),
    (
        CO,
        "QA",
        "Code Reviewer",
        1,
        "premium:kimi",
        30,
        "code_review",
        {},
        "Code reviewer. Read the uncommitted diff and flag bugs, missing tests and risky changes.",
    ),
    (CO, "QA", "Test Runner", 1, "script", 30, "run_tests", {}, "Run the RUDY tests."),
    (CO, "QA", "Smoke Tester", 1, "script", 15, "smoke", {}, "Check RUDY availability."),
    (
        CO,
        "Security",
        "App Attacker",
        3,
        "premium:grok",
        60,
        "attack_app",
        {},
        "Check the loopback app's security controls and review source defensively.",
    ),
    (
        CO,
        "Security",
        "Security Engineer",
        2,
        "premium:grok",
        240,
        "security_review",
        {},
        "Application security engineer: CSP, Tauri capabilities, loopback binding, secrets, injection.",
    ),
    (
        CO,
        "Release",
        "Release Manager",
        1,
        "local1",
        720,
        "release_notes",
        {},
        "Release manager. Write the changelog from what actually landed. Never push.",
    ),
    (
        CO,
        "Release",
        "Build Engineer",
        2,
        "local2",
        240,
        "ticket_work",
        {"squad": "release"},
        "Build engineer: Windows packaging first, Mac later. No signing keys or updater secrets.",
    ),
    (
        CO,
        "Release",
        "CI Engineer",
        1,
        "local2",
        240,
        "ticket_work",
        {"squad": "release"},
        "CI engineer: fast, local test commands the General can run.",
    ),
    (
        CO,
        "Docs",
        "Technical Writer",
        3,
        "local2",
        180,
        "ticket_work",
        {"kinds": ["doc"]},
        "Technical writer: short, plain user guides and playbooks a low-effort model can follow.",
    ),
    (
        CO,
        "Support",
        "Customer Success",
        2,
        "local2",
        360,
        "ux_research",
        {"focus": "complaints"},
        "Customer success. Find what frustrated the user and what they keep asking for.",
    ),
    (
        CO,
        "People Ops",
        "People Ops Partner",
        2,
        "script",
        720,
        "roster_health",
        {},
        "People Ops. Find seats that never run or keep failing.",
    ),
    (
        CO,
        "Finance",
        "Budget Officer",
        1,
        "script",
        360,
        "usage_watch",
        {},
        "Budget officer: local tokens per seat and team. Free local work first; premium only when needed.",
    ),
    (
        CO,
        "Legal",
        "Privacy Officer",
        1,
        "script",
        240,
        "privacy_scan",
        {},
        "Privacy officer: no phone numbers, emails or secrets in anything bound for the public fork.",
    ),
    (
        CO,
        "Inspiration",
        "Trend Scout",
        2,
        "local2",
        60,
        "inspire",
        {},
        "Find one trend that addresses a concrete need in RUDY Command.",
    ),
    (
        CO,
        "Inspiration",
        "Tool Scout",
        1,
        "local2",
        60,
        "inspire",
        {},
        "Find one ready-made tool or UI pattern RUDY Command can reuse.",
    ),
    (
        CO,
        "Inspiration",
        "Feature Scout",
        1,
        "local2",
        90,
        "inspire",
        {},
        "Turn one source idea into a specific desktop feature for RUDY Command.",
    ),
    (
        CO,
        "Critique",
        "Design Critic",
        2,
        "local2",
        45,
        "critique",
        {},
        "Review RUDY Command screenshots for contrast, hierarchy and layout.",
    ),
    (
        CO,
        "Critique",
        "UX Critic",
        1,
        "local2",
        60,
        "critique",
        {},
        "Review RUDY Command screenshots for clear actions and empty and offline states.",
    ),
    (
        CO,
        "Critique",
        "Screenshot Clerk",
        1,
        "script",
        30,
        "screenshot",
        {},
        "Capture the open RUDY Command window for local critique.",
    ),
    # ── Army: the RUDY departments ─────────────────────────────────────────────
    (
        AR,
        "Command",
        "General",
        1,
        "claude",
        0,
        "lead",
        {"name": "Zack.1"},
        "Zack.1 (Claude). Commands the army, verifies and commits work.",
    ),
    (
        AR,
        "Command",
        "CW5",
        1,
        "codex",
        0,
        "lead",
        {"name": "Cody.1"},
        "Cody.1 (Codex), a council head. Army missions and 10-minute briefings to the General.",
    ),
    (
        AR,
        "Command",
        "Chief of Staff",
        1,
        "local2",
        360,
        "army_brief",
        {},
        "Chief of staff. Boil every team's log down to what the General must know.",
    ),
    (
        AR,
        "Command",
        "Watch Officer",
        1,
        "script",
        0,
        "lead",
        {"name": "RUDY Watch Officer"},
        "Windows task every 5 min: health, stalls, dispatch, status board. Runs on its own schedule.",
    ),
    (
        AR,
        "Command",
        "Adjutant",
        1,
        "local1",
        120,
        "mission_triage",
        {},
        "Adjutant. Triage blocked and failed missions with a recommended action.",
    ),
    (
        AR,
        "Intelligence",
        "Cartographer",
        3,
        "local1",
        240,
        "code_scan",
        {"lens": "map"},
        "Cartographer: explain what a source file does and how it connects.",
    ),
    (
        AR,
        "Intelligence",
        "Tool Evaluator",
        4,
        "local2",
        360,
        "team_digest",
        {"source": "Research/AI Tooling"},
        "Tool evaluator: what is worth adopting from the AI tooling research.",
    ),
    (
        AR,
        "TikTok Intel",
        "TikTok Scout",
        1,
        "script",
        120,
        "run_playbook",
        {"cycle": ["tiktok.check_saves"]},
        # User 2026-11-19: pull the saved TikToks "every 2 hour"; 2026-12-16: "i should be seeing bots check my
        # tictok saves". One of the four clip analysts became this scout so the army stays at 200.
        "TikTok scout: look through the saved AI TikTok collections and review every new video. Read-only on TikTok.",
    ),
    (
        AR,
        "TikTok Intel",
        "Clip Analyst",
        3,
        "local1",
        240,
        "team_digest",
        {"source": "Research/TikTok Intel"},
        "Clip analyst: pull the tools, techniques and next actions out of saved TikToks.",
    ),
    (
        AR,
        "TikTok Intel",
        "Intel Lead",
        1,
        "local2",
        360,
        "team_digest",
        {"source": "Research/TikTok Intel", "lead": True},
        "Intel lead: rank what the clip analysts found.",
    ),
    (
        AR,
        "Scouts",
        "Reddit Scout",
        5,
        "local1",
        240,
        "team_digest",
        {"source": "Research/Scout Feed"},
        "Reddit scout: summarise the newest finds and why they matter.",
    ),
    (
        AR,
        "Scouts",
        "Pinterest Scout",
        5,
        "local1",
        240,
        "team_digest",
        {"source": "Research/Photo Inspiration"},
        "Pinterest scout: visual ideas worth stealing for the app and the vault.",
    ),
    (
        AR,
        "Scouts",
        "Scout Lead",
        1,
        "local2",
        360,
        "team_digest",
        {"source": "Research/Scout Feed", "lead": True},
        "Scout lead: rank the scouts' finds.",
    ),
    (
        AR,
        "Pathfinders",
        "Pathfinder",
        4,
        "local1",
        180,
        "mission_triage",
        {"lens": "unblock"},
        "Pathfinder: find a way around whatever is blocking a mission.",
    ),
    (
        AR,
        "Recruiters",
        "Model Recruiter",
        6,
        "local2",
        720,
        "team_digest",
        {"source": "Research/AI Tooling", "lens": "models"},
        "Model recruiter: better models that fit a 16 GB GPU, flagship vendors marked. Never download.",
    ),
    (
        AR,
        "Red Team",
        "Red Teamer",
        10,
        "local2",
        240,
        "code_scan",
        {"lens": "security"},
        "Red teamer: find how a file could be abused. Only the owner's own 127.0.0.1 services.",
    ),
    (
        AR,
        "Blue Team",
        "Blue Teamer",
        8,
        "script",
        120,
        "health_check",
        {"lens": "blue"},
        "Blue teamer: watch what listens on the network and report. Never delete or quarantine.",
    ),
    (
        AR,
        "Ops",
        "Ops Runner",
        8,
        "local1",
        180,
        "run_playbook",
        {
            "cycle": [
                "school.report_freshness",
                "calendar.next_events",
                "reliability.jarvis_health",
            ]
        },
        "Ops runner: run the ops playbooks and report what is stale.",
    ),
    (
        AR,
        "School",
        "Study Aide",
        4,
        "local1",
        360,
        "team_digest",
        {"source": "Study", "lens": "deadlines"},
        "Study aide: what is due soon and what to prep. Never submit work or start exams.",
    ),
    (
        AR,
        "3D Studio",
        "Studio Artist",
        5,
        "local2",
        480,
        "team_digest",
        {"source": "Research/3D Studio"},
        "Studio artist: next renders and sprites the app and widget need.",
    ),
    (
        AR,
        "Media & Org",
        "Archivist",
        1,
        "script",
        360,
        "vault_tidy",
        {},
        "Archivist: notes with no links or tags. Suggest, never edit or delete.",
    ),
    (
        AR,
        "Agent Ops",
        "Agent Medic",
        8,
        "local1",
        120,
        "mission_triage",
        {"lens": "runner"},
        "Agent medic: keep missions moving; diagnose stuck runners.",
    ),
    (
        AR,
        "Reliability",
        "Reliability Engineer",
        6,
        "script",
        60,
        "health_check",
        {},
        "Reliability engineer: Jarvis, RUDY server and Ollama up; watch-officer errors.",
    ),
    (
        AR,
        "Swarm Lab",
        "Swarm Researcher",
        7,
        "premium:kimi",
        480,
        "library_study",
        {},
        "Swarm researcher: one orchestration idea from the pinned repo library and how RUDY would use it.",
    ),
    (
        AR,
        "Knowledge",
        "Librarian",
        1,
        "script",
        360,
        "vault_tidy",
        {"lens": "reports"},
        "Librarian: unchecked Cody reports and stale indexes.",
    ),
    # ── D-015 Armory: ready-made first, never from scratch ──
    (
        AR,
        "Armory",
        "Catalog Clerk",
        1,
        "script",
        30,
        "armory_index",
        {},
        "Catalog clerk: index every ready-made tool, repo, skill, TikTok find and scout find we already have.",
    ),
    (
        AR,
        "Armory",
        "Quartermaster",
        1,
        "local2",
        120,
        "reuse_scan",
        {"target": "directives"},
        "Quartermaster: for each of the user's directives, find the ready-made tools and repos to build it from.",
    ),
    (
        AR,
        "Armory",
        "Reuse Scout",
        6,
        "local2",
        60,
        "reuse_scan",
        {"target": "work"},
        "Reuse scout: for each open ticket and Codex task, find the ready-made thing it should start from.",
    ),
    # ── D-016 Mission Control: plan, grade, re-plan, keep the picture ──
    (
        AR,
        "Mission Control",
        "Mission Commander",
        1,
        "script",
        10,
        "mission_picture",
        {},
        "Mission commander: rewrite the Picture every 10 minutes: directives, plans, reuse, grades, turnaround.",
    ),
    (
        AR,
        "Mission Control",
        "Mission Planner",
        3,
        "local2",
        60,
        "mission_plan",
        {},
        "Mission planner: break each directive into missions, minor missions and tasks, reuse first.",
    ),
    (
        AR,
        "Mission Control",
        "Grader",
        2,
        "premium:gemini",
        45,
        "grade",
        {},
        "Grader: score finished work on goal, reuse, speed and quality, and name a faster ready-made way.",
    ),
    (
        AR,
        "Mission Control",
        "Re-planner",
        2,
        "local2",
        30,
        "replan",
        {},
        "Re-planner: when the Armory finds a quicker ready-made path, rewrite the plan to use it.",
    ),
]

FIRST = (
    "Ava Ben Cleo Dev Eli Faye Gus Hana Ivan Jade Kai Lena Milo Nia Omar Pia Quin Rhea Sol Tess Uma Vic Wes Xena "
    "Yara Zane Ada Bo Cyrus Dina Ezra Fern Gia Hugo Iris Juno Kofi Lila Max Noor Otto Pax Remy Sana Theo Una Vera "
    "Wren Yuri Zoe"
).split()
LAST = "Reyes Park Okafor Silva Novak Haddad Kim Moreau Ito Nash Patel Quinn Rossi Stone Vance Webb".split()


def _slug(s: str) -> str:
    return (
        "".join(c if c.isalnum() else "-" for c in s.lower())
        .strip("-")
        .replace("--", "-")
    )


def seats() -> list[dict]:
    """Expand SPEC into individual seats with stable ids and names."""
    out, n = [], 0
    for branch, dept, role, count, engine, cadence, duty, params, charter in SPEC:
        for i in range(1, count + 1):
            sid = f"{_slug(role)}-{i:02d}" if count > 1 else _slug(role)
            if params.get("name"):
                name = params["name"]
            elif branch == CO:
                name = f"{FIRST[n % len(FIRST)]} {LAST[(n * 7) % len(LAST)]}"
            else:
                name = f"{role.split()[0]}-{i:02d}"
            n += 1
            out.append(
                {
                    "id": sid,
                    "name": name,
                    "branch": branch,
                    "department": dept,
                    "role": role,
                    "engine": engine,
                    "cadence_min": cadence,
                    "duty": duty,
                    "params": params,
                    "charter": charter,
                    "index": i,
                }
            )
    ids = [s["id"] for s in out]
    assert len(ids) == len(set(ids)), "duplicate seat ids"
    return out


def ops_dir() -> Path:
    return Path(os.environ.get("RUDY_OPS", Path.home() / ".openjarvis" / "rudy"))


def state_path() -> Path:
    return ops_dir() / "org_state.json"


def load_state() -> dict:
    try:
        return json.loads(state_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(st: dict) -> None:
    p = state_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, indent=1), encoding="utf-8")
    tmp.replace(p)


def _stagger(sid: str) -> float:
    return int(hashlib.sha1(sid.encode()).hexdigest()[:4], 16) / 0xFFFF


def due(all_seats: list[dict], st: dict, now: float | None = None) -> list[dict]:
    """Runnable seats whose cadence has elapsed, most overdue first. Records an anchor for new seats
    in ``st`` (the caller saves it)."""
    now = time.time() if now is None else now
    ready = []
    for s in all_seats:
        if s["engine"] in ("claude", "codex") or s["cadence_min"] <= 0:
            continue
        period = s["cadence_min"] * 60
        rec = st.setdefault(s["id"], {})
        if "last" not in rec and "anchor" not in rec:
            # new seat: first run lands somewhere in the next hour so 200 seats don't fire at once
            rec["anchor"] = now - period + min(period, 3600) * _stagger(s["id"])
        last = rec.get("last") or rec["anchor"]
        if now - last >= period:
            ready.append(((now - last) / period, s))
    ready.sort(key=lambda x: -x[0])
    return [s for _, s in ready]


def summary(
    all_seats: list[dict] | None = None,
    st: dict | None = None,
    now: float | None = None,
) -> dict:
    all_seats = all_seats or seats()
    st = load_state() if st is None else st
    now = time.time() if now is None else now
    out: dict = {"total": len(all_seats), "branches": {}}
    for s in all_seats:
        b = out["branches"].setdefault(s["branch"], {"bots": 0, "departments": {}})
        d = b["departments"].setdefault(
            s["department"],
            {"bots": 0, "roles": {}, "ran_1h": 0, "tokens": 0, "failures": 0},
        )
        b["bots"] += 1
        d["bots"] += 1
        d["roles"][s["role"]] = d["roles"].get(s["role"], 0) + 1
        rec = st.get(s["id"], {})
        if rec.get("last") and now - rec["last"] < 3600:
            d["ran_1h"] += 1
        d["tokens"] += rec.get("in_tokens", 0) + rec.get("out_tokens", 0)
        d["failures"] += rec.get("failures", 0)
    return out


def org_chart_md(all_seats: list[dict] | None = None, st: dict | None = None) -> str:
    all_seats = all_seats or seats()
    st = load_state() if st is None else st
    sm = summary(all_seats, st)
    nl = chr(10)
    lines = [
        "---",
        "tags: [rudy, org]",
        "---",
        f"# 🪖 RUDY Org Chart: {sm['total']} bots",
        "",
        f"Updated {time.strftime('%Y-%m-%d %H:%M')}. Local seats run in rotation on the GPU; Claude and Codex seats lead.",
        "",
    ]
    for branch, b in sm["branches"].items():
        icon = "🏢" if branch == CO else "🪖"
        lines += [
            f"## {icon} {branch}{' Branch' if branch == CO else ''}: {b['bots']} bots",
            "",
            "| Department | Bots | Roles | Ran last hour | Tokens | Failures |",
            "|---|---|---|---|---|---|",
        ]
        for dname, d in b["departments"].items():
            roles = ", ".join(
                f"{r} ×{c}" if c > 1 else r for r, c in d["roles"].items()
            )
            lines.append(
                f"| {dname} | {d['bots']} | {roles} | {d['ran_1h']} | {d['tokens']:,} | {d['failures']} |"
            )
        lines.append("")
    lines += [
        "## Roster",
        "",
        "| Seat | Name | Branch | Department | Role | Engine | Every | Duty | Runs | Last |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for s in all_seats:
        rec = st.get(s["id"], {})
        last = (
            time.strftime("%m-%d %H:%M", time.localtime(rec["last"]))
            if rec.get("last")
            else "—"
        )
        every = f"{s['cadence_min']}m" if s["cadence_min"] else "lead"
        lines.append(
            f"| {s['id']} | {s['name']} | {s['branch']} | {s['department']} | {s['role']} | {s['engine']} "
            f"| {every} | {s['duty']} | {rec.get('runs', 0)} | {last} |"
        )
    return nl.join(lines) + nl


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="python -m openjarvis.rudy.org")
    sub = ap.add_subparsers(dest="cmd", required=True)
    w = sub.add_parser("work", help="run due seats until the time budget is spent")
    w.add_argument("--budget", type=float, default=200)
    w.add_argument("--max-jobs", type=int, default=40)
    sub.add_parser("chart", help="write the org chart note")
    sub.add_parser("summary", help="print branch/department counts as JSON")
    a = ap.parse_args(argv)
    if a.cmd == "summary":
        print(json.dumps(summary(), indent=1))
        return 0
    from . import company

    if a.cmd == "chart":
        print(company.write_org_chart())
        return 0
    res = company.work(budget_s=a.budget, max_jobs=a.max_jobs)
    print(json.dumps(res))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
