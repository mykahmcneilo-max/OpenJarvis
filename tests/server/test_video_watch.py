"""Texted videos: frames spread across the clip + local transcript, handed to the vision model."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest

from openjarvis.server import video_watch as vw

av = pytest.importorskip("av")
np = pytest.importorskip("numpy")


def _clip(path: Path, seconds: int = 4, fps: int = 10) -> Path:
    """Red for the first half, blue for the second, no audio."""
    with av.open(str(path), "w") as box:
        st = box.add_stream("mpeg4", rate=fps)
        st.width, st.height, st.pix_fmt = 64, 48, "yuv420p"
        for i in range(seconds * fps):
            img = np.zeros((48, 64, 3), dtype=np.uint8)
            img[:, :, 0 if i < seconds * fps // 2 else 2] = 255
            for pkt in st.encode(av.VideoFrame.from_ndarray(img, format="rgb24")):
                box.mux(pkt)
        for pkt in st.encode():
            box.mux(pkt)
    return path


def test_sample_times_spread_and_capped():
    t = vw.sample_times(100, 12)
    assert len(t) == 12 and t[0] == 0.5 and t[-1] == 99.5 and t == sorted(t)
    assert len(vw.sample_times(3, 12)) == 4  # about one frame a second for short clips
    assert vw.sample_times(0) == [0.0]


def test_extract_frames_follow_the_video(tmp_path):
    import base64
    import io

    from PIL import Image

    seconds, times, frames = vw.extract_frames(_clip(tmp_path / "c.mp4"), n=4)
    assert 3.5 < seconds < 4.5 and len(frames) == 4 and times == sorted(times)
    first = Image.open(io.BytesIO(base64.b64decode(frames[0]))).convert("RGB").getpixel((5, 5))
    last = Image.open(io.BytesIO(base64.b64decode(frames[-1]))).convert("RGB").getpixel((5, 5))
    assert first[0] > 200 and first[2] < 60  # red at the start
    assert last[2] > 200 and last[0] < 60  # blue at the end


def test_watch_without_audio_skips_transcription(tmp_path):
    called = []
    d = vw.watch(_clip(tmp_path / "c.mp4"), lambda p: called.append(p) or "x", n=3)
    assert called == [] and d.transcript == "" and "No speech" in d.note()
    assert "0:00" in d.note() or "0:01" in d.note()


def test_note_carries_transcript_and_timestamps():
    d = vw.VideoDigest(seconds=75, times=[1, 40, 74], frames=["a", "b", "c"], transcript="hello there")
    n = d.note()
    assert "1:15 long" in n and "0:01, 0:40, 1:14" in n and "Audio transcript: hello there" in n


def test_texted_video_becomes_frames_and_note(monkeypatch, tmp_path):
    from openjarvis.server import webhook_routes as wr

    monkeypatch.setattr(wr, "_media_dir", lambda: tmp_path)
    monkeypatch.setattr(wr, "_transcribe", lambda path: "")
    data = _clip(tmp_path / "src.mp4").read_bytes()
    chan = SimpleNamespace(fetch_media=lambda url: (data, "video/mp4"))
    images, att = wr._save_inbound_media(chan, "https://x/clip.mp4")
    assert len(images) >= 3 and att[0]["kind"] == "video" and "[The user texted a video" in att[0]["note"]
    assert wr._looks_like_video("https://cdn/x/IMG_2.MOV?sig=1")
