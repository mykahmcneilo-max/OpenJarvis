"""RUDY runner guarantees: retry/escalate, block with evidence, resume without repeating side effects."""

from __future__ import annotations

import importlib

import pytest


@pytest.fixture()
def rudy(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    from openjarvis.rudy import llm, playbooks, runner, store

    importlib.reload(store)
    importlib.reload(runner)
    monkeypatch.setattr(runner.time, "sleep", lambda s: None)
    monkeypatch.setattr(playbooks, "FIX_FILE", tmp_path / "fixed.txt")

    def fake_chat(prompt, *, tier=1, **kw):
        return {
            "text": "ROUTE OK",
            "model": llm.LADDER[tier],
            "route": "local",
            "tier": tier,
            "in_tokens": 5,
            "out_tokens": 2,
            "seconds": 0.0,
        }

    monkeypatch.setattr(llm, "chat", fake_chat)
    return store.Store(tmp_path / "t.db"), runner, playbooks, tmp_path


def test_broken_route_retries_one_tier_up(rudy):
    st, runner, pb, _ = rudy
    mid = st.create("fixture.broken_route", {})
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "done" and m["attempts"] == 1
    kinds = [e["kind"] for e in st.events(mid)]
    assert "retry" in kinds
    tiers = [e["detail"].get("tier") for e in st.events(mid) if e["kind"] == "step_ok"]
    assert tiers == [2]


def test_blocked_then_fixed_resumes_without_repeating_side_effect(rudy):
    st, runner, pb, home = rudy
    mid = st.create("fixture.blocked", {})
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "blocked"
    assert "dependency missing" in m["result"]["blocker"]
    assert m["result"]["ctx"]["side_effect_runs"] == 1

    (home / "fixed.txt").write_text("ok")
    st.update(mid, status="queued", attempts=0)
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "done"
    assert (
        m["result"]["ctx"]["side_effect_runs"] == 1
    )  # exactly once across block + resume


def test_same_request_twice_is_one_mission(rudy):
    st, *_ = rudy
    a = st.create("school.assignments_due", {"days": 7}, idem_key="ask-1")
    b = st.create("school.assignments_due", {"days": 7}, idem_key="ask-1")
    assert a == b


def test_cancel_stops_before_next_step(rudy):
    st, runner, pb, _ = rudy
    mid = st.create("fixture.blocked", {})
    st.update(mid, status="cancelled")
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "cancelled"
    assert (m["result"] or {}).get("ctx", {}).get("side_effect_runs") is None


def test_emergency_stop_pauses(rudy):
    st, runner, pb, home = rudy
    (home / "STOP").write_text("stop")
    mid = st.create("fixture.blocked", {})
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "waiting"


# ---- CW5 review (Cody.1, 2026-11-18) regression tests ----
def test_concurrent_same_key_creates_one_mission(rudy):
    import threading

    st, *_ = rudy
    from openjarvis.rudy.store import Store

    ids, path = [], st.path

    def mk():
        ids.append(Store(path).create("school.assignments_due", {}, idem_key="race-1"))

    ts = [threading.Thread(target=mk) for _ in range(8)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(set(ids)) == 1
    assert (
        sum(
            1
            for e in st.events()
            if e["kind"] == "queued" and e["mission_id"] == ids[0]
        )
        == 1
    )


def test_second_runner_cannot_claim(rudy):
    st, runner, pb, _ = rudy
    mid = st.create("fixture.blocked", {})
    assert st.claim(mid, "other-runner")
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "queued"  # untouched
    assert any(e["kind"] == "claim_refused" for e in st.events(mid))


def test_crash_after_side_effect_blocks_then_reconciles_once(rudy):
    st, runner, pb, _ = rudy
    effects = []

    def effect_then_crash(ctx):
        effects.append(1)  # external effect happened
        raise KeyboardInterrupt  # process dies before checkpoint

    book = {
        "x": {
            "department": "t",
            "worker": "w",
            "output": "done",
            "steps": [
                {"name": "send message", "kind": "tool", "fn": effect_then_crash},
                {
                    "name": "finish",
                    "kind": "tool",
                    "fn": lambda c: {"done": True},
                    "idempotent": True,
                },
            ],
        }
    }
    mid = st.create("x", {})
    with pytest.raises(KeyboardInterrupt):
        runner.run(st, mid, book)
    m = runner.run(st, mid, book)  # restart
    assert m["status"] == "blocked" and "ambiguous" in m["result"]["blocker"]
    assert len(effects) == 1
    st.update(mid, status="queued", attempts=0)
    m = runner.run(st, mid, book, resolve="done")
    assert m["status"] == "done" and len(effects) == 1  # never repeated


def test_side_effect_exception_blocks_without_retry(rudy):
    st, runner, pb, _ = rudy
    calls = []

    def flaky(ctx):
        calls.append(1)
        raise TimeoutError("provider timed out after send")

    book = {
        "x": {
            "department": "t",
            "worker": "w",
            "steps": [{"name": "send", "kind": "tool", "fn": flaky}],
        }
    }
    mid = st.create("x", {})
    m = runner.run(st, mid, book)
    assert m["status"] == "blocked" and "outcome unknown" in m["result"]["blocker"]
    assert len(calls) == 1


def test_cancel_during_verify_is_not_overwritten(rudy):
    st, runner, pb, _ = rudy
    holder = {}

    def verify_and_get_cancelled(ctx):
        holder["st"].update(holder["mid"], status="cancelled")
        return True, "ok"

    book = {
        "x": {
            "department": "t",
            "worker": "w",
            "steps": [
                {
                    "name": "a",
                    "kind": "tool",
                    "fn": lambda c: {"a": 1},
                    "idempotent": True,
                },
                {"name": "check", "kind": "verify", "fn": verify_and_get_cancelled},
                {
                    "name": "b",
                    "kind": "tool",
                    "fn": lambda c: {"b": 1},
                    "idempotent": True,
                },
            ],
        }
    }
    mid = st.create("x", {})
    holder.update(st=st, mid=mid)
    m = runner.run(st, mid, book)
    assert m["status"] == "cancelled"
    assert "b" not in (m["result"] or {}).get("ctx", {})


def test_budget_checked_before_model_call(rudy):
    st, runner, pb, _ = rudy
    mid = st.create("fixture.broken_route", {}, budget_tokens=0)
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "blocked" and "budget exhausted" in m["result"]["blocker"]
    assert m["used_tokens"] == 0


def test_cartographer_rejects_path_outside_repo(rudy):
    st, runner, pb, _ = rudy
    mid = st.create("cartographer", {"target": "src/../../.."})
    m = runner.run(st, mid, pb.PLAYBOOKS)
    assert m["status"] == "blocked" and "outside repo" in m["result"]["blocker"]


def test_server_rejects_foreign_host_and_missing_token(rudy, monkeypatch):
    from fastapi.testclient import TestClient

    from openjarvis.rudy import server

    c = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    assert (
        c.get("/api/missions", headers={"host": "evil.example:8765"}).status_code == 403
    )
    assert c.post("/api/stop", json={"on": False}).status_code == 403
    ok = c.post("/api/stop", json={"on": False}, headers={"X-RUDY-Token": server.TOKEN})
    assert ok.status_code == 200
    bad_origin = c.post(
        "/api/stop",
        json={"on": False},
        headers={"X-RUDY-Token": server.TOKEN, "origin": "http://evil.example"},
    )
    assert bad_origin.status_code == 403
