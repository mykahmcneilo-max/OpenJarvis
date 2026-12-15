"""RUDY routes as an importable FastAPI router.

``create_rudy_router()`` is the one implementation of the RUDY mission/report/studio/
intelligence/request API. ``openjarvis.rudy.server`` (standalone :8765, path prefix ``/api``)
and Jarvis (``/v1/rudy``, behind ``[rudy] enabled``) both include it, so behaviour cannot drift.

All handlers are plain ``def`` so FastAPI runs them in its threadpool and the blocking
sqlite/subprocess work never stalls the event loop of the host app. Background work (the single
GPU worker, the auto-approve loop and demo seeding) starts only through ``ensure_background()``.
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
from contextlib import closing
from datetime import date
from pathlib import Path
from typing import Callable

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from . import pipeline, rank, talk
from .intelligence import build_intelligence
from .org import seats
from .playbooks import BLOCKED_DEMO_REASON, PLAYBOOKS, _due_answer
from .playbooks_recruit import recruits_path
from .premium import redact
from .report import build_report
from .runner import MODEL_PROVIDER, approved_fallbacks, mission_steps, run
from .store import BLOCKED_DEMO, Store, home
from .studio_feed import build_studio

COMMAND_ORIGINS = {"http://tauri.localhost", "tauri://localhost", "http://localhost:5173"}
COMMAND_EVIDENCE_FIELDS = ("step", "evidence", "reason", "route", "model", "next")
TOKEN_ROUTE = "/command/operator-token"
# Prefix-relative twins of the standalone server's /api-prefixed patterns (used by make_guard).
_REL_MUTATION = re.compile(
    r"/missions/[0-9a-f]{12}/(?:cancel|retry)|/rudy/request(?:/RM-[0-9]{8}-[0-9]{3}/approve)?"
    r"|/rudy/general(?:/[0-9a-f]{12}/continue)?|/rudy/ask"
)
_REL_READS = {"/missions", "/report", "/org", "/studio", "/intelligence"}
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
TOKEN = secrets.token_urlsafe(24)
JOBS: queue.Queue = queue.Queue(maxsize=50)
ASK_JOBS: set[str] = set()
ASK_LOCK = threading.Lock()
SUBMIT_LOCK = threading.RLock()
_BG_LOCK = threading.Lock()
_BG_STARTED = {"worker": False, "auto": False}

_routes = APIRouter()


def ensure_worker() -> None:
    """Start the single GPU worker thread (idempotent)."""
    with _BG_LOCK:
        if not _BG_STARTED["worker"]:
            threading.Thread(target=_worker, daemon=True, name="rudy-worker").start()
            _BG_STARTED["worker"] = True


def ensure_background() -> None:
    """Seed the blocked demo, start the worker and the auto-approve loop (idempotent)."""
    demo = PLAYBOOKS[BLOCKED_DEMO]
    st = _store()
    with closing(st.db):
        st.seed_blocked_demo(demo["department"], demo["worker"], BLOCKED_DEMO_REASON)
    ensure_worker()
    with _BG_LOCK:
        if not _BG_STARTED["auto"]:
            threading.Thread(target=_auto_approve_loop, daemon=True, name="rudy-auto-approve").start()
            _BG_STARTED["auto"] = True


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


def make_guard(prefix: str, *, token: Callable[[], str] | None = None):
    """Route-scoped dependency for hosts that are not the standalone RUDY server (Jarvis, /v1/rudy).

    Same rules as the standalone guard, but only for this router: loopback Host only (DNS-rebinding),
    foreign Origin refused on the intelligence read and on every mutation, and every mutation needs the
    per-session X-RUDY-Token. The desktop origins may POST only to the COMMAND_MUTATION routes.
    No global CORS change: the host app's own CORS config decides which origins may read.
    """
    get_token = token or (lambda: TOKEN)

    def guard(request: Request) -> None:
        host = request.headers.get("host", "")
        if host.rsplit(":", 1)[0] not in _LOOPBACK_HOSTS:
            raise HTTPException(403, "host not allowed")
        rel = request.url.path.removeprefix(prefix) or "/"
        origin = request.headers.get("origin")
        own = {f"http://{host}"}
        if rel == "/intelligence" and origin and origin not in COMMAND_ORIGINS | own:
            raise HTTPException(403, "origin not allowed")
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return
        desktop = origin in COMMAND_ORIGINS and _REL_MUTATION.fullmatch(rel) is not None
        if origin and origin not in own and not (request.method == "POST" and desktop):
            raise HTTPException(403, "origin not allowed")
        if not secrets.compare_digest(request.headers.get("x-rudy-token", ""), get_token()):
            raise HTTPException(403, "missing or bad token")

    return guard


def create_rudy_router(*, guard: Callable | None = None, include_sprites: bool = True) -> APIRouter:
    """Build the RUDY router. Paths are relative; the caller picks the prefix (``/api`` or ``/v1/rudy``)."""
    r = APIRouter(dependencies=[Depends(guard)] if guard else [])
    r.include_router(_routes)
    if include_sprites:
        r.add_api_route("/sprites/{name}", sprite, methods=["GET"])
    return r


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




def _enqueue(mid: str) -> None:
    with SUBMIT_LOCK:
        try:
            JOBS.put_nowait(mid)
        except queue.Full:
            raise HTTPException(429, "queue full; try again shortly") from None


@_routes.get(TOKEN_ROUTE)
def command_operator_token(request: Request) -> JSONResponse:
    if request.headers.get("origin") not in COMMAND_ORIGINS:
        raise HTTPException(403, "origin not allowed")
    return JSONResponse({"token": TOKEN}, headers={"Cache-Control": "no-store"})


SPRITES = Path.home() / ".openjarvis" / "rudy" / "studio" / "sprites"
SPRITE_NAMES = {
    f"soldier-{s}.png"
    for s in ("queued", "working", "reviewing", "waiting", "blocked", "done")
}


def sprite(name: str):
    from fastapi.responses import FileResponse

    if name not in SPRITE_NAMES or not (SPRITES / name).exists():
        raise HTTPException(404)
    return FileResponse(SPRITES / name, media_type="image/png")


@_routes.get("/missions")
def missions() -> list[dict]:
    return [
        {**row, "total_steps": len(PLAYBOOKS.get(row["playbook"], {}).get("steps", []))}
        for row in _store().missions(include_demo=True)
    ]


@_routes.get("/report")
def report() -> dict:
    data, markdown = build_report(persist=False)
    return {**data, "markdown": markdown}


@_routes.get("/studio")
def studio() -> dict:
    return build_studio(time.time())


@_routes.get("/recruits")
def recruits() -> dict:
    try:
        return json.loads(recruits_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"candidates": []}


@_routes.get("/intelligence")
def intelligence() -> JSONResponse:
    return JSONResponse(build_intelligence(), headers={"Cache-Control": "no-store"})


@_routes.get("/missions/{mid}")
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


@_routes.get("/events")
def events(after: int = 0) -> list[dict]:
    return _store().events(after=after)


@_routes.post("/missions")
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


@_routes.post("/rudy/request")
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


FEED_QUESTION = re.compile(
    r"\b(stuck|block\w*|finish\w*|done|queued?|working|running|fail\w*|cancel\w*|mission\w*|division\w*"
    r"|department\w*|team\w*|bots?|workers?|progress|status|school|reliability|intel\w*)\b", re.I)


def feed_context(missions: list[dict], per_status: int = 8) -> str:
    """A short, plain summary of the live mission feed for the Ask RUDY prompt."""
    if not missions:
        return "Live mission feed: no missions right now.\n\n"
    counts: dict[str, int] = {}
    for m in missions:
        counts[m["status"]] = counts.get(m["status"], 0) + 1
    order = ["blocked", "working", "waiting", "reviewing", "queued", "done", "cancelled"]
    lines: list[str] = []
    lines.append("Live mission feed: " + ", ".join(f"{n} {s}" for s, n in sorted(
        counts.items(), key=lambda kv: order.index(kv[0]) if kv[0] in order else 99)) + ".")
    for status in order:
        rows = sorted((m for m in missions if m["status"] == status), key=lambda m: -(m.get("updated") or 0))
        for m in rows[:per_status if status != "done" else 5]:
            step = f"step {m.get('step', 0)} of {m.get('total_steps') or '?'}"
            lines.append(f"- [{status}] {m['playbook']} · {m.get('department') or '?'} · {m.get('worker') or '?'} · {step}")
        if len(rows) > per_status and status != "done":
            lines.append(f"- …and {len(rows) - per_status} more {status}")
    return ("Answer from this feed only; say plainly if the feed doesn't cover it.\n"
            + "\n".join(lines) + "\n\n")


@_routes.post("/rudy/ask")
def rudy_ask(body: dict) -> dict:
    """Talk to RUDY (user, 2026-11-24): local first, then free cloud, then paid within the daily cap."""
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 8000:
        raise HTTPException(400, "text must be 1-8000 characters")
    history = body.get("history") if isinstance(body.get("history"), list) else []
    history = [h for h in history[-6:] if isinstance(h, dict) and isinstance(h.get("text"), str)]
    private = body.get("private") if isinstance(body.get("private"), bool) else None
    if FEED_QUESTION.search(text) or any(FEED_QUESTION.search(h["text"]) for h in history[-2:]):
        # User 2026-12-14: Ask RUDY promised to read the live mission feed but never did, so "What's stuck?"
        # got "not enough context". Feed questions now get a mission summary and stay on local models
        # (mission names include school work, so they don't go to cloud providers).
        return talk.ask(text, history, private=True, style=feed_context([m for m in missions() if not m["playbook"].startswith("fixture.")]))
    return talk.ask(text, history, private=private)


@_routes.post("/rudy/request/{rid}/approve")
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


GENERAL_PLAYBOOK = "jarvis.general"
GENERAL_SYSTEM = "You are Jarvis, the user's local assistant. Answer the General's order directly and briefly."


_OUTBOUND_VERBS = re.compile(
    r"\b(?:send|email|e-mail|text|imessage|message|dm|reply|forward|post|publish|tweet|submit|"
    r"call|pay|buy|purchase|order|book|delete|unsubscribe|sign\s?up)\b",
    re.I,
)


def _general_is_outbound(text: str) -> bool:
    """Pipeline's outbound kind, plus any order that names an outward action (fail closed)."""
    return pipeline.KINDS[pipeline.classify(text)].outbound or _OUTBOUND_VERBS.search(text) is not None


