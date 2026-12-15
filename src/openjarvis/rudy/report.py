"""Read-only RUDY status snapshot and its Obsidian report."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path
from tempfile import NamedTemporaryFile

from .playbooks import PLAYBOOKS
from .store import Store, database_path

ROSTER = Path(__file__).with_name("roster.json")
SCHEDULED_WORK = {
    "RUDY Watch Officer": "Check health and dispatch queued work",
    "RUDY TikTok Scout": "Collect and score new TikTok favorites",
    "RUDY Scouts": "Collect and route relevant research",
    "Deep Watch vision": "Read on-screen clues from saved clips",
}


def _task(row: dict, status: str, goal: str) -> dict:
    return {
        "id": row.get("id"),
        "title": row.get("title"),
        "status": status,
        "step": row.get("step"),
        "total_steps": row.get("total_steps"),
        "progress_pct": row.get("progress_pct"),
        "goal": row.get("milestone") or row.get("goal") or goal,
    }


def _mission(row: dict, goal: str) -> dict:
    steps = PLAYBOOKS.get(row["playbook"], {}).get("steps", [])
    total = len(steps)
    completed = max(0, min(row["step"], total))
    current = min(completed + 1, total)
    return {
        "id": row["id"],
        "title": row["playbook"],
        "status": row["status"],
        "step": current or None,
        "step_name": steps[current - 1]["name"] if current else None,
        "total_steps": total or None,
        "progress_pct": round(100 * completed / total, 1) if total else None,
        "local_tokens": row["used_tokens"],
        "goal": goal,
    }


def _free_cloud_24h(state_dir: Path) -> dict | None:
    """Free-cloud gateway calls in the last 24 h, from its own request log (read-only); None if unavailable."""
    db = state_dir / "freellmapi-local" / "freellmapi.db"
    if not db.is_file():
        return None
    try:
        con = sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2)
        try:
            rows = con.execute(
                "select platform, count(*), sum(status='success'), coalesce(sum(input_tokens),0)+coalesce(sum(output_tokens),0), "
                "max(strftime('%s', created_at)) from requests where created_at >= datetime('now','-1 day') "
                "and not (platform = 'custom' and model_id like 'rudy-local%') group by platform").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return None
    by = {p: {"calls": n, "ok": int(ok or 0), "tokens": int(t or 0)} for p, n, ok, t, _ in rows}
    last = max((float(r[4]) for r in rows if r[4]), default=None)
    return {"calls": sum(v["calls"] for v in by.values()), "ok": sum(v["ok"] for v in by.values()),
            "tokens": sum(v["tokens"] for v in by.values()), "by_provider": by, "last_call_at": last}


def _premium_total() -> int | None:
    try:
        from . import premium

        return premium.total_calls()
    except Exception:
        return None


def _paid_today() -> dict | None:
    try:
        from . import premium

        day = premium.spent_today()
        return {"usd": float(day.get("usd", 0.0)), "calls": int(day.get("calls", 0)), "cap_usd": premium.daily_cap()}
    except Exception:
        return None


def _limits(status_board: str, duty: dict, surge: dict | None = None) -> dict:
    """Quota used per lead: duty.json, then the Status Board, then the watch officer's surge.json."""
    usage = {}
    surge = surge if isinstance(surge, dict) else {}
    for name, label in (("cody", "Cody.1"), ("zack", "Zack.1")):
        entry = duty.get(name, {})
        limits = {
            period: entry.get(period) if isinstance(entry, dict) else None
            for period in ("five_hour", "weekly")
        }
        line = next(
            (line for line in status_board.splitlines() if line.startswith(f"| {label} limits |")),
            "",
        )
        sample = surge.get("codex" if name == "cody" else "claude")
        sample = sample if isinstance(sample, dict) else {}
        for key, period in (("five_hour", "5-hour"), ("weekly", "weekly")):
            match = re.search(rf"{period} ([0-9.]+)%", line)
            if limits[key] is None and match:
                limits[key] = float(match[1])
            value = sample.get(key)
            if limits[key] is None and isinstance(value, (int, float)) and not isinstance(value, bool):
                limits[key] = float(value)
        # When the reading was taken (epoch seconds), so the app can show its age instead of passing old numbers off as live.
        checked = sample.get("checked_at", sample.get("checked"))
        limits["checked_at"] = float(checked) if isinstance(checked, (int, float)) and not isinstance(checked, bool) else None
        for key in ("resets_at", "weekly_resets_at"):
            v = sample.get(key)
            limits[key] = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 else None
        usage[name] = limits
    return usage


