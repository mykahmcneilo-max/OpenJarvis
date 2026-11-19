"""Regression coverage for plans shared by Conductor and RUDY."""

import pytest

from openjarvis.plan import parse_plan, validate_plan


def test_parse_fenced_json_plan():
    text = """```json
{"model_id": [0, 1], "subtasks": ["Draft", "Review"], "access_list": [[], [0]]}
```"""

    assert parse_plan(text, 2) == (
        {"model_id": [0, 1], "subtasks": ["Draft", "Review"], "access_list": [[], [0]]},
        None,
    )


def test_parse_literal_plan():
    text = (
        "model_id = [0, 1]\n"
        "subtasks = ['Draft', 'Review']\n"
        "access_list = ['all', 'all']"
    )

    assert parse_plan(text, 2) == (
        {
            "model_id": [0, 1],
            "subtasks": ["Draft", "Review"],
            "access_list": ["all", "all"],
        },
        None,
    )


@pytest.mark.parametrize("worker", [-1, 2, "0"])
def test_validate_plan_rejects_invalid_worker_index(worker):
    plan = {"model_id": [worker], "subtasks": ["Draft"], "access_list": [[]]}

    assert validate_plan(plan, 2) == f"model_id[0]={worker!r} out of range 0..1"


@pytest.mark.parametrize("text", ["{", '{"model_id": [0]}', "model_id = [0]"])
def test_parse_plan_rejects_malformed_input(text):
    assert parse_plan(text, 2) == (None, "could not parse a valid plan")


@pytest.mark.parametrize("dependency", [0, 1], ids=["self", "forward"])
def test_validate_plan_rejects_non_predecessor_dependency(dependency):
    plan = {
        "model_id": [0, 1],
        "subtasks": ["Draft", "Review"],
        "access_list": [[dependency], []],
    }

    assert validate_plan(plan, 2) == f"access_list[0] has bad ref {dependency!r}"
