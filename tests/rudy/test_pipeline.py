"""Request pipeline: real request types become staged missions with a review gate.

Everything runs offline: model calls, premium and web search are mocked, and the TikTok
favourites and tool catalog are small fixtures in a tmp dir.
"""

from __future__ import annotations

import json

import pytest

from openjarvis.rudy import pipeline, premium, rank

STAGES = ["decompose", "research", "leads", "peer_review", "refine", "integrate", "review_gate"]


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    tt = tmp_path / "tiktok"
    tt.mkdir()
    (tt / "intel.md").write_text(
        "# TikTok intel\n"
        "Blender skills for 3D world scenes and terrain generation tool\n"
        "Open source AI tool list: github agents and MCP servers saved\n"
        "Cyberpunk map scene prompt for Claude Code, 3d world\n"
        "Cooking pasta recipe with garlic and basil tonight\n"
        "Bug triage tip: reproduce first, write the failing test, then fix\n",
        encoding="utf-8",
    )
    cat = tmp_path / "catalog.json"
    cat.write_text(
        json.dumps(
            {
                "tools": [
                    {"name": "Blender Skills", "category": "3d", "status": "candidate", "note": "3d world scene tool"},
                    {"name": "Ponytail", "category": "coding", "status": "existing-skill", "note": "review code and fix bug"},
                    {"name": "Obsidian CLI", "category": "notes", "status": "installed", "note": "vault notes"},
                ]
            }
        ),
        encoding="utf-8",
    )
    calls = {"chat": [], "premium": [], "web": []}

    def chat(prompt, *, tier=1, system="", max_tokens=600, **kw):
        calls["chat"].append(tier)
        return {"text": f"tier{tier} answer", "model": f"fake{tier}", "route": "local", "tier": tier, "in_tokens": 100, "out_tokens": 50}

    def prem(prompt, *, family="gemini", **kw):
        calls["premium"].append(family)
        return {"text": "premium answer", "model": "fake-premium", "route": "premium", "tier": 3, "in_tokens": 200, "out_tokens": 80, "usd": 0.01}

    def web(q):
        calls["web"].append(q)
        return [{"title": f"result for {q}", "url": "https://example.test/x", "snippet": "s"}]

    monkeypatch.setattr(pipeline, "CHAT", chat)
    monkeypatch.setattr(pipeline, "PREMIUM", prem)
    monkeypatch.setattr(pipeline, "WEB", web)
    monkeypatch.setattr(premium, "spent_today", lambda: {"usd": 0.0, "calls": 0, "by_model": {}})
    cfg = pipeline.Config(tiktok_paths=(tt,), catalog_path=cat, use_models=False)
    return cfg, calls


REQUESTS = [
    # request, kind, lead, a team seat that must be involved, a department that must be involved
    ("expand the 3D world feature", "world3d", "vp-engineering", "3d-artist", "Design"),
    ("research tools from my TikTok saves", "tiktok_tools", "chief-of-staff", "tool-evaluator-01", "Armory"),
    ("review an asset list", "asset_review", "cpo", "design-critic-01", "Critique"),
    ("fix a bug in the app", "bugfix", "cto", "test-engineer-01", "QA"),
    ("school deadline status", "school", "chief-of-staff", "study-aide-01", "School"),
    ("send me things to review on my phone", "phone_review", "coo", "mobile-lead", "Engineering"),
]


@pytest.mark.parametrize("request_text,kind,lead,seat,dept", REQUESTS)
def test_request_becomes_staged_mission_with_review_gate(env, request_text, kind, lead, seat, dept):
    cfg, _ = env
    m = pipeline.run_request(request_text, cfg=cfg)
    assert m["kind"] == kind
    # routed to a user-facing rank, never a worker
    assert m["lead"] == lead and rank.can_take_user_request(lead)
    # decomposed into aspects, each with an owner seat in the right team
    assert len(m["aspects"]) >= 3 and seat in m["teams"]
    assert any(dept in a["owner_department"] for a in m["aspects"])
    # staged in order, every step has an owner, evidence list and budget
    stages = [s["stage"] for s in m["steps"]]
    assert [x for i, x in enumerate(stages) if i == 0 or x != stages[i - 1]] == STAGES
    for s in m["steps"]:
        assert s["owner"] in rank.by_id() and s["owner_rank"]
        assert isinstance(s["evidence"], list) and set(s["budget"]) == {"seconds", "tokens"}
    # research order per aspect: tiktok, web, catalog
    for a in m["aspects"]:
        assert [s["source"] for s in m["steps"] if s["stage"] == "research" and s["aspect"] == a["id"]] == ["tiktok", "web", "catalog"]
    # review gate pending; the plan has one task per aspect
    assert m["status"] == "awaiting_review" and m["review_gate"]["status"] == "pending"
    assert m["steps"][-1]["stage"] == "review_gate" and m["steps"][-1]["status"] == "pending"
    assert [t["aspect"] for t in m["plan"]] == [a["id"] for a in m["aspects"]]
    # peer reviewers are outside the owning team
    reviewers = {s["owner"] for s in m["steps"] if s["stage"] == "peer_review"}
    assert reviewers and not reviewers & {a["owner"] for a in m["aspects"]}


