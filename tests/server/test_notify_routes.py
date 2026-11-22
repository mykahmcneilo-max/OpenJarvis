"""Tests for POST /v1/notify/owner."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytest.importorskip("fastapi", reason="openjarvis[server] not installed")

from fastapi import FastAPI  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402

from openjarvis.server.notify_routes import create_notify_router  # noqa: E402

OWNER = "+120255501" + "01"


def _client(channel, host="127.0.0.1"):
    app = FastAPI()
    app.state.sendblue_channel = channel
    app.include_router(create_notify_router())
    return TestClient(app, client=(host, 50000))


@pytest.fixture(autouse=True)
def _owner(monkeypatch):
    monkeypatch.setenv("OPENJARVIS_WEBHOOK_ALLOWED_SENDERS", OWNER)


def _channel():
    ch = MagicMock()
    ch.send_message.return_value = {"ok": True}
    return ch


def test_sends_to_owner_only_and_ignores_body_number():
    ch = _channel()
    r = _client(ch).post(
        "/v1/notify/owner",
        json={"text": "hi", "link": "http://x/y", "number": "+19998887777"},
    )
    assert r.json()["sent"] is True
    ch.send_message.assert_called_once_with(OWNER, "hi\nhttp://x/y")


def test_rejects_non_localhost():
    ch = _channel()
    r = _client(ch, host="10.0.0.5").post("/v1/notify/owner", json={"text": "hi"})
    assert r.status_code == 403
    ch.send_message.assert_not_called()


def test_text_capped():
    ch = _channel()
    _client(ch).post("/v1/notify/owner", json={"text": "a" * 5000})
    assert len(ch.send_message.call_args[0][1]) == 600


def test_rate_limit():
    ch = _channel()
    c = _client(ch)
    for _ in range(10):
        assert c.post("/v1/notify/owner", json={"text": "x"}).json()["sent"]
    r = c.post("/v1/notify/owner", json={"text": "x"}).json()
    assert r["sent"] is False and "rate" in r["detail"]
    assert ch.send_message.call_count == 10


def test_missing_owner(monkeypatch):
    monkeypatch.setenv("OPENJARVIS_WEBHOOK_ALLOWED_SENDERS", "")
    ch = _channel()
    r = _client(ch).post("/v1/notify/owner", json={"text": "x"}).json()
    assert r["sent"] is False and "owner" in r["detail"]
    ch.send_message.assert_not_called()


def test_missing_sendblue():
    r = _client(None).post("/v1/notify/owner", json={"text": "x"}).json()
    assert r["sent"] is False and "SendBlue" in r["detail"]
