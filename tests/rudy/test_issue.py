import importlib.util
import json
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

import pytest

from openjarvis.rudy import playbooks_issue, runner
from openjarvis.rudy.playbooks import PLAYBOOKS
from openjarvis.rudy.store import Store


@pytest.mark.parametrize("filename", ["worker.py", "missing.py", "../outside.py"])
def test_issue_research(tmp_path, monkeypatch, filename):
    repo = tmp_path / "repo"
    repo.mkdir()
    state = tmp_path / "state"
    state.mkdir()
    monkeypatch.setattr(playbooks_issue, "REPO", repo)
    monkeypatch.setattr(playbooks_issue, "RUDY", state)
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(runner.time, "sleep", lambda _: None)
    (repo / "worker.py").touch()
    (tmp_path / "outside.py").touch()
    (repo / "test.log").write_text(
        "OLD LINE\n" + " " * 5000 + "FAILED test_worker", encoding="utf-8"
    )
    (state / "worker.err").write_text("worker timed out", encoding="utf-8")
    backlog = state / "backlog.json"
    backlog.write_text('[{"id": "existing"}]', encoding="utf-8")

    def git(args, **kwargs):
        assert "diff" in args and "--stat" in args
        assert kwargs["cwd"] == repo
        return SimpleNamespace(stdout="worker.py | 2 +-")

    monkeypatch.setattr(playbooks_issue.subprocess, "run", git)
    causes = ["Timeout was too short", "Worker never reached its callback"]
    options = [
        {
            "cause": cause,
            "fix": f"Inspect and correct {cause.lower()}",
            "files": [filename],
        }
        for cause in causes
    ]
    tiers = []

    def chat(prompt, *, tier, **kwargs):
        tiers.append(tier)
        assert "FAILED test_worker" in prompt
        assert "worker timed out" in prompt
        assert "worker.py | 2 +-" in prompt
        assert "OLD LINE" not in prompt
        reply = {"causes": causes} if tier == 1 else {"options": options}
        return dict(
            text=json.dumps(reply),
            model="test",
            route="local",
            tier=tier,
            in_tokens=1,
            out_tokens=1,
            seconds=0,
        )

    monkeypatch.setattr(runner.llm, "chat", chat)
    inputs = {
        "issue": "Worker failed",
        "evidence_paths": ["test.log", str(state / "worker.err")],
    }
    store = Store()
    with closing(store.db):
        mid = store.create("issue.research", inputs)
        result = runner.run(store, mid, PLAYBOOKS)
        if filename == "worker.py":
            assert result["status"] == "done"
            note = Path(result["result"]["output"])
            assert note.parent == state / "issues"
            assert all(cause in note.read_text(encoding="utf-8") for cause in causes)
            # Simulate replay after publishing but before the runner checkpoint.
            playbooks_issue._publish(result["result"]["ctx"])
        else:
            assert result["status"] == "blocked"
            assert not (state / "issues").exists()

    assert tiers[:2] == [1, 2]
    items = json.loads(backlog.read_text(encoding="utf-8"))
    assert items[0] == {"id": "existing"}
    if filename == "worker.py":
        assert len(items) == 2
        assert items[1]["owner"] == "cody"
        assert items[1]["options"] == options
        assert items[1]["issue_note"] == str(note)
    else:
        assert len(items) == 1


@pytest.mark.parametrize("alive", [False, True])
def test_watch_researches_failed_or_stalled_task(tmp_path, monkeypatch, alive):
    script = Path.home() / ".openjarvis" / "rudy" / "watch.py"
    if not script.is_file():
        pytest.skip("watch officer is installed outside the repository")
    spec = importlib.util.spec_from_file_location("rudy_watch", script)
    watch = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(watch)
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))

    def process(args, **kwargs):
        return SimpleNamespace(stdout="123" if alive else "", returncode=0)

    monkeypatch.setattr(watch.subprocess, "run", process)
    calls = []

    def run(store, mid, playbooks):
        mission = store.get(mid)
        calls.append(mission)
        assert path.is_file()
        return {"status": "done", "result": {"output": "verified.md"}}

    monkeypatch.setattr(watch, "rudy_runtime", lambda: (Store, run, PLAYBOOKS))
    path = tmp_path / "T047.json"
    report = tmp_path / "T047.report.md"
    if alive:
        report.write_text("partial report " * 10, encoding="utf-8")
    task = {
        "id": "T047",
        "title": "Example",
        "status": "running",
        "pid": 123,
        "started": watch.NOW - 1800,
        "last_size": 1000,
        "attempts": 2,
        "report": str(report),
    }
    watch.check_running(path, task, {"cody": {"status": "on"}})
    [mission] = calls
    assert mission["playbook"] == "issue.research"
    assert ("stalled" if alive else "failed") in mission["input"]["issue"]
    assert mission["input"]["evidence_paths"] == [str(report) + ".err", str(report)]
    assert json.loads(path.read_text(encoding="utf-8"))["issue_note"] == "verified.md"
