"""RUDY mission runner: plan -> act -> verify -> retry/escalate/block, resumable.

Step kinds:
  tool    deterministic script. ``idempotent: True`` = safe to repeat (read-only).
          Non-idempotent tools write an *intent* before dispatch; if a run dies or the
          tool raises, the mission blocks for reconciliation instead of repeating it.
  llm     local model call (tier 1-2), regenerated on a failed verify. The last
          failure's evidence is appended to the next prompt.
  verify  gate (ok, reason).

Guarantees (see tests/rudy): one runner per mission (claim + lease), checkpoints only
while holding the claim and never over a cancellation, budget checked before every
model call, retry state (step, tier, evidence) persisted before backoff.
"""

from __future__ import annotations

import os
import time
import traceback
import uuid
from typing import Any

from . import llm
from .store import Store, home

MAX_ATTEMPTS = 3
MODEL_PROVIDER = "ollama"


class Blocker(Exception):
    """Non-retryable: block the mission with this reason."""


def stop_requested() -> bool:
    return (home() / "STOP").exists()


def mission_steps(playbook: dict, mission: dict, ctx: dict) -> list[dict]:
    if "select_steps" in playbook:
        status = mission["status"]
        if status == "queued" and "ctx" in (mission["result"] or {}):
            status = "waiting"
        return playbook["select_steps"](ctx, status)
    return playbook["steps"]


def approved_fallbacks(step: dict) -> dict:
    """Return executable overrides declared by the playbook for this step."""
    approved = {}
    for key, choice in step.get("fallbacks", {}).items():
        if step["kind"] == "llm" and choice.get("tier") in llm.LADDER:
            approved[key] = {"tier": choice["tier"], "fixed_tier": True}
        elif callable(choice.get("fn")):
            override = {"fn": choice["fn"]}
            if step["kind"] != "verify":
                override |= {
                    "kind": "tool",
                    "idempotent": bool(choice.get("idempotent", False)),
                }
            approved[key] = override
    return approved


def _effective_step(step: dict, choice: str | None) -> dict:
    if choice is None:
        return step
    override = approved_fallbacks(step).get(choice)
    if override is None:
        raise Blocker("selected fallback is no longer approved")
    return step | override


def run(
    store: Store, mid: str, playbooks: dict[str, dict], *,
    resolve: str | None = None, queued_only: bool = False,
) -> dict:
    m = store.get(mid)
    if m["status"] in ("done", "cancelled") or m["paused"]:
        return m
    if queued_only and m["status"] != "queued":
        return m
    owner = f"{os.getpid()}-{uuid.uuid4().hex[:6]}"
    if not store.claim(mid, owner, queued_only=queued_only):
        store.event(
            mid, "claim_refused", "", {"reason": "another runner holds this mission"}
        )
        return store.get(mid)
    try:
        return _run_claimed(store, mid, playbooks, owner, resolve)
    finally:
        store.release(mid, owner)


