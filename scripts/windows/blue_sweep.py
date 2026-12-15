r"""Scheduled-task entry point for the RUDY Blue Team sweep.

Deploy this file as %USERPROFILE%\.openjarvis\rudy\blue_sweep.py. Run as the
profile owner using the full path to a Python interpreter with this OpenJarvis
checkout installed. The script works from any working directory, emits one
JSON status line, and returns nonzero unless the report was written.
"""

from __future__ import annotations

import json
from contextlib import closing

from openjarvis.rudy.playbooks import PLAYBOOKS
from openjarvis.rudy.runner import run
from openjarvis.rudy.store import Store


def main() -> int:
    name = "blue.sweep"
    playbook = PLAYBOOKS[name]
    store = Store()
    with closing(store.db):
        mission_id = store.create(
            name, {}, department=playbook["department"], worker=playbook["worker"]
        )
        mission = run(store, mission_id, PLAYBOOKS)
    result = mission["result"] or {}
    print(
        json.dumps(
            {
                "id": mission_id,
                "status": mission["status"],
                "report": result.get("output"),
                "blocker": result.get("blocker"),
            }
        )
    )
    return 0 if mission["status"] == "done" and result.get("output") else 1


if __name__ == "__main__":
    raise SystemExit(main())
