"""POST /v1/notify/owner: localhost-only text to the owner's phone via SendBlue.

The recipient is never taken from the request. It comes from the existing
OPENJARVIS_WEBHOOK_ALLOWED_SENDERS owner allowlist, and the message goes out
through the already-configured SendBlue channel (credentials stay in it).
"""

from __future__ import annotations

import os
import re
import threading
import time
from collections import deque
from typing import Any, Deque, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

MAX_TEXT = 600
MAX_PER_HOUR = 10
_LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}


class NotifyBody(BaseModel):
    text: str
    link: Optional[str] = None
    # Optional yes/no question id: the owner's next "yes"/"no" text is recorded for it
    # in ~/.openjarvis/text_assistant/answers.jsonl (user, 2026-11-24).
    ask: Optional[str] = None


def _owner_numbers() -> List[str]:
    out: List[str] = []
    for raw in os.environ.get("OPENJARVIS_WEBHOOK_ALLOWED_SENDERS", "").split(","):
        raw = raw.strip()
        digits = re.sub(r"[^0-9]", "", raw)
        if re.fullmatch(r"\+?[0-9(). -]+", raw) and 7 <= len(digits) <= 15:
            out.append("+" + digits)  # emails (BlueBubbles) are not phone numbers
    return out


def create_notify_router() -> APIRouter:
    router = APIRouter(tags=["notify"])
    sent_times: Deque[float] = deque()
    lock = threading.Lock()

    @router.post("/v1/notify/owner")
    def notify_owner(body: NotifyBody, request: Request) -> dict:
        host = request.client.host if request.client else ""
        if host not in _LOCAL_HOSTS:
            raise HTTPException(status_code=403, detail="localhost only")

        text = body.text.strip()
        if not text:
            return {"sent": False, "detail": "empty text"}
        if body.link:
            text = f"{text}\n{body.link.strip()}"
        text = text[:MAX_TEXT]

        owners = _owner_numbers()
        if not owners:
            return {"sent": False, "detail": "no owner number configured"}
        state = request.app.state
        channels: List[Any] = [
            c
            for c in [getattr(state, "sendblue_channel", None)]
            + list(getattr(state, "sendblue_channels", []) or [])
            if c is not None
        ]
        if not channels:
            return {"sent": False, "detail": "SendBlue is not configured"}

        with lock:
            now = time.time()
            while sent_times and now - sent_times[0] > 3600:
                sent_times.popleft()
            if len(sent_times) >= MAX_PER_HOUR:
                return {"sent": False, "detail": "rate limit: 10 per hour"}
            sent_times.append(now)

        ok = False
        for number in owners:
            try:
                res = channels[0].send_message(number, text)
            except Exception:
                res = {"ok": False}
            ok = ok or bool(res.get("ok"))
        if ok and body.ask:
            from openjarvis.server import text_assistant

            text_assistant.open_ask(body.ask.strip()[:40], body.text.strip())
        return {"sent": ok, "detail": "sent" if ok else "SendBlue send failed"}

    return router
