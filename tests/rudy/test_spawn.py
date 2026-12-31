"""Bots build bots: who may ask, what a request needs, and who may approve."""

from __future__ import annotations

import datetime as dt

import pytest

from openjarvis.rudy import spawn

TODAY = dt.date(2026, 11, 20)


@pytest.fixture(autouse=True)
def _ops(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path))


def ask(requester="cpo", role="Haptics Prototyper", **kw):
    args = dict(
        charter="Prototype haptic feedback ideas for the phone widget and report which are feasible.",
        tools=["read_files", "write_notes"],
        budget={"tokens": 50_000, "usd": 0.0},
        output={"metric": "feasibility notes written", "target": 5},
        review_date="2026-12-04",
        today=TODAY,
    )
    args.update(kw)
    return spawn.request_seat(requester, role, **args)


def test_colonel_vp_can_request_and_seat_stays_proposed():
    rec = ask("cpo")
    assert rec["status"] == "proposed" and rec["approved_by"] is None
    assert rec["reports_to"] == "cpo" and rec["rank"] == "Associate"
    assert spawn.extra_seats() == []  # not a seat yet
    rec2 = ask("chief-of-staff", role="Tape Archivist Trainee", charter="Index old audio recordings for the archive and tag topics.")
    assert rec2["rank"] == "Private"


def test_low_rank_cannot_request():
    with pytest.raises(PermissionError):
        ask("red-teamer-01")
    assert spawn.requests() == []


def test_request_needs_every_field():
    for bad in (
        dict(charter="short"),
        dict(tools=[]),
        dict(tools=["rm_rf_everything"]),
        dict(budget={"tokens": 0, "usd": 0}),
        dict(budget={"tokens": 10, "usd": 5.0}),
        dict(output={"metric": "", "target": 1}),
        dict(review_date="2026-11-19"),
        dict(review_date="2027-06-01"),
        dict(review_date="soon"),
    ):
        with pytest.raises(spawn.SpawnError):
            ask(**bad)


def test_reassign_before_creating():
    r = ask("chief-of-staff", role="Reddit Scout", charter="Scan subreddits for AI tools.")
    assert r["status"] == "reassign" and r["candidates"][0]["role"] == "Reddit Scout"
    assert spawn.requests() == []
    forced = ask("chief-of-staff", role="Reddit Scout", charter="Scan subreddits for AI tools.", force_new_reason="existing scouts are saturated")
    assert forced["status"] == "proposed" and forced["force_new_reason"]


def test_bot_cannot_approve_itself_or_a_non_leader():
    rec = ask("cpo")
    with pytest.raises(PermissionError):
        spawn.review(rec["id"], "cpo", True, today=TODAY)
    with pytest.raises(PermissionError):
        spawn.review(rec["id"], "ux-researcher-01", True, today=TODAY)
    assert spawn.requests("proposed")


def test_approval_records_who_and_grants_least_privilege():
    rec = ask("cpo", tools=["read_files", "write_notes"])
    done = spawn.review(rec["id"], "ceo", True, tools_granted=["read_files"], today=TODAY)
    assert done["status"] == "approved" and done["approved_by"] == "ceo"
    assert done["tools_granted"] == ["read_files"]
    seat = spawn.extra_seats()[0]
    assert seat["reports_to"] == "cpo" and seat["params"]["tools"] == ["read_files"]
    assert any(s["id"] == seat["id"] for s in spawn.all_seats())
    assert not seat.get("user_facing")
    with pytest.raises(spawn.SpawnError):
        spawn.review(rec["id"], "ceo", False, today=TODAY)  # already decided


def test_cannot_grant_more_than_asked_and_privileged_is_user_only():
    rec = ask("cpo", tools=["read_files", "send_message"])
    with pytest.raises(PermissionError):
        spawn.review(rec["id"], "ceo", True, today=TODAY)  # includes send_message
    with pytest.raises(PermissionError):
        spawn.review(rec["id"], "ceo", True, tools_granted=["read_files", "web_read", "send_message"], today=TODAY)
    ok = spawn.review(rec["id"], "user", True, today=TODAY)
    assert ok["approved_by"] == "user" and "send_message" in ok["tools_granted"]


def test_rejected_seat_never_exists_and_review_dates_surface():
    rec = ask("cpo")
    spawn.review(rec["id"], "ceo", False, note="not needed", today=TODAY)
    assert spawn.extra_seats() == [] and spawn.requests("rejected")
    rec2 = ask("cpo", role="Widget Tuner Aide", charter="Tune widget refresh timing and note regressions weekly.")
    spawn.review(rec2["id"], "ceo", True, today=TODAY)
    assert spawn.reviews_due(dt.date(2026, 12, 3)) == []
    assert [r["id"] for r in spawn.reviews_due(dt.date(2026, 12, 4))] == [rec2["id"]]
