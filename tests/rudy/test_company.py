"""RUDY org (200 seats) and Company Branch duties, with temp dirs and a fake model."""

from __future__ import annotations

import json
import subprocess
import time

import pytest

from openjarvis.rudy import army, company, org, studio


@pytest.fixture()
def env(tmp_path, monkeypatch):
    ops, vault, wt, home = (tmp_path / x for x in ("ops", "vault", "wt", "home"))
    for d in (ops, vault, wt, home):
        d.mkdir()
    monkeypatch.setenv("RUDY_OPS", str(ops))
    monkeypatch.setenv("RUDY_VAULT", str(vault))
    monkeypatch.setenv("RUDY_WORKTREE", str(wt))
    monkeypatch.setenv("RUDY_HOME", str(home))
    calls = []

    def fake_chat(
        prompt, *, tier=1, system="", max_tokens=600, json_mode=False, timeout=300
    ):
        calls.append({"prompt": prompt, "system": system, "json": json_mode})
        if json_mode and '"verdict"' in prompt:
            text = json.dumps({"verdict": fake_chat.verdict, "reasons": ["checked"]})
        elif json_mode and '"tickets"' in prompt:
            text = json.dumps({"tickets": fake_chat.plan})
        elif json_mode:
            text = json.dumps({"acceptance": ["a", "b", "c"], "points": 2})
        else:
            text = "## Heading from model\n- point one\n- point two"
        return {"text": text, "in_tokens": 100, "out_tokens": 20}

    fake_chat.verdict = "approve"
    fake_chat.plan = []
    monkeypatch.setattr(company, "CHAT", fake_chat)
    return {"ops": ops, "vault": vault, "wt": wt, "chat": fake_chat, "calls": calls}


def seat(role: str) -> dict:
    return next(s for s in org.seats() if s["role"] == role)


def test_org_has_200_unique_seats_in_two_branches():
    seats = org.seats()
    assert len(seats) == org.TARGET == 200
    assert len({s["id"] for s in seats}) == 200
    assert {s["branch"] for s in seats} == {"Army", "Company"}
    roles = {s["role"] for s in seats}
    assert {
        "CEO",
        "CTO",
        "CPO",
        "COO",
        "General",
        "Red Teamer",
        "Frontend Engineer",
        "QA Lead",
    } <= roles
    assert {s["duty"] for s in seats} <= set(company.duties())
    assert next(s for s in seats if s["role"] == "CTO")["name"] == "Cody.2"


def test_due_staggers_new_seats_and_respects_cadence(env):
    seats, st, now = org.seats(), {}, 1_000_000.0
    assert org.due(seats, st, now) == [] or all(
        s["engine"] not in ("claude", "codex") for s in org.due(seats, st, now)
    )
    later = org.due(
        seats, st, now + 3601
    )  # every runnable seat is due within the first hour
    runnable = [
        s
        for s in seats
        if s["engine"] not in ("claude", "codex") and s["cadence_min"] > 0
    ]
    assert {s["id"] for s in later} == {s["id"] for s in runnable}
    ceo = seat("CEO")
    st[ceo["id"]]["last"] = now + 3601
    assert ceo["id"] not in {s["id"] for s in org.due(seats, st, now + 3700)}
    assert ceo["id"] in {s["id"] for s in org.due(seats, st, now + 3601 + 720 * 60)}


def test_append_entry_newest_first_trims_and_keeps_model_headings_inside(env):
    p = env["vault"] / "Log.md"
    for i in range(5):
        company.append_entry(p, f"e{i}", f"## not a split\nbody {i}", keep=3)
    text = p.read_text(encoding="utf-8")
    assert text.count("\n## ") == 3
    assert text.index("· e4") < text.index("· e3") < text.index("· e2")
    assert "· e1" not in text and "### not a split" in text


