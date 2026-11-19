"""RUDY test guards."""

from __future__ import annotations

import pytest

from openjarvis.rudy import company, premium


@pytest.fixture(autouse=True)
def _no_paid_calls(monkeypatch):
    """Tests never reach OpenRouter: premium seats fall back to the (faked) local models
    unless a test swaps in its own PREMIUM."""

    def blocked(*a, **k):
        raise premium.PremiumUnavailable("blocked in tests")

    monkeypatch.setattr(company, "PREMIUM", blocked)
    monkeypatch.setattr(premium, "_key", blocked)
