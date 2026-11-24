"""Watch a texted video locally (user, 2026-11-24: "Build it").

No model watches video natively through Ollama today, so this does what the research found works:
pull up to MAX_FRAMES still frames spread across the clip with PyAV, transcribe the audio with the
local faster-whisper, and hand both to the vision model (qwen3.5:9b) as photos plus a text note
with each frame's timestamp. Nothing leaves the PC. Config: JARVIS_VIDEO_FRAMES (default 12).
"""

from __future__ import annotations

import base64
import io
import logging
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, List, Optional

logger = logging.getLogger(__name__)

MAX_FRAMES = int(os.environ.get("JARVIS_VIDEO_FRAMES", "12"))
MAX_SIDE = 768  # px; keeps 12 frames inside a 9B model's context
MAX_SECONDS = 20 * 60  # longer clips are sampled the same way, but say so


@dataclass
class VideoDigest:
    seconds: float
    times: List[float] = field(default_factory=list)
    frames: List[str] = field(default_factory=list)  # base64 JPEGs, time order
    transcript: str = ""
    title: str = ""
    uploader: str = ""
    site: str = ""
    captions: bool = False

    def note(self) -> str:
        """The text the model gets next to the frames."""
        stamps = ", ".join(_clock(t) for t in self.times)
        source = "texted a video"
        if self.title or self.site:
            source = (f"sent a {self.site or 'video'} link: “{self.title or 'untitled'}”"
                      + (f" by {self.uploader}" if self.uploader else ""))
        lines = [f"[The user {source} ({_clock(self.seconds)} long). You're seeing "
                 f"{len(self.frames)} still frames from it in time order, taken at {stamps}. "
                 "Treat them as the video: describe what happens over time, and say when, "
                 "using those timestamps."]
        if self.transcript:
            label = "Captions" if self.captions else "Audio transcript"
            lines.append(f"{label}: {self.transcript[:6000]}")
        elif self.seconds > WHISPER_MAX_MINUTES * 60:
            lines.append("No captions, and it's too long to transcribe quickly, so go by the frames and title.")
        else:
            lines.append("No speech in the audio.")
        if self.seconds > MAX_SECONDS:
            lines.append("(It's a long clip, so frames are far apart; say if detail may be missed.)")
        return " ".join(lines) + "]"


def _clock(t: float) -> str:
    t = int(round(t))
    return f"{t // 60}:{t % 60:02d}"


def sample_times(seconds: float, n: int = MAX_FRAMES) -> List[float]:
    """n moments spread across the clip, skipping the very first and last half second."""
    if seconds <= 0:
        return [0.0]
    n = max(1, min(n, int(seconds) + 1))  # no more than ~1 frame a second
    start, end = min(0.5, seconds / 4), max(seconds - 0.5, seconds * 3 / 4)
    if n == 1:
        return [round(seconds / 2, 2)]
    step = (end - start) / (n - 1)
    return [round(start + i * step, 2) for i in range(n)]


def _jpeg(img) -> str:
    img = img.convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def extract_frames(path: Path, n: int = MAX_FRAMES) -> tuple[float, List[float], List[str]]:
    """Return (duration seconds, frame times, base64 JPEG frames) using PyAV."""
    import av

    with av.open(str(path)) as box:
        stream = next((s for s in box.streams if s.type == "video"), None)
        if stream is None:
            raise ValueError("no video track")
        if box.duration:
            seconds = box.duration / 1_000_000
        elif stream.duration and stream.time_base:
            seconds = float(stream.duration * stream.time_base)
        else:
            seconds = 0.0
        times, frames = [], []
        for t in sample_times(seconds, n):
            try:
                box.seek(int(t / stream.time_base), stream=stream, backward=True, any_frame=False)
                for frame in box.decode(stream):
                    ft = float(frame.pts * stream.time_base) if frame.pts is not None else t
                    if ft + 0.05 >= t or seconds == 0:
                        frames.append(_jpeg(frame.to_image()))
                        times.append(round(ft, 2))
                        break
            except (av.error.FFmpegError, ValueError) as exc:
                logger.debug("frame at %.1fs skipped: %s", t, exc)
        if not frames:
            raise ValueError("couldn't read any frames")
        return seconds, times, frames


def has_audio(path: Path) -> bool:
    import av

    with av.open(str(path)) as box:
        return any(s.type == "audio" for s in box.streams)


def watch(path: Path, transcribe: Callable[[Path], str], n: int = MAX_FRAMES) -> VideoDigest:
    seconds, times, frames = extract_frames(path, n)
    text = ""
    try:
        if has_audio(path):
            text = transcribe(path)
    except Exception as exc:  # frames alone still answer most questions
        logger.warning("video transcript failed: %s", type(exc).__name__)
    return VideoDigest(seconds=seconds, times=times, frames=frames, transcript=text)


