import pytest

from openjarvis.rudy import pipeline as p


def _plan(tmp_path, monkeypatch, text="Make the battle map districts busier using my TikTok saves"):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    return p.rudy_task(text, cfg=p.Config(use_models=False))


def test_unapproved_plans_do_not_execute(tmp_path, monkeypatch):
    m = _plan(tmp_path, monkeypatch)
    with pytest.raises(PermissionError):
        p.execution_specs(m)


def test_approved_plan_becomes_one_local_task_per_aspect(tmp_path, monkeypatch):
    m = p.approve_gate(_plan(tmp_path, monkeypatch), "user")
    specs = p.execution_specs(m)
    assert len(specs) == len(m["aspects"]) >= 2
    for spec, a in zip(specs, m["aspects"]):
        assert spec["playbook"] == "local.task" and spec["worker"] == a["owner"]
        assert spec["idem"] == f"{m['id']}:{a['id']}"
        assert spec["input"]["out_path"].startswith(f"Agents/Pipeline/{m['id']}/")
        assert spec["input"]["read_paths"][0].endswith(f"{m['id']}.json")
