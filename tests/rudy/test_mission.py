"""Armory (ready-made first) and Mission Control (plan, grade, re-plan, picture)."""

from __future__ import annotations

import json

import pytest

from openjarvis.rudy import company, mission, org


@pytest.fixture()
def env(tmp_path, monkeypatch):
    ops, vault, wt, home, uhome = (
        tmp_path / x for x in ("ops", "vault", "wt", "home", "user")
    )
    for d in (ops, vault, wt, home, uhome):
        d.mkdir()
    for k, v in (
        ("RUDY_OPS", ops),
        ("RUDY_VAULT", vault),
        ("RUDY_WORKTREE", wt),
        ("RUDY_HOME", home),
        ("USERPROFILE", uhome),
        ("HOME", uhome),
    ):
        monkeypatch.setenv(k, str(v))
    shared = tmp_path / "shared-tools"
    (shared / "library" / "affaan-m__ECC").mkdir(parents=True)
    (shared / "library" / "affaan-m__ECC" / "README.md").write_text(
        "ECC: team agent orchestration, devfleet parallel worktrees, swarm of coding agents",
        encoding="utf-8",
    )
    (shared / "catalog.json").write_text(
        json.dumps(
            {
                "tools": [
                    {
                        "name": "playwright-cli",
                        "category": "browser",
                        "note": "scrape and screenshot web apps",
                    },
                    {
                        "name": "ccusage",
                        "category": "usage",
                        "note": "usage meter for Claude Code tokens",
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    tik = vault / "Research" / "TikTok Intel"
    tik.mkdir(parents=True)
    (tik / "Agent swarm in Claude Code - 1.md").write_text(
        "---\nscore: 9\n---\nRun a swarm of parallel subagents with worktrees https://www.tiktok.com/@x/video/1",
        encoding="utf-8",
    )
    (vault / "Agents").mkdir()
    (vault / "Agents" / "RUDY Directives.md").write_text(
        "| # | Direction | Owner | Pipeline | Status |\n|---|---|---|---|---|\n"
        "| D-011 | A team studying AI swarm repos | General | Swarm Lab | 🟢 running |\n"
        "| D-004 | Save transcripts | HQ | hook | ✅ live |\n",
        encoding="utf-8",
    )

    def fake_chat(
        prompt, *, tier=1, system="", max_tokens=600, json_mode=False, timeout=300
    ):
        if '"matches"' in prompt:
            text = json.dumps(
                {"matches": [{"n": 0, "fit": "high", "how": "reuse its orchestration"}]}
            )
        elif '"goal"' in prompt:
            text = json.dumps(
                {
                    "goal": 4,
                    "reuse": 2,
                    "speed": 5,
                    "quality": 3,
                    "verdict": "ok",
                    "faster_way": "use ECC devfleet",
                }
            )
        else:
            text = "Missions:\n- M1 start from ECC\nDefinition of done: works"
        return {"text": text, "in_tokens": 50, "out_tokens": 10}

    monkeypatch.setattr(company, "CHAT", fake_chat)
    return {"ops": ops, "vault": vault, "shared": shared}


def seat(role: str) -> dict:
    return next(s for s in org.seats() if s["role"] == role)


def test_org_still_200_with_armory_and_mission_control():
    seats = org.seats()
    assert len(seats) == 200
    depts = {s["department"] for s in seats}
    assert {"Armory", "Mission Control"} <= depts
    assert {s["duty"] for s in seats} <= set(company.duties())


def test_index_and_search_rank_ready_made_matches(env):
    items = mission.build_index()
    kinds = {i["kind"].split("/")[0] for i in items}
    assert {"catalog", "repo", "tiktok"} <= kinds
    top = mission.search("swarm of parallel agents with worktrees", 3)
    assert top and top[0]["name"] in ("affaan-m__ECC", "Agent swarm in Claude Code - 1")
    assert mission.search("zzzz qqqq") == []


def test_reuse_scan_matches_ticket_and_replan_applies_it(env):
    mission.build_index()
    t = company.new_ticket(
        "Swarm of parallel agents in worktrees",
        "agents",
        "code",
        2,
        ["runs agents in parallel"],
    )
    st: dict = {}
    assert company.run_seat(seat("Reuse Scout"), st)["ok"]
    reg = json.loads(mission.reuse_path().read_text(encoding="utf-8"))
    assert reg[t["id"]]["matches"][0]["fit"] == "high"
    t2 = next(x for x in company.tickets() if x["id"] == t["id"])
    assert t2["reuse"] and "Armory" in t2["notes"][-1]
    assert "Reuse Register" in str(list((env["vault"] / "Agents").glob("*.md")))

    assert company.run_seat(seat("Re-planner"), st)["ok"]
    t3 = next(x for x in company.tickets() if x["id"] == t["id"])
    assert (
        any(a.startswith("Builds on ") for a in t3["acceptance"])
        and "RE-PLAN" in t3["notes"][-1]
    )
    assert json.loads(mission.reuse_path().read_text(encoding="utf-8"))[t["id"]][
        "applied"
    ]
    assert company.run_seat(seat("Re-planner"), st)[
        "ok"
    ]  # nothing left: no double re-plan
    assert (
        sum(
            "RE-PLAN" in n
            for n in next(x for x in company.tickets() if x["id"] == t["id"])["notes"]
        )
        == 1
    )


def test_mission_plan_only_for_open_directives(env):
    mission.build_index()
    assert [d["id"] for d in mission.directives()] == ["D-011", "D-004"]
    company.run_seat(seat("Mission Planner"), {})
    assert (mission.mc_dir() / "D-011.md").exists() and not (
        mission.mc_dir() / "D-004.md"
    ).exists()
    assert "ECC" in (mission.mc_dir() / "D-011.md").read_text(encoding="utf-8")


def test_grade_finished_codex_task_once(env):
    q = env["ops"] / "queue"
    q.mkdir()
    rep = env["ops"] / "T050.report.md"
    rep.write_text("Wrote Swarm Patterns.md and 3 backlog items.", encoding="utf-8")
    (q / "T050.json").write_text(
        json.dumps(
            {
                "id": "T050",
                "title": "Swarm Lab",
                "status": "done",
                "report": str(rep),
                "prompt": "study swarms",
                "started": 0,
            }
        ),
        encoding="utf-8",
    )
    company.run_seat(seat("Grader"), {})
    g = json.loads(mission.grades_path().read_text(encoding="utf-8"))["T050"]
    assert g["overall"] == 3.5 and g["faster_way"] == "use ECC devfleet"
    assert "T050" in (mission.mc_dir() / "Grades.md").read_text(encoding="utf-8")
    assert company.run_seat(seat("Grader"), {})["note"] == "nothing new to grade"


def test_picture_shows_turnaround_reuse_and_directives(env):
    mission.build_index()
    company.run_seat(seat("Quartermaster"), {})
    company.run_seat(seat("Mission Commander"), {})
    pic = (mission.mc_dir() / "Picture.md").read_text(encoding="utf-8")
    assert "Turnaround" in pic and "D-011" in pic and "matched by the Armory: 1" in pic
