"""Desktop Studio seat duties, using a temporary vault and fake local models."""

from __future__ import annotations

import base64
import io
import json
import os
from collections import Counter

import pytest

from openjarvis.rudy import company, llm, mission, org, studio


@pytest.fixture
def vault(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    path = tmp_path / "vault"
    monkeypatch.setenv("RUDY_VAULT", str(path))
    return path


def seat(role):
    return next(s for s in org.seats() if s["role"] == role)


def test_studio_roster():
    seats = org.seats()
    assert len(seats) == len({s["id"] for s in seats}) == 200
    assert {s["duty"] for s in seats} <= company.duties().keys()
    studio_seats = Counter(
        (s["department"], s["role"], s["engine"], s["cadence_min"], s["duty"])
        for s in seats
        if s["branch"] == "Company" and s["department"] in ("Inspiration", "Critique")
    )
    assert studio_seats == {
        ("Inspiration", "Trend Scout", "local2", 60, "inspire"): 2,
        ("Inspiration", "Tool Scout", "local2", 60, "inspire"): 1,
        ("Inspiration", "Feature Scout", "local2", 90, "inspire"): 1,
        ("Critique", "Design Critic", "local2", 45, "critique"): 2,
        ("Critique", "UX Critic", "local2", 60, "critique"): 1,
        ("Critique", "Screenshot Clerk", "script", 30, "screenshot"): 1,
    }
    count = Counter(s["role"] for s in seats)
    roles = ("Archivist", "Librarian", "Cartographer", "Clip Analyst", "TikTok Scout")
    # 2026-12-16: one clip analyst became the TikTok scout (checks the saved collections every 2 h).
    assert [count[role] for role in roles] == [1, 1, 3, 3, 1]


def test_inspiration_rotates_sources_and_caps_open_backlog(vault, monkeypatch):
    sources = {
        "AI Inspiration": "AI board example",
        "TikTok Intel": "Clip example",
        "Scout Feed": "Scout example",
    }
    for name, content in sources.items():
        folder = vault / "Research" / name
        folder.mkdir(parents=True)
        (folder / "Example.md").write_text(content, encoding="utf-8")
    index = mission.index_path()
    index.parent.mkdir(parents=True)
    index.write_text(
        json.dumps([
            {
                "name": "Armory example",
                "kind": "tool",
                "text": "desktop UI dashboard tool",
                "where": "local catalog",
            }
        ]),
        encoding="utf-8",
    )
    calls = []

    def fake_chat(prompt, *, tier, json_mode, **_kwargs):
        assert tier == 2 and json_mode
        calls.append(prompt)
        return {
            "text": json.dumps(
                {
                    "feature": f"Add status filter {len(calls)}",
                    "why": "Find stalled work quickly",
                    "source": "Example",
                    "reuse": "Apply the existing filter",
                    "squad": "frontend",
                    "kind": "code",
                }
            )
        }

    monkeypatch.setattr(company, "CHAT", fake_chat)
    for i in range(7):
        company.new_ticket(
            f"Inspiration item {i}", "frontend", "code", source="inspiration"
        )
    done = company.new_ticket("Finished idea", "frontend", "code", source="inspiration")
    done["status"] = "done"
    company.save_ticket(done)
    company.new_ticket("Other backlog", "frontend", "code")

    state = {}
    for _ in range(4):
        assert company.run_seat(seat("Trend Scout"), state)["ok"]
    expected = (*sources.values(), "Armory example")
    assert [sum(marker in prompt for prompt in calls) for marker in expected] == [1] * 4
    tickets = [
        t
        for t in company.tickets()
        if t["source"] == "inspiration" and t["status"] in company.OPEN
    ]
    assert len(tickets) == 8
    assert tickets[-1]["title"] == "Add status filter 1"
    assert tickets[-1]["status"] == "backlog"
    feed = (vault / "Company" / "Inspiration Feed.md").read_text(encoding="utf-8")
    assert feed.count("Add status filter") == 4
    assert "Find stalled work quickly" in feed and "Apply the existing filter" in feed


def test_critique_uses_newest_unseen_png_per_seat(vault, monkeypatch):
    shots = studio.shots_dir()
    shots.mkdir(parents=True)
    for name, age in (("live-older.png", 10), ("release-newest.png", 20), ("skip.jpg", 30)):
        path = shots / name
        path.write_bytes(b"fixture")
        os.utime(path, (age, age))

    images = []

    def fake_vision(prompt, image_path, max_tokens):
        assert all(
            term in prompt
            for term in ("contrast", "layout", "empty", "offline", "clarity")
        )
        images.append(image_path.name)
        return {
            "text": "Increase the contrast of the offline banner.",
            "in_tokens": 11,
            "out_tokens": 7,
        }

    def fake_chat(prompt, *, tier, json_mode, **_kwargs):
        assert tier == 2 and json_mode
        assert "Increase the contrast" in prompt
        critique = (vault / "Company" / "Critique.md").read_text(encoding="utf-8")
        assert images[-1] in critique
        pairs = (("Fix banner", "design"), ("Align cards", "code"), ("Third", "code"))
        tickets = [
            {"title": title, "kind": kind, "acceptance": ["Visible", "Readable", "Tested"]}
            for title, kind in pairs
        ]
        return {"text": json.dumps({"tickets": tickets})}

    monkeypatch.setattr(llm, "vision_chat", fake_vision)
    monkeypatch.setattr(company, "CHAT", fake_chat)
    state = {}
    critic = seat("Design Critic")
    for current in (critic, critic, critic, seat("UX Critic")):
        assert company.run_seat(current, state)["ok"]
    assert images == ["release-newest.png", "live-older.png", "release-newest.png"]
    assert state[critic["id"]]["in_tokens"] == 22
    assert state[critic["id"]]["out_tokens"] == 14
    tickets = company.tickets()
    assert {t["title"] for t in tickets} == {"Fix banner", "Align cards"}
    assert {t["kind"] for t in tickets} == {"design", "code"}
    assert all(t["squad"] == "frontend" and len(t["acceptance"]) == 3 for t in tickets)


def test_critique_retries_ticket_draft_without_repeating_vision(vault, monkeypatch):
    shots = studio.shots_dir()
    shots.mkdir(parents=True)
    (shots / "live-example.png").write_bytes(b"fixture")
    calls = []

    def fake_vision(*args, **kwargs):
        calls.append("vision")
        return {"text": "Clarify the offline action."}

    def fake_chat(*args, **kwargs):
        calls.append("chat")
        if calls.count("chat") == 1:
            raise TimeoutError("local text model unavailable")
        return {"text": '{"tickets":[]}'}

    monkeypatch.setattr(llm, "vision_chat", fake_vision)
    monkeypatch.setattr(company, "CHAT", fake_chat)
    critic = seat("Design Critic")
    state = {}
    assert not company.run_seat(critic, state)["ok"]
    assert company.run_seat(critic, state)["ok"]
    assert company.run_seat(critic, state)["ok"]
    assert calls == ["vision", "chat", "chat"]
    critique = (vault / "Company" / "Critique.md").read_text(encoding="utf-8")
    assert critique.count("Clarify the offline action.") == 1


def test_screenshot_names_and_retains_newest_pngs(vault, monkeypatch):
    clerk = seat("Screenshot Clerk")
    shots = studio.shots_dir()
    monkeypatch.setattr(studio, "_capture_live_window", lambda: None)
    result = company.run_seat(clerk, {})
    assert result["ok"] and "no" in result["note"].lower()
    assert not shots.exists()

    shots.mkdir(parents=True)
    for i in range(31):
        path = shots / f"release-example-{i:02}.png"
        path.write_bytes(b"fixture")
        os.utime(path, (100 + i, 100 + i))
    (shots / "keep.txt").touch()
    monkeypatch.setattr(studio, "_capture_live_window", lambda: b"fake PNG")
    assert company.run_seat(clerk, {})["ok"]
    pngs = list(shots.glob("*.png"))
    assert len(pngs) == 30
    assert not (shots / "release-example-00.png").exists()
    assert (shots / "keep.txt").exists()
    (live,) = shots.glob("live-????????-????.png")
    assert live.read_bytes() == b"fake PNG"


def test_vision_chat_posts_only_to_loopback(tmp_path, monkeypatch):
    image = tmp_path / "screen.png"
    image.write_bytes(b"fixture")

    class Connection:
        def __init__(self, host, port, *, timeout):
            assert (host, port) == ("127.0.0.1", 11434)
            assert timeout > 0

        def request(self, method, path, body, headers):
            assert (method, path) == ("POST", "/api/chat")
            assert headers["Content-Type"] == "application/json"
            request = json.loads(body)
            assert request["model"] == "qwen2.5vl:7b"
            assert request["messages"] == [
                {
                    "role": "user",
                    "content": "Inspect",
                    "images": [base64.b64encode(b"fixture").decode("ascii")],
                }
            ]
            assert request["options"]["num_predict"] == 42

        def getresponse(self):
            response = io.BytesIO(
                b'{"message":{"content":"Local result"},'
                b'"prompt_eval_count":2,"eval_count":3}'
            )
            response.status = 200
            return response

        def close(self):
            pass

    monkeypatch.setattr(llm, "OLLAMA", "http://example.invalid")
    monkeypatch.setattr(llm.http.client, "HTTPConnection", Connection)
    result = llm.vision_chat("Inspect", image, 42)
    assert result["text"] == "Local result"
    assert (result["in_tokens"], result["out_tokens"]) == (2, 3)
