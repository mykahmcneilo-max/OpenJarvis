from __future__ import annotations

import datetime as dt
import json
import subprocess

import pytest

from openjarvis.rudy import org

NOW = dt.datetime(2026, 11, 19, 15, tzinfo=dt.timezone.utc)


@pytest.fixture
def studio_dirs(tmp_path, monkeypatch):
    ops = tmp_path / "ops"
    vault = tmp_path / "vault"
    monkeypatch.setenv("RUDY_OPS", str(ops))
    monkeypatch.setenv("RUDY_VAULT", str(vault))

    run = subprocess.run

    def missing_task(command, *args, **kwargs):
        if isinstance(command, (tuple, list)) and str(command[0]).endswith(
            "schtasks.exe"
        ):
            raise FileNotFoundError
        return run(command, *args, **kwargs)

    monkeypatch.setattr(subprocess, "run", missing_task)
    return ops, vault


def _write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding="utf-8")


def test_studio_missing_files_is_read_only(studio_dirs):
    from openjarvis.rudy.studio_feed import build_studio

    ops, vault = studio_dirs
    data = build_studio(NOW)

    assert data == {
        "updated": "2026-11-19T15:00:00+00:00",
        "release": {
            "current": "1.0.0",
            "released_at": None,
            "next_train": None,
            "history": [],
        },
        "pipeline": [],
        "tickets": dict.fromkeys(
            ("backlog", "todo", "doing", "review", "build", "done"), 0
        ),
        "feed": [],
    }
    assert not ops.exists()
    assert not vault.exists()


def test_studio_assigns_seats_and_limits_activity(studio_dirs, monkeypatch):
    from openjarvis.rudy.studio_feed import build_studio

    ops, _ = studio_dirs
    roles = [
        ("inspire", "Inspiration", "Scout"),
        ("build", "Engineering · Desktop", "Desktop Engineer"),
        ("critique", "Critique", "Design Critic"),
        ("test", "QA", "Test Runner"),
        ("smoke", "QA", "Smoke Tester"),
        ("review", "Engineering · Desktop", "Desktop Lead"),
        ("code-review", "QA", "Code Reviewer"),
        ("attack", "Security", "Security Engineer"),
        ("app-attack", "Security", "App Attacker"),
        ("unrelated", "Release", "Release Lead"),
    ]
    roles += [
        (f"engineer-{i}", "Engineering · Desktop", "Desktop Engineer")
        for i in range(30)
    ]
    monkeypatch.setattr(
        org,
        "seats",
        lambda: [
            {
                "id": sid,
                "name": sid,
                "branch": "Company",
                "department": dept,
                "role": role,
            }
            for sid, dept, role in roles
        ],
    )
    timestamp = NOW.timestamp()
    state = {
        sid: {"last": timestamp - i - 4, "last_note": "x" * 250}
        for i, (sid, _, _) in enumerate(roles)
    }
    state["smoke"]["last"] = timestamp - 3601
    state["attack"]["last"] = timestamp + 1
    state["engineer-29"] = {"anchor": timestamp}
    _write(ops / "org_state.json", state)
    _write(
        ops / "queue" / "ignored.json",
        {"owner": "cody", "title": "Other", "started": timestamp},
    )
    _write(
        ops / "queue" / "older.json",
        {
            "owner": "cody2",
            "status": "done",
            "title": "Older",
            "finished": timestamp - 100,
        },
    )
    _write(
        ops / "queue" / "studio.json",
        {
            "owner": "cody2",
            "status": "running",
            "title": "Build Studio",
            "started": timestamp - 4000,
            "last_growth": timestamp - 1,
            "prompt": "private prompt",
        },
    )

    data = build_studio(timestamp)
    pipeline = {stage["stage"]: stage for stage in data["pipeline"]}
    assert list(pipeline) == [
        "inspire",
        "build",
        "critique",
        "test",
        "review",
        "attack",
    ]
    assert [(s["bots"], s["active_1h"]) for s in pipeline.values()] == [
        (1, 1),
        (32, 31),
        (1, 1),
        (2, 1),
        (2, 2),
        (2, 1),
    ]
    assert [entry["who"] for entry in pipeline["build"]["last"]] == [
        "Cody.2",
        "build",
        "engineer-0",
    ]
    assert pipeline["build"]["last"][1]["text"] == "x" * 200
    assert {entry["who"] for entry in pipeline["review"]["last"]} == {
        "review",
        "code-review",
    }
    assert len(data["feed"]) == 30
    assert data["feed"][0] == {
        "at": "2026-11-19T14:59:59+00:00",
        "team": pipeline["build"]["team"],
        "who": "Cody.2",
        "text": "Build Studio",
    }
    assert [entry["at"] for entry in data["feed"]] == sorted(
        (entry["at"] for entry in data["feed"]), reverse=True
    )
    assert "private prompt" not in json.dumps(data)


