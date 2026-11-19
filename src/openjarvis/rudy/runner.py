"""RUDY mission runner: plan -> act -> verify -> retry/escalate/block, resumable.

A playbook is a list of steps. Each step is one of:
  {"name", "kind": "tool",   "fn": callable(ctx) -> dict}          deterministic (tier 0)
  {"name", "kind": "llm",    "prompt": callable(ctx) -> str, "tier": 1, "key": "summary"}
  {"name", "kind": "verify", "fn": callable(ctx) -> (ok, reason)}  gate; failure retries the
                                                                    previous llm step one tier up
Context (``ctx``) is persisted after every step, so a crash resumes at the next step.
"""

from __future__ import annotations

import time
import traceback
from typing import Any

from . import llm
from .store import Store, home

MAX_ATTEMPTS = 3


def stop_requested() -> bool:
    return (home() / "STOP").exists()


def run(store: Store, mid: str, playbooks: dict[str, dict]) -> dict:
    m = store.get(mid)
    if m["status"] in ("done", "cancelled"):
        return m
    pb = playbooks[m["playbook"]]
    worker = m["worker"] or pb.get("worker", "worker")
    ctx: dict[str, Any] = (m["result"] or {}).get("ctx", {}) | {"input": m["input"]}
    steps = pb["steps"]
    i = m["step"]
    tier_boost = 0
    store.update(mid, status="working", worker=worker)
    store.event(mid, "working", worker, {"step": i})

    while i < len(steps):
        if stop_requested():
            store.update(mid, status="waiting", result={"ctx": ctx})
            store.event(
                mid, "paused", worker, {"reason": "emergency stop file present"}
            )
            return store.get(mid)
        if store.get(mid)["status"] == "cancelled":
            store.event(mid, "cancelled", worker, {"step": i})
            return store.get(mid)

        s = steps[i]
        try:
            if s["kind"] == "tool":
                ctx.update(s["fn"](ctx) or {})
                store.event(
                    mid, "step_ok", worker, {"step": s["name"], "route": "script"}
                )
            elif s["kind"] == "llm":
                tier = min(s.get("tier", 1) + tier_boost, max(llm.LADDER))
                out = llm.chat(
                    s["prompt"](ctx),
                    tier=tier,
                    max_tokens=s.get("max_tokens", 600),
                    json_mode=s.get("json", False),
                    system=pb.get("system", ""),
                )
                ctx[s.get("key", s["name"])] = out["text"]
                used = (
                    store.get(mid)["used_tokens"] + out["in_tokens"] + out["out_tokens"]
                )
                store.update(mid, used_tokens=used)
                store.event(
                    mid,
                    "step_ok",
                    worker,
                    {
                        k: out[k]
                        for k in (
                            "model",
                            "route",
                            "tier",
                            "in_tokens",
                            "out_tokens",
                            "seconds",
                        )
                    }
                    | {"step": s["name"]},
                )
                if used > m["budget_tokens"]:
                    raise RuntimeError(
                        f"token budget exceeded ({used}/{m['budget_tokens']})"
                    )
            elif s["kind"] == "verify":
                store.update(mid, status="reviewing")
                ok, reason = s["fn"](ctx)
                store.event(
                    mid,
                    "verify",
                    worker,
                    {"step": s["name"], "ok": ok, "reason": reason},
                )
                if not ok:
                    raise AssertionError(reason)
                store.update(mid, status="working")
        except Exception as e:  # retry with evidence, escalate a tier, or block
            attempts = store.get(mid)["attempts"] + 1
            evidence = f"{type(e).__name__}: {e}"
            store.update(mid, attempts=attempts, result={"ctx": ctx})
            if attempts >= MAX_ATTEMPTS or isinstance(e, KeyError):
                store.update(
                    mid,
                    status="blocked",
                    step=i,
                    result={"ctx": ctx, "blocker": evidence},
                )
                store.event(
                    mid,
                    "blocked",
                    worker,
                    {
                        "step": s["name"],
                        "evidence": evidence,
                        "trace": traceback.format_exc()[-800:],
                    },
                )
                return store.get(mid)
            tier_boost += 1
            back = 2**attempts
            store.event(
                mid,
                "retry",
                worker,
                {
                    "step": s["name"],
                    "attempt": attempts,
                    "evidence": evidence,
                    "next": f"tier+{tier_boost}, backoff {back}s",
                },
            )
            time.sleep(back)
            # Redo the producing step only if it is a model call (safe to regenerate).
            # Script/tool steps may have side effects and are never re-run automatically.
            if s["kind"] == "verify" and i > 0 and steps[i - 1]["kind"] == "llm":
                i -= 1
            continue
        i += 1
        store.update(mid, step=i, result={"ctx": ctx})

    final = {k: v for k, v in ctx.items() if k != "input"}
    store.update(
        mid,
        status="done",
        step=i,
        result={"ctx": ctx, "output": final.get(pb.get("output", ""), final)},
    )
    store.event(mid, "done", worker, {"steps": len(steps)})
    return store.get(mid)
