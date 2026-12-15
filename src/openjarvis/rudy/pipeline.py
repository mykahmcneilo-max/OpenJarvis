"""Request pipeline: a user request becomes a staged, reviewable mission.

Stages, each recorded as a step with an owner seat, evidence and a time/token budget:

1. ``decompose``    split the request into aspects, each owned by a team seat
2. ``research``     per aspect, in this order: the user's TikTok favourites, then social
                    media and the web (``WEB``, mocked in tests), then the shared tool catalog
3. ``leads``        pick integrable parts out of the evidence
4. ``peer_review``  other bots (different departments) check the leads
5. ``refine``       fold the objections back in
6. ``integrate``    ordered task plan, one task per aspect with an owner and acceptance
7. ``review_gate``  the mission waits here for the user (or a user-facing seat); nothing
                    is sent or built until the gate is approved

Chain of command: a request lands on a user-facing seat (``rank.route_request``). RUDY, the
assistant, is the hub: ``rudy_task`` sends a request to any seat and it escalates to the
nearest Colonel/VP/CEO/General, who leads the mission.

Model routing saves credits: scripts first (decompose, research, scoring), then
``qwen2.5:7b`` (tier 1: leads, peer review), then ``qwen3.5:9b`` (tier 2: refine,
integrate). A premium model is used only when ``hard=True``, only for non-private kinds,
only under the existing daily cap (``premium``), and it falls back to tier 2 on any
failure. With ``use_models=False`` everything runs as scripts. ``CHAT``, ``PREMIUM`` and
``WEB`` are module-level so tests swap them out; nothing here touches the network itself.

All reads are read-only. Missions are saved under ``<ops>/pipeline/``.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from . import freecloud, llm, mission, org, premium, rank

CHAT: Callable[..., dict] = llm.chat
PREMIUM: Callable[..., dict] = premium.chat
FREE: Callable[..., dict] = freecloud.chat


def _no_web(query: str) -> list[dict]:
    """Default web/social search: not wired. Returns nothing, so the step records that."""
    return []


def _ddg_web(query: str, max_results: int = 5) -> list[dict]:
    """Free, keyless web search (DuckDuckGo via ``ddgs``): url, title and snippet per hit.

    User 2026-12-15: research must actually search the web. Returns [] when offline or rate-limited, and
    the step records that. Tests swap ``WEB`` back to ``_no_web`` (tests/rudy/conftest.py).
    """
    rows: list = []
    for _ in range(3):  # ddgs picks a random engine per call and some come back empty: retry up to twice
        try:
            from ddgs import DDGS

            rows = DDGS(timeout=10).text(query, max_results=max_results) or []
        except ImportError:
            return []
        except Exception:  # offline, rate-limited or "no results": try another engine
            rows = []
        if rows:
            break
    # Some engines behind ddgs return relative "/go/..." redirect paths; keep only real links.
    return [{"url": r.get("href", ""), "title": r.get("title", ""), "snippet": r.get("body", "")}
            for r in rows if str(r.get("href", "")).startswith(("https://", "http://"))]


WEB: Callable[[str], list[dict]] = _ddg_web
_WEB_CACHE: dict[str, list[dict]] = {}

HOME = Path.home()
TIKTOK_PATHS = (
    HOME / "Documents" / "Jarvis Notes" / "Research" / "TikTok Intel",
    HOME / "Documents" / "Jarvis Notes" / "Research" / "TikTok AI Saves 2026-11-18.md",
    HOME / ".openjarvis" / "tiktok-ai" / "favorites-ai-2026-11-18.txt",
)
CATALOG_PATH = HOME / ".openjarvis" / "shared-tools" / "catalog.json"

# stage -> (seconds, tokens) budget per step
BUDGETS = {
    "decompose": (5, 0),
    "research": (30, 0),
    "leads": (60, 2500),
    "peer_review": (60, 2500),
    "refine": (120, 4000),
    "integrate": (120, 4000),
    "review_gate": (0, 0),
}
# stage -> model level: 0 script, 1 qwen2.5:7b, 2 qwen3.5:9b, 3 premium (hard calls only)
STAGE_LEVEL = {"decompose": 0, "research": 0, "leads": 1, "peer_review": 1, "refine": 2, "integrate": 2}
HARD_LEVEL = {"refine": 3, "integrate": 3}
SOURCES = ("tiktok", "web", "catalog")
STOPWORDS = set("the a an of to for and or in on my me our from with into this that these those it is are be".split())


@dataclass
class Aspect:
    title: str
    owner: str  # seat id
    query: str  # keywords for research
    deliverable: str


@dataclass
class Kind:
    name: str
    keywords: frozenset
    lead: str  # user-facing seat id
    aspects: list[Aspect]
    reviewers: list[str]  # seat ids from other departments than the aspect owners
    private: bool = False  # private data: never premium, web skipped
    outbound: bool = False  # ends with something the user will want delivered: draft only, user-only gate
    skip_sources: tuple = ()


KINDS: dict[str, Kind] = {
    k.name: k
    for k in (
        Kind(  # first, so "research ... models" beats asset_review on a tie (user 2026-12-15)
            "research",
            frozenset("research compare comparison versus vs best recommend recommendation alternatives options which top cheapest cheap".split()),
            "chief-of-staff",  # leads must be user-facing; the scouts and analysts do the digging
            [
                Aspect("Find the options", "trend-scout-01", "", "Shortlist of real options, each with a source"),
                Aspect("Compare them", "product-analyst", "comparison benchmarks specs", "Side-by-side comparison"),
                Aspect("Check the downsides", "red-teamer-01", "problems complaints reddit", "Known problems per option"),
                Aspect("Recommend one", "tool-evaluator-01", "recommendation review", "One pick with reasons and sources"),
            ],
            ["qa-lead", "scout-lead"],
        ),
        Kind(
            "world3d",
            frozenset("3d world map scene globe terrain war zone".split()),
            "vp-engineering",
            [
                Aspect("Scope and spec", "design-lead", "3d world map feature scope", "One-page spec with acceptance criteria"),
                Aspect("3D assets and look", "3d-artist", "3d assets models blender glb", "Asset list and style notes"),
                Aspect("Frontend rendering", "frontend-lead", "three.js react render scene camera", "Render plan against the existing app"),
                Aspect("Performance and QA", "qa-lead", "performance fps test smoke", "Frame-rate and smoke-test gate"),
            ],
            ["design-critic-01", "code-reviewer"],
        ),
        Kind(
            "tiktok_tools",
            frozenset("tiktok saves saved favorites favourites tools tool".split()),
            "chief-of-staff",
            [
                Aspect("Harvest the saves", "intel-lead", "tiktok saves favorites ai tool", "Deduplicated list of saved tools"),
                Aspect("Evaluate the tools", "tool-evaluator-01", "tool open source github install license", "Keep or skip verdict per tool"),
                Aspect("Reuse fit", "reuse-scout-01", "reuse catalog integrate skill mcp", "Which tools we already have or can adopt"),
                Aspect("Integration path", "quartermaster", "integrate install config api", "Ordered adoption plan"),
            ],
            ["red-teamer-01", "tool-scout"],
        ),
        Kind(
            "asset_review",
            frozenset("asset assets review list models textures icons".split()),
            "cpo",
            [
                Aspect("Inventory", "screenshot-clerk", "asset list inventory files", "Complete list with sizes and formats"),
                Aspect("Visual quality", "design-critic-01", "style quality consistency visual", "Pass/fix verdict per asset"),
                Aspect("3D and performance fit", "3d-artist", "polycount texture glb performance", "Budget check per asset"),
                Aspect("Licence and privacy", "privacy-officer", "license privacy attribution", "Cleared or blocked per asset"),
            ],
            ["ux-critic", "qa-lead"],
        ),
        Kind(
            "bugfix",
            frozenset("bug fix broken crash error fails failing regression".split()),
            "cto",
            [
                Aspect("Reproduce", "test-engineer-01", "reproduce steps failing test", "Failing test or exact repro steps"),
                Aspect("Find and fix", "platform-lead", "root cause fix patch code", "Minimal patch with the cause named"),
                Aspect("Regression guard", "test-runner", "regression test suite", "Test that fails before and passes after"),
            ],
            ["code-reviewer", "app-attacker-01"],
        ),
        Kind(
            "school",
            frozenset("school deadline deadlines assignment assignments homework due class ksu".split()),
            "chief-of-staff",
            [
                Aspect("Assignments due", "study-aide-01", "assignments due deadline course", "Dated list of what is due"),
                Aspect("Report freshness", "study-aide-02", "report freshness ksu update", "Age of the latest school report"),
                Aspect("Risk and next actions", "adjutant", "risk late next action plan", "Top three next actions"),
            ],
            ["watch-officer", "archivist"],
            private=True,
            skip_sources=("tiktok", "web"),
        ),
        Kind(
            "phone_review",
            frozenset("phone mobile send notify text review things".split()),
            "coo",
            [
                Aspect("Collect review items", "adjutant", "review items pending approval", "List of items waiting on the user"),
                Aspect("Mobile packaging", "mobile-lead", "mobile phone layout summary", "Short phone-sized review pack"),
                Aspect("Delivery gate", "customer-success-01", "delivery notify approval draft", "Draft message held for the user"),
            ],
            ["privacy-officer", "mobile-engineer-01"],
            private=True,
            outbound=True,
            skip_sources=("tiktok", "web"),
        ),
        Kind(
            "general",
            frozenset(),
            "general",
            [
                Aspect("Clarify the ask", "chief-of-staff", "", "Restated goal and success test"),
                Aspect("Find ready-made parts", "quartermaster", "reuse catalog tool", "Existing tools to reuse"),
                Aspect("Plan and check", "mission-planner-01", "plan steps risks", "Ordered plan with risks"),
            ],
            ["watch-officer", "qa-lead"],
        ),
    )
}
KIND_ORDER = [k for k in KINDS if k != "general"]


@dataclass
class Config:
    """Where evidence comes from and how models are used. Tests point these at tmp dirs."""

    tiktok_paths: tuple = TIKTOK_PATHS
    catalog_path: Path = CATALOG_PATH
    use_models: bool = True
    max_hits: int = 4
    extra: dict = field(default_factory=dict)


# ── helpers ──────────────────────────────────────────────────────────────────
def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9][a-z0-9+#.-]*", text.lower()) if w not in STOPWORDS]


def classify(request: str) -> str:
    """Script-tier intake: the kind whose keywords the request hits most (ties: listed order)."""
    words = set(_words(request))
    best, score = "general", 0
    for name in KIND_ORDER:
        s = len(words & KINDS[name].keywords)
        if s > score:
            best, score = name, s
    return best


def pipeline_dir() -> Path:
    return org.ops_dir() / "pipeline"


def _save(m: dict) -> None:
    d = pipeline_dir()
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{m['id']}.json").write_text(json.dumps(m, indent=1), encoding="utf-8")


def load(mission_id: str) -> dict:
    return json.loads((pipeline_dir() / f"{mission_id}.json").read_text(encoding="utf-8"))


def _mission_id() -> str:
    d = pipeline_dir()
    n = len(list(d.glob("RM-*.json"))) + 1 if d.exists() else 1
    return f"RM-{time.strftime('%Y%m%d')}-{n:03d}"


class Run:
    """One mission in progress: collects steps, usage and the seat directory."""

    def __init__(self, request: str, kind: Kind, lead: str, cfg: Config, hard: bool, seats: list[dict]):
        self.cfg, self.kind, self.hard = cfg, kind, hard
        self.seats = rank.by_id(seats)
        self.m = {
            "id": _mission_id(),
            "request": request,
            "kind": kind.name,
            "lead": lead,
            "status": "running",
            "aspects": [],
            "steps": [],
            "usage": {"in_tokens": 0, "out_tokens": 0, "premium_usd": 0.0, "by_level": {}},
        }

    def owner_info(self, sid: str) -> dict:
        s = self.seats[sid]
        return {"owner": sid, "owner_rank": s["rank"], "owner_department": s["department"]}

    def step(self, stage: str, owner: str, fn: Callable[[dict], str], *, aspect: str | None = None, source: str | None = None, level: int = 0) -> dict:
        """Run ``fn(step)`` (which fills ``evidence``) and record it with its budget."""
        secs, toks = BUDGETS[stage]
        st = {
            "n": len(self.m["steps"]) + 1,
            "stage": stage,
            "aspect": aspect,
            "source": source,
            **self.owner_info(owner),
            "budget": {"seconds": secs, "tokens": toks},
            "route": "script",
            "model": None,
            "evidence": [],
            "status": "done",
            "used": {"seconds": 0.0, "tokens": 0},
        }
        t0 = time.monotonic()
        st["output"] = fn(st)
        st["used"]["seconds"] = round(time.monotonic() - t0, 3)
        st["within_budget"] = st["used"]["seconds"] <= secs and st["used"]["tokens"] <= toks if toks else st["used"]["seconds"] <= secs
        self.m["steps"].append(st)
        return st

    # model routing -----------------------------------------------------
    def level_for(self, stage: str) -> int:
        if not self.cfg.use_models:
            return 0
        if self.hard and stage in HARD_LEVEL and not self.kind.private:
            return HARD_LEVEL[stage]
        return STAGE_LEVEL[stage]

    def model(self, st: dict, system: str, prompt: str) -> str | None:
        """Call the model level for this step; None means "stay with the script result"."""
        level = self.level_for(st["stage"])
        if level == 0:
            return None
        max_tokens = max(200, st["budget"]["tokens"] // 2)
        r = None
        if level == 3:
            family = "kimi" if self.kind.name == "bugfix" else "gemini"
            try:
                if premium.spent_today()["usd"] >= premium.daily_cap():
                    raise premium.PremiumUnavailable("daily premium cap reached")
                r = PREMIUM(prompt, family=family, system=system, max_tokens=max_tokens)
                self.m["usage"]["premium_usd"] = round(self.m["usage"]["premium_usd"] + float(r.get("usd") or 0), 6)
            except premium.PremiumUnavailable as e:
                st["premium_fallback"] = str(e)[:120]
                try:  # free cloud before dropping to local (D-037 keeps paid at $0)
                    r = FREE(prompt, family=family, system=system, max_tokens=max_tokens)
                except freecloud.FreeCloudUnavailable as fe:
                    st["free_cloud_fallback"] = str(fe)[:120]
                    level = 2
        if r is None:
            try:
                r = CHAT(prompt, tier=min(level, 2), system=system, max_tokens=max_tokens)
            except (OSError, ConnectionError, TimeoutError, ValueError) as e:
                st["model_error"] = type(e).__name__
                return None
        used_level = 3 if r.get("route") in ("premium", "free-cloud") else min(level, 2)
        tin, tout = int(r.get("in_tokens", 0) or 0), int(r.get("out_tokens", 0) or 0)
        st["route"] = r.get("route") if used_level == 3 else f"local{used_level}"
        st["model"] = r.get("model")
        st["level"] = used_level
        st["used"]["tokens"] = tin + tout
        u = self.m["usage"]
        u["in_tokens"] += tin
        u["out_tokens"] += tout
        u["by_level"][str(used_level)] = u["by_level"].get(str(used_level), 0) + 1
        return premium.redact((r.get("text") or "").strip()) or None


SYSTEM = "You are a RUDY seat. Be concrete and brief. Use only the facts given; say 'unknown' instead of guessing. No secrets, phone numbers or email addresses."


# ── research sources (read-only) ─────────────────────────────────────────────
def _tiktok_files(paths) -> list[Path]:
    out: list[Path] = []
    for p in map(Path, paths):
        if p.is_dir():
            out += sorted(p.glob("*.md"))[:300]
        elif p.is_file():
            out.append(p)
    return out


def research_tiktok(query: str, cfg: Config) -> tuple[list[dict], str]:
    q = set(_words(query))
    hits = []
    files = _tiktok_files(cfg.tiktok_paths)
    for f in files:
        try:
            text = f.read_text(encoding="utf-8", errors="replace")[:20000]
        except OSError:
            continue
        for line in text.splitlines():
            line = line.strip()
            if len(line) < 12 or line.startswith("#"):
                continue
            score = len(q & set(_words(line)))
            if score:
                hits.append((score, f.name, line))
    hits.sort(key=lambda h: -h[0])
    seen, ev = set(), []
    for score, name, line in hits:
        key = line[:80]
        if key in seen:
            continue
        seen.add(key)
        ev.append({"source": "tiktok", "ref": name, "text": premium.redact(line[:200]), "score": score})
        if len(ev) >= cfg.max_hits:
            break
    return ev, f"{len(files)} TikTok files read, {len(ev)} matches"


_LEAD_IN = re.compile(r"^(please\s+|can you\s+|could you\s+|rudy[,:]?\s+)*(research|look into|find out|find|compare|tell me)\s+(about\s+)?", re.I)


_ASK_TAIL = re.compile(r"[,;]?\s*(and\s+)?(then\s+)?(compare (them|these|the options)|recommend (one|the best)|pick one|give me .*)(\s+and\s+.*)?$", re.I)


def web_query(request: str, extra: str = "") -> str:
    """What to type into a search engine: the user's question without the "research ..." lead-in."""
    core = _LEAD_IN.sub("", request.strip()).rstrip("?.! ")
    core = _ASK_TAIL.sub("", core).rstrip(",;?.! ")  # "..., compare them and recommend one" only adds noise
    return f"{core[:200]} {extra}".strip()