def test_studio_reads_release_history_and_ticket_counts(studio_dirs):
    from openjarvis.rudy.studio_feed import build_studio

    ops, _ = studio_dirs
    timestamp = NOW.timestamp()
    _write(
        ops / "release" / "state.json",
        {
            "releases": [
                {"version": "1.0.0", "t": timestamp - 7200, "commit": "abcdef0"},
                {
                    "version": "1.1.0",
                    "t": timestamp - 60,
                    "commit": "abcdef1",
                    "changes": 4,
                },
                {"version": "malformed", "t": "NaN"},
            ]
        },
    )
    _write(ops / "org_state.json", ["wrong shape"])
    for index, status in enumerate(("todo", "todo", "done", "review", "other")):
        _write(
            ops / "company" / "tickets" / f"TK-{index}.json",
            {
                "kind": "code",
                "squad": "desktop",
                "title": "A ticket",
                "status": status,
            },
        )
    _write(
        ops / "company" / "tickets" / "TK-7.json", {"kind": "code", "title": "Invalid"}
    )
    data = build_studio(NOW)

    assert data["release"] == {
        "current": "1.1.0",
        "released_at": "2026-11-19T14:59:00+00:00",
        "next_train": None,
        "history": [
            {
                "version": "1.1.0",
                "at": "2026-11-19T14:59:00+00:00",
                "commit": "abcdef1",
                "changes": 4,
            },
            {
                "version": "1.0.0",
                "at": "2026-11-19T13:00:00+00:00",
                "commit": "abcdef0",
                "changes": 0,
            },
        ],
    }
    assert data["tickets"] == {
        "backlog": 0,
        "todo": 2,
        "doing": 0,
        "review": 1,
        "build": 0,
        "done": 1,
    }
    assert data["feed"] == []


@pytest.mark.parametrize("field", ["11/19/2026 12:00:00 PM", "N/A"])
def test_studio_reads_scheduled_next_run(studio_dirs, monkeypatch, field):
    from openjarvis.rudy.studio_feed import build_studio

    def scheduled(command, **kwargs):
        assert command[1:] == [
            "/Query",
            "/TN",
            "RUDY Release Train",
            "/FO",
            "CSV",
            "/V",
        ]
        output = f'"TaskName","Next Run Time","Status"\n"RUDY Release Train","{field}","Ready"\n'
        return subprocess.CompletedProcess(command, 0, stdout=output)

    monkeypatch.setattr(subprocess, "run", scheduled)
    expected = (
        None
        if field == "N/A"
        else dt.datetime(2026, 11, 19, 12).astimezone().isoformat()
    )
    assert build_studio(NOW)["release"]["next_train"] == expected


def test_studio_api_matches_report_host_and_cors_guards(studio_dirs):
    from fastapi.testclient import TestClient

    from openjarvis.rudy import server

    client = TestClient(server.app, base_url=f"http://127.0.0.1:{server.PORT}")
    assert (
        client.get("/api/studio", headers={"Host": "foreign.test"}).status_code == 403
    )
    for origin in (
        "http://tauri.localhost",
        "tauri://localhost",
        "http://localhost:5173",
    ):
        response = client.get("/api/studio", headers={"Origin": origin})
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin
        assert "Origin" in response.headers["vary"]
        assert response.json()["feed"] == []
    foreign = client.get("/api/studio", headers={"Origin": "https://foreign.test"})
    assert foreign.status_code == 200
    assert "access-control-allow-origin" not in foreign.headers
