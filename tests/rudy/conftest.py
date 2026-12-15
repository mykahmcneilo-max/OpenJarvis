"""RUDY test guards."""

from __future__ import annotations

import pytest

from openjarvis.rudy import company, freecloud, pipeline, premium


@pytest.fixture(autouse=True)
def _no_live_scoreboard(monkeypatch, tmp_path):
    """Tests never read the real nightly scoreboard or write the real talk log."""
    from openjarvis.rudy import talk

    monkeypatch.setattr(freecloud, "SCORED", lambda family: [])
    monkeypatch.setattr(talk, "LOG", tmp_path / "talk_log.jsonl")


@pytest.fixture(autouse=True)
def _no_paid_calls(monkeypatch):
    """Tests never reach OpenRouter or the free cloud gateway: premium seats fall back to
    the (faked) local models unless a test swaps in its own PREMIUM or FREE."""

    def blocked(*a, **k):
        raise premium.PremiumUnavailable("blocked in tests")

    def free_blocked(*a, **k):
        raise freecloud.FreeCloudUnavailable("blocked in tests")

    # Premium tests exercise the cap logic with a $1 budget; the real default is $0 (D-037),
    # pinned in test_talk.py. Calls still never leave the PC (_key is blocked below).
    monkeypatch.setenv("RUDY_PREMIUM_DAILY_USD", "1.00")
    monkeypatch.setattr(company, "PREMIUM", blocked)
    monkeypatch.setattr(premium, "_key", blocked)
    monkeypatch.setattr(company, "FREE", free_blocked)
    monkeypatch.setattr(pipeline, "FREE", free_blocked)


@pytest.fixture(autouse=True)
def _no_live_web(monkeypatch):
    """Tests never search the real web; a test that needs results swaps in its own WEB."""
    monkeypatch.setattr(pipeline, "WEB", pipeline._no_web)
    monkeypatch.setattr(pipeline, "_WEB_CACHE", {})
