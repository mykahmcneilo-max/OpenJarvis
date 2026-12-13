"""RUDY preview server (127.0.0.1 only): missions API + Command/Missions/Intelligence UI.

Hardening (CW5 review 2026-11-18): loopback Host allowlist, Origin check and a
per-session token on every mutation, bounded single worker queue for the GPU.
Run: python -m openjarvis.rudy.server  (port RUDY_PORT, default 8765)
"""

from __future__ import annotations

import hashlib
import json
import os
import queue
import re
import secrets
import subprocess
import threading
import time
import urllib.request
from contextlib import asynccontextmanager, closing
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse

from .intelligence import build_intelligence
from . import pipeline, rank, talk
from .org import seats
from .playbooks import BLOCKED_DEMO_REASON, PLAYBOOKS, _due_answer
from .playbooks_recruit import recruits_path
from .premium import redact
from .report import build_report
from .runner import MODEL_PROVIDER, approved_fallbacks, mission_steps, run
from .store import BLOCKED_DEMO, Store, home
from .studio_feed import build_studio

PORT = int(os.environ.get("RUDY_PORT", "8765"))
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ORIGINS = {f"http://{h}" for h in HOSTS}
COMMAND_ORIGINS = {"http://tauri.localhost", "tauri://localhost", "http://localhost:5173"}
COMMAND_READS = {"/api/missions", "/api/report", "/api/org", "/api/studio", "/api/intelligence"}
COMMAND_INSPECTION = re.compile(r"/api/(?:missions|diagnose)/[0-9a-f]{12}")
COMMAND_MUTATION = re.compile(r"/api/missions/[0-9a-f]{12}/(?:cancel|retry)|/api/rudy/request(?:/RM-[0-9]{8}-[0-9]{3}/approve)?|/api/rudy/ask")  # + RUDY orders and questions from the desktop chat
COMMAND_TOKEN_PATH = "/api/command/operator-token"
COMMAND_EVIDENCE_FIELDS = ("step", "evidence", "reason", "route", "model", "next")
TOKEN = secrets.token_urlsafe(24)
UI = Path(__file__).with_name("ui.html")
JOBS: queue.Queue = queue.Queue(maxsize=50)
ASK_JOBS: set[str] = set()
ASK_LOCK = threading.Lock()
SUBMIT_LOCK = threading.RLock()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    demo = PLAYBOOKS[BLOCKED_DEMO]
    st = _store()
    with closing(st.db):
        st.seed_blocked_demo(demo["department"], demo["worker"], BLOCKED_DEMO_REASON)
    threading.Thread(target=_auto_approve_loop, daemon=True, name="rudy-auto-approve").start()
    yield


def _auto_approve_loop() -> None:
    """User standing order (2026-11-20, "Yes, auto-approve"): plans that send nothing outside never wait for review.
    Outbound plans are skipped here and still never execute. Turn off with RUDY_AUTO_APPROVE=0."""
    if os.environ.get("RUDY_AUTO_APPROVE", "1") == "0":
        return
    while True:
        for f in sorted(pipeline.pipeline_dir().glob("RM-*.json")):
            try:
                m = json.loads(f.read_text(encoding="utf-8"))
                if m.get("status") == "awaiting_review" and not m.get("outbound"):
                    rudy_request_approve(m["id"])
            except Exception:  # one bad plan must not stop the loop
                continue
        time.sleep(60)


app = FastAPI(title="RUDY", lifespan=lifespan)


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.headers.get("host", "") not in HOSTS:
        return JSONResponse({"error": "host not allowed"}, status_code=403)
    path = request.url.path
    origin = request.headers.get("origin")
    if path == "/api/intelligence" and origin and origin not in COMMAND_ORIGINS | ORIGINS:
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


def _worker() -> None:  # one GPU worker
    while True:
        mid = JOBS.get()
        try:
            st = _store()
            with closing(st.db):
                run(st, mid, PLAYBOOKS, queued_only=True)
        except Exception as e:  # never kill the worker thread
            _store().event(mid, "runner_error", "server", {"error": str(e)[:300]})
        finally:
            with ASK_LOCK:
                ASK_JOBS.discard(mid)
            JOBS.task_done()


