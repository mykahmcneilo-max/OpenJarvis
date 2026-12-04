"""Chain of command for the 200 RUDY seats.

Two ladders:

- Army:    Private < Corporal < Sergeant < Lieutenant < Captain < Major < Colonel < General
- Company: Associate < Senior < Manager < Director < VP < CEO

Every seat gets a ``rank``, a ``reports_to`` seat id and a ``user_facing`` flag. The rule:
only Colonel, General, VP and CEO seats may take a request straight from the user (or from
RUDY, the user's assistant). A request sent to any other seat is escalated up the chain to
the nearest user-facing superior, and the escalation is recorded.

Ranks are assigned by role through ``ROLE_RANK`` (rank, parent role). Every seat of a role
reports to the first seat of the parent role, so squads hang off their lead.
``org.seats()`` itself is unchanged; ``ranked_seats()`` returns enriched copies.
"""

from __future__ import annotations

from . import org

ARMY_LADDER = (
    "Private",
    "Corporal",
    "Sergeant",
    "Lieutenant",
    "Captain",
    "Major",
    "Colonel",
    "General",
)
COMPANY_LADDER = ("Associate", "Senior", "Manager", "Director", "VP", "CEO")
LADDERS = {"Army": ARMY_LADDER, "Company": COMPANY_LADDER}
USER_FACING_RANKS = frozenset({"Colonel", "General", "VP", "CEO"})

# role -> (rank, parent role or None). The top seat of each branch reports to the user.
ROLE_RANK: dict[str, tuple[str, str | None]] = {
    # Army
    "General": ("General", None),
    "CW5": ("Colonel", "General"),
    "Chief of Staff": ("Colonel", "General"),
    "Mission Commander": ("Colonel", "General"),
    "Watch Officer": ("Major", "Chief of Staff"),
    "Adjutant": ("Captain", "Chief of Staff"),
    "Intel Lead": ("Major", "Chief of Staff"),
    "Scout Lead": ("Major", "Chief of Staff"),
    "Quartermaster": ("Major", "Mission Commander"),
    "Mission Planner": ("Captain", "Mission Commander"),
    "Grader": ("Lieutenant", "Mission Commander"),
    "Re-planner": ("Lieutenant", "Mission Commander"),
    "Clip Analyst": ("Sergeant", "Intel Lead"),
    "Cartographer": ("Corporal", "Intel Lead"),
    "Swarm Researcher": ("Sergeant", "Intel Lead"),
    "Tool Evaluator": ("Sergeant", "Quartermaster"),
    "Model Recruiter": ("Sergeant", "Quartermaster"),
    "Catalog Clerk": ("Private", "Quartermaster"),
    "Link Researcher": ("Corporal", "Quartermaster"),
    "Trial Curator": ("Corporal", "Quartermaster"),
    "Reuse Scout": ("Corporal", "Quartermaster"),
    "Reddit Scout": ("Private", "Scout Lead"),
    "Pinterest Scout": ("Private", "Scout Lead"),
    "Pathfinder": ("Corporal", "Scout Lead"),
    "Red Teamer": ("Corporal", "Watch Officer"),
    "Blue Teamer": ("Corporal", "Watch Officer"),
    "Ops Runner": ("Private", "Watch Officer"),
    "Agent Medic": ("Corporal", "Watch Officer"),
    "Reliability Engineer": ("Corporal", "Watch Officer"),
    "Study Aide": ("Private", "Adjutant"),
    "Studio Artist": ("Sergeant", "CW5"),
    "Archivist": ("Sergeant", "Chief of Staff"),
    "Librarian": ("Sergeant", "Chief of Staff"),
    # Company
    "CEO": ("CEO", None),
    "CTO": ("VP", "CEO"),
    "CPO": ("VP", "CEO"),
    "COO": ("VP", "CEO"),
    "CISO": ("VP", "CEO"),
    "VP Engineering": ("VP", "CEO"),
    "Product Manager": ("Manager", "CPO"),
    "UX Researcher": ("Senior", "Product Manager"),
    "Product Analyst": ("Associate", "Product Manager"),
    "Design Lead": ("Director", "CPO"),
    "UI Designer": ("Senior", "Design Lead"),
    "Motion Designer": ("Senior", "Design Lead"),
    "3D Artist": ("Senior", "Design Lead"),
    "Design Critic": ("Senior", "Design Lead"),
    "UX Critic": ("Senior", "Design Lead"),
    "Screenshot Clerk": ("Associate", "Design Lead"),
    "Frontend Lead": ("Director", "VP Engineering"),
    "Desktop Lead": ("Director", "VP Engineering"),
    "Platform Lead": ("Director", "VP Engineering"),
    "Widget Lead": ("Director", "VP Engineering"),
    "Mobile Lead": ("Director", "VP Engineering"),
    "Agents Lead": ("Director", "VP Engineering"),
    "Release Lead": ("Director", "VP Engineering"),
    "QA Lead": ("Director", "VP Engineering"),
    "Frontend Engineer": ("Senior", "Frontend Lead"),
    "Desktop Engineer": ("Senior", "Desktop Lead"),
    "Platform Engineer": ("Senior", "Platform Lead"),
    "Widget Engineer": ("Senior", "Widget Lead"),
    "Mobile Engineer": ("Senior", "Mobile Lead"),
    "Agents Engineer": ("Senior", "Agents Lead"),
    "Test Engineer": ("Senior", "QA Lead"),
    "Accessibility Tester": ("Senior", "QA Lead"),
    "Code Reviewer": ("Senior", "QA Lead"),
    "Test Runner": ("Associate", "QA Lead"),
    "Smoke Tester": ("Associate", "QA Lead"),
    "App Attacker": ("Senior", "CISO"),
    "Security Engineer": ("Senior", "CISO"),
    "Privacy Officer": ("Manager", "CISO"),
    "Release Manager": ("Manager", "Release Lead"),
    "Build Engineer": ("Senior", "Release Lead"),
    "CI Engineer": ("Senior", "Release Lead"),
    "Technical Writer": ("Associate", "Product Manager"),
    "Home Editor": ("Associate", "Product Manager"),
    "Link Keeper": ("Associate", "Product Manager"),
    "Digest Writer": ("Associate", "Product Manager"),
    "Customer Success": ("Associate", "COO"),
    "People Ops Partner": ("Associate", "COO"),
    "Budget Officer": ("Manager", "COO"),
    "Trend Scout": ("Associate", "CPO"),
    "Tool Scout": ("Associate", "CPO"),
    "Feature Scout": ("Associate", "CPO"),
}