def research_web(query: str, cfg: Config) -> tuple[list[dict], str]:
    queries = [query]  # one search per aspect; _research runs them in parallel so planning stays fast
    ev = []
    for q in queries:
        if q not in _WEB_CACHE:
            _WEB_CACHE[q] = WEB(q)
        for r in _WEB_CACHE[q][: cfg.max_hits]:
            text = " — ".join(x for x in (str(r.get("title") or ""), str(r.get("snippet") or "")[:300]) if x)
            ev.append({"source": "web", "ref": r.get("url", ""), "text": premium.redact(text[:400]), "query": q})
    note = f"{len(queries)} web searches, {len(ev)} results" if ev else f"{len(queries)} web searches, no results (offline or rate-limited)"
    return ev, note


def research_catalog(query: str, cfg: Config) -> tuple[list[dict], str]:
    try:
        tools = json.loads(Path(cfg.catalog_path).read_text(encoding="utf-8")).get("tools", [])
    except (OSError, ValueError):
        return [], "shared tool catalog not readable"
    items = [{"name": t.get("name", ""), "text": " ".join(str(t.get(k, "")) for k in ("name", "category", "note", "status")), "tool": t} for t in tools]
    found = mission.search(query, k=cfg.max_hits, items=items)
    ev = [
        {"source": "catalog", "ref": f["name"], "text": premium.redact(str(f["tool"].get("note", ""))[:200]), "status": f["tool"].get("status"), "score": f["score"]}
        for f in found
    ]
    return ev, f"{len(tools)} catalog tools searched, {len(ev)} matches"