def test_every_kind_lead_is_user_facing_and_seats_exist():
    seats = rank.by_id()
    for k in pipeline.KINDS.values():
        assert seats[k.lead]["user_facing"], k.name
        for a in k.aspects:
            assert a.owner in seats, (k.name, a.owner)
        for r in k.reviewers:
            assert r in seats and r not in {a.owner for a in k.aspects}


def test_tiktok_favourites_come_first_then_web_then_catalog(env):
    cfg, calls = env
    m = pipeline.run_request("research tools from my TikTok saves", cfg=cfg)
    tik = [e for s in m["steps"] if s["source"] == "tiktok" for e in s["evidence"]]
    assert tik and all(e["ref"] == "intel.md" for e in tik)
    assert not any("pasta" in e["text"] for e in tik)
    # the web gets the user's own question (user 2026-12-15), not stock keywords plus the whole request
    assert calls["web"] and all(q == "tools from my TikTok saves" for q in calls["web"])
    cat = [e for s in m["steps"] if s["source"] == "catalog" for e in s["evidence"]]
    assert cat and all(e["source"] == "catalog" for e in cat)
    assert m["leads"], "integrable leads were picked from the evidence"


def test_3d_request_finds_blender_in_catalog(env):
    cfg, _ = env
    m = pipeline.run_request("expand the 3D world feature", cfg=cfg)
    names = {e["ref"] for s in m["steps"] if s["source"] == "catalog" for e in s["evidence"]}
    assert "Blender Skills" in names


def test_private_requests_skip_tiktok_and_web(env):
    cfg, calls = env
    m = pipeline.run_request("school deadline status", cfg=cfg)
    skipped = {s["source"] for s in m["steps"] if s["status"] == "skipped"}
    assert skipped == {"tiktok", "web"} and calls["web"] == []
    assert any(s["source"] == "catalog" and s["status"] == "done" for s in m["steps"])


def test_phone_review_is_draft_only_and_user_gated(env):
    cfg, _ = env
    m = pipeline.run_request("send me things to review on my phone", cfg=cfg)
    assert m["outbound"] and m["review_gate"]["outbound"]["allowed"] is False
    with pytest.raises(PermissionError):
        pipeline.approve_gate(m, "cto")  # outbound: only the user
    pipeline.approve_gate(m, "user")
    assert m["status"] == "approved" and m["review_gate"]["decided_by"] == "user"
    with pytest.raises(ValueError):
        pipeline.approve_gate(m, "user")


def test_gate_rules_for_non_outbound(env):
    cfg, _ = env
    m = pipeline.run_request("fix a bug in the app", cfg=cfg)
    with pytest.raises(PermissionError):
        pipeline.approve_gate(m, "cto")  # the lead cannot approve its own mission
    with pytest.raises(PermissionError):
        pipeline.approve_gate(m, "test-engineer-01")  # workers cannot approve
    pipeline.approve_gate(m, "ceo", note="ok")
    assert m["review_gate"]["decided_by"] == "ceo"
    m2 = pipeline.run_request("fix a bug in the app", cfg=cfg)
    pipeline.approve_gate(m2, "user", approve=False)
    assert m2["status"] == "rejected"


def test_rudy_hub_escalates_a_low_rank_target_to_its_colonel(env):
    cfg, _ = env
    m = pipeline.rudy_task("review an asset list", team="red-teamer-01", cfg=cfg)
    assert m["via"] == "rudy"
    assert m["routing"]["escalated"] and m["routing"]["handled_by"] == "chief-of-staff"
    assert m["lead"] == "chief-of-staff" and rank.can_take_user_request(m["lead"])
    assert "red-teamer-01" in m["teams"]  # the addressed team still does work
    direct = pipeline.rudy_task("fix a bug in the app", team="cto", cfg=cfg)
    assert not direct["routing"]["escalated"] and direct["lead"] == "cto"