threading.Thread(target=_worker, daemon=True).start()


def _enqueue(mid: str) -> None:
    with SUBMIT_LOCK:
        try:
            JOBS.put_nowait(mid)
        except queue.Full:
            raise HTTPException(429, "queue full; try again shortly") from None


@app.get("/", response_class=HTMLResponse)
def ui():
    if (Path(__file__).with_name("app") / "rudy.html").exists():
        from fastapi.responses import RedirectResponse

        return RedirectResponse("/app/")
    return UI.read_text(encoding="utf-8").replace("__RUDY_TOKEN__", TOKEN)


@app.get("/legacy", response_class=HTMLResponse)
def legacy_ui() -> str:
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
        for row in _store().missions(include_demo=True)
    ]


@app.get("/api/report")
def report() -> dict:
    data, markdown = build_report(persist=False)
    return {**data, "markdown": markdown}


@app.get("/api/studio")
def studio() -> dict:
    return build_studio(time.time())


@app.get("/api/recruits")
def recruits() -> dict:
    try:
        return json.loads(recruits_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"candidates": []}


@app.get("/api/intelligence")
def intelligence() -> JSONResponse:
    return JSONResponse(build_intelligence(), headers={"Cache-Control": "no-store"})


@app.get("/api/missions/{mid}")
def mission(mid: str, request: Request) -> dict:
    st = _store()
    m = _get_mission(st, mid)
    steps = _mission_steps(m)
    ctx = (m["result"] or {}).get("ctx", {})
    m["result"] = {k: v for k, v in (m["result"] or {}).items() if k != "ctx"}
    if (
        m["playbook"] == "school.assignments_due"
        and m["status"] == "done"
        and "due" in ctx
        and "school_result" not in ctx
    ):
        m["result"]["output"] = _due_answer(ctx)["school_result"]
    m["playbook_steps"] = [s["name"] for s in steps]
    m["fallbacks"] = _fallback_list(m, steps)
    m["routes"] = [
        {"scope": scope, "route": route, "disabled": st.route_disabled(scope, route)}
        for scope, route in (("playbook", m["playbook"]), ("provider", MODEL_PROVIDER))
    ]
    m.pop("retry_resolution")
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
    if pb not in PLAYBOOKS or pb == BLOCKED_DEMO:
        raise HTTPException(400, f"unknown playbook {pb}")
    idem = body.get("idem")
    ask = body.get("ask")
    inp = body.get("input", {})
    legacy_idem = None
    if ask is not None:
        if not isinstance(ask, str) or not (normalized := " ".join(ask.casefold().split())):
            raise HTTPException(400, "ask must be non-empty text")
        if not isinstance(inp, dict):
            raise HTTPException(400, "ask input must be an object")
        prefix = f"ask:{date.today().isoformat()}:{pb}"
        legacy_digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        legacy_idem = f"{prefix}:{legacy_digest}"
        signature = json.dumps([normalized, inp], sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256(signature.encode("utf-8")).hexdigest()
        idem = f"{prefix}:v2:{digest}"
    if idem == BLOCKED_DEMO:
        raise HTTPException(400, "reserved mission key")
    st = _store()
    with closing(st.db):
        mid = st.id_for_input(legacy_idem, inp) if legacy_idem is not None else None
        if mid is None:
            mid = st.create(
                pb,
                inp,
                idem_key=idem,
                department=PLAYBOOKS[pb]["department"],
                worker=PLAYBOOKS[pb].get("worker", ""),
            )
        if ask is not None:
            with ASK_LOCK:
                if mid not in ASK_JOBS and st.get(mid)["status"] == "queued":
                    _enqueue(mid)
                    ASK_JOBS.add(mid)
        elif st.get(mid)["status"] == "queued":
            _enqueue(mid)
    return {"id": mid}


def _get_mission(st: Store, mid: str) -> dict:
    try:
        return st.get(mid)
    except KeyError:
        raise HTTPException(404) from None


def _mission_steps(m: dict) -> list[dict]:
    ctx = (m["result"] or {}).get("ctx", {}) | {"input": m["input"]}
    return mission_steps(PLAYBOOKS.get(m["playbook"], {"steps": []}), m, ctx)


def _fallback_list(m: dict, steps: list[dict]) -> list[dict]:
    return [
        {
            "step": i,
            "name": step["name"],
            "selected": m["fallback_choices"].get(str(i)),
            "options": [
                {"id": key, "kind": "model", "tier": override["tier"]}
                if "tier" in override else {"id": key, "kind": "tool"}
                for key, override in approved_fallbacks(step).items()
            ],
        }
        for i, step in enumerate(steps)
    ]


@app.post("/api/rudy/request")
def rudy_request(body: dict) -> dict:
    """RUDY as the hub (user, 2026-11-20): plan an order through the chain of command.

    Scripts only, so the chat answers instantly; the plan waits at the review gate (pipeline.py).
    """
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 2000:
        raise HTTPException(400, "text must be 1-2000 characters")
    team = body.get("team") if isinstance(body.get("team"), str) and body.get("team") else None
    try:
        m = pipeline.rudy_task(text, team, cfg=pipeline.Config(use_models=False))
    except (PermissionError, KeyError, ValueError) as e:
        raise HTTPException(400, str(e)) from None
    lead = rank.by_id().get(m["lead"], {})
    return {"id": m["id"], "kind": m["kind"], "lead": m["lead"], "lead_rank": lead.get("rank"), "lead_name": lead.get("name"),
            "aspects": [{"id": a["id"], "title": a["title"], "owner": a["owner"]} for a in m["aspects"]],
            "teams": m["teams"], "gate": m["review_gate"]["status"]}


@app.post("/api/rudy/ask")
def rudy_ask(body: dict) -> dict:
    """Talk to RUDY (user, 2026-11-24): local first, then free cloud, then paid within the daily cap."""
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 8000:
        raise HTTPException(400, "text must be 1-8000 characters")
    history = body.get("history") if isinstance(body.get("history"), list) else []
    history = [h for h in history[-6:] if isinstance(h, dict) and isinstance(h.get("text"), str)]
    private = body.get("private") if isinstance(body.get("private"), bool) else None
    return talk.ask(text, history, private=private)


@app.post("/api/rudy/request/{rid}/approve")
def rudy_request_approve(rid: str) -> dict:
    """The user approves a RUDY plan at its review gate; each aspect then runs as a real local.task mission."""
    if not re.fullmatch(r"RM-[0-9]{8}-[0-9]{3}", rid):
        raise HTTPException(400, "bad plan id")
    try:
        m = pipeline.load(rid)
    except FileNotFoundError:
        raise HTTPException(404, "no such plan") from None
    try:
        if m["review_gate"]["status"] == "pending":
            m = pipeline.approve_gate(m, "user")
        specs = pipeline.execution_specs(m)
    except (PermissionError, ValueError) as e:
        raise HTTPException(400, str(e)) from None
    st = _store()
    ids = []
    for spec in specs:
        mid = st.create(spec["playbook"], spec["input"], idem_key=spec["idem"], department=spec["department"], worker=spec["worker"])
        _enqueue(mid)
        ids.append(mid)
    return {"id": rid, "status": "executing", "missions": ids}


@app.get("/api/missions/{mid}/fallbacks")
def fallbacks(mid: str) -> list[dict]:
    st = _store()
    with closing(st.db):
        m = _get_mission(st, mid)
    return _fallback_list(m, _mission_steps(m))


@app.post("/api/missions/{mid}/{action}")
def operator_action(mid: str, action: str, body: dict | None = None) -> dict:
    body = body or {}
    st = _store()
    with closing(st.db), SUBMIT_LOCK:
        with st.operator_transaction():
            m = _get_mission(st, mid)
            if m["playbook"] == BLOCKED_DEMO:
                raise HTTPException(409, "blocked demo is read-only")
            if m["status"] in ("done", "cancelled"):
                raise HTTPException(409, f"mission is {m['status']}")
            changes, kind, detail = _operator_change(m, action, body)
            enqueue = changes.get("status") == "queued"
            if enqueue and JOBS.full():
                raise HTTPException(429, "queue full; try again shortly")
            st.update(mid, **changes)
            st.event(mid, kind, "operator", detail)
        if enqueue:
            _enqueue(mid)
    return {"ok": True}


def _operator_change(m: dict, action: str, body: dict) -> tuple[dict, str, dict]:
    status, paused = m["status"], m["paused"]
    if action == "cancel":
        return {"status": "cancelled", "paused": 0, "retry_resolution": None}, "cancelled", {}
    if action == "pause":
        if paused or status == "blocked":
            raise HTTPException(409, "mission is already paused or blocked")
        changes = {"paused": 1}
        if not m["owner"]:
            changes["status"] = "waiting"
        return changes, "pause_requested", {"step": m["step"]}
    if m["owner"] and (
        action not in ("resume", "retry") or (m["lease_until"] or 0) >= time.time()
    ):
        raise HTTPException(409, "runner still owns the mission")
    if action == "resume":
        if not paused:
            raise HTTPException(409, "mission is not paused")
        changes = {
            "paused": 0, "status": "blocked" if status == "blocked" else "queued",
            "owner": None, "lease_until": None,
        }
        return changes, "resumed", {"step": m["step"]}
    if action == "retry":
        if paused or status == "queued":
            raise HTTPException(409, "mission is paused or already queued")
        resolve = body.get("resolve")
        if resolve not in (None, "done", "rerun"):
            raise HTTPException(400, "resolve must be done or rerun")
        return {
            "status": "queued", "attempts": 0, "owner": None, "lease_until": None,
            "retry_resolution": resolve,
        }, "retry_requested", {"from_step": m["step"], "resolve": resolve}
    if action == "reassign":
        worker = body.get("worker")
        if not any(worker == seat["id"] for seat in seats()):
            raise HTTPException(400, "unknown worker id")
        if worker == m["worker"]:
            raise HTTPException(409, "worker already assigned")
        return {"worker": worker}, "reassigned", {"worker": worker}
    if action == "fallback":
        step, choice = body.get("step"), body.get("id")
        if type(step) is not int or step != m["step"] or not (paused or status == "blocked"):
            raise HTTPException(409, "fallback requires the current blocked or paused step")
        if (m["result"] or {}).get("ctx", {}).get("_intent"):
            raise HTTPException(409, "reconcile the side effect before changing fallback")
        steps = _mission_steps(m)
        if (
            not isinstance(choice, str)
            or not 0 <= step < len(steps)
            or choice not in approved_fallbacks(steps[step])
        ):
            raise HTTPException(400, "fallback is not approved for this step")
        choices = m["fallback_choices"] | {str(step): choice}
        return {"fallback_choices": json.dumps(choices)}, "fallback_selected", {
            "step": step, "id": choice,
        }
    raise HTTPException(404, "unknown operator action")


@app.get("/api/routes")
def routes() -> list[dict]:
    st = _store()
    with closing(st.db):
        return st.routes()


@app.post("/api/routes/{scope}/{route}/{action}")
def control_route(scope: str, route: str, action: str, body: dict) -> dict:
    known = (scope == "playbook" and route in PLAYBOOKS and route != BLOCKED_DEMO) or (
        scope == "provider" and route == MODEL_PROVIDER
    )
    if not known or action not in ("disable", "enable"):
        raise HTTPException(404, "unknown route or action")
    reason = body.get("reason")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 500:
        raise HTTPException(400, "reason must contain 1 to 500 characters")
    st = _store()
    with closing(st.db):
        safe_reason = redact(reason.strip().replace(TOKEN, "[redacted]"))
        st.set_route(scope, route, action == "disable", safe_reason)
    return {"ok": True}


@app.get("/api/diagnose/{mid}")
def diagnose(mid: str, request: Request) -> dict:
    st = _store()
    m = _get_mission(st, mid)
    ev = st.events(mid)
    bad = [
        e
        for e in ev
        if e["kind"] in ("blocked", "retry", "halted", "runner_error")
        or (e["kind"] == "verify" and not e["detail"].get("ok", False))
    ]
    steps = _mission_steps(m)
    if not isinstance(steps, list):
        steps = []
    steps = [s["name"] for s in steps]
    blocker = (m["result"] or {}).get("blocker") or ""
    if m["playbook"] == BLOCKED_DEMO:
        nxt = "This demo stays blocked so its diagnosis is always available."
    elif m["paused"]:
        nxt = "Resume when the runner has released the mission."
    elif "ambiguous" in blocker or "outcome unknown" in blocker:
        nxt = "A side effect may already have happened. Check it, then Retry with 'it ran' or 'run again'."
    else:
        nxt = {
            "blocked": "Fix the cause shown, then Retry: the mission resumes at the failed step; completed steps are not repeated.",
            "waiting": "Emergency stop is on. Clear it, then Retry.",
            "cancelled": "Cancelled by operator. Create a new mission to start over.",
        }.get(m["status"], "Nothing to fix.")
    result = {
        "status": m["status"],
        "failed_step": steps[m["step"]] if 0 <= m["step"] < len(steps) else None,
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


# ── RUDY Command app (user, 2026-12-13): chat-first assistant on the 3D island ─────────────────────────────
APP_DIR = Path(__file__).with_name("app")


def _app_index() -> HTMLResponse:
    page = (APP_DIR / "rudy.html").read_text(encoding="utf-8")
    page = page.replace("</head>", f'<meta name="rudy-token" content="{TOKEN}"></head>', 1)
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})