RESEARCH = {"tiktok": research_tiktok, "web": research_web, "catalog": research_catalog}


# ── stages ───────────────────────────────────────────────────────────────────
def _decompose(run: Run) -> None:
    k = run.kind

    def fn(st: dict) -> str:
        for i, a in enumerate(k.aspects, 1):
            run.m["aspects"].append(
                {"id": f"A{i}", "title": a.title, "owner": a.owner, "query": a.query, "deliverable": a.deliverable, **run.owner_info(a.owner)}
            )
        st["evidence"] = [{"source": "intake", "ref": k.name, "text": f"classified as {k.name}"}]
        return "; ".join(f"{a['id']} {a['title']} -> {a['owner']}" for a in run.m["aspects"])

    run.step("decompose", run.m["lead"], fn)


def _prefetch_web(queries: list[str]) -> None:
    """Run the plan's web searches at once: planning answers the chat, which gives up after 15 s."""
    from concurrent.futures import ThreadPoolExecutor

    if len(_WEB_CACHE) > 200:  # the server runs for days; keep the cache small
        _WEB_CACHE.clear()
    todo = [q for q in dict.fromkeys(queries) if q not in _WEB_CACHE]
    if todo:
        with ThreadPoolExecutor(max_workers=min(4, len(todo))) as pool:
            for q, rows in zip(todo, pool.map(WEB, todo)):
                _WEB_CACHE[q] = rows


