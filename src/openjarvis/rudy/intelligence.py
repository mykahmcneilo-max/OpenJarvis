"""Read-only Intelligence snapshot from existing RUDY and vault sources."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from . import playbooks_ops
from .company import vault
from .playbooks import _due_rows

ASSIGNMENTS = "Study/Assignments.md"
SCHOOL_REPORT = "Study/KSU/Daily Deadline Report.md"
CALENDAR_NOTE = "Agents/Army/Ops.md"
REPO_REPORTS = (
    "Research/AI Tooling/RUDY Repo Dispositions (draft).md",
    "Research/AI Tooling/GitHub Repository Test Results.md",
    "Research/AI Tooling/GitHub Repositories.md",
)


def _note(root: Path, path: Path) -> dict | None:
    try:
        if not path.resolve().is_relative_to(root) or not path.is_file():
            return None
        updated = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()
        return {"title": path.stem, "note": path.relative_to(root).as_posix(), "updated": updated}
    except (OSError, RuntimeError):
        return None


def _notes(root: Path, paths) -> list[dict]:
    items = [item for path in paths if (item := _note(root, path))]
    return sorted(items, key=lambda item: (item["updated"], item["note"]), reverse=True)


def _timestamp(value: str) -> str:
    return datetime.fromisoformat(value).astimezone(timezone.utc).isoformat()


def _calendar_sync() -> str | None:
    path = playbooks_ops.KNOWLEDGE_DB.with_name("sync_state.db")
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as db:
            row = db.execute(
                "SELECT last_sync FROM sync_state WHERE connector_id = 'gcalendar'"
            ).fetchone()
        return _timestamp(row[0]) if row and row[0] else None
    except (sqlite3.Error, ValueError):
        return None


def build_intelligence() -> dict:
    root = vault().resolve()
    sources = []
    research = []
    for name in ("TikTok Intel", "Scout Feed"):
        board = _note(root, root / "Research" / f"{name} Board.md")
        picks = _notes(root, (root / "Research" / name).glob("*.md"))[:6]
        research.append({"name": name, "picks": picks})
        latest = picks[0] if picks else None
        sources.append({
            "name": name, "basis": "Latest pick update",
            "last_success": latest["updated"] if latest else None,
            "note": (board or latest or {}).get("note"),
        })

    report = _note(root, root / SCHOOL_REPORT)
    tracker = _note(root, root / ASSIGNMENTS)
    calendar_note = _note(root, root / CALENDAR_NOTE)
    checked = None
    due = None
    if report:
        try:
            match = playbooks_ops.CHECKED.search((root / SCHOOL_REPORT).read_text(encoding="utf-8-sig"))
            checked = _timestamp(match.group(1)) if match else None
        except (OSError, ValueError):
            pass
    if tracker:
        try:
            due = len(_due_rows(root / ASSIGNMENTS, 7))
        except (OSError, ValueError):
            pass
    try:
        events = playbooks_ops._next_events({})["events"][:8]
    except sqlite3.Error:
        events = None

    reports = _notes(root, (root / "Agents" / "Army").glob("*.md"))
    evaluations = _notes(root, (root / note for note in REPO_REPORTS))
    sources.extend([
        {"name": "KSU deadline report", "basis": "Report checked", "last_success": checked,
         "note": report["note"] if report else None},
        {"name": "Assignments", "basis": "Tracker updated", "last_success": tracker["updated"] if tracker else None,
         "note": tracker["note"] if tracker else None},
        {"name": "Google Calendar", "basis": "Last completed sync", "last_success": _calendar_sync(),
         "note": calendar_note["note"] if calendar_note else None},
    ])
    for name, notes in (("Department reports", reports), ("Repo evaluations", evaluations)):
        latest = notes[0] if notes else None
        sources.append({"name": name, "basis": "Latest note update",
                        "last_success": latest["updated"] if latest else None,
                        "note": latest["note"] if latest else None})

    return {
        "research": research, "sources": sources,
        "school": {"checked": checked, "due": due, "report": report, "tracker": tracker},
        "calendar": {"events": events, "note": calendar_note},
        "reports": reports, "evaluations": evaluations,
    }