def build_report(
    *,
    state_dir: Path | None = None,
    db_path: Path | None = None,
    note_path: Path | None = None,
    roster_path: Path = ROSTER,
    persist: bool = True,
) -> tuple[dict, str]:
    """Return structured data and Markdown, optionally replacing the Obsidian report note."""
    state_dir = state_dir or Path.home() / ".openjarvis" / "rudy"
    db_path = db_path or database_path()
    note_path = note_path or Path.home() / "Documents" / "Jarvis Notes" / "Agents" / "RUDY Report.md"
    teams = json.loads(roster_path.read_text(encoding="utf-8"))["teams"]
    warnings: list[str] = []

    def read(path: Path, default):
        try:
            data = path.read_text(encoding="utf-8-sig")
            if isinstance(default, str):
                return data.strip()
            parsed = json.loads(data)
            if isinstance(parsed, type(default)):
                return parsed
        except (OSError, ValueError):
            pass
        warnings.append(f"{path.name} unavailable")
        return default

    # Read backlog first so a task forwarded into the queue is counted there once.
    backlog_rows = read(state_dir / "backlog.json", [])
    queue_rows = [
        read(path, {}) for path in sorted((state_dir / "queue").glob("*.json"))
    ]
    queue_rows = [row for row in queue_rows if row.get("id")]
    queue_ids = {row["id"] for row in queue_rows}
    duty = read(state_dir / "duty.json", {})
    watch = read(state_dir / "watch.last", "")
    status_board_path = note_path.with_name("RUDY Status Board.md")
    status_board = read(status_board_path, "") if status_board_path.is_file() else ""
    limits = _limits(status_board, duty, read(state_dir / "surge.json", {}))
    try:
        rows = Store.read_missions(db_path)
    except sqlite3.Error:
        warnings.append("Mission store unavailable")
        rows = None

    goals = {team["id"]: team["goal"] for team in teams}
    worker_teams = {
        member["name"]: team["id"] for team in teams for member in team["members"]
    }
    command_goal = goals.get("command", "RUDY rollout")
    queue = [
        _task(row, row.get("status", "unknown"), goals.get(row.get("department"), command_goal))
        | {"owner": row.get("owner")}
        for row in queue_rows
    ]
    backlog = [
        _task(row, "backlog", goals.get(row.get("department"), command_goal))
        for row in backlog_rows
        if isinstance(row, dict) and row.get("id") and row["id"] not in queue_ids
    ]
    current_tasks = [
        task for task in queue if task["status"] not in {"done", "cancelled"}
    ]
    current_tasks.sort(key=lambda task: task["status"] != "running")

    unassigned = []
    members = {}
    for team in teams:
        team["member_count"] = len(team["members"])
        for member in team["members"]:
            name = member["name"]
            kind = member["kind"]
            duty_key = {"codex": "cody", "claude": "zack"}.get(kind)
            member["missions"] = []
            member["usage"] = {
                "local_tokens": 0 if rows is not None and kind in {"local", "script"} else None,
                "premium_calls": 0 if kind in {"local", "script"} else None,
                "limit_pct_used": limits.get(duty_key),
            }
            member["duty"] = duty.get(duty_key)
            members[name] = member
            if duty_key:
                member["missions"].extend(
                    task for task in current_tasks
                    if task["owner"] in {duty_key, name} or (
                        kind == "codex" and not task["owner"]
                    )
                )

    for row in rows or []:
        playbook = PLAYBOOKS.get(row["playbook"], {})
        worker = row["worker"] or playbook.get("worker")
        team_id = worker_teams.get(worker) or row["department"] or playbook.get("department")
        goal = goals.get(team_id, "Department goal unknown")
        member = members.get(worker)
        if member is not None and member["usage"]["local_tokens"] is not None:
            member["usage"]["local_tokens"] += row["used_tokens"]
        if row["status"] in {"done", "cancelled"}:
            continue
        mission = _mission(row, goal)
        if member is None:
            unassigned.append(mission | {"department": team_id, "worker": worker})
        else:
            member["missions"].append(mission)

    for name, title in SCHEDULED_WORK.items():
        if name in members and not members[name]["missions"]:
            members[name]["missions"].append(
                _task({"title": title}, "standing assignment", goals[worker_teams[name]])
            )

    report = {
        "teams": teams,
        "queue": current_tasks,
        "backlog": backlog,
        "duty": duty,
        "watch_last": watch or None,
        "unassigned_missions": unassigned,
        # User 2026-12-06 turned Codex/ChatGPT off (codex.off); the app shows that seat as off, not as working.
        "codex_off": (state_dir / "codex.off").exists(),
        "usage": {
            "local_tokens": sum(row["used_tokens"] for row in rows) if rows is not None else None,
            "premium_calls": _premium_total(),
            "preview_premium_calls": 0,
            "limit_pct_used": limits,
            "free_cloud_24h": _free_cloud_24h(state_dir),
            "paid_today": _paid_today(),
            "watch_snapshot": next(
                (line for line in status_board.splitlines() if line.startswith("Updated ")), None
            ),
        },
        "warnings": warnings,
    }
    markdown = _render(report)
    if not persist:
        return report, markdown
    # Readers see a complete report even when several GETs arrive together.
    with NamedTemporaryFile(dir=note_path.parent, encoding="utf-8", mode="w", delete=False) as temp:
        temporary_path = Path(temp.name)
        try:
            temp.write(markdown)
            temp.close()
            os.replace(temporary_path, note_path)
        finally:
            temporary_path.unlink(missing_ok=True)
    return report, markdown


