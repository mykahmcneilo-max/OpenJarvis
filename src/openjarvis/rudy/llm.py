"""Local-first model ladder. Tier 0 = scripts (no model), tier 1-2 = Ollama on the GPU.

Hosted and premium tiers plug in here later; each call returns token counts and
latency so missions can show what ran where and why.
"""

from __future__ import annotations

import json
import os
import time
import urllib.request
from contextlib import closing
from http.client import HTTPConnection

LOCAL_HOST = "127.0.0.1"
LOCAL_PORT = 11434
OLLAMA = os.environ.get("RUDY_OLLAMA", f"http://{LOCAL_HOST}:{LOCAL_PORT}")

# Measured 2026-11-18 on RTX 5070 Ti 16 GB: qwen2.5:7b ~148 tok/s, qwen3.5:9b ~113 tok/s.
LADDER = {
    1: "qwen2.5:7b",  # small/fast: classify, extract, summarize short text
    2: "qwen3.5:9b",  # stronger local: synthesis, longer summaries, code reading
}


def chat(
    prompt: str,
    *,
    tier: int = 1,
    system: str = "",
    max_tokens: int = 600,
    json_mode: bool = False,
    timeout: int = 300,
    local_only: bool = False,
) -> dict:
    model = LADDER[tier]
    body = {
        "model": model,
        "messages": ([{"role": "system", "content": system}] if system else [])
        + [{"role": "user", "content": prompt}],
        "stream": False,
        "think": False,
        "options": {"num_predict": max_tokens, "temperature": 0.2, "num_ctx": 16384},
    }
    if json_mode:
        body["format"] = "json"
    t0 = time.time()
    data = json.dumps(body).encode()
    headers = {"Content-Type": "application/json"}
    if local_only:
        # A direct loopback connection cannot follow redirects or use a proxy.
        with closing(HTTPConnection(LOCAL_HOST, LOCAL_PORT, timeout=timeout)) as conn:
            conn.request("POST", "/api/chat", body=data, headers=headers)
            with conn.getresponse() as response:
                if response.status != 200:
                    raise ConnectionError(
                        f"Local Ollama returned HTTP {response.status}"
                    )
                d = json.loads(response.read())
    else:
        req = urllib.request.Request(f"{OLLAMA}/api/chat", data=data, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as r:
            d = json.loads(r.read())
    return {
        "text": d.get("message", {}).get("content", ""),
        "model": model,
        "route": "local",
        "tier": tier,
        "in_tokens": d.get("prompt_eval_count", 0),
        "out_tokens": d.get("eval_count", 0),
        "seconds": round(time.time() - t0, 2),
    }
