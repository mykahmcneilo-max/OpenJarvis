import json
from contextlib import nullcontext
from types import SimpleNamespace

import pytest

from openjarvis.rudy import llm, runner, store
from openjarvis.rudy import playbooks_blue as blue
from openjarvis.rudy.playbooks import PLAYBOOKS


@pytest.fixture
def sweep(tmp_path, monkeypatch):
    home = tmp_path / "profile"
    baseline = home / ".openjarvis/rudy/integrity-baseline.json"
    report = home / "Documents/Jarvis Notes/Research/Blue Team Sweep.md"
    baseline.parent.mkdir(parents=True)
    report.parent.mkdir(parents=True)
    monkeypatch.setattr(blue, "HOME", home)
    monkeypatch.setattr(blue, "BASELINE", baseline)
    monkeypatch.setattr(blue, "REPORT", report)
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    return home, baseline, report


def test_first_sweep_records_only_the_requested_file_scope(sweep, monkeypatch):
    home, baseline, _ = sweep
    files = (
        ".claude/skills/a/SKILL.md",
        ".codex/skills/b/rules.json",
        ".openjarvis/rudy/runner.py",
        ".openjarvis/main.py",
    )
    for relative in (
        *files,
        ".openjarvis/rudy/sub/nested.py",
        ".openjarvis/config.toml",
    ):
        path = home / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"abc")
    monkeypatch.setattr(blue, "_scheduled_tasks", lambda: [r"\Example"])
    monkeypatch.setattr(blue, "_startup_entries", list)
    monkeypatch.setattr(blue, "_defender_detections", list)

    data = blue._collect({})["sweep"]

    snapshot = json.loads(baseline.read_text(encoding="utf-8"))
    digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    assert snapshot == {"files": dict.fromkeys(files, digest), "tasks": [r"\Example"]}
    assert data["baseline"] == "created"
    assert data["evidence"] == {}


def test_playbook_reports_drift_startup_and_defender(sweep, tmp_path, monkeypatch):
    home, baseline, report = sweep
    (home / ".openjarvis/changed.py").write_text("changed", encoding="utf-8")
    (home / ".openjarvis/new.py").write_text("new", encoding="utf-8")
    original = json.dumps(
        {
            "files": dict.fromkeys(
                [".openjarvis/changed.py", ".openjarvis/gone.py"], "0" * 64
            ),
            "tasks": [r"\Existing"],
        }
    )
    baseline.write_text(original, encoding="utf-8")
    monkeypatch.setattr(blue, "_scheduled_tasks", lambda: [r"\existing", r"\New, Job"])
    monkeypatch.setattr(blue, "_startup_entries", lambda: ["Startup | Example"])
    monkeypatch.setattr(blue, "_defender_detections", lambda: ["ThreatID 17"])

    def chat(prompt, *, tier, local_only, **kwargs):
        assert tier == 1
        assert local_only
        assert "ThreatID 17" in prompt
        assert r"\existing" not in prompt
        return {
            "text": '{"findings":[{"id":"E001","reason":"Defender recorded a threat."}]}',
            "model": "fixture",
            "route": "local",
            "tier": tier,
            "in_tokens": 1,
            "out_tokens": 1,
            "seconds": 0,
        }

    monkeypatch.setattr(runner.llm, "chat", chat)
    db = store.Store(tmp_path / "missions.db")
    mission = runner.run(db, db.create("blue.sweep", {}), PLAYBOOKS)

    assert mission["status"] == "done"
    assert mission["result"]["output"] == str(report)
    markdown = report.read_text(encoding="utf-8")
    for expected in (
        "Changed file | .openjarvis/changed.py",
        "New file | .openjarvis/new.py",
        "Missing file | .openjarvis/gone.py",
        r"\New, Job",
        "Startup | Example",
        "ThreatID 17",
        "Defender recorded a threat.",
    ):
        assert expected.rstrip() in markdown
    assert r"\existing" not in markdown
    assert baseline.read_text(encoding="utf-8") == original


def test_failed_task_query_leaves_baseline_uninitialized(sweep, monkeypatch):
    _, baseline, _ = sweep

    def unavailable():
        raise OSError("fixture")

    monkeypatch.setattr(blue, "_scheduled_tasks", unavailable)
    monkeypatch.setattr(blue, "_startup_entries", list)
    monkeypatch.setattr(blue, "_defender_detections", lambda: ["ThreatID 17"])
    data = blue._collect({})["sweep"]

    assert not baseline.exists()
    assert data["baseline"] == "unavailable"
    assert "Scheduled tasks" in data["errors"]
    assert "ThreatID 17" in data["evidence"]["E001"]


def test_corrupt_baseline_is_reported_and_preserved(sweep, monkeypatch):
    _, baseline, _ = sweep
    baseline.write_text("incomplete", encoding="utf-8")
    monkeypatch.setattr(blue, "_scheduled_tasks", list)
    monkeypatch.setattr(blue, "_startup_entries", list)
    monkeypatch.setattr(blue, "_defender_detections", list)

    data = blue._collect({})["sweep"]

    assert data["baseline"] == "unavailable"
    assert "Integrity baseline" in data["errors"]
    assert baseline.read_text(encoding="utf-8") == "incomplete"


def test_scheduled_tasks_parse_quoted_csv_without_headers(monkeypatch):
    monkeypatch.setattr(
        blue,
        "_windows_output",
        lambda *args, **kwargs: '"\\Folder\\Example, job","N/A","Ready"\r\n',
    )
    assert blue._scheduled_tasks() == [r"\Folder\Example, job"]


@pytest.mark.parametrize(
    "triage",
    [
        '{"findings":[{"id":"E999","reason":"Unknown evidence."}]}',
        '{"findings":[{"id":"E001","reason":"  "}]}',
        '{"findings":[{"id":"E001","reason":"First"},{"id":"E001","reason":"Again"}]}',
    ],
)
def test_verifier_rejects_unsupported_model_findings(triage):
    context = {
        "sweep": {"evidence": {"E001": "Defender | ThreatID 17"}},
        "triage": triage,
    }
    assert not blue._verify(context)[0]


def test_local_only_ollama_rejects_redirects(monkeypatch):
    class Connection:
        def __init__(self, host, port, **kwargs):
            assert (host, port) == ("127.0.0.1", 11434)

        def request(self, method, path, **kwargs):
            assert (method, path) == ("POST", "/api/chat")

        def getresponse(self):
            return nullcontext(SimpleNamespace(status=307))

        def close(self):
            pass

    def no_urlopen(*args, **kwargs):
        pytest.fail("Local-only chat reached the configurable HTTP client")

    monkeypatch.setattr(llm, "HTTPConnection", Connection)
    monkeypatch.setattr(llm.urllib.request, "urlopen", no_urlopen)
    with pytest.raises(ConnectionError, match="HTTP 307"):
        llm.chat("fixture", local_only=True)
