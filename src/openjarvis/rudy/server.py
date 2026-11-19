"""RUDY preview server (127.0.0.1 only): missions API + Command/Missions/Diagnose UI.

Run: python -m openjarvis.rudy.server  (port RUDY_PORT, default 8765)
"""

from __future__ import annotations

import json
import os
import subprocess
import threading
import urllib.request
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from .playbooks import PLAYBOOKS
from .runner import run
from .store import Store, home

app = FastAPI(title="RUDY")
UI = Path(__file__).with_name("ui.html")
_lock = threading.Lock()


def _store() -> Store:
    return Store()


def _run_bg(mid: str) -> None:
    def go() -> None:
        with _lock:  # one mission at a time on the GPU for now
            run(_store(), mid, PLAYBOOKS)

    threading.Thread(target=go, daemon=True).start()


@app.get("/")
def ui() -> FileResponse:
    return FileResponse(UI)


@app.get("/api/missions")
def missions() -> list[dict]:
    return _store().missions()


@app.get("/api/missions/{mid}")
def mission(mid: str) -> dict:
    st = _store()
    try:
        m = st.get(mid)
    except KeyError:
        raise HTTPException(404)
    ctx = (m["result"] or {}).get("ctx", {})
    m["result"] = {k: v for k, v in (m["result"] or {}).items() if k != "ctx"}
    m["playbook_steps"] = [s["name"] for s in PLAYBOOKS[m["playbook"]]["steps"]]
    m["ctx_keys"] = list(ctx)
    m["events"] = st.events(mid)
    return m


@app.get("/api/events")
def events(after: int = 0) -> list[dict]:
    return _store().events(after=after)


@app.post("/api/missions")
def create(body: dict) -> dict:
    pb = body.get("playbook")
    if pb not in PLAYBOOKS:
        raise HTTPException(400, f"unknown playbook {pb}")
    st = _store()
    mid = st.create(
        pb,
        body.get("input", {}),
        idem_key=body.get("idem"),
        department=PLAYBOOKS[pb]["department"],
        worker=PLAYBOOKS[pb]["worker"],
    )
    if st.get(mid)["status"] == "queued":
        _run_bg(mid)
    return {"id": mid}


@app.post("/api/missions/{mid}/cancel")
def cancel(mid: str) -> dict:
    st = _store()
    st.update(mid, status="cancelled")
    st.event(mid, "cancelled", "operator", {"by": "user"})
    return {"ok": True}


@app.post("/api/missions/{mid}/retry")
def retry(mid: str) -> dict:
    st = _store()
    m = st.get(mid)
    if m["status"] not in ("blocked", "cancelled", "waiting"):
        raise HTTPException(409, f"mission is {m['status']}")
    st.update(mid, status="queued", attempts=0)
    st.event(
        mid,
        "retry_requested",
        "operator",
        {"from_step": m["step"], "reason": "operator retry from failed step"},
    )
    _run_bg(mid)
    return {"ok": True}


@app.get("/api/diagnose/{mid}")
def diagnose(mid: str) -> dict:
    st = _store()
    m = st.get(mid)
    ev = st.events(mid)
    bad = [
        e
        for e in ev
        if e["kind"] in ("blocked", "retry", "verify")
        and not e["detail"].get("ok", False)
    ]
    steps = [s["name"] for s in PLAYBOOKS[m["playbook"]]["steps"]]
    failed_step = steps[m["step"]] if m["step"] < len(steps) else None
    blocker = (m["result"] or {}).get("blocker")
    nxt = {
        "blocked": "Fix the cause shown, then Retry: the mission resumes at the failed step, completed steps are not repeated.",
        "waiting": "Emergency stop is on. Clear it, then Retry.",
        "cancelled": "Cancelled by operator. Retry to resume from the saved step.",
    }.get(m["status"], "Nothing to fix.")
    return {
        "status": m["status"],
        "failed_step": failed_step,
        "blocker": blocker,
        "evidence": [e["detail"] for e in bad][-5:],
        "attempts": m["attempts"],
        "next": nxt,
    }


@app.get("/api/health")
def health() -> dict:
    out: dict = {"stop": (home() / "STOP").exists()}
    try:
        with urllib.request.urlopen("http://127.0.0.1:11434/api/ps", timeout=3) as r:
            out["ollama"] = [m["name"] for m in json.loads(r.read()).get("models", [])]
    except Exception as e:
        out["ollama"] = f"offline: {e}"
    try:
        g = (
            subprocess.run(
                [
                    "nvidia-smi",
                    "--query-gpu=name,memory.used,memory.total,utilization.gpu",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=5,
            )
            .stdout.strip()
            .split(", ")
        )
        out["gpu"] = {
            "name": g[0],
            "mem_used": int(g[1]),
            "mem_total": int(g[2]),
            "util": int(g[3]),
        }
    except Exception:
        out["gpu"] = None
    st = _store()
    out["local_tokens"] = st.db.execute(
        "select coalesce(sum(used_tokens),0) from missions"
    ).fetchone()[0]
    out["premium_calls"] = 0
    return out


@app.post("/api/stop")
def stop(body: dict) -> dict:
    f = home() / "STOP"
    if body.get("on"):
        f.write_text("stop")
    elif f.exists():
        f.unlink()
    return {"stop": f.exists()}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RUDY_PORT", "8765")))