def _research(run: Run) -> None:
    if "web" in SOURCES and "web" not in run.kind.skip_sources:
        _prefetch_web([web_query(run.m["request"], a["query"] if run.kind.name == "research" else "") for a in run.m["aspects"]])
    for a in run.m["aspects"]:
        query = f"{a['query']} {run.m['request']}".strip()
        for src in SOURCES:
            if src in run.kind.skip_sources:
                run.step(
                    "research",
                    a["owner"],
                    lambda st, src=src: (st.update(status="skipped"), f"{src} skipped: private request, data stays local")[1],
                    aspect=a["id"],
                    source=src,
                )
                continue

            def fn(st: dict, src=src, query=query, aspect=a) -> str:
                # The web gets the user's actual question (plus a research aspect's angle), not the aspect's stock keywords.
                q = web_query(run.m["request"], aspect["query"] if run.kind.name == "research" else "") if src == "web" else query
                st["evidence"], note = RESEARCH[src](q, run.cfg)
                return note

            run.step("research", a["owner"], fn, aspect=a["id"], source=src)


def _evidence_for(run: Run, aspect_id: str) -> list[dict]:
    return [e for s in run.m["steps"] if s["stage"] == "research" and s["aspect"] == aspect_id for e in s["evidence"]]


def _leads(run: Run) -> None:
    def fn(st: dict) -> str:
        leads = []
        for a in run.m["aspects"]:
            seen = set()
            for e in sorted(_evidence_for(run, a["id"]), key=lambda e: -float(e.get("score", 0))):
                if e["ref"] in seen:
                    continue
                seen.add(e["ref"])
                leads.append({"aspect": a["id"], "name": e["ref"], "source": e["source"], "why": e["text"][:120]})
                if len(seen) >= 3:
                    break
        run.m["leads"] = leads
        st["evidence"] = leads
        summary = f"{len(leads)} integrable leads across {len(run.m['aspects'])} aspects"
        text = run.model(st, SYSTEM, "Rank these leads by fit for the request. One line each.\nREQUEST: " + run.m["request"] + "\n" + "\n".join(f"- {lead['name']}: {lead['why']}" for lead in leads))
        return text or summary

    run.step("leads", "reuse-scout-01", fn)


