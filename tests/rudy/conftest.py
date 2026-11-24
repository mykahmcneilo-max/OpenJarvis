"""RUDY test guards."""

from __future__ import annotations

import pytest

from openjarvis.rudy import company, freecloud, pipeline, premium


@pytest.fixture(autouse=True)
def _no_paid_calls(monkeypatch):
    """Tests never reach OpenRouter or the free cloud gateway: premium seats fall back to
    the (faked) local models unless a test swaps in its own PREMIUM or FREE."""

    def blocked(*a, **k):
        raise premium.PremiumUnavailable("blocked in tests")

    def free_blocked(*a, **k):
        raise freecloud.FreeCloudUnavailable("blocked in tests")

    monkeypatch.setattr(company, "PREMIUM", blocked)
    monkeypatch.setattr(premium, "_key", blocked)
    monkeypatch.setattr(company, "FREE", free_blocked)
    monkeypatch.setattr(pipeline, "FREE", free_blocked)
