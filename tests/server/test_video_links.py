"""YouTube/TikTok links: found in a text, downloaded with yt-dlp, watched locally; failures get a plain reply."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest

from openjarvis.server import text_assistant as ta
from openjarvis.server import video_watch as vw


@pytest.mark.parametrize("text, link", [
    ("what's this? https://www.youtube.com/watch?v=jNQXAC9IVRw", "https://www.youtube.com/watch?v=jNQXAC9IVRw"),
    ("https://youtu.be/abc123?t=5 lol", "https://youtu.be/abc123?t=5"),
    ("look https://www.youtube.com/shorts/Xy-1.", "https://www.youtube.com/shorts/Xy-1"),
    ("https://www.tiktok.com/@tiktok/video/7710348513128828191", "https://www.tiktok.com/@tiktok/video/7710348513128828191"),
    ("https://vm.tiktok.com/ZMabc/ funny", "https://vm.tiktok.com/ZMabc/"),
    ("https://www.instagram.com/reel/C1x_y/", "https://www.instagram.com/reel/C1x_y/"),
])
def test_find_link(text, link):
    assert vw.find_link(text) == link


def test_plain_links_are_not_videos():
    assert vw.find_link("see https://example.com/watch?v=1 and https://youtube.com/@channel") is None


def test_vtt_captions_become_plain_text():
    raw = ("WEBVTT\nKind: captions\nLanguage: en\n\n00:00:00.000 --> 00:00:02.000\nhello <c>there</c>\n\n"
           "00:00:02.000 --> 00:00:04.000\nhello there\n\n00:00:04.000 --> 00:00:06.000\ngeneral kenobi\n")
    assert vw._vtt_text(raw) == "hello there general kenobi"


class FakeYDL:
    """Stands in for yt_dlp.YoutubeDL: copies a clip into the download folder."""

    calls: list = []
    clip: Path
    fail_subs_once = False

    def __init__(self, opts):
        self.opts = opts

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def extract_info(self, url, download):
        FakeYDL.calls.append(dict(self.opts))
        if self.opts.get("writesubtitles") and FakeYDL.fail_subs_once:
            FakeYDL.fail_subs_once = False
            raise RuntimeError("ERROR: Unable to download video subtitles for 'en': HTTP Error 429")
        folder = Path(self.opts["outtmpl"]).parent
        (folder / "clip.mp4").write_bytes(FakeYDL.clip.read_bytes())
        if self.opts.get("writesubtitles"):
            (folder / "clip.en.vtt").write_text("WEBVTT\n\n00:00.000 --> 00:01.000\nhi from captions\n")
        return {"title": "Test clip", "uploader": "someone", "extractor_key": "TikTok", "duration": 4}


@pytest.fixture
def clip(tmp_path):
    from tests.server.test_video_watch import _clip

    FakeYDL.calls = []
    FakeYDL.clip = _clip(tmp_path / "src.mp4")
    return FakeYDL.clip


def test_from_link_uses_captions_and_cleans_up(clip):
    d = vw.from_link("https://www.tiktok.com/@a/video/1", lambda p: "whisper text", n=3, ydl_cls=FakeYDL)
    assert d.captions and d.transcript == "hi from captions" and len(d.frames) == 3
    note = d.note()
    assert "sent a TikTok link: “Test clip” by someone" in note and "Captions: hi from captions" in note
    assert "en.*" not in FakeYDL.calls[0]["subtitleslangs"]  # no machine translations


def test_caption_failure_retries_video_only(clip):
    FakeYDL.fail_subs_once = True
    d = vw.from_link("https://youtu.be/x", lambda p: "whisper text", n=2, ydl_cls=FakeYDL)
    assert len(FakeYDL.calls) == 2 and FakeYDL.calls[1]["writesubtitles"] is False
    assert not d.captions  # no audio track in the test clip, so no transcript either


def test_bridge_watches_links_and_reports_failures(tmp_path, monkeypatch, clip):
    from openjarvis.core.events import EventBus
    from openjarvis.server.channel_bridge import ChannelBridge
    from openjarvis.server.session_store import SessionStore

    seen = []
    agent = SimpleNamespace(_engine=SimpleNamespace(), _model="jarvis-auto",
                            run=lambda prompt, images=None: seen.append((prompt, images))
                            or SimpleNamespace(content="It's a cooking video."))
    b = ChannelBridge(channels={}, session_store=SessionStore(db_path=str(tmp_path / "s.db")),
                      bus=EventBus(), deep_research_agent=agent)
    real = vw.from_link
    monkeypatch.setattr(vw, "from_link", lambda url, tr, **k: real(url, tr, n=3, ydl_cls=FakeYDL))
    r = b.respond("+1", "what's this about? https://www.tiktok.com/@a/video/1", "sendblue")
    assert r["content"] == "It's a cooking video."
    prompt, images = seen[-1]
    assert len(images) == 3 and "what's this about?" in prompt and "Test clip" in prompt

    def broken(url, tr, **k):
        raise RuntimeError("ERROR: [TikTok] 1: Video is private")
    monkeypatch.setattr(vw, "from_link", broken)
    r = b.respond("+1", "https://www.tiktok.com/@a/video/2", "sendblue")
    assert r["content"].startswith("I couldn't open that video (Video is private)")


def test_summary_skips_a_bare_lead_in():
    s = ta.summarize("Here is what happens in the video:\n\nA chef cooks a $5 meal for a family of four.")
    assert "chef cooks" in s
