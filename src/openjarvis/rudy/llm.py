"""Local-first model ladder. Tier 0 = scripts (no model), tier 1-2 = Ollama on the GPU.

Hosted and premium tiers plug in here later; each call returns token counts and
latency so missions can show what ran where and why.
"""

from __future__ import annotations

import base64
import http.client
import json
import os
import time
import urllib.request
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path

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
    loopback_only: bool = False,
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
    if local_only or loopback_only:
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


def vision_chat(prompt: str, image_path: Path | str, max_tokens: int) -> dict:
    """Send one screenshot directly to the installed loopback Ollama model."""
    model = "qwen2.5vl:7b"
    body = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": prompt,
                "images": [base64.b64encode(Path(image_path).read_bytes()).decode("ascii")],
            }
        ],
        "stream": False,
        "options": {"num_predict": max_tokens, "temperature": 0.2},
    }
    t0 = time.time()
    # Use a direct connection with no configured proxies or redirects for screenshots.
    with closing(http.client.HTTPConnection("127.0.0.1", 11434, timeout=300)) as conn:
        conn.request(
            "POST", "/api/chat", json.dumps(body), {"Content-Type": "application/json"}
        )
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Local Ollama vision returned HTTP {response.status}")
        data = json.loads(response.read())
    return {
        "text": data.get("message", {}).get("content", ""),
        "model": model,
        "route": "local",
        "in_tokens": data.get("prompt_eval_count", 0),
        "out_tokens": data.get("eval_count", 0),
        "seconds": round(time.time() - t0, 2),
    }
