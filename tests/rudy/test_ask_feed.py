"""Ask RUDY reads the live mission feed for feed questions (user 2026-12-14)."""

from openjarvis.rudy import router

MISSIONS = [
    {"playbook": "school.assignments_due", "department": "school", "worker": "school-1", "status": "blocked",
     "step": 1, "total_steps": 3, "updated": 2},
    {"playbook": "intel.tiktok_scout", "department": "intelligence", "worker": "intel-1", "status": "done",
     "step": 2, "total_steps": 2, "updated": 1},
]


def test_feed_context_lists_counts_and_blocked_work():
    text = router.feed_context(MISSIONS)
    assert "1 blocked, 1 done" in text
    assert "[blocked] school.assignments_due · school · school-1 · step 1 of 3" in text


def test_feed_context_handles_an_empty_feed():
    assert "no missions" in router.feed_context([])


def test_feed_questions_get_the_feed_and_stay_local(monkeypatch):
    seen = {}
    monkeypatch.setattr(router, "missions", lambda: MISSIONS + [{**MISSIONS[0], "playbook": "fixture.blocked_demo"}])
    monkeypatch.setattr(router.talk, "ask", lambda text, history, **kw: seen.update(kw) or {"text": "ok"})
    router.rudy_ask({"text": "What's stuck?"})
    assert seen["private"] is True
    assert "school.assignments_due" in seen["style"] and "fixture." not in seen["style"]


def test_other_questions_are_unchanged(monkeypatch):
    seen = {}
    monkeypatch.setattr(router.talk, "ask", lambda text, history, **kw: seen.update(kw) or {"text": "ok"})
    router.rudy_ask({"text": "What is 17 times 23?"})
    assert seen == {"private": None}