def _general_run(request: Request, st: Store, mid: str, text: str) -> str:
    """Run one General order on the Jarvis engine and record the outcome on its mission."""
    engine = getattr(request.app.state, "engine", None)
    model = getattr(request.app.state, "model", "")
    if engine is None:
        st.update(mid, status="blocked", result={"blocker": "Jarvis engine is not available here"})
        st.event(mid, "blocked", GENERAL_PLAYBOOK, {"reason": "no engine"})
        raise HTTPException(503, "Jarvis engine is not available on this server")
    st.update(mid, status="working")
    try:
        out = engine.generate(
            [{"role": "system", "content": GENERAL_SYSTEM}, {"role": "user", "content": text}],
            model=model,
        )
    except Exception as e:  # noqa: BLE001 - the order must end in a visible state
        st.update(mid, status="blocked", result={"blocker": f"Jarvis engine failed: {type(e).__name__}"})
        st.event(mid, "blocked", GENERAL_PLAYBOOK, {"reason": type(e).__name__})
        raise HTTPException(502, "Jarvis engine failed") from None
    answer = str((out or {}).get("content", "")).strip()
    st.update(mid, status="done", result={"jarvis_result": {"answer": answer}})
    st.event(mid, "done", GENERAL_PLAYBOOK, {"chars": len(answer)})
    return answer


