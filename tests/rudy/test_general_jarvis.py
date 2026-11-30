"""Merge phase 7: /rudy/general routes a General order to the Jarvis agent (mock engine only)."""

from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

PREFIX = "/v1/rudy"


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    from openjarvis.rudy import router
    from openjarvis.server import approval_routes
    from openjarvis.tools.approval_store import ApprovalStore

    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(approval_routes, "_store", ApprovalStore(str(tmp_path / "approvals.db")))
    app = FastAPI()
    app.include_router(router.create_rudy_router(guard=router.make_guard(PREFIX)), prefix=PREFIX)
    app.include_router(approval_routes.router)
    app.state.engine = MagicMock()
    app.state.engine.generate.return_value = {"content": "Hello from Jarvis", "usage": {}}
    app.state.model = "mock-model"
    client = TestClient(app, base_url="http://127.0.0.1:8000")
    return client, app, tmp_path


def _tok(client):
    from openjarvis.rudy import router

    return {"Origin": "http://tauri.localhost", "X-RUDY-Token": router.TOKEN}


def test_plain_order_runs_on_jarvis_and_returns_mission_id(ctx):
    client, app, _ = ctx
    r = client.post(f"{PREFIX}/rudy/general", json={"text": "what is the capital of France"}, headers=_tok(client))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["gate"] == "auto" and body["answer"] == "Hello from Jarvis"
    app.state.engine.generate.assert_called_once()
    assert app.state.engine.generate.call_args.kwargs["model"] == "mock-model"
    m = client.get(f"{PREFIX}/missions/{body['id']}").json()
    assert m["playbook"] == "jarvis.general" and m["status"] == "done"


def test_outbound_order_waits_for_approval_bell(ctx):
    client, app, _ = ctx
    r = client.post(
        f"{PREFIX}/rudy/general",
        json={"text": "draft and send an email to my professor about the deadline"},
        headers=_tok(client),
    )
    body = r.json()
    assert body["gate"] == "pending" and body["approval_id"]
    app.state.engine.generate.assert_not_called()
    pending = client.get("/v1/approvals/pending").json()["actions"]
    assert [a["id"] for a in pending] == [body["approval_id"]]
    # not approved yet: continue does nothing
    c = client.post(f"{PREFIX}/rudy/general/{body['id']}/continue", headers=_tok(client)).json()
    assert c["gate"] == "pending"
    app.state.engine.generate.assert_not_called()
    assert client.post(f"/v1/approvals/{body['approval_id']}/approve").status_code == 200
    c = client.post(f"{PREFIX}/rudy/general/{body['id']}/continue", headers=_tok(client)).json()
    assert c["gate"] == "approved" and c["answer"] == "Hello from Jarvis"
    app.state.engine.generate.assert_called_once()


def test_denied_outbound_order_is_cancelled(ctx):
    client, app, _ = ctx
    body = client.post(
        f"{PREFIX}/rudy/general", json={"text": "email my professor and send it"}, headers=_tok(client)
    ).json()
    assert body["gate"] == "pending"
    client.post(f"/v1/approvals/{body['approval_id']}/deny")
    c = client.post(f"{PREFIX}/rudy/general/{body['id']}/continue", headers=_tok(client)).json()
    assert c["gate"] == "denied"
    app.state.engine.generate.assert_not_called()
    assert client.get(f"{PREFIX}/missions/{body['id']}").json()["status"] == "cancelled"


def test_rejects_bad_text_and_missing_token(ctx):
    client, _, _ = ctx
    assert client.post(f"{PREFIX}/rudy/general", json={"text": "  "}, headers=_tok(client)).status_code == 400
    assert client.post(f"{PREFIX}/rudy/general", json={"text": "hi"}).status_code == 403


def test_engine_failure_ends_blocked(ctx):
    client, app, _ = ctx
    app.state.engine.generate.side_effect = RuntimeError("boom")
    r = client.post(f"{PREFIX}/rudy/general", json={"text": "hello there"}, headers=_tok(client))
    assert r.status_code == 502
    ms = client.get(f"{PREFIX}/missions").json()
    assert any(m["playbook"] == "jarvis.general" and m["status"] == "blocked" for m in ms)
