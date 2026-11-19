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