def test_ticket_flow_work_review_build_handoff_and_close(env):
    company.seed_company()
    ts = company.tickets()
    assert len(ts) == len(company.SEED) and all(t["status"] == "todo" for t in ts)
    (env["ops"] / "backlog.json").write_text(
        json.dumps([{"id": "T099"}]), encoding="utf-8"
    )

    eng = seat("Platform Engineer")
    st: dict = {}
    assert company.run_seat(eng, st)["ok"]
    t = next(t for t in company.tickets() if t["status"] == "review")
    assert (
        t["squad"] == "platform"
        and t["kind"] == "code"
        and t["assignee"] == eng["name"]
    )
    work = (env["vault"] / "Company" / t["work"]).read_text(encoding="utf-8")
    assert t["id"] in work and "- [ ] " in work

    assert company.run_seat(seat("Platform Lead"), st)["ok"]
    assert (
        company.tickets()[[x["id"] for x in company.tickets()].index(t["id"])]["status"]
        == "build"
    )

    assert company.handoff_builds() == [t["id"]]
    bl = json.loads((env["ops"] / "backlog.json").read_text(encoding="utf-8"))
    assert [x["id"] for x in bl] == ["T099", f"C-{t['id']}"]
    assert "CTO" in bl[1]["prompt"] and "RULES" in bl[1]["prompt"]
    assert bl[1]["owner"] == "cody2" and "Cody.2" in bl[1]["prompt"]
    assert company.handoff_builds() == []  # already handed

    (env["ops"] / "queue").mkdir()
    (env["ops"] / "queue" / f"C-{t['id']}.json").write_text(
        json.dumps({"status": "done"}), encoding="utf-8"
    )
    company.handoff_builds()
    assert next(x for x in company.tickets() if x["id"] == t["id"])["status"] == "done"


def test_handoff_caps_waiting_builds(env):
    for i in range(4):
        t = company.new_ticket(f"build thing {i}", "frontend", "code", 2, ["x"])
        t["status"] = "build"
        company.save_ticket(t)
    assert len(company.handoff_builds()) == company.MAX_BUILDS_WAITING
    assert company.handoff_builds() == []


def test_handoff_never_overwrites_unreadable_backlog(env):
    t = company.new_ticket("build thing", "frontend", "code", 2, ["x"])
    t["status"] = "build"
    company.save_ticket(t)
    bad = r'[{"id": "WR1", "prompt": "bad escape \$0"}'
    (env["ops"] / "backlog.json").write_text(bad, encoding="utf-8")
    assert company.handoff_builds() == []
    assert (env["ops"] / "backlog.json").read_text(encoding="utf-8") == bad


def test_review_rejections_send_ticket_back_then_to_backlog(env):
    env["chat"].verdict = "changes"
    t = company.new_ticket("design the thing", "frontend", "design", 2, ["a"])
    st: dict = {}
    for expected in ("todo", "todo", "backlog"):
        t = next(x for x in company.tickets() if x["id"] == t["id"])
        t["status"] = "review"
        company.save_ticket(t)
        company.run_seat(seat("Design Lead"), st)
        assert (
            next(x for x in company.tickets() if x["id"] == t["id"])["status"]
            == expected
        )
    company.run_seat(seat("Product Manager"), st)  # PM re-refines the backlog ticket
    assert next(x for x in company.tickets() if x["id"] == t["id"])["status"] == "todo"


def test_new_ticket_rejects_reworded_duplicates(env):
    first = company.new_ticket(
        "Build 'Chill Mode' toggle: shift high-load agents to planning/reporting "
        "every 10 minutes when usage >85%",
        "agents",
        "code",
        3,
        ["a"],
    )
    assert first
    # Same idea, reworded, with the model's own id echoed in front.
    assert not company.new_ticket(
        "TK-024: Implement 'Chill Mode' toggle to shift high-load agents to "
        "reporting when usage >85%",
        "agents",
        "code",
        3,
        ["a"],
    )
    # A different page with a similar shape still gets through.
    other = company.new_ticket(
        "TK-099: Render watch freshness on a RUDY Status Board page",
        "frontend",
        "code",
        1,
        ["a"],
    )
    assert other and other["title"].startswith("Render watch")
    # Once the original is done, the idea may come back.
    first["status"] = "done"
    company.save_ticket(first)
    assert company.new_ticket(
        "Implement 'Chill Mode' toggle to shift high-load agents to reporting "
        "when usage >85%",
        "agents",
        "code",
        3,
        ["a"],
    )