@_routes.post("/rudy/general")
def rudy_general(body: dict, request: Request) -> dict:
    """General routes an order to the Jarvis agent (``general.useJarvis``).

    Non-outbound orders run at once (the auto-approve rule). Outbound-looking orders wait as an
    ApprovalStore action, so the ApprovalBell asks the user; nothing runs until it is approved.
    """
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 2000:
        raise HTTPException(400, "text must be 1-2000 characters")
    text = text.strip()
    outbound = _general_is_outbound(text)
    st = _store()
    with closing(st.db):
        mid = st.create(
            GENERAL_PLAYBOOK, {"text": text, "outbound": outbound},
            department=PLAYBOOKS[GENERAL_PLAYBOOK]["department"], worker=PLAYBOOKS[GENERAL_PLAYBOOK]["worker"],
        )
        if outbound:
            from openjarvis.server.approval_routes import _get_store

            action = _get_store().queue_action(
                "rudy_general", f"General order (outbound): {text[:140]}",
                {"mission": mid, "text": text}, "rudy.general.outbound", "ask",
            )
            st.update(mid, status="waiting", result={"approval_id": action.id})
            st.event(mid, "waiting", GENERAL_PLAYBOOK, {"approval_id": action.id})
            return {"id": mid, "gate": "pending", "approval_id": action.id}
        answer = _general_run(request, st, mid, text)
    return {"id": mid, "gate": "auto", "answer": answer}


@_routes.post("/rudy/general/{mid}/continue")
def rudy_general_continue(mid: str, request: Request) -> dict:
    """Run a waiting General order once its ApprovalBell action was approved."""
    st = _store()
    with closing(st.db):
        m = _get_mission(st, mid)
        if m["playbook"] != GENERAL_PLAYBOOK:
            raise HTTPException(400, "not a Jarvis General order")
        if m["status"] != "waiting":
            return {"id": mid, "gate": m["status"], "answer": (m.get("result") or {}).get("jarvis_result", {}).get("answer")}
        from openjarvis.server.approval_routes import _get_store

        action = _get_store().get_action((m.get("result") or {}).get("approval_id", ""))
        if action is None:
            raise HTTPException(404, "approval not found")
        if action.status == "denied":
            st.update(mid, status="cancelled")
            st.event(mid, "cancelled", GENERAL_PLAYBOOK, {"reason": "denied"})
            return {"id": mid, "gate": "denied"}
        if action.status != "approved":
            return {"id": mid, "gate": "pending", "approval_id": action.id}
        answer = _general_run(request, st, mid, m["input"]["text"])
    return {"id": mid, "gate": "approved", "answer": answer}


@_routes.get("/missions/{mid}/fallbacks")
def fallbacks(mid: str) -> list[dict]:
    st = _store()
    with closing(st.db):
        m = _get_mission(st, mid)
    return _fallback_list(m, _mission_steps(m))


@_routes.post("/missions/{mid}/{action}")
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


@_routes.get("/routes")
def routes() -> list[dict]:
    st = _store()
    with closing(st.db):
        return st.routes()


@_routes.post("/routes/{scope}/{route}/{action}")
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


@_routes.get("/diagnose/{mid}")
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


@_routes.get("/health")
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
    from .premium import total_calls

    out["premium_calls"] = total_calls()
    return out


@_routes.post("/stop")
def stop(body: dict) -> dict:
    f = home() / "STOP"
    if body.get("on"):
        f.write_text("stop")
    elif f.exists():
        f.unlink()
    return {"stop": f.exists()}
