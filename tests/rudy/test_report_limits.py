"""Quota shown in Command comes from duty.json, the Status Board, then surge.json."""

from openjarvis.rudy.report import _limits


def test_surge_fills_missing_quota_without_overriding_better_sources():
    board = "| Cody.1 limits | 5-hour 12% |\n"
    surge = {"codex": {"five_hour": 2.0, "weekly": 99.0}, "claude": {"five_hour": 41, "weekly": True}}
    out = _limits(board, {}, surge)
    assert out["cody"] == {"five_hour": 12.0, "weekly": 99.0}
    assert out["zack"] == {"five_hour": 41.0, "weekly": None}


def test_no_sources_stays_unreported():
    assert _limits("", {}, None) == {"cody": {"five_hour": None, "weekly": None}, "zack": {"five_hour": None, "weekly": None}}
