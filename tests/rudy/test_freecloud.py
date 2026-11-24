"""Free cloud tier (FreeLLMAPI gateway): redaction, 429 fall-through, fail-closed, off switch."""

from __future__ import annotations

import io
import json
import sqlite3
import urllib.error

import pytest

from openjarvis.rudy import freecloud


@pytest.fixture()
def gateway(tmp_path, monkeypatch):
    db = tmp_path / "freellmapi-local" / "freellmapi.db"
    db.parent.mkdir()
    con = sqlite3.connect(db)
    con.execute("create table settings (key text, value text)")
    con.execute("insert into settings values ('unified_api_key', 'test-key')")
    con.commit()
    con.close()
    monkeypatch.setattr(freecloud, "OPS", tmp_path)
    monkeypatch.delenv("RUDY_FREECLOUD", raising=False)
    sent = []

    def install(replies):
        def fake_urlopen(req, timeout=0):
            body = json.loads(req.data)
            sent.append(body)
            reply = replies[body["model"]]
            if isinstance(reply, int):
                raise urllib.error.HTTPError(req.full_url, reply, "err", {}, io.BytesIO(b""))
            return io.BytesIO(json.dumps(reply).encode())

        monkeypatch.setattr(freecloud.urllib.request, "urlopen", fake_urlopen)
        return sent

    return install


def _ok(text, model="m"):
    return {"model": model, "choices": [{"message": {"content": text}}], "usage": {"prompt_tokens": 5, "completion_tokens": 3}}


def test_falls_through_rate_limited_models_and_redacts(gateway):
    sent = gateway({"gpt-oss-120b": 429, "qwen3.6-27b": _ok("sum(x*x for x in xs)", "Qwen3.6-27B")})
    r = freecloud.chat("mail me at someone@example.com", family="deepseek")
    assert r["route"] == "free-cloud" and r["usd"] == 0.0 and r["model"] == "Qwen3.6-27B"
    assert r["tried"] == ["gpt-oss-120b HTTP 429"]
    assert "someone@example.com" not in json.dumps(sent)


def test_fails_closed_when_every_model_fails(gateway):
    gateway({m: 429 for m in freecloud.models_for("kimi")})
    with pytest.raises(freecloud.FreeCloudUnavailable):
        freecloud.chat("x", family="kimi")


def test_empty_answer_counts_as_failure(gateway):
    replies = {m: _ok("") for m in freecloud.models_for("grok")}
    replies["free-router"] = _ok("fine")
    gateway(replies)
    assert freecloud.chat("x", family="grok")["text"] == "fine"


def test_off_switch(gateway, tmp_path, monkeypatch):
    gateway({})
    (tmp_path / "freecloud.off").write_text("")
    with pytest.raises(freecloud.FreeCloudUnavailable, match="switched off"):
        freecloud.chat("x")