def rank_level(branch: str, rank: str) -> int:
    """Position on the branch ladder (0 = lowest)."""
    return LADDERS[branch].index(rank)


def is_user_facing_rank(rank: str) -> bool:
    return rank in USER_FACING_RANKS


def ranked_seats(extra: list[dict] | None = None) -> list[dict]:
    """The 200 seats plus ``rank``, ``rank_level``, ``reports_to`` and ``user_facing``.

    ``extra`` are approved worker seats (see ``spawn``); they already carry their own
    rank and reports_to, and are never user-facing.
    """
    raw = org.seats()
    first: dict[str, str] = {}
    for s in raw:
        first.setdefault(s["role"], s["id"])
    out = []
    for s in raw:
        if s["role"] not in ROLE_RANK:
            raise KeyError(f"seat role {s['role']!r} has no rank; add it to ROLE_RANK")
        rk, parent = ROLE_RANK[s["role"]]
        reports = first[parent] if parent else None
        out.append(
            dict(
                s,
                rank=rk,
                rank_level=rank_level(s["branch"], rk),
                reports_to=reports,
                user_facing=is_user_facing_rank(rk),
            )
        )
    for e in extra or []:
        out.append(dict(e, user_facing=False))
    return out


def by_id(seats: list[dict] | None = None) -> dict[str, dict]:
    return {s["id"]: s for s in (seats or ranked_seats())}


def chain_of_command(seat_id: str, seats: list[dict] | None = None) -> list[str]:
    """Seat ids from ``seat_id`` up to the top of its branch (inclusive)."""
    idx = by_id(seats)
    if seat_id not in idx:
        raise KeyError(f"unknown seat {seat_id!r}")
    chain: list[str] = []
    cur: str | None = seat_id
    while cur and cur not in chain:
        chain.append(cur)
        cur = idx[cur]["reports_to"]
    return chain


def can_take_user_request(seat_id: str, seats: list[dict] | None = None) -> bool:
    return bool(by_id(seats)[seat_id]["user_facing"])


def route_request(seat_id: str, seats: list[dict] | None = None) -> dict:
    """Where a user request addressed to ``seat_id`` really lands.

    A user-facing seat takes it directly; anyone else escalates to the nearest
    user-facing superior. The path is returned so the escalation is on the record.
    """
    idx = by_id(seats)
    path = chain_of_command(seat_id, list(idx.values()))
    for i, sid in enumerate(path):
        if idx[sid]["user_facing"]:
            return {
                "addressed_to": seat_id,
                "handled_by": sid,
                "escalated": sid != seat_id,
                "path": path[: i + 1],
            }
    raise LookupError(f"no user-facing seat above {seat_id!r}")


def validate(seats: list[dict] | None = None) -> list[str]:
    """Problems with the chain of command (empty list = sound)."""
    seats = seats or ranked_seats()
    idx = by_id(seats)
    problems = []
    for s in seats:
        if s["reports_to"] is None:
            continue
        p = idx.get(s["reports_to"])
        if p is None:
            problems.append(f"{s['id']} reports to unknown {s['reports_to']}")
        elif p["branch"] != s["branch"]:
            problems.append(f"{s['id']} reports across branches")
        elif p["rank_level"] < s["rank_level"]:
            problems.append(f"{s['id']} outranks its boss {p['id']}")
    tops = sorted(s["id"] for s in seats if s["reports_to"] is None)
    if tops != ["ceo", "general"]:
        problems.append(f"expected exactly general and ceo at the top, got {tops}")
    return problems


def render_ladder_md(seats: list[dict] | None = None) -> str:
    """Seat counts by rank, top rank first, for notes and the app."""
    seats = seats or ranked_seats()
    lines = []
    for branch, ladder in LADDERS.items():
        lines.append(f"## {branch}")
        for rk in reversed(ladder):
            n = sum(1 for s in seats if s["branch"] == branch and s["rank"] == rk)
            tag = " (user-facing)" if rk in USER_FACING_RANKS else ""
            lines.append(f"- {rk}{tag}: {n} seats")
    return "\n".join(lines)
