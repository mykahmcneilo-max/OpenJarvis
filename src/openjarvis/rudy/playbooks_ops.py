"""Read-only school and reliability playbooks."""

from __future__ import annotations

import re
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from http.client import HTTPConnection, HTTPException
from pathlib import Path

from . import runner

REPORT = Path.home() / "Documents/Jarvis Notes/Study/KSU/Daily Deadline Report.md"
KNOWLEDGE_DB = Path.home() / ".openjarvis/knowledge.db"
CHECKED = re.compile(
    r"\bChecked\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"
    r"(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)(?![\w:+-])"
)
EMAIL = re.compile(r"[\w.!#$%&'*+/=?^`{|}~@-]+@[\w.-]+")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _verify_report(ctx: dict) -> tuple[bool, str]:
    try:
        match = CHECKED.search(REPORT.read_text(encoding="utf-8-sig"))
        if not match:
            raise ValueError
        checked = datetime.fromisoformat(match.group(1)).astimezone()
    except (OSError, ValueError):
        raise runner.Blocker(
            "school heartbeat stale: missing or invalid Checked timestamp"
        ) from None
    if not timedelta(0) <= _now() - checked < timedelta(hours=26):
        raise runner.Blocker(f"school heartbeat stale: Checked {checked.isoformat()}")
    ctx["report_checked"] = checked.isoformat()
    return True, f"Checked {checked.isoformat()}"


def _next_events(ctx: dict) -> dict:
    start = _now()
    end = start + timedelta(days=3)
    with closing(sqlite3.connect(f"{KNOWLEDGE_DB.as_uri()}?mode=ro", uri=True)) as db:
        rows = db.execute(
            """
            SELECT title, timestamp FROM knowledge_chunks
            WHERE source = 'gcalendar' AND chunk_index = 0 AND deleted_at IS NULL
              AND julianday(timestamp) >= julianday(?)
              AND julianday(timestamp) < julianday(?)
            ORDER BY julianday(timestamp), title
            """,
            (start.isoformat(), end.isoformat()),
        ).fetchall()
    return {
        "events": [
            {"title": EMAIL.sub("[redacted]", title), "start": ts} for title, ts in rows
        ]
    }


def _jarvis_health(ctx: dict) -> dict:
    try:
        with closing(HTTPConnection("127.0.0.1", 8000, timeout=3)) as conn:
            conn.request("GET", "/health")
            with conn.getresponse() as response:
                status = response.status
    except (OSError, HTTPException) as exc:
        raise runner.Blocker(
            f"Jarvis health check failed: {type(exc).__name__}"
        ) from None
    if status != 200:
        raise runner.Blocker(f"Jarvis health check returned HTTP {status}")
    return {"health_status": status}


OPS_PLAYBOOKS = {
    "school.report_freshness": {
        "department": "school",
        "output": "report_checked",
        "steps": [
            {"name": "verify report freshness", "kind": "verify", "fn": _verify_report}
        ],
    },
    "calendar.next_events": {
        "department": "school",
        "output": "events",
        "steps": [
            {
                "name": "read upcoming events",
                "kind": "tool",
                "idempotent": True,
                "fn": _next_events,
            },
        ],
    },
    "reliability.jarvis_health": {
        "department": "reliability",
        "output": "health_status",
        "steps": [
            {
                "name": "check Jarvis health",
                "kind": "tool",
                "idempotent": True,
                "fn": _jarvis_health,
            },
        ],
    },
}
