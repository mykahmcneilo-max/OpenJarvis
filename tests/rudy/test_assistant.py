"""RUDY Command chat routing (2026-12-13): local first, the right model per job, cloud only as a backup."""

import json

from openjarvis.rudy import assistant

ALL = ["qwen3.5:9b", "qwen3:14b", "qwen2.5-coder:14b", "qwen2.5-coder:32b", "deepseek-r1:7b"]
OFF = {"max_power": False, "model": "auto"}


def test_everyday_question_uses_fast_model():
    assert assistant.pick("what's a good name for a cat?", "auto", ALL, OFF)[:2] == ("qwen3.5:9b", "chat")


def test_code_goes_to_coder_and_max_power_to_the_32b():
    assert assistant.pick("fix this python bug", "auto", ALL, OFF)[:2] == ("qwen2.5-coder:14b", "code")
    assert assistant.pick("fix this python bug", "code", ALL, {**OFF, "max_power": True})[0] == "qwen2.5-coder:32b"


def test_research_uses_thinking_model_and_falls_back_when_missing():
    assert assistant.pick("why is the sky blue", "research", ALL, OFF)[0] == "qwen3:14b"
    assert assistant.pick("why is the sky blue", "research", ["qwen3.5:9b"], OFF)[0] == "qwen3.5:9b"


def test_private_question_never_goes_to_free_cloud(monkeypatch, tmp_path):
    monkeypatch.setattr(assistant, "SETTINGS", tmp_path / "s.json")
    events = [json.loads(e) for e in assistant.stream_chat([{"role": "user", "text": "what is my password hint"}],
                                                           choice="cloud")]
    assert events[-1]["type"] == "error" and "stays on your PC" in events[-1]["text"]


def test_no_local_models_and_cloud_off_gives_a_plain_error(monkeypatch, tmp_path):
    monkeypatch.setattr(assistant, "SETTINGS", tmp_path / "s.json")
    assistant.save_settings({"cloud_fallback": False})
    monkeypatch.setattr(assistant, "installed_models", lambda: [])
    events = [json.loads(e) for e in assistant.stream_chat([{"role": "user", "text": "hi"}])]
    assert events == [{"type": "error", "text": events[0]["text"]}] and "Ollama" in events[0]["text"]


def test_files_outside_the_users_folders_are_refused(tmp_path):
    secret = tmp_path / "x.txt"
    secret.write_text("nope")
    try:
        assistant.read_file(str(secret))
    except PermissionError:
        return
    raise AssertionError("read a file outside Desktop/Documents/Downloads")
