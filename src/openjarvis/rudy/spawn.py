"""Bots build bots: worker-seat requests with a review gate.

Only user-facing seats (Colonel, General, VP, CEO) may request a new worker seat. A
request needs a charter, least-privilege tools, a budget, a measurable output and a
review date. Existing seats are checked first: if one already fits, the request comes
back as ``reassign`` and nothing is created (pass ``force_new_reason`` to override and
the reason is recorded).

A new seat stays ``proposed`` until a review approves it. The reviewer must be a
different seat than the requester (or the user), so a bot can never approve its own
request or grant itself a permission. Tools that can spend money, send messages, touch
credentials or change the system are *privileged*: only ``"user"`` can grant those.
Every decision records who approved, when, and which tools were granted.

State: ``seat_requests.json`` under the RUDY ops dir. Approved seats join the org via
``all_seats()``; they never become user-facing and always start at the bottom rank of
the requester's branch.
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

from . import mission, org, rank

# Tools a worker may be given. Everything here is read-only or local-only.
SAFE_TOOLS = frozenset(
    {
        "read_files",
        "search_catalog",
        "read_tiktok_intel",
        "web_read",
        "local_model",
        "write_notes",
        "run_tests",
        "draft_text",
    }
)
# Needs the user's own approval to grant; no bot may grant these.
PRIVILEGED_TOOLS = frozenset(
    {
        "send_message",
        "spend_money",
        "premium_models",
        "shell_write",
        "git_push",
        "install_software",
        "credentials",
        "create_account",
        "delete_files",
    }
)
MAX_TOKENS = 200_000
MAX_USD = 0.25
MAX_REVIEW_DAYS = 90
USER = "user"
BOTTOM_RANK = {"Army": "Private", "Company": "Associate"}


class SpawnError(ValueError):
    """The request is malformed or breaks a rule."""


def store_path() -> Path:
    return org.ops_dir() / "seat_requests.json"


def _load() -> list[dict]:
    try:
        return json.loads(store_path().read_text(encoding="utf-8")).get("requests", [])
    except (OSError, ValueError):
        return []


def _save(reqs: list[dict]) -> None:
    p = store_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps({"requests": reqs}, indent=1), encoding="utf-8")
    tmp.replace(p)


def _today(today: dt.date | None) -> dt.date:
    return today or dt.date.today()


def requests(status: str | None = None) -> list[dict]:
    return [r for r in _load() if status is None or r["status"] == status]


def find_reassignable(role: str, charter: str, seats: list[dict] | None = None) -> list[dict]:
    """Existing non-leader seats whose role or charter already covers the ask."""
    seats = seats or rank.ranked_seats(extra=extra_seats())
    want_role, want_text = mission.tokens(role), mission.tokens(role + " " + charter)
    out = []
    for s in seats:
        if s["user_facing"]:
            continue
        role_t = mission.tokens(s["role"])
        jac = len(role_t & want_role) / max(1, len(role_t | want_role))
        shared = len(mission.tokens(s["charter"]) & want_text)
        if jac >= 0.5 or shared >= 5:
            out.append({"id": s["id"], "role": s["role"], "rank": s["rank"], "score": round(jac + shared / 10, 2)})
    out.sort(key=lambda c: -c["score"])
    return out[:5]


def _validate(tools, budget, output, review_date, charter, today: dt.date) -> dt.date:
    if len((charter or "").strip()) < 20:
        raise SpawnError("charter must say what the seat is for (20+ characters)")
    if not tools:
        raise SpawnError("list the tools the seat needs; none is not a plan")
    unknown = set(tools) - SAFE_TOOLS - PRIVILEGED_TOOLS
    if unknown:
        raise SpawnError(f"unknown tools: {sorted(unknown)}")
    if not (0 < int(budget.get("tokens", 0)) <= MAX_TOKENS):
        raise SpawnError(f"budget.tokens must be 1..{MAX_TOKENS}")
    if not (0 <= float(budget.get("usd", 0)) <= MAX_USD):
        raise SpawnError(f"budget.usd must be 0..{MAX_USD}")
    if not (output.get("metric") and isinstance(output.get("target"), (int, float))):
        raise SpawnError("output needs a metric and a numeric target")
    try:
        d = dt.date.fromisoformat(review_date)
    except (TypeError, ValueError):
        raise SpawnError("review_date must be an ISO date") from None
    if not today < d <= today + dt.timedelta(days=MAX_REVIEW_DAYS):
        raise SpawnError(f"review_date must be within the next {MAX_REVIEW_DAYS} days")
    return d


def request_seat(
    requester: str,
    role: str,
    charter: str,
    tools: list[str],
    budget: dict,
    output: dict,
    review_date: str,
    *,
    force_new_reason: str = "",
    today: dt.date | None = None,
) -> dict:
    """File a request. Returns the stored record, or ``{"status": "reassign", ...}``."""
    today = _today(today)
    seats = rank.ranked_seats(extra=extra_seats())
    me = rank.by_id(seats).get(requester)
    if me is None:
        raise SpawnError(f"unknown requester {requester!r}")
    if not me["user_facing"]:
        raise PermissionError(f"{requester} ({me['rank']}) may not request seats; only Colonel/VP/CEO/General")
    _validate(tools, budget, output, review_date, charter, today)
    candidates = find_reassignable(role, charter, seats)
    if candidates and not force_new_reason.strip():
        return {"status": "reassign", "candidates": candidates, "requester": requester}
    reqs = _load()
    rec = {
        "id": f"SR-{len(reqs) + 1:04d}",
        "status": "proposed",
        "requester": requester,
        "role": role,
        "branch": me["branch"],
        "department": me["department"],
        "rank": BOTTOM_RANK[me["branch"]],
        "reports_to": requester,
        "charter": charter.strip(),
        "tools_requested": sorted(set(tools)),
        "tools_granted": [],
        "budget": {"tokens": int(budget["tokens"]), "usd": float(budget["usd"]), "seconds": int(budget.get("seconds", 120))},
        "output": {"metric": output["metric"], "target": output["target"]},
        "review_date": review_date,
        "force_new_reason": force_new_reason.strip(),
        "reassign_candidates": candidates,
        "created": today.isoformat(),
        "approved_by": None,
        "decided": None,
        "note": "",
    }
    reqs.append(rec)
    _save(reqs)
    return rec


def review(
    request_id: str,
    reviewer: str,
    approve: bool,
    *,
    tools_granted: list[str] | None = None,
    note: str = "",
    today: dt.date | None = None,
) -> dict:
    """Decide a proposed request. Records the reviewer; never self-approval."""
    today = _today(today)
    reqs = _load()
    rec = next((r for r in reqs if r["id"] == request_id), None)
    if rec is None:
        raise SpawnError(f"no request {request_id}")
    if rec["status"] != "proposed":
        raise SpawnError(f"{request_id} is already {rec['status']}")
    if reviewer == rec["requester"]:
        raise PermissionError("a seat cannot review its own request")
    if reviewer != USER:
        me = rank.by_id(rank.ranked_seats(extra=extra_seats())).get(reviewer)
        if me is None or not me["user_facing"]:
            raise PermissionError(f"{reviewer} may not review seat requests")
    if approve:
        granted = sorted(set(tools_granted if tools_granted is not None else rec["tools_requested"]))
        if not set(granted) <= set(rec["tools_requested"]):
            raise PermissionError("a review cannot grant tools the request never asked for")
        if set(granted) & PRIVILEGED_TOOLS and reviewer != USER:
            raise PermissionError("privileged tools can only be granted by the user")
        rec["tools_granted"] = granted
        rec["status"] = "approved"
        rec["approved_by"] = reviewer
    else:
        rec["status"] = "rejected"
        rec["approved_by"] = None
    rec["decided"] = {"by": reviewer, "on": today.isoformat(), "approved": bool(approve)}
    rec["note"] = note
    _save(reqs)
    return rec


def extra_seats(today: dt.date | None = None) -> list[dict]:
    """Approved worker seats as org seat dicts (proposed and rejected ones are not seats)."""
    out = []
    for r in requests("approved"):
        out.append(
            {
                "id": r["id"].lower().replace("sr-", f"{rank.org._slug(r['role'])}-sr"),
                "name": r["role"],
                "branch": r["branch"],
                "department": r["department"],
                "role": r["role"],
                "engine": "script",
                "cadence_min": 0,
                "duty": "worker",
                "params": {"tools": r["tools_granted"], "budget": r["budget"], "output": r["output"]},
                "charter": r["charter"],
                "index": 1,
                "rank": r["rank"],
                "rank_level": rank.rank_level(r["branch"], r["rank"]),
                "reports_to": r["reports_to"],
                "review_date": r["review_date"],
                "approved_by": r["approved_by"],
                "status": "active",
            }
        )
    return out


def all_seats() -> list[dict]:
    """The 200 base seats plus approved worker seats."""
    return rank.ranked_seats(extra=extra_seats())


def reviews_due(today: dt.date | None = None) -> list[dict]:
    """Approved seats whose review date has arrived: keep, retune or retire them."""
    t = _today(today)
    return [r for r in requests("approved") if dt.date.fromisoformat(r["review_date"]) <= t]