def _peer_review(run: Run) -> None:
    owners = {a["owner"] for a in run.m["aspects"]}
    verdicts = []
    for rid in run.kind.reviewers:
        if rid in owners:
            raise ValueError(f"reviewer {rid} also owns an aspect; peer review needs outside seats")

        def fn(st: dict, rid=rid) -> str:
            checks = []
            for a in run.m["aspects"]:
                n = len([lead for lead in run.m.get("leads", []) if lead["aspect"] == a["id"]])
                checks.append({"aspect": a["id"], "reviewer": rid, "verdict": "supported" if n else "needs-evidence", "leads": n})
            verdicts.extend(checks)
            st["evidence"] = checks
            base = "; ".join(f"{c['aspect']} {c['verdict']}" for c in checks)
            text = run.model(st, SYSTEM, f"As {run.seats[rid]['role']}, give one objection or approval per aspect.\nREQUEST: {run.m['request']}\nCHECKS: {base}")
            if text:
                st["comment"] = text
            return base

        run.step("peer_review", rid, fn)
    run.m["peer_review"] = verdicts


def _refine(run: Run) -> None:
    def fn(st: dict) -> str:
        open_q = sorted({v["aspect"] for v in run.m["peer_review"] if v["verdict"] == "needs-evidence"})
        keep = [lead for lead in run.m["leads"] if lead["aspect"] not in open_q]
        run.m["refined"] = {"open_questions": open_q, "leads": keep}
        st["evidence"] = [{"source": "peer_review", "ref": a, "text": "needs more evidence before work starts"} for a in open_q]
        base = f"{len(keep)} leads kept; open questions on {', '.join(open_q) or 'none'}"
        text = run.model(st, SYSTEM, f"Tighten this plan. Keep it to five lines.\nREQUEST: {run.m['request']}\n{base}")
        return text or base

    run.step("refine", "mission-planner-01", fn)


