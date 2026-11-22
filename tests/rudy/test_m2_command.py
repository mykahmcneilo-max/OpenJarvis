"""M2 acceptance tests through the preview's mission endpoints."""

import hashlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from openjarvis.rudy import playbooks, runner, server
from openjarvis.rudy.store import BLOCKED_DEMO, Store


@pytest.fixture
def command(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    return TestClient(
        server.app,
        base_url=f"http://127.0.0.1:{server.PORT}",
        headers={"X-RUDY-Token": server.TOKEN},
    )


@pytest.mark.parametrize("count", [0, 13])
def test_school_result_matches_verified_count(command, tmp_path, monkeypatch, count):
    monkeypatch.setattr(playbooks, "VAULT", tmp_path)
    study = tmp_path / "Study"
    (study / "KSU").mkdir(parents=True)
    checked = "2026-11-19T07:03+00:00"
    (study / "KSU" / "Daily Deadline Report.md").write_text(
        f"**Checked {checked}**\n", encoding="utf-8"
    )
    due = date.today() + timedelta(days=1)
    (study / "Assignments.md").write_text(
        "".join(f"| Task {i} | Class | {due} | Open |\n" for i in range(count))
        + f"| Finished | Class | {due} | Done |\n",
        encoding="utf-8",
    )
    st = Store()
    mid = st.create("school.assignments_due", {"days": 7})
    mission = runner.run(st, mid, playbooks.PLAYBOOKS)
    expected = {
        "answer": "\n".join(f"{due} Task {i} (Class)" for i in range(count))
        or "Nothing due in the window.",
        "source": "Study/Assignments.md",
        "report_checked": checked,
        "item_count": count,
    }
    assert mission["status"] == "done"
    assert mission["result"]["output"] == expected
    verify = next(e for e in st.events(mid) if e["kind"] == "verify")
    assert verify["detail"]["reason"] == (
        f"{count} items from Study/Assignments.md, report checked {checked}"
    )
    path = f"/api/missions/{mid}"
    with command:
        assert command.get(path).json()["result"] == {"output": expected}
        legacy_ctx = dict(mission["result"]["ctx"])
        legacy_ctx.pop("school_result")
        st.update(mid, result={"ctx": legacy_ctx, "output": "Legacy answer"})
        assert command.get(path).json()["result"] == {"output": expected}
        assert st.get(mid)["result"]["output"] == "Legacy answer"


def test_normalized_asks_share_a_mission_and_queue_entry_by_day(command, monkeypatch):
    class FixedDate(date):
        current = date(2026, 11, 19)

        @classmethod
        def today(cls):
            return cls.current

    queued = []
    monkeypatch.setattr(server._router, "date", FixedDate)
    monkeypatch.setattr(server._router, "ASK_JOBS", set())
    monkeypatch.setattr(server._router, "_enqueue", queued.append)

    def ask(text, days=7):
        response = command.post(
            "/api/missions",
            json={"playbook": "school.assignments_due", "input": {"days": days}, "ask": text},
        )
        assert response.status_code == 200
        return response.json()["id"]

    with command:
        st = Store()
        previous_digest = hashlib.sha256(b"what assignments are due?").hexdigest()
        legacy = st.create(
            "school.assignments_due",
            {"days": 7},
            idem_key=f"ask:{FixedDate.today()}:school.assignments_due:{previous_digest}",
        )
        st.db.close()
        first = ask("What assignments are due?")
        assert first == legacy
        assert ask("  WHAT\tassignments are  due?  ") == first
        shorter = ask("What assignments are due?", days=1)
        assert ask("What assignments are due?", days=1) == shorter
        assert command.get(f"/api/missions/{shorter}").json()["input"] == {"days": 1}
        other = ask("Which assignments are overdue?")
        FixedDate.current += timedelta(days=1)
        tomorrow = ask("What assignments are due?")
        assert len({first, shorter, other, tomorrow}) == 4
        assert queued == [first, shorter, other, tomorrow]
        assert sum(e["kind"] == "queued" for e in Store().events(first)) == 1


def test_m2_demo_rows_survive_both_mission_limits_and_restarts(
    command, tmp_path, monkeypatch
):
    fixed = tmp_path / "fixed.txt"
    fixed.touch()
    monkeypatch.setattr(playbooks, "FIX_FILE", fixed)
    st = Store()
    school = st.create("school.assignments_due", {})
    st.update(school, status="done", created=0)
    newer_school = st.create("school.assignments_due", {})
    st.update(newer_school, status="done")
    for _ in range(205):
        st.create("fixture.broken_route", {})

    with command:
        rows = command.get("/api/missions").json()
        assert len(rows) == 200
        demo = next(m for m in rows if m["playbook"] == BLOCKED_DEMO)
        assert {m["id"] for m in rows[:40] if m["pinned"]} == {school, demo["id"]}
        assert demo["status"] == "blocked"
        mid = demo["id"]
        diagnosis = command.get(f"/api/diagnose/{mid}").json()
        assert diagnosis["failed_step"] == "check simulated connector dependency"
        assert diagnosis["blocker"] == playbooks.BLOCKED_DEMO_REASON
        for action in ("retry", "cancel"):
            response = command.post(f"/api/missions/{mid}/{action}", json={})
            assert response.status_code == 409

    with command:
        rows = command.get("/api/missions").json()
        assert [m["id"] for m in rows if m["playbook"] == BLOCKED_DEMO] == [mid]
        assert command.get(f"/api/missions/{mid}").json()["status"] == "blocked"
