import importlib.util
import json
from contextlib import closing
from pathlib import Path

import pytest

from openjarvis.rudy import runner
from openjarvis.rudy.playbooks import PLAYBOOKS
from openjarvis.rudy.store import Store


@pytest.mark.parametrize(
    ("reply", "destination", "status"),
    [
        ("A short summary.", "draft.md", "done"),
        ("  ", "draft.md", "blocked"),
        ("password = example-secret-value", "draft.md", "blocked"),
        ("A short summary.", "../outside.md", "blocked"),
        ("A short summary.", "draft.md:stream", "blocked"),
    ],
)
def test_local_task(tmp_path, monkeypatch, reply, destination, status):
    from openjarvis.rudy import playbooks_local

    vault = tmp_path / "vault"
    vault.mkdir()
    monkeypatch.setattr(playbooks_local, "VAULT", vault)
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(runner.time, "sleep", lambda _: None)
    first, second = tmp_path / "first.txt", tmp_path / "second.txt"
    first.write_text("first source\n" + "a" * 15_000, encoding="utf-8")
    second.write_text("second source\n" + "b" * 10_000 + "OVER LIMIT", encoding="utf-8")

    prompts = []

    def chat(prompt, *, tier, **kwargs):
        prompts.append((prompt, tier))
        return dict(
            text=reply, model="qwen3.5:9b", route="local", tier=tier,
            in_tokens=1, out_tokens=1, seconds=0,
        )

    monkeypatch.setattr(runner.llm, "chat", chat)
    store = Store()
    with closing(store.db):
        mid = store.create("local.task", {
            "title": "Summarize sources",
            "instructions": "Write one sentence.",
            "read_paths": [str(first), str(second)],
            "out_path": destination,
        })
        result = runner.run(store, mid, PLAYBOOKS)

    assert result["status"] == status
    assert not (tmp_path / "outside.md").exists()
    if status == "done":
        assert (vault / "draft.md").read_text(encoding="utf-8").strip() == reply
        [(prompt, tier)] = prompts
        assert tier == 2
        assert "first source" in prompt and "second source" in prompt
        assert "OVER LIMIT" not in prompt
        assert prompt.count("b" * 6000) == 0
    else:
        assert list(vault.iterdir()) == []
        if destination != "draft.md":
            assert not prompts


def test_watch_processes_at_most_two_local_jobs(tmp_path, monkeypatch):
    from openjarvis.rudy import playbooks_local

    script = Path.home() / ".openjarvis" / "rudy" / "watch.py"
    if not script.is_file():
        pytest.skip("watch officer is installed outside the repository")
    spec = importlib.util.spec_from_file_location("rudy_watch", script)
    watch = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(watch)
    queue = tmp_path / "queue"
    queue.mkdir()
    backlog = tmp_path / "backlog.json"
    vault = tmp_path / "vault"
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setattr(playbooks_local, "VAULT", vault)
    monkeypatch.setattr(watch, "Q", queue)
    monkeypatch.setattr(watch, "BACKLOG", backlog)
    monkeypatch.setattr(watch, "rudy_runtime", lambda: (Store, runner.run, PLAYBOOKS))

    def chat(prompt, **kwargs):
        return dict(
            text="Local draft", model="qwen3.5:9b", route="local", tier=2,
            in_tokens=1, out_tokens=1, seconds=0,
        )

    monkeypatch.setattr(runner.llm, "chat", chat)
    payload = {"owner": "local", "title": "Draft", "instructions": "Write one line.",
               "read_paths": []}
    (queue / "L1.json").write_text(
        json.dumps(payload | {"id": "L1", "status": "pending", "out_path": "one.md"}),
        encoding="utf-8",
    )
    later = payload | {"id": "L3", "out_path": "three.md"}
    cody = {"id": "C1", "owner": "cody"}
    backlog.write_text(json.dumps([
        cody, payload | {"id": "L2", "out_path": "../outside.md"}, later,
    ]), encoding="utf-8")

    watch.local_queue()

    statuses = {p.stem: task["status"] for p, task in watch.tasks()}
    assert statuses == {"L1": "done", "L2": "failed"}
    assert json.loads(backlog.read_text(encoding="utf-8")) == [cody, later]
    assert (vault / "one.md").read_text(encoding="utf-8") == "Local draft\n"
    assert not (tmp_path / "outside.md").exists()
