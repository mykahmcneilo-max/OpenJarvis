from fastapi.testclient import TestClient


def test_desktop_operator_reuses_preview_token_with_narrow_cors(tmp_path, monkeypatch):
    from openjarvis.rudy import server
    from openjarvis.rudy.store import Store

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    origin = "http://tauri.localhost"
    desktop = {"Origin": origin}
    token_path = "/api/command/operator-token"
    assert client.get(token_path).status_code == 403
    assert client.get(token_path, headers={"Origin": "https://foreign.test"}).status_code == 403

    session = client.get(token_path, headers=desktop)
    assert session.headers["cache-control"] == "no-store"
    assert session.headers["access-control-allow-origin"] == origin
    token = session.json()["token"]
    assert token == server.TOKEN

    store = Store()
    mid = store.create("fixture.blocked", {})
    path = f"/api/missions/{mid}/cancel"
    preflight = client.options(
        path,
        headers={
            **desktop,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-rudy-token",
        },
    )
    assert preflight.headers["access-control-allow-origin"] == origin
    assert preflight.headers["access-control-allow-methods"] == "POST"
    assert client.post(path, headers=desktop).status_code == 403
    authorized = {**desktop, "X-RUDY-Token": token}
    assert client.post("/api/missions", headers=authorized, json={}).status_code == 403
    response = client.post(path, headers=authorized, json={})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert store.get(mid)["status"] == "cancelled"


def test_desktop_inspection_projects_school_provenance_and_operator_capabilities(
    tmp_path, monkeypatch
):
    from openjarvis.rudy import server
    from openjarvis.rudy.store import Store

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    store = Store()
    mid = store.create("school.assignments_due", {})
    store.update(
        mid,
        status="done",
        result={
            "output": "Assignments",
            "ctx": {"source": "Study/tracker.md", "report_checked": "2026-11-19"},
        },
    )
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    response = client.get(
        f"/api/missions/{mid}", headers={"Origin": "http://tauri.localhost"}
    )
    assert response.status_code == 200
    detail = response.json()
    assert detail["result"] == {
        "output": "Assignments",
        "source": "Study/tracker.md",
        "date": "2026-11-19",
    }
    assert detail["operator_actions"] == ["cancel", "retry"]


def test_api_creates_missions_for_playbooks_without_a_fixed_worker(tmp_path, monkeypatch):
    from openjarvis.rudy import server

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(server._router, "_enqueue", lambda mid: None)
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    r = client.post("/api/missions", headers={"X-RUDY-Token": server.TOKEN},
                    json={"playbook": "reliability.jarvis_health", "idem": "t-health"})
    assert r.status_code == 200, r.text