# ---------------------------------------------------------------- links (YouTube, TikTok, ...)
# User, 2026-11-24: "make it able to watch youtube and tiktok links". yt-dlp downloads a small copy
# (<=480p) to a temp folder; captions are used when the site has them, else local Whisper.
LINK = re.compile(
    r"https?://(?:www\.|m\.|vm\.|vt\.)?"
    r"(?:youtube\.com/(?:watch\?[^\s]*v=|shorts/|live/)[\w-]+[^\s]*|youtu\.be/[\w-]+[^\s]*|"
    r"tiktok\.com/[^\s]+|instagram\.com/(?:reel|reels|p)/[\w-]+[^\s]*|"
    r"(?:x|twitter)\.com/\w+/status/\d+[^\s]*)",
    re.I,
)
MAX_LINK_MINUTES = int(os.environ.get("JARVIS_LINK_MAX_MINUTES", "60"))
WHISPER_MAX_MINUTES = 12  # longer clips without captions: transcribe only what's fast on CPU


def find_link(text: str) -> Optional[str]:
    m = LINK.search(text or "")
    return m.group(0).rstrip(").,!?'\"") if m else None


def _vtt_text(raw: str) -> str:
    """Caption file -> plain text, with the rolling duplicates auto-captions repeat removed."""
    out: List[str] = []
    for line in raw.splitlines():
        line = re.sub(r"<[^>]+>", "", line).strip()
        if not line or "-->" in line or line.startswith(("WEBVTT", "Kind:", "Language:", "NOTE")) \
                or line.isdigit():
            continue
        if not out or line != out[-1]:
            out.append(line)
    return re.sub(r"\s+", " ", " ".join(out)).strip()


def _download(url: str, folder: Path, ydl_cls=None) -> tuple[dict, Path, str]:
    """Return (info, video path, caption text or '')."""
    if ydl_cls is None:
        from yt_dlp import YoutubeDL as ydl_cls

    def short_enough(info, *, incomplete=False):
        d = info.get("duration")
        if d and d > MAX_LINK_MINUTES * 60:
            return f"longer than {MAX_LINK_MINUTES} minutes"
        return None

    opts = {
        "format": "b[height<=480][ext=mp4]/bv*[height<=480]+ba/b[height<=480]/w",
        "outtmpl": str(folder / "clip.%(ext)s"),
        "merge_output_format": "mp4",
        "max_filesize": 300 * 1024 * 1024,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": ["en", "en-orig", "en-US", "en-GB"],  # not "en.*": that pulls translations
        "subtitlesformat": "vtt",
        "match_filter": short_enough,
        "socket_timeout": 30,
    }
    try:
        with ydl_cls(opts) as ydl:
            info = ydl.extract_info(url, download=True)
    except Exception as exc:  # captions are a bonus: if they fail (often a 429), get the video alone
        if "subtitle" not in str(exc).lower():
            raise
        for p in folder.iterdir():
            p.unlink(missing_ok=True)
        opts.update(writesubtitles=False, writeautomaticsub=False)
        with ydl_cls(opts) as ydl:
            info = ydl.extract_info(url, download=True)
    if info is None:
        raise ValueError("the site didn't return a video")
    if info.get("_type") == "playlist":
        raise ValueError("that's a playlist; send one video")
    videos = [p for p in folder.iterdir() if p.suffix.lower() in (".mp4", ".webm", ".mkv", ".mov")]
    if not videos:
        why = "it's longer than the limit" if (info.get("duration") or 0) > MAX_LINK_MINUTES * 60 \
            else "the download didn't produce a video file"
        raise ValueError(why)
    caps = sorted(folder.glob("*.vtt"))
    text = _vtt_text(caps[0].read_text(encoding="utf-8", errors="replace")) if caps else ""
    return info, videos[0], text


def from_link(url: str, transcribe: Callable[[Path], str], n: int = MAX_FRAMES, ydl_cls=None) -> VideoDigest:
    """Download a linked video to a temp folder, watch it, and delete the download."""
    import shutil
    import tempfile

    folder = Path(tempfile.mkdtemp(prefix="jarvis-link-"))
    try:
        info, path, captions = _download(url, folder, ydl_cls)
        seconds, times, frames = extract_frames(path, n)
        text = captions
        if not text and seconds <= WHISPER_MAX_MINUTES * 60:
            try:
                if has_audio(path):
                    text = transcribe(path)
            except Exception as exc:
                logger.warning("link transcript failed: %s", type(exc).__name__)
        return VideoDigest(seconds=seconds, times=times, frames=frames, transcript=text,
                           title=str(info.get("title") or "")[:200],
                           uploader=str(info.get("uploader") or info.get("channel") or "")[:100],
                           site=str(info.get("extractor_key") or "")[:40],
                           captions=bool(captions))
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def default_question(caption: Optional[str]) -> str:
    return (caption or "").strip() or "What's in this video? Give me the gist and anything important."