def _run_claimed(
    store: Store, mid: str, playbooks: dict, owner: str, resolve: str | None
) -> dict:
    m = store.get(mid)
    pb = playbooks[m["playbook"]]
    worker = m["worker"] or pb.get("worker", "worker")
    ctx: dict[str, Any] = (m["result"] or {}).get("ctx", {}) | {"input": m["input"]}
    steps = mission_steps(pb, m, ctx)
    i = m["step"]
    tier_boost = m["tier_boost"]
    resolve = resolve or m["retry_resolution"]

    def save(**f: Any) -> bool:
        ok = store.update_owned(mid, owner, **f)
        if not ok:
            store.event(
                mid,
                "halted",
                worker,
                {"reason": "cancelled or claim lost; not overwriting"},
            )
        return ok

    # An intent left by a previous run means a side effect may or may not have happened.
    intent = ctx.get("_intent")
    if intent is not None and intent.get("step") == i:
        if resolve == "done":
            ctx.pop("_intent")
            i += 1
            store.event(
                mid,
                "reconciled",
                "operator",
                {"step": intent.get("name"), "as": "already ran"},
            )
        elif resolve == "rerun":
            ctx.pop("_intent")
            store.event(
                mid,
                "reconciled",
                "operator",
                {"step": intent.get("name"), "as": "run again"},
            )
        else:
            save(
                status="blocked",
                result={
                    "ctx": ctx,
                    "blocker": f"ambiguous outcome: '{intent.get('name')}' may already have run. Check it, then retry with resolve=done (it ran) or resolve=rerun (run it again).",
                },
            )
            store.event(
                mid,
                "blocked",
                worker,
                {
                    "step": intent.get("name"),
                    "evidence": "intent recorded without completion",
                },
            )
            return store.get(mid)
    if not save(
        status="working", worker=worker, step=i, result={"ctx": ctx},
        retry_resolution=None,
    ):
        return store.get(mid)
    store.event(mid, "working", worker, {"step": i})

    while i < len(steps):
        current = store.get(mid)
        if current["status"] == "cancelled":
            return current
        if current["paused"] or stop_requested():
            save(status="waiting", result={"ctx": ctx})
            if not current["paused"]:
                store.event(
                    mid, "paused", worker, {"reason": "emergency stop file present"}
                )
            return store.get(mid)

        s = steps[i]
        try:
            if store.route_disabled("playbook", m["playbook"]):
                raise Blocker("playbook route disabled by operator")
            s = _effective_step(s, m["fallback_choices"].get(str(i)))
            if s["kind"] == "llm" and store.route_disabled("provider", MODEL_PROVIDER):
                raise Blocker("provider route disabled by operator")
            if s["kind"] == "tool":
                if not s.get("idempotent"):
                    ctx["_intent"] = {"step": i, "name": s["name"], "ts": time.time()}
                    if not save(step=i, result={"ctx": ctx}):
                        return store.get(mid)
                try:
                    ctx.update(s["fn"](ctx) or {})
                except Exception as e:
                    if not s.get("idempotent"):
                        raise Blocker(
                            f"side-effect step '{s['name']}' failed after dispatch ({type(e).__name__}: {e}); outcome unknown, reconcile before retry"
                        ) from e
                    raise
                ctx.pop("_intent", None)
                store.event(
                    mid, "step_ok", worker, {"step": s["name"], "route": "script"}
                )
            elif s["kind"] == "llm":
                cur = store.get(mid)
                if cur["used_tokens"] >= cur["budget_tokens"]:
                    raise Blocker(
                        f"token budget exhausted ({cur['used_tokens']}/{cur['budget_tokens']}); raise the budget or simplify the mission"
                    )
                tier = s.get("tier", 1)
                if not s.get("fixed_tier"):
                    tier = min(tier + tier_boost, s.get("max_tier", max(llm.LADDER)))
                prompt = s["prompt"](ctx)
                if ctx.get("_last_evidence"):
                    prompt += f"\n\nYour previous attempt failed this check: {ctx['_last_evidence']}. Fix that."
                out = llm.chat(
                    prompt,
                    tier=tier,
                    max_tokens=s.get("max_tokens", 600),
                    json_mode=s.get("json", False),
                    system=s.get("system", pb.get("system", "")),
                    **({"local_only": True} if s.get("local_only") else {}),
                )
                ctx[s.get("key", s["name"])] = out["text"]
                if not save(
                    used_tokens=cur["used_tokens"]
                    + out["in_tokens"]
                    + out["out_tokens"]
                ):
                    return store.get(mid)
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
            elif s["kind"] == "verify":
                if not save(status="reviewing"):
                    return store.get(mid)
                ok, reason = s["fn"](ctx)
                store.event(
                    mid,
                    "verify",
                    worker,
                    {"step": s["name"], "ok": ok, "reason": reason},
                )
                if not ok:
                    raise AssertionError(reason)
                ctx.pop("_last_evidence", None)
                if not save(status="working"):
                    return store.get(mid)
        except Exception as e:  # retry with evidence, escalate a tier, or block
            attempts = store.get(mid)["attempts"] + 1
            evidence = f"{type(e).__name__}: {e}"
            if isinstance(e, (Blocker, KeyError)) or attempts >= MAX_ATTEMPTS:
                save(
                    status="blocked",
                    step=i,
                    attempts=attempts,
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
            ctx["_last_evidence"] = evidence[:300]
            # Redo the producing step only if it is a model call (safe to regenerate).
            nxt = i
            if s["kind"] == "verify" and i > 0:
                previous = steps[i - 1]
                choice = m["fallback_choices"].get(str(i - 1))
                override = approved_fallbacks(previous).get(choice) if choice else {}
                if override is not None and override.get("kind", previous["kind"]) == "llm":
                    nxt = i - 1
            back = 2**attempts
            # Persist the retry plan BEFORE backoff so a crash resumes correctly.
            if not save(
                status="working",
                step=nxt,
                attempts=attempts,
                tier_boost=tier_boost,
                result={"ctx": ctx},
            ):
                return store.get(mid)
            store.event(
                mid,
                "retry",
                worker,
                {
                    "step": s["name"],
                    "attempt": attempts,
                    "evidence": evidence,
                    "next": f"step {nxt}, tier+{tier_boost}, backoff {back}s",
                },
            )
            time.sleep(back)
            i = nxt
            continue
        if s["kind"] == "llm" and s.get("checkpoint_after_verify"):
            # The previous checkpoint can replay this draft if verification is interrupted.
            i += 1
            continue
        i += 1
        if not save(step=i, result={"ctx": ctx}):
            return store.get(mid)

    final = {k: v for k, v in ctx.items() if k != "input" and not k.startswith("_")}
    if save(
        status="done",
        step=i,
        result={"ctx": ctx, "output": final.get(pb.get("output", ""), final)},
    ):
        store.event(mid, "done", worker, {"steps": len(steps)})
    return store.get(mid)
