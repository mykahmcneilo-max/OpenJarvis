import json
import sqlite3
from contextlib import closing

import pytest

from openjarvis.rudy import shadow_intake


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


def test_scan_is_read_only_incremental_and_stores_no_text(tmp_path):
    db = tmp_path / "sessions.db"
    _jarvis_db(db)
    before = db.read_bytes()
    out, cur = tmp_path / "out.jsonl", tmp_path / "cursor"

    first = shadow_intake.scan(db, out, cur)
    assert [r["would_route_to"] for r in first] == [
        "school.assignments_due",
        "unrouted (stays with Jarvis)",
    ]
    assert shadow_intake.scan(db, out, cur) == []  # cursor: each message once
    assert db.read_bytes() == before  # Jarvis DB untouched
    stored = out.read_text("utf-8")
    # Only the rule keyword is kept, never the sentence itself.
    assert "any homework due?" not in stored and "thanks" not in stored
    assert all("content" not in json.loads(line) for line in stored.splitlines())
    assert "school.assignments_due | 1" in shadow_intake.summary(out)


def test_scan_missing_db(tmp_path):
    assert shadow_intake.scan(tmp_path / "nope.db", tmp_path / "o", tmp_path / "c") == []
