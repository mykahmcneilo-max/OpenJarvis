from contextlib import closing

import pytest

from openjarvis.rudy import playbooks_local, runner
from openjarvis.rudy.playbooks import PLAYBOOKS
from openjarvis.rudy.store import Store

PLAN = {
    "model_id": [1, 0],
    "subtasks": ["Extract findings", "Write the summary"],
    "access_list": [[], [0]],
}


@pytest.fixture
def mission(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setenv("RUDY_LOCAL_TASK_PILOT", "1")
    monkeypatch.setattr(playbooks_local, "VAULT", tmp_path / "vault")
    monkeypatch.setattr(runner.time, "sleep", lambda _: None)
    source = tmp_path / "source.txt"
    source.write_text("Source marker\n" + "x" * 20_000 + "SOURCE TAIL", encoding="utf-8", newline="\n")

    def run(plan, reply):
        calls = []

        def chat(prompt, *, tier, system, **kwargs):
            calls.append((prompt, tier, system))
            return dict(
                text=reply(len(calls)), tier=tier, route="local", model="mock",
                in_tokens=1, out_tokens=1, seconds=0,
            )

        monkeypatch.setattr(runner.llm, "chat", chat)
        store = Store()
        with closing(store.db):
            mid = store.create("local.task", {
                "title": "Summarize", "instructions": "One paragraph",
                "read_paths": [str(source)], "out_path": "draft.md", "lead_plan": plan,
            })
            result = runner.run(store, mid, PLAYBOOKS)
        return result, calls, playbooks_local.VAULT / "draft.md"

    return run


def test_flag_off_uses_legacy_prompt_and_tier(mission, monkeypatch):
    monkeypatch.delenv("RUDY_LOCAL_TASK_PILOT")
    result, calls, path = mission({"invalid": True}, lambda _: "Draft")
    assert result["status"] == "done"
    [(prompt, tier, _)] = calls
    assert tier == 2
    assert prompt == (
        "Title: Summarize\nInstructions: One paragraph\n\nSources:\n"
        "Source 1:\nSource marker\n" + "x" * (20_000 - len("Source marker\n"))
    )
    assert path.read_text(encoding="utf-8") == "Draft\n"


@pytest.mark.parametrize("plan", [
    None,
    PLAN | {"model_id": [2, 0]},
    PLAN | {"model_id": [True, 0]},
    PLAN | {"access_list": [[1], []]},
    PLAN | {"access_list": [[], [False]]},
    PLAN | {"access_list": [[], "all"]},
    PLAN | {"access_list": [[], [0, 0]]},
    {"model_id": [0, 0, 0], "subtasks": ["a", "b", "c"], "access_list": [[], [], []]},
])
def test_invalid_plan_blocks_before_chat(mission, plan):
    result, calls, path = mission(plan, lambda _: "Unused")
    assert result["status"] == "blocked"
    assert "lead plan" in result["result"]["blocker"]
    assert calls == []
    assert not path.exists()


@pytest.mark.parametrize("access", [[0], []])
def test_serial_tiers_and_bounded_predecessor(mission, access):
    plan = PLAN | {"access_list": [[], access]}
    result, calls, path = mission(
        plan, lambda n: "PREDECESSOR " + "z" * 12_000 + "TAIL" if n == 1 else "Final draft",
    )
    assert result["status"] == "done"
    assert [tier for _, tier, _ in calls] == [2, 1]
    assert "Extract findings" in calls[0][0]
    assert "Write the summary" in calls[1][0]
    assert ("PREDECESSOR" in calls[1][0]) == bool(access)
    assert "TAIL" not in calls[1][0]
    assert "z" * 4_000 not in calls[1][0]
    assert all("Source marker" in prompt and "SOURCE TAIL" not in prompt for prompt, _, _ in calls)
    assert path.read_text(encoding="utf-8") == "Final draft\n"


def test_failed_final_step_retries_without_writing(mission):
    result, calls, path = mission(
        PLAN, lambda n: "Verified notes" if n == 1 else "password = synthetic-fixture",
    )
    assert result["status"] == "blocked"
    assert result["attempts"] == runner.MAX_ATTEMPTS
    assert [tier for _, tier, _ in calls] == [2, 1, 1, 1]
    assert all("Verified notes" in prompt for prompt, _, _ in calls[1:])
    assert "credential-like" in calls[-1][0]
    assert "synthetic-fixture" not in str(result)
    assert not path.parent.exists()
