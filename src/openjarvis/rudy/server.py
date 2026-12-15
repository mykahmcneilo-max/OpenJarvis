"""RUDY preview server (127.0.0.1 only): missions API + Command/Missions/Intelligence UI.

Hardening (CW5 review 2026-11-18): loopback Host allowlist, Origin check and a
per-session token on every mutation, bounded single worker queue for the GPU.
Run: python -m openjarvis.rudy.server  (port RUDY_PORT, default 8765)

The routes live in ``openjarvis.rudy.router`` (shared with Jarvis' ``/v1/rudy`` mount); this module
is the standalone launcher: it adds the Host/Origin/token middleware, ``/`` UI and the ``/api`` prefix.
"""

from __future__ import annotations

import os
import re
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse

from . import router as _router
from .playbooks import PLAYBOOKS  # noqa: F401  (re-exported for tests and callers)
from .router import (  # noqa: F401  (re-exported: server.TOKEN, server._store, ...)
    ASK_JOBS,
    ASK_LOCK,
    COMMAND_EVIDENCE_FIELDS,
    COMMAND_ORIGINS,
    JOBS,
    SUBMIT_LOCK,
    TOKEN,
    _enqueue,
    _store,
    create_rudy_router,
    ensure_background,
    ensure_worker,
    sprite,
)

PORT = int(os.environ.get("RUDY_PORT", "8765"))
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ORIGINS = {f"http://{h}" for h in HOSTS}
COMMAND_READS = {"/api/missions", "/api/report", "/api/org", "/api/studio", "/api/intelligence"}
COMMAND_INSPECTION = re.compile(r"/api/(?:missions|diagnose)/[0-9a-f]{12}")
COMMAND_MUTATION = re.compile(r"/api/missions/[0-9a-f]{12}/(?:cancel|retry)|/api/rudy/request(?:/RM-[0-9]{8}-[0-9]{3}/approve)?|/api/rudy/general(?:/[0-9a-f]{12}/continue)?|/api/rudy/ask")  # + RUDY orders from the desktop chat
COMMAND_TOKEN_PATH = "/api" + _router.TOKEN_ROUTE
UI = Path(__file__).with_name("ui.html")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_background()
    yield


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


@app.get("/", response_class=HTMLResponse)
def ui() -> str:
    return UI.read_text(encoding="utf-8").replace("__RUDY_TOKEN__", TOKEN)


app.get("/sprites/{name}")(sprite)
app.include_router(create_rudy_router(include_sprites=False), prefix="/api")
ensure_worker()  # same as before: the worker runs from import, even without lifespan (tests)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=PORT)