@app.get("/app", response_class=HTMLResponse)
@app.get("/app/", response_class=HTMLResponse)
def command_app() -> HTMLResponse:
    if not (APP_DIR / "rudy.html").exists():
        raise HTTPException(404, "RUDY Command app is not built yet")
    return _app_index()


@app.get("/app/{asset:path}")
def command_asset(asset: str):
    from fastapi.responses import FileResponse

    p = (APP_DIR / asset).resolve()
    if not p.is_relative_to(APP_DIR.resolve()) or not p.is_file():
        raise HTTPException(404)
    cache = "public, max-age=31536000, immutable" if "/assets/" in f"/{asset}" else "public, max-age=3600"
    return FileResponse(p, headers={"Cache-Control": cache})


@app.get("/api/pc")
def pc() -> dict:
    from . import assistant

    return assistant.pc_status()


@app.post("/api/chat")
def chat_stream(body: dict):
    from fastapi.responses import StreamingResponse

    from . import assistant

    history = [h for h in body.get("history", []) if isinstance(h, dict)][-60:]
    attachment = body.get("attachment") if isinstance(body.get("attachment"), dict) else None
    return StreamingResponse(assistant.stream_chat(history, str(body.get("mode", "auto")), attachment,
                                                   str(body.get("model", "auto"))[:120]),
                             media_type="application/x-ndjson", headers={"Cache-Control": "no-store"})


@app.post("/api/warm")
def warm_model(body: dict) -> dict:
    from . import assistant

    return assistant.warm(str(body.get("model", "auto"))[:120], str(body.get("mode", "auto")))


@app.get("/api/phone")
def phone_status() -> dict:
    from . import phone

    return phone.status()


@app.get("/api/models")
def model_catalog() -> dict:
    from . import assistant

    return assistant.catalog()


@app.post("/api/assistant/settings")
def assistant_settings(body: dict) -> dict:
    from . import assistant

    return assistant.save_settings(body)


@app.get("/api/files")
def files_search(q: str = "") -> dict:
    from . import assistant

    return {"roots": [str(r) for r in assistant.roots()], "files": assistant.search_files(q[:120])}


@app.post("/api/files/read")
def files_read(body: dict) -> dict:
    from . import assistant

    try:
        return assistant.read_file(str(body.get("path", "")))
    except (PermissionError, ValueError, OSError) as e:
        raise HTTPException(400, str(e)) from None


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=PORT)
