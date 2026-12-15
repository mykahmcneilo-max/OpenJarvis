from fastapi.testclient import TestClient

from openjarvis.rudy.store import Store


def test_desktop_inspection_omits_preview_metadata(tmp_path, monkeypatch):
    from openjarvis.rudy import server

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    store = Store()
    mid = store.create("fixture.blocked", {"preview_input": True})
    store.update(
        mid, status="blocked", result={"blocker": "Missing dependency", "ctx": {}}
    )
    store.event(
        mid, "blocked", detail={"evidence": "Dependency check failed", "trace": "trace"}
    )

    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    origin = "http://tauri.localhost"
    headers = {"Origin": origin}
    inspection = client.get(f"/api/missions/{mid}", headers=headers)
    assert inspection.status_code == 200
    assert inspection.headers["access-control-allow-origin"] == origin
    assert inspection.json()["playbook_steps"]
    assert inspection.json()["events"][-1]["detail"] == {
        "evidence": "Dependency check failed"
    }
    assert "input" not in inspection.json()
    assert "input" in client.get(f"/api/missions/{mid}").json()

    diagnosis = client.get(f"/api/diagnose/{mid}", headers=headers)
    assert diagnosis.status_code == 200
    assert diagnosis.headers["access-control-allow-origin"] == origin
    assert diagnosis.json()["blocker"] == "Missing dependency"
    assert "evidence" not in diagnosis.json()

    foreign = client.get(
        f"/api/missions/{mid}", headers={"Origin": "https://foreign.test"}
    )
    assert "access-control-allow-origin" not in foreign.headers
    missing = client.get("/api/diagnose/000000000000", headers=headers)
    assert missing.status_code == 404
    assert client.post(f"/api/missions/{mid}/retry", headers=headers).status_code == 403
