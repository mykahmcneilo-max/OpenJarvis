"""iMessage features: reminders, remembered facts, status, yes/no answers, long answers, scheduler."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from openjarvis.server import text_assistant as ta

NOW = datetime(2026, 11, 24, 11, 58)


@pytest.mark.parametrize("text, when, what", [
    ("remind me at 6 to submit the lab", NOW.replace(hour=18, minute=0), "submit the lab"),
    ("remind me at 6pm to submit the lab", NOW.replace(hour=18, minute=0), "submit the lab"),
    ("Remind me to call mom at 7:30 pm", NOW.replace(hour=19, minute=30), "call mom"),
    ("remind me in 20 min to stretch", NOW + timedelta(minutes=20), "stretch"),
    ("remind me to drink water in 2 hours", NOW + timedelta(hours=2), "drink water"),
    ("remind me tomorrow at 9 to email Dr. X", (NOW + timedelta(days=1)).replace(hour=9, minute=0), "email Dr. X"),
    ("remind me at 9am tomorrow to email Dr. X", (NOW + timedelta(days=1)).replace(hour=9, minute=0), "email Dr. X"),
    ("remind me to pay rent tomorrow", (NOW + timedelta(days=1)).replace(hour=9, minute=0), "pay rent"),
    ("remind me at 11 to sleep", NOW.replace(hour=23, minute=0), "sleep"),
])
def test_parse_reminder(text, when, what):
    assert ta.parse_reminder(text, NOW) == (when, what)


def test_unreadable_time_gets_help_not_a_guess():
    assert ta.parse_reminder("remind me about stuff", NOW) is None
    assert "Try" in ta.handle("remind me about stuff")


def test_reminder_round_trip_and_scheduler_sends_it():
    reply = ta.handle("remind me in 1 min to stretch")
    assert "stretch" in reply and "#1" in reply
    assert "stretch" in ta.handle("reminders")
    sent = []
    s = ta.TextScheduler(lambda m: sent.append(m) or True)
    assert s.run_once(datetime.now()) == []  # not due yet
    s.run_once(datetime.now() + timedelta(minutes=2))
    assert sent and sent[0] == "⏰ Reminder: stretch"
    assert ta.handle("reminders") == "No reminders set."


def test_failed_send_is_retried():
    ta.add_reminder(datetime.now() - timedelta(minutes=1), "retry me")
    s = ta.TextScheduler(lambda m: False)
    s.run_once()
    assert [r["what"] for r in ta.list_reminders()] == ["retry me"]


def test_cancel_reminder():
    ta.handle("remind me in 5 min to a")
    assert ta.handle("cancel reminder 1") == "Cancelled reminder #1."
    assert ta.handle("cancel reminder 9") == "No reminder #9."


def test_remember_list_forget_and_context():
    assert ta.handle("remember my advisor is Dr. Lee") == "Saved. I'll keep that in mind."
    ta.handle("remember that I park in lot P30")
    assert "Dr. Lee" in ta.handle("what do you remember")
    assert "Dr. Lee" in ta.facts_context()
    assert ta.facts_path().exists()  # kept in the vault, editable
    assert "Dr. Lee" in ta.handle("forget 1")
    assert ta.facts() == ["I park in lot P30"]
    assert ta.handle("remember when we went to the beach?") is None  # a question, not a fact


def test_yes_no_only_when_a_question_is_open():
    assert ta.handle("yes") is None  # nothing open: normal chat answers it
    ta.open_ask("RM-1", "Ok to send the hold email?")
    assert ta.handle("yeah go ahead").startswith("Got it: yes")
    row = json.loads((ta.state_dir() / "answers.jsonl").read_text(encoding="utf-8").splitlines()[-1])
    assert row["ask"] == "RM-1" and row["answer"] == "yes"
    assert ta.handle("no") is None  # closed after one answer


def test_long_answer_goes_to_vault_with_link():
    text = ta.long_answer("Explain photosynthesis", "Plants make sugar from light. " * 60, NOW)
    assert text.startswith("Plants make sugar from light.") and "obsidian://open?vault=Jarvis%20Notes" in text
    notes = list((ta.vault_dir() / "Texts").rglob("*.md"))
    assert len(notes) == 1 and "Explain photosynthesis" in notes[0].read_text(encoding="utf-8")


def test_brief_and_wrap_use_due_dates(monkeypatch):
    items = [{"assignment": "Lab 4", "class": "BIO", "days_left": 0},
             {"assignment": "Essay", "class": "ENG", "days_left": 1},
             {"assignment": "Quiz", "class": "", "days_left": -1, "overdue": True}]
    monkeypatch.setattr(ta, "_due", lambda days=2: items)
    b = ta.brief_text(NOW)
    assert "Due today:\n• Lab 4 (BIO)" in b and "Due tomorrow:\n• Essay (ENG)" in b and "Overdue" in b
    assert "Heads-up, due tomorrow:\n• Essay (ENG)" in ta.wrap_text(NOW)


def test_brief_sent_once_in_its_hour_only(monkeypatch):
    monkeypatch.setattr(ta, "_due", lambda days=2: [])
    sent = []
    s = ta.TextScheduler(lambda m: sent.append(m) or True)
    s.run_once(NOW.replace(hour=15))  # afternoon restart: no stale brief
    assert sent == []
    s.run_once(NOW.replace(hour=8, minute=5))
    s.run_once(NOW.replace(hour=8, minute=30))
    assert len(sent) == 1 and sent[0].startswith("Good morning")
    s.run_once(NOW.replace(hour=21, minute=1))
    assert sent[-1].startswith("Wrap-up")


def test_status_reads_usage(monkeypatch, tmp_path):
    monkeypatch.setattr(ta, "_due", lambda days=2: [])
    monkeypatch.setattr(ta.Path, "home", lambda: tmp_path)
    (tmp_path / ".openjarvis" / "rudy").mkdir(parents=True)
    (tmp_path / ".openjarvis" / "rudy" / "surge.json").write_text(
        json.dumps({"claude": {"five_hour": 23, "weekly": 57}, "codex": {"weekly": 100}}))
    assert "Claude 23% 5h · 57% week" in ta.status_text() and "Codex 100% week" in ta.status_text()


def _bridge(tmp_path, answer="jarvis answer"):
    from openjarvis.core.events import EventBus
    from openjarvis.server.channel_bridge import ChannelBridge
    from openjarvis.server.session_store import SessionStore

    seen = []
    agent = SimpleNamespace(_engine=None, _model="qwen3.5:9b",
                            run=lambda prompt, images=None: seen.append(prompt) or SimpleNamespace(content=answer))
    b = ChannelBridge(channels={}, session_store=SessionStore(db_path=str(tmp_path / "s.db")),
                      bus=EventBus(), deep_research_agent=agent)
    return b, seen


def test_bridge_texts_get_commands_facts_and_short_long_answers(tmp_path):
    b, seen = _bridge(tmp_path, answer="Long. " * 300)
    assert "I'll text you" in b.respond("+1", "remind me in 10 min to stretch", "sendblue")["content"]
    b.respond("+1", "remember my advisor is Dr. Lee", "sendblue")
    r = b.respond("+1", "who is my advisor", "sendblue")
    assert "Dr. Lee" in seen[-1]  # remembered facts reach the local model
    assert "obsidian://" in r["content"] and len(r["content"]) < 600
    assert "obsidian://" not in b.respond("+1", "hi", "slack")["content"]  # other channels unchanged


def test_voice_memo_is_transcribed_not_treated_as_photo(monkeypatch, tmp_path):
    from openjarvis.server import webhook_routes as wr

    monkeypatch.setattr(wr, "_media_dir", lambda: tmp_path)
    monkeypatch.setattr(wr, "_transcribe", lambda path: "remind me in 5 min to stretch")
    chan = SimpleNamespace(fetch_media=lambda url: (b"caf-bytes", "audio/x-caf"))
    images, att = wr._save_inbound_media(chan, "https://x/voice.caf")
    assert images == [] and att[0]["kind"] == "audio" and att[0]["transcript"].startswith("remind me")
    assert wr._looks_like_audio("https://cdn/x/Audio%20Message.caf?sig=1")
    assert not wr._looks_like_audio("https://cdn/x/IMG_1.heic")


@pytest.mark.parametrize("text, when, what", [
    ("Remind me in five minutes to stretch.", NOW + timedelta(minutes=5), "stretch"),
    ("remind me in half an hour to eat", NOW + timedelta(minutes=30), "eat"),
    ("remind me in an hour to leave", NOW + timedelta(hours=1), "leave"),
    ("remind me at six thirty pm to cook", NOW.replace(hour=18, minute=30), "cook"),
    ("remind me at seven to run", NOW.replace(hour=19, minute=0), "run"),
])
def test_spoken_numbers_from_voice_memos(text, when, what):
    assert ta.parse_reminder(text, NOW) == (when, what)