def test_unknown_request_gets_general_mission_under_the_general(env):
    cfg, _ = env
    m = pipeline.run_request("tidy my desk", cfg=cfg)
    assert m["kind"] == "general" and m["lead"] == "general" and m["review_gate"]["status"] == "pending"
    with pytest.raises(ValueError):
        pipeline.run_request("   ", cfg=cfg)


def test_scripts_first_no_model_calls_when_models_off(env):
    cfg, calls = env
    m = pipeline.run_request("expand the 3D world feature", cfg=cfg)
    assert calls["chat"] == [] and calls["premium"] == []
    assert all(s["route"] == "script" for s in m["steps"])
    assert m["usage"]["in_tokens"] == 0


def test_model_ladder_by_stage(env):
    cfg, calls = env
    cfg.use_models = True
    m = pipeline.run_request("expand the 3D world feature", cfg=cfg)
    route = {s["stage"]: s["route"] for s in m["steps"]}
    assert route["decompose"] == route["research"] == "script"
    assert route["leads"] == route["peer_review"] == "local1"
    assert route["refine"] == route["integrate"] == "local2"
    assert calls["premium"] == [] and set(calls["chat"]) == {1, 2}
    assert m["usage"]["premium_usd"] == 0 and m["usage"]["out_tokens"] > 0
    budgeted = [s for s in m["steps"] if s["stage"] in ("leads", "refine")]
    assert all(s["within_budget"] for s in budgeted)


def test_premium_only_for_hard_public_calls_under_cap(env, monkeypatch):
    cfg, calls = env
    cfg.use_models = True
    m = pipeline.run_request("fix a bug in the app", cfg=cfg, hard=True)
    assert calls["premium"] == ["kimi", "kimi"]  # refine + integrate only
    assert {s["stage"] for s in m["steps"] if s["route"] == "premium"} == {"refine", "integrate"}
    assert m["usage"]["premium_usd"] == pytest.approx(0.02)

    calls["premium"].clear()
    pipeline.run_request("school deadline status", cfg=cfg, hard=True)  # private: never premium
    assert calls["premium"] == []

    monkeypatch.setattr(premium, "spent_today", lambda: {"usd": 1.0})  # cap reached
    m3 = pipeline.run_request("expand the 3D world feature", cfg=cfg, hard=True)
    assert calls["premium"] == []
    refine = next(s for s in m3["steps"] if s["stage"] == "refine")
    assert refine["route"] == "local2" and "cap" in refine["premium_fallback"]


def test_premium_failure_and_model_outage_fall_back(env, monkeypatch):
    cfg, calls = env
    cfg.use_models = True

    def down(*a, **k):
        raise premium.PremiumUnavailable("no key")

    monkeypatch.setattr(pipeline, "PREMIUM", down)
    m = pipeline.run_request("expand the 3D world feature", cfg=cfg, hard=True)
    assert next(s for s in m["steps"] if s["stage"] == "integrate")["route"] == "local2"

    def offline(*a, **k):
        raise ConnectionError("ollama down")

    monkeypatch.setattr(pipeline, "CHAT", offline)
    m2 = pipeline.run_request("expand the 3D world feature", cfg=cfg)
    assert m2["status"] == "awaiting_review" and m2["plan"]  # scripts carried it
    assert next(s for s in m2["steps"] if s["stage"] == "leads")["model_error"] == "ConnectionError"


def test_mission_is_saved_and_reloadable(env):
    cfg, _ = env
    m = pipeline.run_request("review an asset list", cfg=cfg)
    assert pipeline.load(m["id"])["request"] == "review an asset list"
    pipeline.approve_gate(m, "user")
    assert pipeline.load(m["id"])["status"] == "approved"
    m2 = pipeline.run_request("review an asset list", cfg=cfg)
    assert m2["id"] != m["id"]


def test_evidence_is_redacted(env, tmp_path):
    cfg, _ = env
    (tmp_path / "tiktok" / "leak.md").write_text("tool list contact me@example.com about the 3d world tool\n", encoding="utf-8")
    m = pipeline.run_request("expand the 3D world feature", cfg=cfg)
    text = json.dumps(m)
    assert "me@example.com" not in text