def _integrate(run: Run) -> None:
    def fn(st: dict) -> str:
        keep = {lead["aspect"]: lead for lead in run.m["refined"]["leads"]}
        tasks = []
        for a in run.m["aspects"]:
            tasks.append(
                {
                    "order": len(tasks) + 1,
                    "aspect": a["id"],
                    "owner": a["owner"],
                    "task": a["deliverable"],
                    "start_with": keep[a["id"]]["name"] if a["id"] in keep else None,
                    "blocked": a["id"] in run.m["refined"]["open_questions"],
                    "acceptance": f"{a['deliverable']}; reviewed by {', '.join(run.kind.reviewers)}",
                }
            )
        run.m["plan"] = tasks
        st["evidence"] = [{"source": "plan", "ref": t["aspect"], "text": t["task"]} for t in tasks]
        base = "; ".join(f"{t['order']}. {t['owner']}: {t['task']}" for t in tasks)
        text = run.model(st, SYSTEM, f"Write the final ordered integration plan, one line per task.\nREQUEST: {run.m['request']}\n{base}")
        return text or base

    run.step("integrate", run.m["lead"], fn)


def _gate(run: Run) -> None:
    k = run.kind
    run.m["review_gate"] = {
        "status": "pending",
        "approver": "user" if k.outbound else "user or another user-facing seat",
        "decided_by": None,
        "outbound": {"allowed": False, "reason": "drafts only; sending is a separate action the user takes"} if k.outbound else None,
    }

    def fn(st: dict) -> str:
        st["status"] = "pending"
        return "awaiting review: no work starts and nothing is sent until the gate is approved"

    run.step("review_gate", run.m["lead"], fn)
    run.m["status"] = "awaiting_review"


