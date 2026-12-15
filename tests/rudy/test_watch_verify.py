"""Codex lane verification and reporting for the installed watch officer."""

from __future__ import annotations

import importlib.util
import json
import shlex
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

from openjarvis.rudy import llm


@pytest.fixture
def watch(tmp_path, monkeypatch):
    script = Path.home() / ".openjarvis" / "rudy" / "watch.py"
    if not script.is_file():
        pytest.skip("watch officer is installed outside the repository")
    spec = importlib.util.spec_from_file_location("rudy_watch", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "R", tmp_path)
    monkeypatch.setattr(module, "WORKTREE", tmp_path / "army checkout")
    monkeypatch.setattr(module, "CTO_WORKTREE", tmp_path / "cto checkout")
    monkeypatch.setattr(module, "REPORTS", tmp_path / "Cody Reports.md")
    monkeypatch.setattr(module, "MERGE_QUEUE", tmp_path / "Merge Queue.md")
    monkeypatch.setattr(module, "cto_snapshot", dict)
    monkeypatch.setattr(module.sys, "path", module.sys.path.copy())
    return module


@pytest.mark.parametrize(
    ("owner", "checkout", "outcome", "verification", "detail"),
    [
        ("cody", "army checkout", 0, "pass", "PASS"),
        ("cody2", "cto checkout", 1, "fail", "pytest exit code 1"),
        (
            "cody2", "cto checkout", "timeout", "fail",
            "timed out after 300 seconds",
        ),
        ("cody", "army checkout", "unavailable", "fail", "could not start pytest"),
    ],
)
def test_finished_lane_records_verification(
    watch, tmp_path, monkeypatch, owner, checkout, outcome, verification, detail,
):
    path = tmp_path / "S6.json"
    report = tmp_path / "S6.report.md"
    original_report = "Engineer report with enough content to qualify as complete.\n"
    report.write_text(original_report, encoding="utf-8")
    task = {
        "id": "S6", "title": "Example", "owner": owner, "status": "running",
        "pid": 123, "report": str(report),
    }
    if owner == "cody2":
        task["cto_baseline"] = {}

    output = [f"pytest output line {n:02}" for n in range(1, 21)]
    stdout = "\n".join(output) + "\n"
    runs = []

    def run(args, **kwargs):
        if args[0] == "tasklist":
            return subprocess.CompletedProcess(args, 0, stdout="")
        runs.append((args, kwargs))
        if outcome == "timeout":
            raise subprocess.TimeoutExpired(args, 300, output=stdout.encode("utf-8"))
        if outcome == "unavailable":
            raise FileNotFoundError("Python is unavailable")
        return subprocess.CompletedProcess(args, outcome, stdout=stdout)

    def chat(prompt, **kwargs):
        assert "## Verified by the watch officer" in prompt
        assert json.loads(path.read_text(encoding="utf-8"))["verify"] == verification
        return {"text": "Example digest"}

    monkeypatch.setattr(watch.subprocess, "run", run)
    monkeypatch.setattr(llm, "chat", chat)
    monkeypatch.setenv("PYTHONPATH", "ignored-parent-path")
    monkeypatch.setenv("PYTEST_ADDOPTS", "ignored-parent-options")
    watch.check_running(path, task, {"cody": {"status": "on"}})

    [(command, options)] = runs
    expected_checkout = tmp_path / checkout
    assert command == [
        r"C:\Users\Uoza\OpenJarvis\.venv\Scripts\python.exe",
        "-m", "pytest", "tests/rudy", "-q", "-p", "no:cacheprovider",
    ]
    assert options["cwd"] == expected_checkout
    assert options["env"]["PYTHONPATH"] == "src"
    [basetemp] = shlex.split(options["env"]["PYTEST_ADDOPTS"])
    assert basetemp.startswith("--basetemp=")
    assert Path(basetemp.removeprefix("--basetemp=")) == (
        expected_checkout / ".pytest-tmp"
    )
    assert options["timeout"] == 300
    assert options["creationflags"] == 0x08000000
    assert options["stdout"] == subprocess.PIPE
    assert options["stderr"] == subprocess.STDOUT

    saved = json.loads(path.read_text(encoding="utf-8"))
    assert saved["status"] == "done"
    assert saved["verify"] == verification
    assert saved["pid"] is None
    if owner == "cody2":
        assert "## READY S6" in watch.MERGE_QUEUE.read_text(encoding="utf-8")
    updated = report.read_text(encoding="utf-8")
    assert updated.startswith(original_report)
    assert "## Verified by the watch officer" in updated
    assert detail in updated
    expected_tail = [] if outcome == "unavailable" else output[-15:]
    actual_tail = [
        line.strip() for line in updated.splitlines() if line.startswith("    ")
    ]
    assert actual_tail == expected_tail
    digest = watch.REPORTS.read_text(encoding="utf-8")
    assert f"S6 Example · {verification.upper()}" in digest
    assert "Example digest" in digest


@pytest.mark.parametrize("owner", ["cody", "cody2"])
def test_dispatch_tells_each_lane_who_runs_tests(watch, tmp_path, monkeypatch, owner):
    (tmp_path / "handoffs").mkdir()
    monkeypatch.setattr(watch, "find_codex", lambda: "codex.exe")
    prompts = []

    def spawn(cmd, *, stdin, stdout, stderr, **kwargs):
        with stdin, stdout, stderr:
            prompts.append(stdin.read())
        return SimpleNamespace(pid=123)

    monkeypatch.setattr(watch, "spawn", spawn)
    watch.dispatch(tmp_path / "S6.json", {
        "id": "S6", "title": "Example", "owner": owner, "prompt": "Write a test.",
    })

    [prompt] = prompts
    reminder = (
        "Don't hunt for a Python runtime; "
        "the watch officer runs the tests after you finish."
    )
    assert prompt.splitlines().count(reminder) == 1
    assert "Write a test." in prompt
