"""create_rudy_router(): the RUDY API as an importable router, plus its route-scoped guard."""

import subprocess
import sys

from fastapi import FastAPI
from fastapi.testclient import TestClient

PREFIX = "/v1/rudy"


def _client(tmp_path, monkeypatch, guarded=True):
    from openjarvis.rudy import router

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    app = FastAPI()
    guard = router.make_guard(PREFIX) if guarded else None
    app.include_router(router.create_rudy_router(guard=guard), prefix=PREFIX)
    return TestClient(app, base_url="http://127.0.0.1:8000"), router


def test_importing_router_starts_no_background_threads():
    code = (
        "import threading;from openjarvis.rudy import router;"
        "print([t.name for t in threading.enumerate() if t.name.startswith('rudy-')])"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"


def test_router_serves_reads_under_any_prefix(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert client.get(f"{PREFIX}/missions").status_code == 200
    assert client.get(f"{PREFIX}/routes").status_code == 200
    assert client.get("/api/missions").status_code == 404


def test_guard_rejects_foreign_host(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert client.get(f"{PREFIX}/missions", headers={"Host": "evil.test"}).status_code == 403


def test_guard_mutations_need_token_and_same_origin(tmp_path, monkeypatch):
    client, router = _client(tmp_path, monkeypatch)
    url = f"{PREFIX}/stop"
    assert client.post(url, json={"on": False}).status_code == 403
    token = {"X-RUDY-Token": router.TOKEN}
    assert client.post(url, json={"on": False}, headers=token).status_code == 200
    foreign = {**token, "Origin": "https://evil.test"}
    assert client.post(url, json={"on": False}, headers=foreign).status_code == 403
    # a desktop origin is NOT enough for a non-operator route
    desktop = {**token, "Origin": "http://tauri.localhost"}
    assert client.post(url, json={"on": False}, headers=desktop).status_code == 403


def test_guard_desktop_origin_may_post_orders_with_token(tmp_path, monkeypatch):
    client, router = _client(tmp_path, monkeypatch)
    h = {"Origin": "http://tauri.localhost"}
    assert client.post(f"{PREFIX}/rudy/request", json={"text": "x"}, headers=h).status_code == 403
    r = client.post(f"{PREFIX}/rudy/request", json={"text": ""}, headers={**h, "X-RUDY-Token": router.TOKEN})
    assert r.status_code == 400  # past the guard, rejected by validation


def test_operator_token_only_for_desktop_origin(tmp_path, monkeypatch):
    client, router = _client(tmp_path, monkeypatch)
    url = f"{PREFIX}/command/operator-token"
    assert client.get(url).status_code == 403
    assert client.get(url, headers={"Origin": "https://evil.test"}).status_code == 403
    ok = client.get(url, headers={"Origin": "http://tauri.localhost"})
    assert ok.json() == {"token": router.TOKEN}


def test_intelligence_refuses_foreign_origin(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    assert client.get(f"{PREFIX}/intelligence", headers={"Origin": "https://evil.test"}).status_code == 403
