"""CLI: python -m openjarvis.rudy run <playbook> key=value ... | map <dir> [<dir>...] | list | events <id> | report"""

from __future__ import annotations

import json
import sys

from .playbooks import PLAYBOOKS
from .runner import run
from .store import Store


def main(argv: list[str]) -> None:
    cmd = argv[0] if argv else "list"
    if cmd == "report":
        from .report import build_report

        _, markdown = build_report()
        print(markdown, end="")
        return
    st = Store()
    if cmd == "run":
        pb, kv = argv[1], dict(a.split("=", 1) for a in argv[2:])
        mid = st.create(
            pb,
            kv,
            idem_key=kv.pop("idem", None),
            department=PLAYBOOKS[pb]["department"],
            worker=PLAYBOOKS[pb].get("worker", ""),
        )
        m = run(st, mid, PLAYBOOKS)
        print(
            json.dumps(
                {
                    "id": mid,
                    "status": m["status"],
                    "attempts": m["attempts"],
                    "tokens": m["used_tokens"],
                    "output": (m["result"] or {}).get("output"),
                    "blocker": (m["result"] or {}).get("blocker"),
                },
                indent=1,
                default=str,
            )[:3000]
        )
    elif cmd == "map":
        for target in argv[1:]:
            mid = st.create(
                "cartographer",
                {"target": target},
                idem_key=f"map:{target}",
                department="intelligence",
                worker=PLAYBOOKS["cartographer"]["worker"],
            )
            m = run(st, mid, PLAYBOOKS)
            print(
                f"{target}: {m['status']} attempts={m['attempts']} tokens={m['used_tokens']}"
            )
    elif cmd == "events":
        for e in st.events(argv[1]):
            print(e["id"], e["kind"], json.dumps(e["detail"])[:200])
    else:
        for m in st.missions():
            print(m)


if __name__ == "__main__":
    main(sys.argv[1:])
