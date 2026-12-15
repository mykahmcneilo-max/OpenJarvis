"""Send general iMessage questions up RUDY's model ladder (user, 2026-11-24: "Texts use the ladder").

RUDY lives in its own worktree, so this runs ``python -m openjarvis.rudy text-json`` there as a
subprocess: the question goes in on stdin (never on the command line) and a JSON answer comes back.
RUDY tries local qwen3.5:9b first, then free cloud models, then paid only within its daily cap
($0 by default). Personal or private texts come back ``handled: False`` and Jarvis answers them
as before with its own tools, so they never leave the PC.

Off switch: ``RUDY_TEXT_LADDER=0``. Source override: ``RUDY_SRC``. Any failure returns None and
the caller falls back to the normal Jarvis path.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

TEXT_CHANNELS = frozenset({"sendblue", "imessage"})
TIMEOUT_S = 180  # a slow free-cloud model can take ~45 s; the full ladder stays well under this
_HOME = Path.home()


def rudy_src() -> Optional[Path]:
    """The RUDY source tree: RUDY_SRC, else the main RUDY worktree."""
    override = os.environ.get("RUDY_SRC")
    candidates = [Path(override)] if override else []
    candidates.append(_HOME / "OpenJarvis-rudy" / "src")
    for c in candidates:
        if (c / "openjarvis" / "rudy" / "talk.py").exists():
            return c
    return None


def enabled(channel_type: str) -> bool:
    return channel_type in TEXT_CHANNELS and os.environ.get("RUDY_TEXT_LADDER", "1") != "0"


def ask(text: str, history: List[Dict[str, str]], *, run=subprocess.run) -> Optional[Dict[str, Any]]:
    """Return RUDY's reply dict when it handled the text, else None (caller answers as usual)."""
    src = rudy_src()
    if src is None or not text.strip():
        return None
    env = {**os.environ, "PYTHONPATH": str(src), "PYTHONIOENCODING": "utf-8"}
    payload = json.dumps({"text": text, "history": history[-6:]}).encode("utf-8")
    try:
        proc = run(
            [sys.executable, "-m", "openjarvis.rudy", "text-json"],
            input=payload,
            capture_output=True,
            timeout=TIMEOUT_S,
            env=env,
            cwd=str(src.parent),
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        logger.warning("RUDY ladder unavailable: %s", type(exc).__name__)
        return None
    if proc.returncode != 0:
        logger.warning("RUDY ladder exited %s", proc.returncode)
        return None
    try:
        out = json.loads(proc.stdout.decode("utf-8") or "{}")
    except ValueError:
        logger.warning("RUDY ladder returned non-JSON")
        return None
    if not out.get("handled") or not str(out.get("text", "")).strip():
        return None
    return out
