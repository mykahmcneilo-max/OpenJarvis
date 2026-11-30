"""Merge phase 7: ``jarvis.general`` marks a General order that was routed to the Jarvis agent.

The route in ``router.py`` (``/rudy/general``) runs the Jarvis engine itself and records the
outcome on this mission, so the mission id and detail view work like any RUDY mission. Nothing
enqueues it to the GPU worker; a manual retry only re-reports the stored answer.
"""

from __future__ import annotations


def _report(ctx: dict) -> dict:
    return {"jarvis_result": {"answer": "Handled by the Jarvis agent; see the mission result."}}


JARVIS = {
    "jarvis.general": {
        "department": "operations",
        "worker": "general (via Jarvis agent)",
        "output": "jarvis_result",
        "steps": [{"name": "report (script)", "kind": "tool", "fn": _report, "idempotent": True}],
    }
}
