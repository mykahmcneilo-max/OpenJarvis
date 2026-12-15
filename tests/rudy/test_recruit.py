import json
import subprocess

from openjarvis.rudy import playbooks_recruit as recruit
from openjarvis.rudy.playbooks import PLAYBOOKS


def test_recruit_playbook_publishes_verified_roster(monkeypatch, tmp_path):
    playbook = PLAYBOOKS["recruit.scan"]
    gather, grade, verify, publish = playbook["steps"]
    assert [s["kind"] for s in playbook["steps"]] == ["tool", "llm", "verify", "tool"]
    assert grade["fixed_tier"]
    monkeypatch.setattr(recruit, "recruits_path", lambda: tmp_path / "recruits.json")
    monkeypatch.setattr(recruit, "vault", lambda: tmp_path)
    monkeypatch.setattr(
        recruit,
        "_ollama_list",
        lambda: (
            "NAME ID SIZE MODIFIED\nqwen3-vl:8b abc 6.1 GB yesterday\ncustom:latest def 16 GB today"
        ),
    )
    ctx = gather["fn"]({})
    candidates = {row["name"]: row for row in ctx["candidates"]}
    assert candidates["qwen3-vl:8b"]["installed"]
    assert candidates["qwen3-vl:8b"]["icon"] == "flagship"
    assert candidates["custom:latest"]["tier"] == "standard"
    assert "qwen2.5vl:7b" in grade["prompt"](ctx)

    row = {
        "coding": 3,
        "vision": 5,
        "reasoning": 3,
        "license_fit": "permissive",
        "vram_gb": 9.2,
        "rationale": "Compare image reading against qwen2.5vl:7b.",
    }
    grades = {name: dict(row) for name in candidates}
    grades["custom:latest"].update(vram_gb=16, license_fit="unknown")
    ctx["grades"] = json.dumps({"hallucinated:latest": row})
    assert not verify["fn"](ctx)[0]
    ctx["grades"] = json.dumps(grades)
    assert verify["fn"](ctx)[0]
    publish["fn"](ctx)

    saved = json.loads((tmp_path / "recruits.json").read_text(encoding="utf-8"))
    by_name = {entry["name"]: entry for entry in saved["candidates"]}
    assert by_name["qwen3-vl:8b"]["fits_vram"] is True
    assert by_name["custom:latest"]["fits_vram"] is False
    note = (tmp_path / "Research" / "Recruits.md").read_text(encoding="utf-8")
    assert "\u2605" in note
    assert "qwen3-vl:8b" in note


def test_inventory_uses_only_ollama_list_and_falls_back(monkeypatch):
    def unavailable(command, **kwargs):
        assert command == ["ollama", "list"]
        raise FileNotFoundError

    monkeypatch.setattr(subprocess, "run", unavailable)
    candidates = recruit._gather({})
    assert "unavailable" in candidates["inventory"]
    assert candidates["candidates"]
    assert all(not row["installed"] for row in candidates["candidates"])


def test_curated_leaderboard_rank_marks_independent_vendor(monkeypatch):
    monkeypatch.setattr(recruit, "_ollama_list", lambda: "")
    name = "OLMo 2 1124 7B Instruct"
    ranking = {
        "leaderboard": "Test board",
        "task": "reasoning",
        "rank": 2,
        "date": "2026-11-19",
        "source": "https://example.com/leaderboard",
    }
    monkeypatch.setitem(recruit.LEADERBOARD, name, ranking)
    row = next(row for row in recruit._gather({})["candidates"] if row["name"] == name)
    assert row["tier"] == row["icon"] == "flagship"
    assert row["leaderboard"] == ranking
