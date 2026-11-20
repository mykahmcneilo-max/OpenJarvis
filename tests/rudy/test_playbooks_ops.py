import sqlite3
from contextlib import closing, nullcontext
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from openjarvis.rudy import playbooks_ops as ops
from openjarvis.rudy import runner, store
from openjarvis.rudy.playbooks import PLAYBOOKS

NOW = datetime.fromisoformat("2026-11-19T17:29:00+00:00")


@pytest.fixture
def run(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(ops, "_now", lambda: NOW)
    db = store.Store(tmp_path / "missions.db")

    def run_playbook(name):
        return runner.run(db, db.create(name, {}), PLAYBOOKS)

    return run_playbook


@pytest.mark.parametrize(
    ("report", "status"),
    [
        ("> Checked 2026-11-18T15:29-05:00", "done"),
        ("> Checked 2026-11-18T10:29-05:00", "blocked"),
        ("Checked invalid", "blocked"),
        (None, "blocked"),
    ],
)
def test_report_freshness(run, tmp_path, monkeypatch, report, status):
    path = tmp_path / "report.md"
    monkeypatch.setattr(ops, "REPORT", path)
    if report is not None:
        path.write_text(report, encoding="utf-8")
    mission = run("school.report_freshness")
    assert mission["status"] == status
    if status == "blocked":
        assert "school heartbeat stale" in mission["result"]["blocker"]


def test_next_events(run, tmp_path, monkeypatch):
    path = tmp_path / "knowledge # test.db"
    monkeypatch.setattr(ops, "KNOWLEDGE_DB", path)
    soon = "2026-11-19T10:30:00-07:00"
    later = (NOW + timedelta(hours=1)).isoformat()
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE knowledge_chunks "
            "(title, timestamp, source, chunk_index, deleted_at)"
        )
        db.executemany(
            "INSERT INTO knowledge_chunks VALUES (?, ?, ?, ?, ?)",
            [
                ("Later", later, "gcalendar", 0, None),
                ("Meet test@example.invalid", soon, "gcalendar", 0, None),
                ("Duplicate chunk", soon, "gcalendar", 1, None),
                ("Removed", soon, "gcalendar", 0, 1),
                ("Mail", soon, "gmail", 0, None),
                ("Past", "2026-11-19T17:28:59Z", "gcalendar", 0, None),
                (
                    "Too far",
                    (NOW + timedelta(days=3)).isoformat(),
                    "gcalendar",
                    0,
                    None,
                ),
            ],
        )

    connect = sqlite3.connect

    def read_only(database, **kwargs):
        assert database == f"{path.as_uri()}?mode=ro"
        assert kwargs == {"uri": True}
        return connect(database, **kwargs)

    monkeypatch.setattr(ops.sqlite3, "connect", read_only)
    mission = run("calendar.next_events")
    assert mission["status"] == "done"
    assert mission["result"]["output"] == [
        {"title": "Meet [redacted]", "start": soon},
        {"title": "Later", "start": later},
    ]


@pytest.mark.parametrize(
    ("status", "evidence"), [(200, None), (503, "HTTP 503"), (None, "TimeoutError")]
)
def test_health(run, monkeypatch, status, evidence):
    class Connection:
        def __init__(self, host, port, *, timeout):
            assert (host, port, timeout) == ("127.0.0.1", 8000, 3)

        def request(self, method, path):
            assert (method, path) == ("GET", "/health")
            if status is None:
                raise TimeoutError

        def getresponse(self):
            return nullcontext(SimpleNamespace(status=status))

        def close(self):
            pass

    monkeypatch.setattr(ops, "HTTPConnection", Connection)
    mission = run("reliability.jarvis_health")
    if evidence:
        assert mission["status"] == "blocked"
        assert evidence in mission["result"]["blocker"]
    else:
        assert mission["status"] == "done"
        assert mission["result"]["output"] == 200


def test_stale_check_reuses_one_incident_and_recovers_it(run, tmp_path, monkeypatch):
    from openjarvis.rudy import army

    path = tmp_path / "report.md"
    monkeypatch.setattr(ops, "REPORT", path)
    monkeypatch.setattr(army, "_army_log", lambda *a, **k: None)
    path.write_text("> Checked 2026-11-17T10:29-05:00", encoding="utf-8")
    job = SimpleNamespace(
        seat={"id": "ops-runner-01", "params": {"cycle": ["school.report_freshness"]}},
        rec={}, note="",
    )
    for hour in range(3):
        monkeypatch.setattr(army, "_now", lambda h=hour: 1_000_000 + h * 3600)
        army.duty_run_playbook(job)
    db = store.Store()
    rows = db.missions()
    assert len(rows) == 1 and rows[0]["status"] == "blocked"
    path.write_text("> Checked 2026-11-19T10:29-05:00", encoding="utf-8")
    monkeypatch.setattr(army, "_now", lambda: 1_000_000 + 4 * 3600)
    army.duty_run_playbook(job)
    rows = db.missions()
    assert len(rows) == 1 and rows[0]["status"] == "done"
