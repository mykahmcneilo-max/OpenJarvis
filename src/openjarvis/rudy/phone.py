"""Texting RUDY from the phone (user, 2026-12-13: "I'm supposed to be able to text its number from my phone").

Texts travel SendBlue -> ngrok tunnel -> webhook gate (:8001) -> Jarvis (:8000), and Jarvis sends
general questions up RUDY's model ladder (openjarvis.server.rudy_ladder). This module only reports
on that chain for the app's Radio Tower and reads the text thread Jarvis already keeps. Phone
numbers are never returned.
"""

from __future__ import annotations

import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import httpx

JARVIS = "http://127.0.0.1:8000"
NGROK_API = "http://127.0.0.1:4040/api"


def _port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def _get(url: str, timeout: float = 4) -> dict | None:
    try:
        r = httpx.get(url, timeout=timeout, trust_env=False)
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


_CACHE: dict = {"at": 0.0, "value": None}
_LOCK = threading.Lock()


def status(limit: int = 40, max_age: float = 15) -> dict:
    """The chain's state. Jarvis can take several seconds to answer while it is busy with a text, so
    the checks run side by side and the result is reused for a few seconds."""
    with _LOCK:
        if _CACHE["value"] is not None and time.monotonic() - _CACHE["at"] < max_age:
            return _CACHE["value"]
        value = _status(limit)
        _CACHE.update(at=time.monotonic(), value=value)
        return value


def _status(limit: int) -> dict:
    up = _port_open(8000)
    with ThreadPoolExecutor(4) as pool:
        f_health = pool.submit(_get, f"{JARVIS}/v1/channels/sendblue/health", 12) if up else None
        f_convo = pool.submit(_get, f"{JARVIS}/v1/channels/sendblue/conversations", 12) if up else None
        f_tunnels = pool.submit(_get, f"{NGROK_API}/tunnels", 2)
        f_reqs = pool.submit(_get, f"{NGROK_API}/requests/http?limit=50", 2)
    jarvis = f_health.result() if f_health else None
    convo = f_convo.result() if f_convo else None
    tunnels = (f_tunnels.result() or {}).get("tunnels", [])
    public = next((t.get("public_url") for t in tunnels if str(t.get("public_url", "")).startswith("https://")), None)
    reqs = (f_reqs.result() or {}).get("requests", [])
    last_in = next((r.get("start") for r in reqs if "/webhooks/sendblue" in str(r.get("request", {}).get("uri", ""))
                    and r.get("request", {}).get("method") == "POST"), None)
    messages: list[dict] = []
    for c in (convo or {}).get("conversations", [])[:1]:
        for m in c.get("messages", [])[-limit:]:
            messages.append({"role": m.get("role"), "text": str(m.get("content") or "")[:2000],
                             "at": m.get("created_at"), "model": m.get("model"),
                             "photo": bool(m.get("attachments")), "delivered": m.get("delivery_status")})
    # A reply SendBlue refused shows as delivery ERROR; the Jarvis log says why (OPTED_OUT = the phone texted STOP).
    replies = [m for m in messages if m["role"] == "assistant"]
    blocked = bool(replies) and str(replies[-1].get("delivered") or "").upper() == "ERROR"
    reason = None
    if blocked:
        try:
            from pathlib import Path

            log = Path.home() / ".openjarvis" / "logs" / "serve.err.log"
            with log.open("rb") as f:
                f.seek(max(0, log.stat().st_size - 400_000))
                tail = f.read().decode("utf-8", "replace")
            i = tail.rfind("SendBlue reply not sent")
            reason = "OPTED_OUT" if i >= 0 and "OPTED_OUT" in tail[i:i + 200] else "SEND_ERROR"
        except OSError:
            reason = "SEND_ERROR"
    pieces = {
        "jarvis": bool(jarvis and jarvis.get("ready")) or convo is not None,
        "gate": _port_open(8001),
        "tunnel": bool(public),
    }
    return {
        "ready": all(pieces.values()) and not blocked,
        "replies_blocked": blocked,
        "blocked_reason": reason,
        "pieces": pieces,
        "last_text_in": last_in,
        "last_message_at": messages[-1]["at"] if messages else None,
        "messages": messages,
        "checked": datetime.now().isoformat(timespec="seconds"),
    }
