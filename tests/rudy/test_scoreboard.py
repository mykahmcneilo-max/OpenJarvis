"""Scoreboard: exact auto-grading, ranking, and feeding the winners into free-cloud order."""

import json
import time

import pytest

from openjarvis.rudy import freecloud, scoreboard, talk


def answers(correct: set[str]):
    """Fake model that answers the listed test ids right and everything else wrong."""
    right = {"gold": "Au", "mars": "Mars", "ww2": "1945", "cell": "the mitochondria", "leap": "366",
             "mul": "391", "pct": "36", "speed": "72 km/h", "cm": "250", "prime": "No, 91 = 7 x 13",
             "syllog": "Yes", "apples": "5", "short": "Bo", "sum": "10", "split": "2", "alias": "4",
             "rev": "s[::-1]", "bsearch": "O(log n)", "exact": "banana", "json": '{"name": "Ana", "age": 30}',
             "h_ball": "Not 10 cents.\nThe ball costs 5 cents.", "h_widget": "5 minutes", "h_sally": "1",
             "h_days": "Friday", "h_sum35": "2418", "h_mod": "4", "h_rcount": "6", "h_fib": "55",
             "h_comp": "[0, 9, 36, 81]", "h_count": "a 2"}
    q2id = {q: tid for tid, _, q, _ in scoreboard.TESTS}

    def ask(model, q):
        tid = q2id[q]
        return right[tid] if tid in correct else "I am not sure, maybe 7"
    return ask, right


def test_every_test_has_a_passing_reference_answer():
    _, right = answers(set())
    for tid, cat, _, check in scoreboard.TESTS:
        assert scoreboard.grade(check, right[tid], final_only=cat == "hard"), tid
        assert not scoreboard.grade(check, "I am not sure, maybe 7", final_only=cat == "hard"), tid


def test_trick_question_needs_the_right_conclusion():
    check = dict((t, c) for t, _, _, c in scoreboard.TESTS)["h_ball"]
    wrong = "Maybe 5 cents? No.\nLet me think again.\nThe ball costs 10 cents."
    assert not scoreboard.grade(check, wrong, final_only=True)


def test_rate_limited_model_is_unreachable_not_dumb(monkeypatch):
    import urllib.error

    def limited(model, q):
        raise urllib.error.HTTPError("u", 429, "rate limited", {}, None)
    monkeypatch.setattr(scoreboard, "CLOUD_ASK", limited)
    monkeypatch.setattr(scoreboard, "PACE_S", 0)
    r = scoreboard.run_model("busy", "cloud")
    assert r["reachable"] is False and r["answered"].startswith("0/")
    board = {"finished_at": time.time(), "models": [r | {"score": 1.0}]}
    assert scoreboard.best_cloud(board) == []  # never picked while unreachable


def test_grading_is_strict_where_it_matters():
    exact = dict((t, c) for t, _, _, c in scoreboard.TESTS)
    assert not scoreboard.grade(exact["exact"], "Sure! banana")
    assert scoreboard.grade(exact["exact"], "<think>hmm</think>banana")
    assert not scoreboard.grade(exact["json"], '{"name": "Bob", "age": 30}')


def test_run_ranks_and_applies_best_cloud(monkeypatch, tmp_path):
    all_ids = {t for t, *_ in scoreboard.TESTS}
    good, _ = answers(all_ids)
    half, _ = answers(set(sorted(all_ids)[:10]))
    monkeypatch.setattr(scoreboard, "OPS", tmp_path)
    monkeypatch.setattr(scoreboard, "BOARD", tmp_path / "scoreboard.json")
    monkeypatch.setattr(scoreboard, "NOTE", tmp_path / "note.md")
    monkeypatch.setattr(scoreboard, "PACE_S", 0)
    monkeypatch.setattr(scoreboard, "local_models", lambda: ["small:7b"])
    monkeypatch.setattr(scoreboard, "cloud_models", lambda limit: ["strong", "meh"])
    monkeypatch.setattr(scoreboard, "LOCAL_ASK", half)
    monkeypatch.setattr(scoreboard, "CLOUD_ASK", lambda m, q: (good if m == "strong" else half)(m, q))
    board = scoreboard.main([])
    assert [r["model"] for r in board["models"]][0] == "strong"
    assert board["applied"] == ["strong"]  # "meh" scored 50%, under the 70% bar
    assert "RUDY Model Scoreboard" in (tmp_path / "note.md").read_text(encoding="utf-8")
    assert scoreboard.best_cloud(json.loads((tmp_path / "scoreboard.json").read_text()), category="code") == ["strong"]


def test_stale_board_is_ignored():
    old = {"finished_at": time.time() - 10 * 86400, "models": [{"model": "x", "where": "cloud", "score": 1.0, "by_category": {}, "median_s": 1}]}
    assert scoreboard.best_cloud(old) == []


def test_models_for_puts_scoreboard_winners_first(monkeypatch):
    monkeypatch.setattr(freecloud, "SCORED", lambda family: ["winner"])
    monkeypatch.setattr(freecloud, "discovered", lambda: ["a", "b"])
    assert freecloud.models_for("kimi")[0] == "winner"


def test_talk_logs_outcome_without_text(monkeypatch):
    monkeypatch.setattr(talk, "LOCAL", lambda p, **k: {"text": "Paris.", "model": "q7"})
    talk.ask("What is the capital of France? my secret word is zebra")
    row = json.loads(talk.LOG.read_text(encoding="utf-8").splitlines()[-1])
    assert row["route"] == "local-small" and row["trail"][0]["ok"] is True
    assert "zebra" not in talk.LOG.read_text(encoding="utf-8") and "Paris" not in talk.LOG.read_text(encoding="utf-8")
