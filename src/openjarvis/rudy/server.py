"""RUDY preview server (127.0.0.1 only): missions API + Command/Missions/Intelligence UI.

Hardening (CW5 review 2026-11-18): loopback Host allowlist, Origin check and a
per-session token on every mutation, bounded single worker queue for the GPU.
Run: python -m openjarvis.rudy.server  (port RUDY_PORT, default 8765)
"""

from __future__ import annotations

import json
import os
import queue
import re
import secrets
import subprocess
import threading
import time
import urllib.request
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse

from .intelligence import build_intelligence
from .playbooks import PLAYBOOKS
from .report import build_report
from .runner import run
from .store import Store, home

PORT = int(os.environ.get("RUDY_PORT", "8765"))
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ORIGINS = {f"http://{h}" for h in HOSTS}
COMMAND_ORIGINS = {"http://tauri.localhost", "tauri://localhost", "http://localhost:5173"}
INTELLIGENCE_PATH = "/api/intelligence"
COMMAND_READS = {"/api/missions", "/api/report", "/api/org", INTELLIGENCE_PATH}
COMMAND_INSPECTION = re.compile(r"/api/(?:missions|diagnose)/[0-9a-f]{12}")
COMMAND_MUTATION = re.compile(r"/api/missions/[0-9a-f]{12}/(?:cancel|retry)")
COMMAND_TOKEN_PATH = "/api/command/operator-token"
COMMAND_EVIDENCE_FIELDS = ("step", "evidence", "reason", "route", "model", "next")
TOKEN = secrets.token_urlsafe(24)
UI = Path(__file__).with_name("ui.html")
JOBS: queue.Queue = queue.Queue(maxsize=50)

app = FastAPI(title="RUDY")


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.headers.get("host", "") not in HOSTS:
        return JSONResponse({"error": "host not allowed"}, status_code=403)
    path = request.url.path
    origin = request.headers.get("origin")
    if path == INTELLIGENCE_PATH and origin and origin not in COMMAND_ORIGINS | ORIGINS:
        return JSONResponse({"error": "origin not allowed"}, status_code=403)
    desktop_operator = origin in COMMAND_ORIGINS and COMMAND_MUTATION.fullmatch(path) is not None
    if request.method == "OPTIONS" and desktop_operator:
        response = JSONResponse({}, status_code=200)
        response.headers["Access-Control-Allow-Methods"] = "POST"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, X-RUDY-Token"
    elif request.method not in ("GET", "HEAD", "OPTIONS"):
        if origin and origin not in ORIGINS and not (
            request.method == "POST" and desktop_operator
        ):
            return JSONResponse({"error": "origin not allowed"}, status_code=403)
        if not secrets.compare_digest(request.headers.get("x-rudy-token", ""), TOKEN):
            response = JSONResponse({"error": "missing or bad token"}, status_code=403)
        else:
            response = await call_next(request)
    else:
        response = await call_next(request)
    if (desktop_operator and request.method in ("POST", "OPTIONS")) or (
        request.method == "GET" and (
            path in COMMAND_READS or path == COMMAND_TOKEN_PATH
            or COMMAND_INSPECTION.fullmatch(path)
        )
    ):
        response.headers.append("Vary", "Origin")
        if origin in COMMAND_ORIGINS:
            response.headers["Access-Control-Allow-Origin"] = origin
    return response


def _store() -> Store:
    return Store()


def _worker() -> None:  # one GPU worker; jobs = (mission_id, resolve)
    while True:
        mid, resolve = JOBS.get()
        try:
            run(_store(), mid, PLAYBOOKS, resolve=resolve)
        except Exception as e:  # never kill the worker thread
            _store().event(mid, "runner_error", "server", {"error": str(e)[:300]})
        JOBS.task_done()


threading.Thread(target=_worker, daemon=True).start()


def _enqueue(mid: str, resolve: str | None = None) -> None:
    try:
        JOBS.put_nowait((mid, resolve))
    except queue.Full:
        raise HTTPException(429, "queue full; try again shortly")


@app.get("/", response_class=HTMLResponse)
def ui() -> str:
    return UI.read_text(encoding="utf-8").replace("__RUDY_TOKEN__", TOKEN)


@app.get(COMMAND_TOKEN_PATH)
def command_operator_token(request: Request) -> JSONResponse:
    if request.headers.get("origin") not in COMMAND_ORIGINS:
        raise HTTPException(403, "origin not allowed")
    return JSONResponse({"token": TOKEN}, headers={"Cache-Control": "no-store"})


SPRITES = Path.home() / ".openjarvis" / "rudy" / "studio" / "sprites"
SPRITE_NAMES = {
    f"soldier-{s}.png"
    for s in ("queued", "working", "reviewing", "waiting", "blocked", "done")
}


@app.get("/sprites/{name}")
def sprite(name: str):
    from fastapi.responses import FileResponse

    if name not in SPRITE_NAMES or not (SPRITES / name).exists():
        raise HTTPException(404)
    return FileResponse(SPRITES / name, media_type="image/png")


