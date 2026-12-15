"""Premium tier (tier 3): Gemini, Grok, DeepSeek and Kimi through one OpenRouter key.

Used only by seats whose work local 7-9B models do badly (code drafting and review,
security review, grading, swarm study) and whose inputs are code or public research.
Fails closed: no key, over the daily cap, or any provider error raises
PremiumUnavailable and the caller falls back to the local models.

- Key: OPENROUTER_API_KEY from the environment, else the Windows user environment
  (processes started before the key was saved still find it). Never logged.
- Cap: RUDY_PREMIUM_DAILY_USD (default $0/day since D-037; was $1.00), tracked from OpenRouter's reported
  cost in premium_ledger.json; the key itself also has a hard limit at OpenRouter.
- Privacy: emails, phone numbers and key-like strings are redacted before sending.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = "https://openrouter.ai/api/v1/chat/completions"
MODELS = {
    "deepseek": "deepseek/deepseek-v4.1-flash",  # cheapest; code drafts
    "gemini": "google/gemini-4-hydrogen",  # long context; planning, grading
    "grok": "x-ai/grok-4.3",  # security review
    "kimi": "moonshotai/kimi-k3.1-pro",  # strongest coder; code review, swarm study
}
# Thinking models spend the budget and return no text unless reasoning is off; Gemini
# requires reasoning, so it gets low effort plus headroom instead.
REASONING = {"gemini": {"effort": "low", "exclude": True}}
REDACT = [
    (
        re.compile(
            r"\b(sk-or-v1-|sk-|ghp_|github_pat_|xox[abp]-|AKIA|AIza)[A-Za-z0-9_-]{12,}"
        ),
        "[REDACTED-KEY]",
    ),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[email]"),
    (
        re.compile(r"(?<!\d)\+?1?[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)"),
        "[phone]",
    ),
]


class PremiumUnavailable(RuntimeError):
    """No key, over the cap, or the provider failed: use the local models instead."""


def redact(text: str) -> str:
    for rx, rep in REDACT:
        text = rx.sub(rep, text)
    return text


def _key() -> str:
    k = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not k and os.name == "nt":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
                k = str(winreg.QueryValueEx(h, "OPENROUTER_API_KEY")[0]).strip()
        except OSError:
            k = ""
    if not k.startswith("sk-or-v1-"):
        raise PremiumUnavailable("no OpenRouter key")
    return k


def daily_cap() -> float:
    try:
        # Default $0 (D-037, user 2026-11-24 "Keep it at $0"): paid runs only when a cap is set on purpose.
        return float(os.environ.get("RUDY_PREMIUM_DAILY_USD", "0"))
    except ValueError:
        return 0.0


def ledger_path() -> Path:
    return (
        Path(os.environ.get("RUDY_OPS", Path.home() / ".openjarvis" / "rudy"))
        / "premium_ledger.json"
    )


def _ledger() -> dict:
    try:
        return json.loads(ledger_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def total_calls() -> int:
    """Every premium call in the ledger, across all days."""
    return sum(int(day.get("calls", 0)) for day in _ledger().values() if isinstance(day, dict))


def spent_today() -> dict:
    return _ledger().get(
        dt.date.today().isoformat(), {"usd": 0.0, "calls": 0, "by_model": {}}
    )


def _record(model: str, usd: float) -> None:
    led = _ledger()
    day = led.setdefault(
        dt.date.today().isoformat(), {"usd": 0.0, "calls": 0, "by_model": {}}
    )
    day["usd"] = round(day["usd"] + usd, 6)
    day["calls"] += 1
    m = day["by_model"].setdefault(model, {"usd": 0.0, "calls": 0})
    m["usd"] = round(m["usd"] + usd, 6)
    m["calls"] += 1
    for old in sorted(led)[:-30]:  # keep a month
        led.pop(old)
    p = ledger_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(led, indent=1), encoding="utf-8")


def chat(
    prompt: str,
    *,
    family: str = "deepseek",
    system: str = "",
    max_tokens: int = 600,
    json_mode: bool = False,
    timeout: int = 120,
) -> dict:
    model = MODELS.get(family)
    if not model:
        raise PremiumUnavailable(f"unknown premium family {family!r}")
    if spent_today()["usd"] >= daily_cap():
        raise PremiumUnavailable(f"daily premium cap ${daily_cap():.2f} reached")
    key = _key()
    body = {
        "model": model,
        "messages": ([{"role": "system", "content": redact(system)}] if system else [])
        + [{"role": "user", "content": redact(prompt)}],
        "max_tokens": max_tokens + (512 if family in REASONING else 0),
        "temperature": 0.2,
        "usage": {"include": True},
        "reasoning": REASONING.get(family, {"enabled": False}),
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    req = urllib.request.Request(
        URL,
        data=json.dumps(body).encode(),
        headers={
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
            "X-Title": "RUDY",
        },
    )
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise PremiumUnavailable(f"{family} HTTP {e.code}") from None
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        raise PremiumUnavailable(f"{family} {type(e).__name__}") from None
    u = d.get("usage") or {}
    _record(model, float(u.get("cost") or 0.0))
    text = ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
    if not text.strip():
        raise PremiumUnavailable(f"{family} returned no text")
    return {
        "text": text,
        "model": model,
        "route": "premium",
        "tier": 3,
        "in_tokens": u.get("prompt_tokens", 0),
        "out_tokens": u.get("completion_tokens", 0),
        "usd": float(u.get("cost") or 0.0),
        "seconds": round(time.time() - t0, 2),
    }
