"""Research actually searches the web (user 2026-12-15)."""

from openjarvis.rudy import pipeline

REQ = "research the best free local AI coding models that run well on a 16GB RTX 5070 Ti in 2026, compare them and recommend one"


def test_research_requests_get_the_research_kind():
    assert pipeline.classify(REQ) == "research"
    assert pipeline.classify("compare Notion vs Obsidian for school notes") == "research"
    assert pipeline.classify("fix the crash in the map") == "bugfix"


def test_web_query_drops_the_lead_in():
    assert pipeline.web_query("Please research cheap laptops for college?") == "cheap laptops for college"
    assert pipeline.web_query("compare Notion vs Obsidian", "reddit") == "Notion vs Obsidian reddit"
    assert pipeline.web_query("compare Notion vs Obsidian for a college student and recommend one") == "Notion vs Obsidian for a college student"
    assert pipeline.web_query(REQ) == "the best free local AI coding models that run well on a 16GB RTX 5070 Ti in 2026"


def test_research_web_keeps_title_and_snippet(monkeypatch):
    monkeypatch.setattr(pipeline, "WEB", lambda q: [{"url": "https://x.test/a", "title": "Qwen coder", "snippet": "fits in 16GB"}])
    ev, note = pipeline.research_web("coding models", pipeline.Config())
    assert ev[0]["ref"] == "https://x.test/a"
    assert "Qwen coder" in ev[0]["text"] and "fits in 16GB" in ev[0]["text"]
    assert "1 results" in note


def test_plan_searches_the_question_not_stock_keywords(monkeypatch, tmp_path):
    seen = []
    monkeypatch.setattr(pipeline, "WEB", lambda q: seen.append(q) or [{"url": "https://x.test", "title": "t", "snippet": "s"}])
    cfg = pipeline.Config(tiktok_paths=(), catalog_path=tmp_path / "none.json", use_models=False)
    m = pipeline.run_request(REQ, cfg=cfg, save=False)
    assert m["kind"] == "research"
    assert seen and all(q.startswith("the best free local AI coding models") for q in seen)
    assert len(seen) == len(set(seen)) == 4  # one search per aspect, each once
    web = [s for s in m["steps"] if s["stage"] == "research" and s.get("source") == "web"]
    assert all(s["evidence"] for s in web)


def test_offline_web_is_recorded_not_fatal(monkeypatch):
    def boom(q):
        raise OSError("offline")
    monkeypatch.setattr(pipeline, "_WEB_CACHE", {})
    assert pipeline._ddg_web.__name__ == "_ddg_web"
    ev, note = pipeline.research_web("anything", pipeline.Config())  # WEB is _no_web in tests
    assert ev == [] and "no results" in note


def test_ddg_web_drops_relative_redirect_links(monkeypatch):
    import sys
    import types

    class FakeDDGS:
        def __init__(self, timeout=10):
            pass

        def text(self, query, max_results=5):
            return [{"href": "/go/v1/abc", "title": "bad", "body": "x"},
                    {"href": "https://good.test/page", "title": "good", "body": "y"}]

    monkeypatch.setitem(sys.modules, "ddgs", types.SimpleNamespace(DDGS=FakeDDGS))
    rows = pipeline._ddg_web("q")
    assert [r["url"] for r in rows] == ["https://good.test/page"]


def test_ddg_web_retries_an_empty_engine(monkeypatch):
    import sys
    import types

    calls = []

    class FlakyDDGS:
        def __init__(self, timeout=10):
            pass

        def text(self, query, max_results=5):
            calls.append(query)
            if len(calls) == 1:
                raise RuntimeError("No results found.")
            return [{"href": "https://ok.test", "title": "t", "body": "b"}]

    monkeypatch.setitem(sys.modules, "ddgs", types.SimpleNamespace(DDGS=FlakyDDGS))
    assert len(pipeline._ddg_web("q")) == 1 and len(calls) == 2
