import os
import sqlite3
from contextlib import closing
from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient


def test_intelligence_reads_vault_and_local_calendar(tmp_path, monkeypatch):
    from openjarvis.rudy import playbooks_ops, server

    vault = tmp_path / "vault"
    monkeypatch.setenv("RUDY_VAULT", str(vault))
    calendar = tmp_path / "knowledge.db"
    monkeypatch.setattr(playbooks_ops, "KNOWLEDGE_DB", calendar)
    now = datetime(2026, 11, 19, 15, tzinfo=timezone.utc)
    monkeypatch.setattr(playbooks_ops, "_now", lambda: now)

    def note(relative, content="private note body"):
        target = vault / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        return target

    note("Study/KSU/Daily Deadline Report.md", "Checked 2026-11-19T09:00-05:00")
    today = date.today()
    note("Study/Assignments.md", f"| Essay | History | {today} | todo |\n"
         f"| Quiz | History | {today} | done |\n"
         f"| Paper | History | {today + timedelta(days=8)} | todo |\n")
    older = note("Research/TikTok Intel/Older.md")
    os.utime(older, (now.timestamp() - 3600, now.timestamp() - 3600))
    newest = note("Research/TikTok Intel/Newest.md")
    os.utime(newest, (now.timestamp(), now.timestamp()))
    note("Research/Scout Feed/Pick.md")
    note("Agents/Army/Ops.md")
    note("Research/AI Tooling/RUDY Repo Dispositions (draft).md")
    with closing(sqlite3.connect(calendar)) as db, db:
        db.execute("CREATE TABLE knowledge_chunks "
                   "(title, timestamp, source, chunk_index, deleted_at)")
        db.execute("INSERT INTO knowledge_chunks VALUES (?, ?, 'gcalendar', 0, NULL)",
                   ("Study session", (now + timedelta(hours=1)).isoformat()))
    with closing(sqlite3.connect(tmp_path / "sync_state.db")) as db, db:
        db.execute("CREATE TABLE sync_state (connector_id, last_sync)")
        db.execute("INSERT INTO sync_state VALUES ('gcalendar', ?)", (now.isoformat(),))

    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    path = "/api/intelligence"
    response = client.get(path, headers={"Origin": "http://tauri.localhost"})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://tauri.localhost"
    assert response.headers["cache-control"] == "no-store"
    assert client.get(path, headers={"Origin": "https://foreign.test"}).status_code == 403
    assert client.post(path).status_code == 403
    data = response.json()
    assert [pick["title"] for pick in data["research"][0]["picks"]] == ["Newest", "Older"]
    assert data["school"]["checked"] == "2026-11-19T14:00:00+00:00"
    assert data["school"]["due"] == 1
    assert data["calendar"]["events"][0]["title"] == "Study session"
    assert data["calendar"]["note"]["note"] == "Agents/Army/Ops.md"
    assert next(s for s in data["sources"] if s["name"] == "Google Calendar")["last_success"] == now.isoformat()
    assert data["reports"][0]["title"] == "Ops"
    assert data["evaluations"][0]["title"] == "RUDY Repo Dispositions (draft)"
    assert "private note body" not in response.text


def test_intelligence_reports_missing_sources_without_creating_databases(tmp_path, monkeypatch):
    from openjarvis.rudy import playbooks_ops
    from openjarvis.rudy.intelligence import build_intelligence

    monkeypatch.setenv("RUDY_VAULT", str(tmp_path))
    monkeypatch.setattr(playbooks_ops, "KNOWLEDGE_DB", tmp_path / "missing.db")
    data = build_intelligence()
    assert data["school"]["due"] is None
    assert data["calendar"]["events"] is None
    assert all(source["last_success"] is None for source in data["sources"])
    assert list(tmp_path.iterdir()) == []
