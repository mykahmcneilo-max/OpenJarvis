from fastapi.testclient import TestClient


def test_rudy_request_plans_through_a_user_facing_lead(tmp_path, monkeypatch):
    from openjarvis.rudy import rank, server

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    path = "/api/rudy/request"
    assert client.post(path, json={"text": "research my TikTok saves for map ideas"}).status_code == 403
    hdr = {"X-RUDY-Token": server.TOKEN}
    assert client.post(path, json={"text": "  "}, headers=hdr).status_code == 400
    r = client.post(path, json={"text": "research my TikTok saves for map ideas"}, headers=hdr)
    assert r.status_code == 200, r.text
    body = r.json()
    assert rank.by_id()[body["lead"]]["user_facing"]
    assert body["gate"] == "pending" and len(body["aspects"]) >= 2 and body["teams"]


def test_desktop_app_may_send_rudy_orders_cross_origin(tmp_path, monkeypatch):
    from openjarvis.rudy import server

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    origin = next(iter(server.COMMAND_ORIGINS))
    pre = client.options("/api/rudy/request", headers={"Origin": origin, "Access-Control-Request-Method": "POST",
                                                      "Access-Control-Request-Headers": "content-type,x-rudy-token"})
    assert pre.status_code == 200 and pre.headers["access-control-allow-origin"] == origin
    r = client.post("/api/rudy/request", json={"text": "fix the minimap overlap bug"},
                    headers={"Origin": origin, "X-RUDY-Token": server.TOKEN})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == origin
    assert client.post("/api/rudy/request", json={"text": "fix it now please"},
                       headers={"Origin": "https://foreign.test", "X-RUDY-Token": server.TOKEN}).status_code == 403


def test_approving_a_plan_starts_one_mission_per_aspect(tmp_path, monkeypatch):
    from openjarvis.rudy import server

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    started = []
    monkeypatch.setattr(server._router, "_enqueue", started.append)
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    hdr = {"X-RUDY-Token": server.TOKEN}
    plan = client.post("/api/rudy/request", json={"text": "research my TikTok saves for map ideas"}, headers=hdr).json()
    assert client.post(f"/api/rudy/request/{plan['id']}/approve").status_code == 403  # token required
    r = client.post(f"/api/rudy/request/{plan['id']}/approve", headers=hdr)
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["missions"]) == len(plan["aspects"]) == len(started)
    again = client.post(f"/api/rudy/request/{plan['id']}/approve", headers=hdr).json()
    assert again["missions"] == body["missions"]  # idempotent: same missions, nothing duplicated
    assert client.post("/api/rudy/request/RM-00000000-999/approve", headers=hdr).status_code == 404
