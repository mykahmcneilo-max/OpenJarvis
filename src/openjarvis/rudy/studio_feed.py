"""Read-only release and team activity snapshot for RUDY Desktop Studio."""

from __future__ import annotations

import csv
import datetime as dt
import json
import os
import subprocess
from pathlib import Path

from . import company, org

TEAMS = {
    "inspire": "Inspiration",
    "build": "Engineering",
    "critique": "Critique",
    "test": "QA",
    "review": "Code Review",
    "attack": "Security",
}
DEPARTMENTS = {
    "Inspiration": "inspire",
    "Critique": "critique",
    "QA": "test",
    "Security": "attack",
}


def _read_dict(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _utc_timestamp(value: object) -> dt.datetime | None:
    if not isinstance(value, (int, float)) or isinstance(value, bool) or value <= 0:
        return None
    try:
        return dt.datetime.fromtimestamp(value, dt.timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def _stage(seat: dict) -> str | None:
    department, role = seat["department"], seat["role"]
    if role == "Code Reviewer":
        return "review"
    if department.startswith("Engineering ·"):
        if role.endswith(" Lead"):
            return "review"
        if seat["branch"] == org.CO and (
            role == "Engineer" or role.endswith(" Engineer")
        ):
            return "build"
    return DEPARTMENTS.get(department)


def _cody_activity(ops: Path, now: dt.datetime) -> tuple[dt.datetime, str] | None:
    latest = None
    for path in sorted((ops / "queue").glob("*.json")):
        task = _read_dict(path)
        title = task.get("title")
        if (
            task.get("owner") != "cody2"
            or not isinstance(title, str)
            or not title.strip()
        ):
            continue
        at = _utc_timestamp(
            task.get("finished") or task.get("last_growth") or task.get("started")
        )
        if at is None:
            try:
                at = _utc_timestamp(path.stat().st_mtime)
            except OSError:
                continue
        if at is not None and at <= now and (latest is None or at > latest[0]):
            latest = at, title
    return latest


def _pipeline(ops: Path, now: dt.datetime) -> tuple[list[dict], list[dict]]:
    state = _read_dict(org.state_path())
    cody = _cody_activity(ops, now)
    if not state and cody is None:
        return [], []

    teams = {
        stage: {"stage": stage, "team": team, "bots": 0, "active_1h": 0, "last": []}
        for stage, team in TEAMS.items()
    }
    cutoff = now - dt.timedelta(hours=1)
    activity: list[tuple[dt.datetime, str, str, str]] = []

    def add(stage: str, name: str, at: dt.datetime | None, note: object) -> None:
        teams[stage]["bots"] += 1
        if at is None or at > now:
            return
        if at >= cutoff:
            teams[stage]["active_1h"] += 1
        if isinstance(note, str) and note.strip():
            activity.append((at, stage, name, note.strip()[:200]))

    for seat in org.seats():
        stage = _stage(seat)
        if stage:
            entry = state.get(seat["id"])
            if not isinstance(entry, dict):
                entry = {}
            add(
                stage,
                seat["name"],
                _utc_timestamp(entry.get("last")),
                entry.get("last_note"),
            )
    add("build", "Cody.2", *(cody or (None, "")))

    feed = []
    for at, stage, name, note in sorted(
        activity, key=lambda event: event[0], reverse=True
    ):
        item = {"at": at.isoformat(), "who": name, "text": note}
        if len(teams[stage]["last"]) < 3:
            teams[stage]["last"].append(item)
        if len(feed) < 30:
            feed.append({**item, "team": TEAMS[stage]})
    return list(teams.values()), feed


def _next_train() -> str | None:
    scheduler = (
        Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "schtasks.exe"
    )
    try:
        output = subprocess.run(
            [str(scheduler), "/Query", "/TN", "RUDY Release Train", "/FO", "CSV", "/V"],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=2,
            check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout
        row = next(csv.DictReader(output.splitlines()), {})
    except (OSError, subprocess.SubprocessError, csv.Error):
        return None

    if row.get("Scheduled Task State") == "Disabled" or row.get("Status") == "Disabled":
        return None
    value = (row.get("Next Run Time") or "").strip()
    for fmt in ("%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y %H:%M:%S"):
        try:
            return dt.datetime.strptime(value, fmt).astimezone().isoformat()
        except (OverflowError, OSError, ValueError):
            continue
    return None


def _release(ops: Path) -> dict:
    rows = _read_dict(ops / "release" / "state.json").get("releases")
    history = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        version, commit = row.get("version"), row.get("commit")
        at = _utc_timestamp(row.get("t"))
        if at is None or not isinstance(version, str) or not isinstance(commit, str):
            continue
        changes = row.get("changes", 0)
        history.append(
            {
                "version": version,
                "at": at.isoformat(),
                "commit": commit,
                "changes": changes if type(changes) is int and changes >= 0 else 0,
            }
        )
    history.sort(key=lambda release: release["at"], reverse=True)
    current = history[0] if history else {"version": "1.0.0", "at": None}
    return {
        "current": current["version"],
        "released_at": current["at"],
        "next_train": _next_train(),
        "history": history,
    }


def build_studio(now: dt.datetime | float) -> dict:
    """Build the Studio response without changing operational files or triggering work."""
    if isinstance(now, dt.datetime):
        now = now.astimezone(dt.timezone.utc)
    else:
        now = dt.datetime.fromtimestamp(now, dt.timezone.utc)

    ops = org.ops_dir()
    pipeline, feed = _pipeline(ops, now)
    tickets = company.tickets()
    return {
        "updated": now.isoformat(),
        "release": _release(ops),
        "pipeline": pipeline,
        "tickets": {
            status: sum(t["status"] == status for t in tickets)
            for status in (*company.OPEN, "done")
        },
        "feed": feed,
    }
