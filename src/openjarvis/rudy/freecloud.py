"""Free cloud tier: large free models through the local FreeLLMAPI gateway (user, 2026-11-24).

Used by the seats already cleared for outside models (the premium seats, D-024), while the
paid OpenRouter budget is $0 (D-037). Order per call: premium (if any budget) -> free
cloud -> local Ollama.

- Gateway: http://127.0.0.1:31416 (OpenAI-compatible), key read from its own database.
- Providers behind it (tested 2026-11-24): OVH (gpt-oss-120b/20b, Qwen3.5-397B, Qwen3.6-27B)
  and Kilo (Nemotron-3 Ultra 550B, OpenRouter free, kilo-auto). OVH rate-limits quickly
  (HTTP 429), so every call walks a model list until one answers.
- Privacy: the same redaction as premium (emails, phone numbers, key-like strings).
- Off switch: env RUDY_FREECLOUD=0 or the file ~/.openjarvis/rudy/freecloud.off.
Fails closed: any problem raises FreeCloudUnavailable and the caller falls back to local.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import urllib.error
import urllib.request
from pathlib import Path

from .premium import redact

URL = os.environ.get("RUDY_FREECLOUD_URL", "http://127.0.0.1:31416")
OPS = Path(os.environ.get("RUDY_OPS", Path.home() / ".openjarvis" / "rudy"))

# Best fit first for each premium family, then the shared tail.
FAMILY_MODELS = {
    # Kimi K3.1 / DeepSeek-V4-Pro / GLM-5.2 answered in the 2026-11-24 all-model test.
    "kimi": ["moonshotaikimi-k3.1-pro", "qwen3.5-397b", "nemotron-3-ultra-550b"],  # strongest coders
    "deepseek": ["deepseek-aideepseek-v4-pro-0813", "gpt-oss-120b", "zai-orgglm-5.2"],  # general + code drafts
    "gemini": ["nemotron-3-ultra-550b", "qwen3.5-397b"],  # planning, grading
    "grok": ["gpt-oss-120b", "nemotron-3-ultra-550b"],  # security review
}
TAIL = ["free-router", "kilo-auto", "gpt-oss-20b"]


# Safety classifiers, embedders and speech models can't do chat work.
NOT_CHAT = re.compile(r"guard|embed|whisper|tts|rerank|moderation", re.I)


class FreeCloudUnavailable(RuntimeError):
    pass


def enabled() -> bool:
    return os.environ.get("RUDY_FREECLOUD", "1") != "0" and not (OPS / "freecloud.off").exists()


def _key() -> str:
    db = OPS / "freellmapi-local" / "freellmapi.db"
    try:
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)
        try:
            row = con.execute("select value from settings where key='unified_api_key'").fetchone()
        finally:
            con.close()
    except sqlite3.Error as e:
        raise FreeCloudUnavailable(f"gateway key unreadable ({type(e).__name__})") from None
    if not row or not row[0]:
        raise FreeCloudUnavailable("no gateway key")
    return row[0]


def discovered() -> list[str]:
    """Every free cloud model the gateway can serve right now (user, 2026-11-24: "use all of
    them"): enabled models on platforms with a healthy key, local Ollama ('custom') excluded,
    smartest first, volunteer AI Horde last (slow and flaky). Rotated every minute so load
    and rate limits spread across all of them."""
    db = OPS / "freellmapi-local" / "freellmapi.db"
    try:
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)
        try:
            rows = con.execute(
                "select m.model_id, m.platform, coalesce(m.intelligence_rank, 999) from models m"
                " where m.enabled = 1 and m.platform != 'custom' and m.platform in"
                " (select platform from api_keys where enabled = 1 and status = 'healthy')"
            ).fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return []
    rows = [r for r in rows if not NOT_CHAT.search(r[0])]
    fast = sorted((r for r in rows if r[1] != "aihorde"), key=lambda r: r[2])
    horde = sorted((r for r in rows if r[1] == "aihorde"), key=lambda r: r[2])
    ids = [r[0] for r in fast]
    if ids:
        k = int(time.time() // 60) % len(ids)
        ids = ids[k:] + ids[:k]
    return ids + [r[0] for r in horde]


FAMILY_CATEGORY = {"kimi": "code", "grok": "code", "gemini": "logic", "deepseek": None}


def scored(family: str) -> list[str]:
    """Top free models from the nightly scoreboard for this kind of work ([] if none or stale)."""
    try:
        from .scoreboard import best_cloud

        return best_cloud(category=FAMILY_CATEGORY.get(family))
    except Exception:
        return []


def models_for(family: str, limit: int = 8) -> list[str]:
    """Scoreboard winners, then family favourites, then the rotating pool of all discovered models."""
    return list(dict.fromkeys(SCORED(family) + FAMILY_MODELS.get(family, []) + discovered() + TAIL))[:limit]


SCORED = scored  # module-level so tests can swap it


def chat(
    prompt: str,
    *,
    family: str = "deepseek",
    system: str = "",
    max_tokens: int = 600,
    json_mode: bool = False,
    timeout: int = 90,
) -> dict:
    if not enabled():
        raise FreeCloudUnavailable("free cloud switched off")
    key = _key()
    messages = ([{"role": "system", "content": redact(system)}] if system else []) + [
        {"role": "user", "content": redact(prompt)}
    ]
    tried = []
    for model in models_for(family):
        body = {"model": model, "messages": messages, "max_tokens": max_tokens + 512, "temperature": 0.2}
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        req = urllib.request.Request(
            URL + "/v1/chat/completions",
            data=json.dumps(body).encode(),
            headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
        )
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                d = json.loads(r.read())
        except urllib.error.HTTPError as e:
            tried.append(f"{model} HTTP {e.code}")
            continue
        except (urllib.error.URLError, TimeoutError, ValueError, OSError) as e:
            tried.append(f"{model} {type(e).__name__}")
            continue
        text = ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
        if not text.strip():
            tried.append(f"{model} empty")
            continue
        u = d.get("usage") or {}
        return {
            "text": text,
            "model": d.get("model") or model,
            "route": "free-cloud",
            "tier": 3,
            "in_tokens": u.get("prompt_tokens", 0),
            "out_tokens": u.get("completion_tokens", 0),
            "usd": 0.0,
            "seconds": round(time.time() - t0, 2),
            "tried": tried,
        }
    raise FreeCloudUnavailable("; ".join(tried)[:300] or "no models")
