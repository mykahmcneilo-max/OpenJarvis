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
