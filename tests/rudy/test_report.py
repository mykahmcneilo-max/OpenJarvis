from __future__ import annotations

import json

from openjarvis.rudy.report import build_report
from openjarvis.rudy.store import Store


def test_report_merges_missions_dispatch_and_usage(tmp_path):
    db = tmp_path / "rudy.db"
    store = Store(db)
    worker = "intel-2 (cartographer)"
    mid = store.create("cartographer", {}, department="intelligence", worker=worker)
    store.update(mid, status="working", step=1, used_tokens=37)
    finished = store.create("cartographer", {}, department="intelligence", worker=worker)
    store.update(finished, status="done", used_tokens=5)
    store.db.close()
    db_before = db.read_bytes()

    queue = tmp_path / "queue"
    queue.mkdir()
    queued = {"id": "T044", "owner": "cody", "title": "Build report", "prompt": "private prompt"}
    (queue / "T044.json").write_text(json.dumps(queued | {"status": "running"}))
    (tmp_path / "backlog.json").write_text(json.dumps([queued, {"id": "T045", "title": "Widget"}]))
    (tmp_path / "duty.json").write_text('{"cody": {"status": "on"}}')
    (tmp_path / "watch.last").write_text("2026-11-19 07:28:43 1 notes")
    (tmp_path / "RUDY Status Board.md").write_text(
        "Updated 2026-11-19 07:29\n| Cody.1 limits | active | 5-hour 4.0% / weekly 63.0% |\n"
    )

    note = tmp_path / "RUDY Report.md"
    data, markdown = build_report(state_dir=tmp_path, db_path=db, note_path=note)
    teams = {team["id"]: team for team in data["teams"]}
    assert len(teams) == 16
    assert teams["finance"]["member_count"] == 0
    cartographer = next(m for m in teams["intelligence"]["members"] if m["name"] == worker)
    mission, = cartographer["missions"]
    assert mission["id"] == mid
    assert mission["step"] == 2
    assert mission["progress_pct"] == round(100 / mission["total_steps"], 1)
    assert mission["goal"].startswith("M1")
    assert cartographer["usage"]["local_tokens"] == 42
    assert data["usage"]["local_tokens"] == 42
    cody = next(m for m in teams["command"]["members"] if m["name"] == "Cody.1")
    assert cody["missions"][0]["id"] == "T044"
    assert cody["missions"][0]["progress_pct"] is None
    lim = cody["usage"]["limit_pct_used"]
    assert (lim["five_hour"], lim["weekly"]) == (4.0, 63.0) and "checked_at" in lim
    assert [task["id"] for task in data["backlog"]] == ["T045"]
    assert data["watch_last"].endswith("1 notes")
    assert "private prompt" not in json.dumps(data)
    assert note.read_text(encoding="utf-8") == markdown
    assert db.read_bytes() == db_before


def test_report_handles_missing_store_and_bad_queue_record(tmp_path):
    db = tmp_path / "missing.db"
    queue = tmp_path / "queue"
    queue.mkdir()
    (queue / "partial.json").write_text("{")
    data, markdown = build_report(
        state_dir=tmp_path, db_path=db, note_path=tmp_path / "report.md"
    )
    assert data["usage"]["local_tokens"] is None
    assert data["queue"] == []
    assert "partial.json unavailable" in markdown
    assert "Mission store unavailable" in markdown
    assert not db.exists()


def test_report_api_uses_existing_get_guard(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from openjarvis.rudy import server

    note = tmp_path / "report.md"
    monkeypatch.setattr(
        server._router,
        "build_report",
        lambda **kwargs: build_report(
            state_dir=tmp_path, db_path=tmp_path / "missing.db", note_path=note, **kwargs
        ),
    )
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    assert client.get("/api/report", headers={"Host": "foreign.test"}).status_code == 403
    assert not note.exists()
    response = client.get("/api/report", headers={"Origin": "http://tauri.localhost"})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://tauri.localhost"
    assert response.json()["markdown"]
    assert not note.exists()
    foreign = client.get("/api/report", headers={"Origin": "https://foreign.test"})
    assert "access-control-allow-origin" not in foreign.headers
    token_page = client.get("/", headers={"Origin": "http://tauri.localhost"})
    assert "access-control-allow-origin" not in token_page.headers
