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

    def note(self) -> str:
        """The text the model gets next to the frames."""
        stamps = ", ".join(_clock(t) for t in self.times)
        lines = [f"[The user texted a video ({_clock(self.seconds)} long). You're seeing "
                 f"{len(self.frames)} still frames from it in time order, taken at {stamps}. "
                 "Treat them as the video: describe what happens over time, and say when, "
                 "using those timestamps."]
        if self.transcript:
            lines.append(f"Audio transcript: {self.transcript[:4000]}")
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


def default_question(caption: Optional[str]) -> str:
    return (caption or "").strip() or "What's in this video? Give me the gist and anything important."