def test_plan_sprint_validates_and_dedupes(env):
    company.new_ticket("Existing ticket", "frontend", "code", 2, ["a"])
    env["chat"].plan = [
        {
            "title": "Existing ticket",
            "squad": "frontend",
            "kind": "code",
            "acceptance": ["a"],
        },
        {
            "title": "Bad squad",
            "squad": "marketing",
            "kind": "code",
            "acceptance": ["a"],
        },
        {
            "title": "New widget tray toggle",
            "squad": "Widget",
            "kind": "code",
            "points": 9,
            "acceptance": ["a", "b"],
        },
    ]
    company.run_seat(seat("CPO"), {})
    titles = [t["title"] for t in company.tickets()]
    assert titles.count("Existing ticket") == 1 and "Bad squad" not in titles
    new = next(t for t in company.tickets() if t["title"] == "New widget tray toggle")
    assert new["squad"] == "widget" and new["points"] == 8 and new["status"] == "todo"


def test_plan_sprint_prioritizes_winning_design_drafts(env):
    (env["ops"] / "design_votes.json").write_text(
        json.dumps(
            {
                "D1001-1": {"up": 5, "down": 4},
                "D1001-2": {"up": 3, "down": 0},
                "D1001-3": {"up": 1, "down": 1},
                "D1001-4": {"up": 0, "down": 1},
                "D1001-5": {"up": "invalid", "down": 0},
            }
        ),
        encoding="utf-8",
    )
    company_dir = env["vault"] / "Company"
    company_dir.mkdir()
    (company_dir / "Design Brief.md").write_text(
        "# Design Brief\n\n## Directions\n\n"
        "### Daybook (`daybook`)\nUse ruled evidence rows.\n\n"
        "## Research\nBackground outside the planning brief.\n",
        encoding="utf-8",
    )
    (company_dir / "Design Votes.md").write_text(
        "### D1001-2 · UI design draft: round-1-missions/daybook\n",
        encoding="utf-8",
    )
    env["chat"].plan = [
        {
            "title": "Build Daybook mission rows",
            "squad": "frontend",
            "kind": "code",
            "acceptance": ["Match D1001-2 with ruled evidence rows"],
        }
    ]

    assert company.run_seat(seat("CPO"), {})["ok"]

    prompt = env["calls"][-1]["prompt"]
    assert "D1001-2 (+3) · UI design draft: round-1-missions/daybook" in prompt
    assert prompt.index("D1001-2") < prompt.index("D1001-1")
    assert all(f"D1001-{n}" not in prompt for n in (3, 4, 5))
    assert "Use ruled evidence rows." in prompt
    assert "Background outside the planning brief." not in prompt
    assert any(
        t["acceptance"] == ["Match D1001-2 with ruled evidence rows"]
        for t in company.tickets()
    )


def test_privacy_scan_reports_location_not_value(env):
    wt = env["wt"]
    subprocess.run(["git", "init", "-q", str(wt)], check=True)
    (wt / "leak.py").write_text("ok = 1\nPHONE = '404-555-0199'\n", encoding="utf-8")
    company.run_seat(seat("Privacy Officer"), {})
    out = (env["vault"] / "Company" / "Privacy Scan.md").read_text(encoding="utf-8")
    assert "leak.py:2" in out and "phone" in out and "555-0199" not in out


def test_seat_failure_is_recorded_not_raised(env, monkeypatch):
    def boom(job):
        raise RuntimeError("model down")

    monkeypatch.setitem(company.DUTIES, "ceo_memo", boom)
    st: dict = {}
    r = company.run_seat(seat("CEO"), st)
    assert (
        not r["ok"]
        and st["ceo"]["failures"] == 1
        and "model down" in st["ceo"]["last_error"]
    )


