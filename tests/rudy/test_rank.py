"""Chain of command: ladders, reports_to, and the user-facing rule."""

from __future__ import annotations

import pytest

from openjarvis.rudy import org, rank


def test_every_seat_ranked_and_chain_is_sound():
    seats = rank.ranked_seats()
    assert len(seats) == org.TARGET == 200
    assert rank.validate(seats) == []
    for s in seats:
        assert s["rank"] in rank.LADDERS[s["branch"]]
        assert rank.chain_of_command(s["id"], seats)[-1] in ("general", "ceo")


def test_only_colonel_vp_ceo_general_are_user_facing():
    seats = rank.ranked_seats()
    facing = {s["id"] for s in seats if s["user_facing"]}
    assert {"general", "ceo", "cw5", "chief-of-staff", "mission-commander", "cto", "cpo", "coo", "ciso", "vp-engineering"} == facing
    assert all(s["rank"] in {"Colonel", "General", "VP", "CEO"} for s in seats if s["user_facing"])
    assert not rank.can_take_user_request("red-teamer-01", seats)
    assert rank.can_take_user_request("cpo", seats)


def test_request_to_low_rank_escalates_up_the_chain():
    r = rank.route_request("study-aide-01")
    assert r["escalated"] and r["handled_by"] == "chief-of-staff"
    assert r["path"][0] == "study-aide-01" and r["path"][-1] == "chief-of-staff"
    direct = rank.route_request("cto")
    assert not direct["escalated"] and direct["handled_by"] == "cto"
    assert rank.route_request("frontend-engineer-03")["handled_by"] == "vp-engineering"


def test_unknown_seat_and_missing_role_fail_loudly(monkeypatch):
    with pytest.raises(KeyError):
        rank.chain_of_command("nobody")
    monkeypatch.delitem(rank.ROLE_RANK, "Pathfinder")
    with pytest.raises(KeyError):
        rank.ranked_seats()


def test_ladder_render_lists_both_branches():
    md = rank.render_ladder_md()
    assert "Colonel (user-facing)" in md and "VP (user-facing)" in md and "Private:" in md
