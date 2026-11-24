"""General iMessage texts climb RUDY's ladder; personal ones and any failure fall back to Jarvis."""

from __future__ import annotations

import json
import subprocess
from types import SimpleNamespace

import pytest

from openjarvis.server import rudy_ladder
from openjarvis.server.channel_bridge import ChannelBridge


def fake_run(reply: dict | None = None, *, code: int = 0, raise_exc: Exception | None = None, seen: list | None = None):
    def run(cmd, *, input, **kw):
        if seen is not None:
            seen.append({"cmd": cmd, "input": json.loads(input), "env": kw["env"]})
        if raise_exc:
            raise raise_exc
        return SimpleNamespace(returncode=code, stdout=json.dumps(reply or {}).encode())
    return run


@pytest.fixture
def src(tmp_path, monkeypatch):
    pkg = tmp_path / "src" / "openjarvis" / "rudy"
    pkg.mkdir(parents=True)
    (pkg / "talk.py").write_text("")
    monkeypatch.setenv("RUDY_SRC", str(tmp_path / "src"))
    return tmp_path / "src"


def test_handled_reply_is_returned_and_text_goes_on_stdin(src):
    seen: list = []
    out = rudy_ladder.ask("explain black holes", [{"role": "user", "text": "hi"}],
                          run=fake_run({"handled": True, "text": "Gravity wins.", "model": "deepseek"}, seen=seen))
    assert out["text"] == "Gravity wins."
    assert "explain black holes" not in " ".join(seen[0]["cmd"])  # never on the command line
    assert seen[0]["input"]["text"] == "explain black holes" and seen[0]["env"]["PYTHONPATH"] == str(src)


@pytest.mark.parametrize("run", [
    fake_run({"handled": False, "reason": "personal"}),
    fake_run({"handled": True, "text": "  "}),
    fake_run(code=1),
    fake_run(raise_exc=subprocess.TimeoutExpired("x", 1)),
    fake_run(raise_exc=OSError("gone")),
])
def test_anything_unhandled_falls_back(src, run):
    assert rudy_ladder.ask("explain black holes", [], run=run) is None


def test_missing_rudy_source_falls_back(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_SRC", str(tmp_path / "nope"))
    monkeypatch.setattr(rudy_ladder, "_HOME", tmp_path)
    assert rudy_ladder.rudy_src() is None
    assert rudy_ladder.ask("hi", []) is None


def test_switch_and_channels(monkeypatch):
    monkeypatch.setenv("RUDY_TEXT_LADDER", "1")
    assert rudy_ladder.enabled("sendblue") and rudy_ladder.enabled("imessage")
    assert not rudy_ladder.enabled("slack")
    monkeypatch.setenv("RUDY_TEXT_LADDER", "0")
    assert not rudy_ladder.enabled("sendblue")


def _bridge(tmp_path):
    from openjarvis.core.events import EventBus
    from openjarvis.server.session_store import SessionStore

    agent = SimpleNamespace(_engine=None, _model="qwen3.5:9b",
                            run=lambda prompt, images=None: SimpleNamespace(content="jarvis answer"))
    return ChannelBridge(channels={}, session_store=SessionStore(db_path=str(tmp_path / "s.db")),
                         bus=EventBus(), deep_research_agent=agent)


def test_bridge_uses_rudy_for_texts_and_falls_back(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_TEXT_LADDER", "1")
    calls: list = []

    def ladder(text, history):
        calls.append((text, history))
        return {"handled": True, "text": "ladder answer", "model": "deepseek"} if "space" in text else None

    monkeypatch.setattr(rudy_ladder, "ask", ladder)
    b = _bridge(tmp_path)
    r = b.respond("+1", "why is space dark", "sendblue")
    assert r["content"] == "ladder answer" and r["agent"] == "RUDY" and r["model"] == "deepseek"
    r = b.respond("+1", "whats due this week", "sendblue")
    assert r["content"] == "jarvis answer"
    assert calls[1][1][0] == {"role": "user", "text": "why is space dark"}  # history carried over
    assert b.respond("+1", "why is space dark", "slack")["content"] == "jarvis answer"
    assert len(calls) == 2  # slack never asks RUDY
