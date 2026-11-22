"""Guarded preview controls and durable runner checkpoints."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from openjarvis.rudy import llm, runner, server
from openjarvis.rudy.org import seats


@pytest.fixture
def controls(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(runner.time, "sleep", lambda _: None)
    jobs = []
    monkeypatch.setattr(server._router, "_enqueue", lambda mid: jobs.append(mid))
    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    st = server._store()

    def post(path, body=None):
        return client.post(path, json=body, headers={"x-rudy-token": server.TOKEN})

    yield st, client, post, jobs
    st.db.close()


def test_pause_during_tool_finishes_checkpoint_and_resume_reassigns(controls, monkeypatch):
    st, _, post, jobs = controls
    calls = []
    mid = st.create("fixture.operator_test", {})
    path = f"/api/missions/{mid}"
    worker = seats()[0]["id"]

    def first(_):
        calls.append("first")
        assert post(path + "/pause").status_code == 200
        assert post(path + "/resume").status_code == 409
        return {"saved": True}

    def second(ctx):
        assert ctx["saved"]
        calls.append(st.get(mid)["worker"])

    monkeypatch.setitem(server.PLAYBOOKS, "fixture.operator_test", {
        "steps": [
            {"name": "first", "kind": "tool", "fn": first},
            {"name": "second", "kind": "tool", "idempotent": True, "fn": second},
        ],
    })
    assert runner.run(st, mid, server.PLAYBOOKS)["step"] == 1
    assert st.get(mid)["paused"]
    assert runner.run(st, mid, server.PLAYBOOKS)["status"] == "waiting"
    assert post(path + "/reassign", {"worker": worker}).status_code == 200
    assert post(path + "/resume").status_code == 200
    assert jobs == [mid]
    assert runner.run(st, mid, server.PLAYBOOKS)["status"] == "done"
    assert calls == ["first", worker]
    assert {"pause_requested", "resumed", "reassigned"} <= {
        e["kind"] for e in st.events(mid)
    }


def test_cancel_wins_over_concurrent_retry(controls):
    st, _, post, _ = controls
    mid = st.create("fixture.blocked", {})
    st.update(mid, status="blocked")
    path = f"/api/missions/{mid}"
    start = Barrier(2)

    def action(name):
        start.wait(timeout=5)
        return post(path + "/" + name).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        cancel = pool.submit(action, "cancel")
        retry = pool.submit(action, "retry")
        assert cancel.result() == 200
        assert retry.result() in (200, 409)
    assert post(path + "/retry").status_code == 409
    assert st.get(mid)["status"] == "cancelled"
    assert any(e["kind"] == "cancelled" for e in st.events(mid))


def test_retry_preserves_completed_tool_and_uses_declared_alternate(controls, monkeypatch):
    st, client, post, jobs = controls
    calls = []

    def fail(_):
        raise runner.Blocker("offline")

    monkeypatch.setitem(server.PLAYBOOKS, "fixture.operator_test", {
        "steps": [
            {"name": "record", "kind": "tool", "fn": lambda _: calls.append("record")},
            {"name": "read", "kind": "tool", "idempotent": True, "fn": fail,
             "fallbacks": {"backup": {"fn": lambda _: {"ok": True}}}},
        ],
    })
    mid = st.create("fixture.operator_test", {})
    path = f"/api/missions/{mid}"
    assert runner.run(st, mid, server.PLAYBOOKS)["step"] == 1
    assert client.get(path + "/fallbacks").json()[1]["options"] == [
        {"id": "backup", "kind": "tool"}
    ]
    assert post(path + "/fallback", {"step": 1, "id": "invented"}).status_code == 400
    assert post(path + "/fallback", {"step": 1, "id": "backup"}).status_code == 200
    assert post(path + "/retry").status_code == 200
    assert jobs == [mid]
    assert runner.run(st, mid, server.PLAYBOOKS)["result"]["output"] == {"ok": True}
    assert calls == ["record"]
    assert {"fallback_selected", "retry_requested"} <= {e["kind"] for e in st.events(mid)}


def test_route_controls_and_tier_selection(controls, monkeypatch):
    st, client, post, _ = controls
    mid = st.create("fixture.broken_route", {})
    playbook = "/api/routes/playbook/fixture.broken_route"
    provider = "/api/routes/provider/ollama"
    reason = {"reason": "maintenance " + server.TOKEN}
    assert post(playbook + "/disable", reason).status_code == 200
    assert runner.run(st, mid, server.PLAYBOOKS)["status"] == "blocked"
    assert post(playbook + "/enable", {"reason": "restored"}).status_code == 200
    assert post(provider + "/disable", reason).status_code == 200
    assert post(f"/api/missions/{mid}/retry").status_code == 200
    assert "provider" in runner.run(st, mid, server.PLAYBOOKS)["result"]["blocker"]
    routes = {(r["scope"], r["route"]): r for r in client.get("/api/routes").json()}
    assert routes["playbook", "fixture.broken_route"]["reason"] == "restored"
    assert routes["provider", "ollama"]["reason"] == "maintenance [redacted]"
    assert server.TOKEN not in client.get("/api/events").text
    assert post(provider + "/enable", {"reason": "restored"}).status_code == 200
    path = f"/api/missions/{mid}"
    assert post(path + "/fallback", {"step": 0, "id": "tier-2"}).status_code == 200
    assert post(path + "/retry").status_code == 200

    def chat(_, *, tier, **kwargs):
        assert tier == 2
        return dict(text="ROUTE OK", model="fixture", route="local", tier=tier,
                    in_tokens=1, out_tokens=1, seconds=0)

    monkeypatch.setattr(llm, "chat", chat)
    assert runner.run(st, mid, server.PLAYBOOKS)["status"] == "done"
    assert {"route_disabled", "route_enabled"} <= {e["kind"] for e in st.events()}


def test_verify_retry_does_not_replay_tool_used_in_place_of_model(controls, monkeypatch):
    st, _, post, _ = controls
    calls = []
    name = "fixture.operator_test"
    monkeypatch.setitem(server.PLAYBOOKS, name, {
        "steps": [
            {"name": "produce", "kind": "llm",
             "fallbacks": {"tool": {"fn": lambda _: calls.append("tool")}}},
            {"name": "verify", "kind": "verify", "fn": lambda _: (False, "unverified")},
        ],
    })
    mid = st.create(name, {})
    st.update(mid, status="blocked")
    path = f"/api/missions/{mid}"
    assert post(path + "/fallback", {"step": 0, "id": "tool"}).status_code == 200
    assert post(path + "/retry").status_code == 200
    result = runner.run(st, mid, server.PLAYBOOKS)
    assert (result["status"], result["step"]) == ("blocked", 1)
    assert calls == ["tool"]


def test_full_queue_keeps_pause_and_allows_resume_later(controls, monkeypatch):
    import queue

    st, _, post, jobs = controls
    mid = st.create("fixture.blocked", {})
    path = f"/api/missions/{mid}"
    backlog = queue.Queue(maxsize=1)
    backlog.put_nowait("other")
    monkeypatch.setattr(server._router, "JOBS", backlog)
    assert post(path + "/pause").status_code == 200
    assert post(path + "/resume").status_code == 429
    assert st.get(mid)["paused"]
    assert jobs == []
    assert "resumed" not in {e["kind"] for e in st.events(mid)}
    backlog.get_nowait()
    assert post(path + "/resume").status_code == 200
    assert jobs == [mid]


@pytest.mark.parametrize("action", ["pause", "resume", "cancel", "retry", "reassign", "fallback"])
def test_mutations_use_existing_guard(controls, action):
    _, client, _, _ = controls
    path = f"/api/missions/unknown/{action}"
    assert client.post(path, json={}).status_code == 403
    assert client.post(path, json={}, headers={
        "x-rudy-token": server.TOKEN, "origin": "https://invalid.example"
    }).status_code == 403
    assert client.post(path, json={}, headers={
        "x-rudy-token": server.TOKEN, "host": "invalid.example"
    }).status_code == 403


def test_route_mutations_use_existing_guard(controls):
    _, client, _, _ = controls
    path = "/api/routes/provider/ollama/disable"
    assert client.post(path, json={"reason": "maintenance"}).status_code == 403
    assert client.post(path, json={"reason": "maintenance"}, headers={
        "x-rudy-token": server.TOKEN, "origin": "https://invalid.example"
    }).status_code == 403
