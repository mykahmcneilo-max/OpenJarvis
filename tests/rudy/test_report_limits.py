"""Quota shown in Command comes from duty.json, the Status Board, then surge.json, with its age."""

from openjarvis.rudy.report import _limits


def _pct(d):
    return {"five_hour": d["five_hour"], "weekly": d["weekly"]}


def test_surge_fills_missing_quota_without_overriding_better_sources():
    board = "| Cody.1 limits | 5-hour 12% |\n"
    surge = {"codex": {"five_hour": 2.0, "weekly": 99.0}, "claude": {"five_hour": 41, "weekly": True}}
    out = _limits(board, {}, surge)
    assert _pct(out["cody"]) == {"five_hour": 12.0, "weekly": 99.0}
    assert _pct(out["zack"]) == {"five_hour": 41.0, "weekly": None}


def test_no_sources_stays_unreported():
    out = _limits("", {}, None)
    for lead in ("cody", "zack"):
        assert out[lead] == {"five_hour": None, "weekly": None, "checked_at": None, "resets_at": None, "weekly_resets_at": None}


def test_reading_carries_when_it_was_measured():
    surge = {"claude": {"five_hour": 25, "weekly": 53, "checked_at": 1795530000, "weekly_resets_at": 1795906799},
             "codex": {"five_hour": None, "weekly": 100.0, "checked": 1795531000, "resets_at": 0}}
    out = _limits("", {}, surge)
    assert out["zack"]["checked_at"] == 1795530000 and out["zack"]["weekly_resets_at"] == 1795906799
    assert out["cody"]["checked_at"] == 1795531000 and out["cody"]["resets_at"] is None  # 0 means unknown
    assert out["cody"]["five_hour"] is None  # a missing reading is never shown as 0%