# ── public API ───────────────────────────────────────────────────────────────
def run_request(
    request: str,
    *,
    addressed_to: str | None = None,
    via: str = "user",
    hard: bool = False,
    cfg: Config | None = None,
    seats: list[dict] | None = None,
    save: bool = True,
) -> dict:
    """Turn a request into a staged mission waiting at the review gate."""
    if not request.strip():
        raise ValueError("empty request")
    cfg = cfg or Config()
    seats = seats or rank.ranked_seats()
    kind = KINDS[classify(request)]
    routing = rank.route_request(addressed_to, seats) if addressed_to else None
    lead = routing["handled_by"] if routing else kind.lead
    if not rank.by_id(seats)[lead]["user_facing"]:
        raise PermissionError(f"{lead} is not user-facing")
    run = Run(request.strip(), kind, lead, cfg, hard, seats)
    run.m.update(via=via, routing=routing, hard=hard, outbound=kind.outbound)
    _decompose(run)
    if addressed_to and addressed_to != lead and addressed_to not in {a["owner"] for a in run.m["aspects"]}:
        a = {"id": f"A{len(run.m['aspects']) + 1}", "title": "Direct assignment", "owner": addressed_to, "query": "", "deliverable": "Report back to the lead", **run.owner_info(addressed_to)}
        run.m["aspects"].append(a)
    _research(run)
    _leads(run)
    _peer_review(run)
    _refine(run)
    _integrate(run)
    _gate(run)
    run.m["teams"] = sorted({a["owner"] for a in run.m["aspects"]})
    if save:
        _save(run.m)
    return run.m