def _render(report: dict) -> str:
    def value(item) -> str:
        return "unknown" if item is None else str(item)

    def mission_line(mission: dict) -> str:
        progress = mission["progress_pct"]
        step_name = f" ({mission['step_name']})" if mission.get("step_name") else ""
        tokens = f" · {mission['local_tokens']} local tokens" if "local_tokens" in mission else ""
        return (
            f"- {mission['title']} [{mission['status']}] · "
            f"step {value(mission['step'])} of {value(mission['total_steps'])}{step_name} · "
            f"{f'{progress}%' if progress is not None else 'progress unknown'}{tokens} · "
            f"{mission['goal']}"
        )

    usage = report["usage"]
    lines = [
        "# RUDY Report",
        "",
        f"- Watch officer last check: {value(report['watch_last'])}",
        f"- Mission-store local tokens: {value(usage['local_tokens'])}",
        f"- Premium calls: {value(usage['premium_calls'])} overall, "
        f"{usage['preview_premium_calls']} in local preview",
    ]
    if usage["watch_snapshot"]:
        lines.append(f"- Limit snapshot: {usage['watch_snapshot']}")
    lines.extend(f"- {warning}" for warning in report["warnings"])
    for team in report["teams"]:
        lines.extend(("", f"## {team['name']} ({team['member_count']})", "", team["goal"]))
        for member in team["members"]:
            usage = member["usage"]
            model = member["model"] or ("script" if member["kind"] == "script" else "model unknown")
            lines.extend((
                "",
                f"### {member['name']} · {model}",
                "",
                f"- Schedule: {member['schedule']}",
                f"- Local tokens: {value(usage['local_tokens'])} · "
                f"premium calls: {value(usage['premium_calls'])}",
            ))
            if isinstance(member["duty"], dict):
                duty = member["duty"]
                lines.append(f"- Duty: {value(duty.get('status'))} · mode {value(duty.get('mode'))}")
            if usage["limit_pct_used"] is not None:
                periods = usage["limit_pct_used"]
                lines.append(
                    f"- Limit used (%, 5-hour / weekly): "
                    f"{value(periods['five_hour'])} / {value(periods['weekly'])}"
                )
            lines.extend(mission_line(mission) for mission in member["missions"])
            if not member["missions"]:
                lines.append("- No current mission recorded")
    for heading, tasks in (
        ("Unassigned missions", report["unassigned_missions"]),
        ("Dispatch queue", report["queue"]),
        ("Backlog", report["backlog"]),
    ):
        lines.extend(("", f"## {heading} ({len(tasks)})", ""))
        lines.extend(mission_line(task) for task in tasks)
    return "\n".join(lines) + "\n"
