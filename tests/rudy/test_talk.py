"""Talk ladder: local first, free cloud next, paid last; private never leaves the PC."""

import pytest

from openjarvis.rudy import talk


@pytest.fixture
def calls(monkeypatch):
    log = []

    def local(prompt, *, tier, **_):
        log.append(f"local{tier}")
        return {"text": LOCAL_REPLY.get(tier, "ESCALATE"), "model": f"q{tier}", "seconds": 0.1}

    def free(prompt, **_):
        log.append("free")
        if FREE_DOWN[0]:
            raise RuntimeError("gateway down")
        return {"text": "A full free-cloud answer with plenty of detail in it.", "model": "kimi", "usd": 0.0}

    def paid(prompt, **_):
        log.append("paid")
        raise RuntimeError("daily premium cap $0.00 reached")

    monkeypatch.setattr(talk, "LOCAL", local)
    monkeypatch.setattr(talk, "FREE", free)
    monkeypatch.setattr(talk, "PAID", paid)
    LOCAL_REPLY.clear()
    FREE_DOWN[0] = False
    return log


LOCAL_REPLY: dict = {}
FREE_DOWN = [False]


def test_easy_question_stays_on_small_local(calls):
    LOCAL_REPLY[1] = "Paris."
    r = talk.ask("What is the capital of France?")
    assert r["route"] == "local-small" and calls == ["local1"] and r["usd"] == 0


def test_local_escalates_to_free_cloud(calls):
    r = talk.ask("What is the capital of France?")
    assert calls == ["local1", "local2", "free"] and r["route"] == "free-cloud"


def test_hard_question_starts_at_free_cloud(calls):
    r = talk.ask("Design a step-by-step architecture to refactor this:\n```def f(): pass```")
    assert talk.difficulty("Design a step-by-step architecture ```x```") == 2
    assert calls == ["free"] and r["route"] == "free-cloud"


def test_paid_tier_tried_last_and_cap_respected(calls):
    FREE_DOWN[0] = True
    r = talk.ask("What is the capital of France?")
    assert calls == ["local1", "local2", "free", "paid"]
    assert r["route"] == "none" and "cap" in r["text"]


def test_private_never_leaves_the_pc(calls):
    r = talk.ask("what is my gpa going to be?")
    assert r["private"] and calls == ["local1", "local2"] and "free" not in calls


def test_short_real_answer_is_kept_when_everything_above_fails(calls):
    LOCAL_REPLY[2] = "Too short."
    FREE_DOWN[0] = True
    r = talk.ask("Compare these two strategies:\n```a = 1```", private=True)
    assert r["route"] == "local" and r["text"] == "Too short." and r["note"]


def test_paid_default_cap_is_zero(monkeypatch):
    from openjarvis.rudy import premium

    monkeypatch.delenv("RUDY_PREMIUM_DAILY_USD", raising=False)
    assert premium.daily_cap() == 0.0  # D-037: paid only when a cap is set on purpose


def test_empty_question_rejected():
    with pytest.raises(ValueError):
        talk.ask("  ")