def test_work_runs_due_seats_writes_boards_and_tracks_usage(env, monkeypatch):
    seats = org.seats()
    st = {
        s["id"]: {"last": time.time() - 10 * 86400} for s in seats
    }  # everyone overdue
    org.save_state(st)
    monkeypatch.setitem(
        army.ARMY_DUTIES,
        "run_playbook",
        lambda job: setattr(job, "note", "skipped in test"),
    )
    monkeypatch.setitem(
        studio.STUDIO_DUTIES,
        "run_tests",
        lambda job: setattr(job, "note", "nested pytest skipped"),
    )
    res = company.work(budget_s=120, max_jobs=12)
    assert res["ran"] == 12 and res["due_left"] > 0
    assert (env["vault"] / "Company" / "Sprint Board.md").exists()
    chart = (env["vault"] / "Agents" / "RUDY Org Chart.md").read_text(encoding="utf-8")
    assert "200 bots" in chart and "Company Branch" in chart
    st = org.load_state()
    assert sum(st[s["id"]].get("runs", 0) for s in seats) == 12
    assert not (env["ops"] / "org.lock").exists()
    (env["ops"] / "org.pause").write_text("")
    assert company.work(budget_s=60, max_jobs=5)["ran"] == 0


def test_first_pass_saves_anchors_so_seats_come_due_later(env, monkeypatch):
    t0 = 2_000_000.0
    monkeypatch.setattr(company, "_now", lambda: t0)
    monkeypatch.setattr(org.time, "time", lambda: t0)
    assert company.work(budget_s=30, max_jobs=0)["ran"] == 0
    st = org.load_state()
    assert sum("anchor" in v for v in st.values()) > 150
    later = org.due(org.seats(), st, t0 + 3601)
    assert len(later) > 150


def test_hand_written_tickets_are_normalized_not_fatal(env):
    d = company.tickets_dir()
    d.mkdir(parents=True)
    (d / "TK-020.json").write_text(
        json.dumps(
            {
                "id": "TK-020",
                "title": "Codex ticket",
                "squad": "Frontend",
                "kind": "code",
                "acceptance": ["a"],
                "status": "todo",
            }
        ),
        encoding="utf-8",
    )
    (d / "TK-021.json").write_text(
        json.dumps({"title": "bad squad", "squad": "sales", "kind": "code"}),
        encoding="utf-8",
    )
    (d / "TK-022.json").write_text("{not json", encoding="utf-8")
    ts = company.tickets()
    assert [t["id"] for t in ts] == ["TK-020"]
    assert (
        ts[0]["squad"] == "frontend" and ts[0]["updated"] > 0 and ts[0]["notes"] == []
    )
    assert company.run_seat(seat("Frontend Engineer"), {})["ok"]
    assert company.run_seat(seat("COO"), {})["ok"]


def test_caveman_rules_only_for_tier2_local_text_calls(env, monkeypatch, tmp_path):
    skill = tmp_path / "SKILL.md"
    skill.write_text("# caveman. Respond terse like smart caveman.", encoding="utf-8")
    monkeypatch.setenv("RUDY_CAVEMAN_SKILL", str(skill))
    base = dict(seat("CTO"))
    for engine, json_mode, expect in (("local2", False, True), ("local2", True, False), ("local1", False, False)):
        env["calls"].clear()
        company.Job({**base, "engine": engine}, {}).ask("write a note", "ctx", json_mode=json_mode)
        assert ("smart caveman" in env["calls"][-1]["system"]) is expect, (engine, json_mode)
    monkeypatch.setenv("RUDY_CAVEMAN_SKILL", str(tmp_path / "missing.md"))
    env["calls"].clear()
    company.Job({**base, "engine": "local2"}, {}).ask("write a note", "ctx")
    assert "caveman" not in env["calls"][-1]["system"]