@app.get("/api/missions")
def missions() -> list[dict]:
    return [
        {**row, "total_steps": len(PLAYBOOKS.get(row["playbook"], {}).get("steps", []))}
        for row in _store().missions()
    ]


@app.get("/api/report")
def report() -> dict:
    data, markdown = build_report(persist=False)
    return {**data, "markdown": markdown}


@app.get(INTELLIGENCE_PATH)
def intelligence() -> JSONResponse:
    return JSONResponse(build_intelligence(), headers={"Cache-Control": "no-store"})


@app.get("/api/missions/{mid}")
def mission(mid: str, request: Request) -> dict:
    st = _store()
    try:
        m = st.get(mid)
    except KeyError:
        raise HTTPException(404)
    ctx = (m["result"] or {}).get("ctx", {})
    m["result"] = {k: v for k, v in (m["result"] or {}).items() if k != "ctx"}
    steps = PLAYBOOKS.get(m["playbook"], {}).get("steps", [])
    m["playbook_steps"] = [s["name"] for s in steps]
    m["ambiguous"] = "_intent" in ctx
    m["events"] = st.events(mid)
    if request.headers.get("origin") in COMMAND_ORIGINS:
        result = {
            k: m["result"][k]
            for k in ("blocker", "output", "source", "date")
            if k in m["result"]
        }
        if m["playbook"] == "school.assignments_due" and "output" in result:
            result.setdefault("source", ctx.get("source"))
            result.setdefault("date", ctx.get("report_checked"))
        return {
            "step": m["step"],
            "playbook_steps": m["playbook_steps"],
            "result": result,
            "ambiguous": m["status"] == "blocked" and m["ambiguous"],
            "operator_actions": ["cancel", "retry"],
            "dependencies": m.get("dependencies"),
            "approvals_needed": m.get("approvals_needed"),
            "events": [
                {
                    "id": event["id"],
                    "kind": event["kind"],
                    "detail": {
                        k: event["detail"][k]
                        for k in COMMAND_EVIDENCE_FIELDS
                        if k in event["detail"]
                    },
                }
                for event in m["events"][-12:]
            ],
        }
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
        _enqueue(mid)
    return {"id": mid}


@app.post("/api/missions/{mid}/cancel")
def cancel(mid: str) -> dict:
    st = _store()
    st.update(mid, status="cancelled")
    st.event(mid, "cancelled", "operator", {"by": "user"})
    return {"ok": True}


@app.post("/api/missions/{mid}/retry")
def retry(mid: str, body: dict | None = None) -> dict:
    st = _store()
    m = st.get(mid)
    stale = (m.get("lease_until") or 0) < time.time()
    if m["status"] in ("done",) or (
        m["status"] in ("working", "reviewing") and not stale
    ):
        raise HTTPException(409, f"mission is {m['status']}")
    resolve = (body or {}).get("resolve")
    if resolve not in (None, "done", "rerun"):
        raise HTTPException(400, "resolve must be done or rerun")
    st.update(mid, status="queued", attempts=0)
    st.event(
        mid, "retry_requested", "operator", {"from_step": m["step"], "resolve": resolve}
    )
    _enqueue(mid, resolve)
    return {"ok": True}


@app.get("/api/diagnose/{mid}")
def diagnose(mid: str, request: Request) -> dict:
    st = _store()
    try:
        m = st.get(mid)
    except KeyError:
        raise HTTPException(404)
    ev = st.events(mid)
    bad = [
        e
        for e in ev
        if e["kind"] in ("blocked", "retry", "halted", "runner_error")
        or (e["kind"] == "verify" and not e["detail"].get("ok", False))
    ]
    steps = PLAYBOOKS.get(m["playbook"], {}).get("steps", [])
    blocker = (m["result"] or {}).get("blocker") or ""
    if "ambiguous" in blocker or "outcome unknown" in blocker:
        nxt = "A side effect may already have happened. Check it, then Retry with 'it ran' or 'run again'."
    else:
        nxt = {
            "blocked": "Fix the cause shown, then Retry: the mission resumes at the failed step; completed steps are not repeated.",
            "waiting": "Emergency stop is on. Clear it, then Retry.",
            "cancelled": "Cancelled by operator. Retry resumes from the saved step.",
        }.get(m["status"], "Nothing to fix.")
    result = {
        "status": m["status"],
        "failed_step": steps[m["step"]]["name"] if 0 <= m["step"] < len(steps) else None,
        "blocker": blocker,
        "attempts": m["attempts"],
        "next": nxt,
    }
    if request.headers.get("origin") not in COMMAND_ORIGINS:
        result["evidence"] = [e["detail"] for e in bad][-5:]
    return result


@app.get("/api/health")
def health() -> dict:
    out: dict = {"stop": (home() / "STOP").exists(), "queue": JOBS.qsize()}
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
    out["local_tokens"] = (
        _store()
        .db.execute("select coalesce(sum(used_tokens),0) from missions")
        .fetchone()[0]
    )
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

    uvicorn.run(app, host="127.0.0.1", port=PORT)
