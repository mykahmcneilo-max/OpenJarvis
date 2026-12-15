"""Premium tier: capped, redacted, fails closed, and falls back to local models."""

from __future__ import annotations

import io
import json

import pytest

from openjarvis.rudy import company, org, premium


@pytest.fixture()
def ops(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path))
    monkeypatch.setenv("RUDY_VAULT", str(tmp_path / "vault"))
    monkeypatch.setenv("RUDY_WORKTREE", str(tmp_path / "wt"))
    monkeypatch.setenv("RUDY_HOME", str(tmp_path / "home"))
    return tmp_path


def test_redact_strips_contacts_and_keys():
    out = premium.redact(
        "mail a.b@x.com call 404-555-0199 key sk-or-v1-abcdefabcdefabcdef1234"
    )
    assert (
        "a.b@x.com" not in out and "555-0199" not in out and "abcdefabcdef" not in out
    )
    assert "[email]" in out and "[phone]" in out and "[REDACTED-KEY]" in out


def test_cap_blocks_before_any_network(ops, monkeypatch):
    monkeypatch.setattr(
        premium, "spent_today", lambda: {"usd": 5.0, "calls": 9, "by_model": {}}
    )
    monkeypatch.setattr(
        premium.urllib.request, "urlopen", lambda *a, **k: pytest.fail("network used")
    )
    with pytest.raises(premium.PremiumUnavailable, match="cap"):
        premium.chat("hi")


def test_chat_sends_redacted_prompt_and_records_cost(ops, monkeypatch):
    monkeypatch.setattr(premium, "_key", lambda: "sk-or-v1-test")
    sent = {}

    def fake_urlopen(req, timeout=0):
        sent["body"] = json.loads(req.data)
        sent["auth"] = req.headers.get("Authorization")
        resp = {
            "choices": [{"message": {"content": "ok"}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 2, "cost": 0.0021},
        }
        return io.BytesIO(json.dumps(resp).encode())

    monkeypatch.setattr(premium.urllib.request, "urlopen", fake_urlopen)
    r = premium.chat("email me at me@site.org", family="kimi", json_mode=True)
    assert r["text"] == "ok" and r["route"] == "premium" and r["usd"] == 0.0021
    assert sent["body"]["model"] == premium.MODELS[
        "kimi"
    ] and "me@site.org" not in json.dumps(sent["body"])
    assert (
        sent["body"]["response_format"] == {"type": "json_object"}
        and sent["auth"] == "Bearer sk-or-v1-test"
    )
    day = premium.spent_today()
    assert day["calls"] == 1 and day["usd"] == 0.0021


def test_http_error_fails_closed(ops, monkeypatch):
    monkeypatch.setattr(premium, "_key", lambda: "sk-or-v1-test")

    def boom(req, timeout=0):
        raise premium.urllib.error.HTTPError(
            req.full_url, 402, "Payment Required", {}, None
        )

    monkeypatch.setattr(premium.urllib.request, "urlopen", boom)
    with pytest.raises(premium.PremiumUnavailable, match="402"):
        premium.chat("hi")


def test_premium_seat_uses_premium_then_falls_back_to_local(ops, monkeypatch):
    seat = next(s for s in org.seats() if s["engine"] == "premium:grok")
    calls = []
    monkeypatch.setattr(
        company,
        "CHAT",
        lambda *a, **k: calls.append("local") or {"text": "local", "out_tokens": 1},
    )
    monkeypatch.setattr(
        company,
        "PREMIUM",
        lambda *a, **k: calls.append(k["family"]) or {"text": "remote", "usd": 0.01},
    )
    job = company.Job(seat, {})
    assert (
        job.ask("t", "c") == "remote"
        and calls == ["grok"]
        and job.rec["premium_calls"] == 1
    )

    def down(*a, **k):
        raise premium.PremiumUnavailable("cap reached")

    monkeypatch.setattr(company, "PREMIUM", down)
    job2 = company.Job(seat, {})
    assert (
        job2.ask("t", "c") == "local" and job2.rec["premium_fallback"] == "cap reached"
    )


def test_only_code_and_public_research_seats_are_premium():
    allowed = {
        "App Attacker",
        "Code Reviewer",
        "Security Engineer",
        "Frontend Engineer",
        "Desktop Engineer",
        "Platform Engineer",
        "Grader",
        "Swarm Researcher",
        "Frontend Lead",
        "Desktop Lead",
        "Platform Lead",
        "Widget Lead",
        "Mobile Lead",
        "Agents Lead",
        "Release Lead",
    }
    premium_roles = {
        s["role"] for s in org.seats() if s["engine"].startswith("premium:")
    }
    assert premium_roles and premium_roles <= allowed
    assert not any(
        s["engine"].startswith("premium:")
        for s in org.seats()
        if s["duty"]
        in ("ux_research", "ceo_memo", "team_digest", "army_brief", "standup")
    )


def test_total_calls_sums_every_day_in_the_ledger(ops):
    assert premium.total_calls() == 0
    premium.ledger_path().write_text(json.dumps({
        "2026-12-13": {"usd": 0.1, "calls": 3, "by_model": {}},
        "2026-12-14": {"usd": 0.2, "calls": 4, "by_model": {}},
    }), encoding="utf-8")
    assert premium.total_calls() == 7