def rudy_task(request: str, team: str | None = None, **kw) -> dict:
    """RUDY, the hub: task any team (seat id) with a request. It escalates to a user-facing lead."""
    return run_request(request, addressed_to=team, via="rudy", **kw)


def approve_gate(m: dict, by: str, approve: bool = True, note: str = "", seats: list[dict] | None = None) -> dict:
    """Decide the review gate. The user may always; a user-facing seat may unless the mission is outbound."""
    gate = m["review_gate"]
    if gate["status"] != "pending":
        raise ValueError(f"gate already {gate['status']}")
    if by != "user":
        who = rank.by_id(seats).get(by)
        if who is None or not who["user_facing"] or m["outbound"] or by == m["lead"]:
            raise PermissionError(f"{by} may not approve this gate")
    gate.update(status="approved" if approve else "rejected", decided_by=by, note=note)
    m["status"] = "approved" if approve else "rejected"
    m["steps"][-1]["status"] = gate["status"]
    if m["id"] and (pipeline_dir() / f"{m['id']}.json").exists():
        _save(m)
    return m


EXEC_PLAYBOOK = "local.task"


def execution_specs(m: dict, seats: list[dict] | None = None) -> list[dict]:
    """After the gate is approved, each aspect becomes a real `local.task` mission.

    The local model drafts the aspect's result note into the vault (Agents/Pipeline/<RM id>/), reading
    the saved plan (research evidence, leads, peer review) as its source. Outbound plans never execute.
    """
    if m["review_gate"]["status"] != "approved":
        raise PermissionError("plan is not approved")
    if m.get("outbound"):
        raise PermissionError("outbound plans stay drafts; the user sends them")
    plan_file = pipeline_dir() / f"{m['id']}.json"
    who = rank.by_id(seats)
    specs = []
    for a in m["aspects"]:
        seat = who.get(a["owner"], {})
        title = re.sub(r"[^A-Za-z0-9 -]+", "", a["title"]).strip()[:60] or a["id"]
        specs.append({
            "playbook": EXEC_PLAYBOOK,
            "idem": f"{m['id']}:{a['id']}",
            "department": seat.get("department", ""),
            "worker": a["owner"],
            "input": {
                "title": f"{m['id']} {a['id']}: {a['title']}",
                "instructions": (
                    f"Request: {m['request']}" + chr(10) + f"Your part ({a['owner']}): {a['title']}. {a.get('deliverable', '')}" + chr(10) +
                    "Use the research evidence and leads in the source (TikTok saves first, then web and the tool catalog). "
                    "Write a short, concrete result note: findings, what to integrate and how, open risks, next action. "
                    "End with a Sources list of the web links (the evidence 'ref' URLs) your findings came from; never invent a link."
                ),
                "read_paths": [str(plan_file)],
                "out_path": f"Agents/Pipeline/{m['id']}/{a['id']} {title}.md",
            },
        })
    return specs
