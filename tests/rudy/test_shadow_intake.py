import json
import sqlite3
from contextlib import closing

import pytest

from openjarvis.rudy import llm, shadow_intake


@pytest.mark.parametrize(
    "text,expected",
    [
        ("what assignments are due this week?", "school.assignments_due"),
        ("did my KSU report update", "school.report_freshness"),
        ("what's on my calendar tomorrow", "calendar.next_events"),
        ("lol ok", None),
    ],
)
def test_route(text, expected):
    assert shadow_intake.route(text)[0] == expected


def _jarvis_db(path):
    with closing(sqlite3.connect(path)) as db:
        db.execute(
            "create table channel_messages (id integer primary key, conversation_id text,"
            " channel_type text, role text, content text, created_at text)"
        )
        db.executemany(
            "insert into channel_messages (conversation_id, channel_type, role, content,"
            " created_at) values (?,?,?,?,?)",
            [
                ("imessage-abc", "sendblue", "user", "any homework due?", "t1"),
                ("imessage-abc", "sendblue", "assistant", "Yes, 2 items", "t2"),
                ("imessage-abc", "sendblue", "user", "thanks!!", "t3"),
            ],
        )
        db.commit()


def test_scan_is_read_only_incremental_and_stores_no_text(tmp_path, monkeypatch):
    def unexpected_model_call(*args, **kwargs):
        pytest.fail("rules-only scan called the model")

    monkeypatch.setattr(shadow_intake, "_route_local", unexpected_model_call)
    db = tmp_path / "sessions.db"
    _jarvis_db(db)
    before = db.read_bytes()
    out, cur = tmp_path / "out.jsonl", tmp_path / "cursor"

    first = shadow_intake.scan(db, out, cur)
    assert [r["would_route_to"] for r in first] == [
        "school.assignments_due",
        "unrouted (stays with Jarvis)",
    ]
    assert [r["route_source"] for r in first] == ["rules", None]
    assert shadow_intake.scan(db, out, cur) == []  # cursor: each message once
    assert db.read_bytes() == before  # Jarvis DB untouched
    stored = out.read_text("utf-8")
    # Only the rule keyword is kept, never the sentence itself.
    assert "any homework due?" not in stored and "thanks" not in stored
    assert all("content" not in json.loads(line) for line in stored.splitlines())
    assert "school.assignments_due | 1" in shadow_intake.summary(out)


def test_scan_missing_db(tmp_path):
    assert shadow_intake.scan(tmp_path / "nope.db", tmp_path / "o", tmp_path / "c") == []


@pytest.mark.parametrize(
    "answer,expected",
    [
        (" calendar.next_events\n", "calendar.next_events"),
        ("none", None),
        ("invented.playbook", None),
        ("calendar.next_events because thanks!!", None),
        (None, None),
    ],
)
def test_local_fallback_only_classifies_rule_misses(tmp_path, monkeypatch, answer, expected):
    db = tmp_path / "sessions.db"
    _jarvis_db(db)
    before = db.read_bytes()
    calls = []

    def chat(prompt, *, tier, **kwargs):
        calls.append((prompt, tier))
        if answer is None:
            raise OSError("local model unavailable")
        return {"text": answer}

    monkeypatch.setattr(llm, "OLLAMA", "http://127.0.0.1:11434")
    monkeypatch.setattr(llm, "chat", chat)
    out = tmp_path / "out.jsonl"
    first, second = shadow_intake.scan(db, out, tmp_path / "cursor", local_fallback=True)
    assert first["route_source"] == "rules"
    assert len(calls) == 1
    assert "thanks!!" in calls[0][0] and calls[0][1] == 1
    assert second["would_route_to"] == (expected or "unrouted (stays with Jarvis)")
    assert second["route_source"] == ("local" if expected else None)
    assert second["matched"] == ""
    assert "thanks!!" not in out.read_text("utf-8")
    assert db.read_bytes() == before


def test_local_fallback_skips_non_loopback_endpoint(monkeypatch):
    def unexpected_model_call(*args, **kwargs):
        pytest.fail("sent a message to a non-loopback endpoint")

    monkeypatch.setattr(llm, "OLLAMA", "http://example.invalid:11434")
    monkeypatch.setattr(llm, "chat", unexpected_model_call)
    assert shadow_intake._route_local("sample request") is None
