"""TikTok saves scout: look through the user's saved "AI" TikTok collections and review new videos.

User 2026-11-19: "a team pulling info from my tictok favorited item ... at least 6 times a day ... every 2 hour";
2026-12-01: "i need to see that every vido in the collection had been reviewed"; 2026-12-16: "i should be seeing
bots check my tictok saves and grabbing relevant stuff".

Read-only on TikTok: it reuses ``~/.openjarvis/rudy/tiktok_fullwatch.py`` (logged-in RUDY Chrome profile; never
posts, likes, follows, comments or unfavorites). The quick look runs inside the job; the slow full watch (download,
transcript, on-screen text, comments -> one Obsidian report per video) runs in the background so the bot roster is
never held up. Runs every 3 hours (user 2026-12-16).
"""

from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path

from . import runner

RUDY = Path.home() / ".openjarvis" / "rudy"
FULLWATCH = RUDY / "tiktok_fullwatch.py"
BROWSER_PY = Path.home() / ".local" / "share" / "rudy-browser" / "Scripts" / "python.exe"
LOCK = RUDY / "tiktok-fullwatch.running"
LOG = RUDY / "tiktok_fullwatch.log"
WATCH_PER_RUN = 30  # every new save each round (user 2026-12-16: all of them, automatically)
LIST_TIMEOUT = 300
STALE_LOCK = 3 * 3600
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
DETACHED = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)


def _watching() -> bool:
    """True while an earlier full watch is still going (lock younger than STALE_LOCK)."""
    try:
        return time.time() - LOCK.stat().st_mtime < STALE_LOCK
    except OSError:
        return False


def parse_list(out: str) -> tuple[list[str], list[tuple[str, str]]]:
    """(collection names, [(creator, collection)]) from ``tiktok_fullwatch.py list`` output."""
    cols: list[str] = []
    m = re.search(r"AI collections:\s*\[(.*?)\]", out)
    if m:
        cols = [c.strip().strip("'\"") for c in m.group(1).split(",") if c.strip()]
    vids = [(a, c.strip()) for a, c in re.findall(r"https://www\.tiktok\.com/@([^/\s]+)/video/\d+\s+(.+)", out)]
    return cols, vids


def summary(cols: list[str], vids: list[tuple[str, str]], started: bool, busy: bool) -> str:
    where = " and ".join(f'"{c}"' for c in cols) or "your saved collections"
    if not vids:
        return f"Looked through {where}. Every saved video has already been reviewed."
    who = ", ".join(f"@{a}" for a, _ in vids[:3])
    head = f"Found {len(vids)} saved video{'s' if len(vids) != 1 else ''} in {where} not reviewed yet."
    if started:
        more = f" and {len(vids) - 3} more" if len(vids) > 3 else ""
        return f"{head} Watching {'them' if len(vids) <= WATCH_PER_RUN else f'the next {WATCH_PER_RUN}'} now ({who}{more}); reports go to Obsidian."
    if busy:
        return f"{head} Still watching the last batch; the rest come next round."
    return head


def _check_saves(ctx: dict) -> dict:
    if not FULLWATCH.exists() or not BROWSER_PY.exists():
        raise runner.Blocker("The TikTok watcher is not installed on this computer.")
    try:
        out = subprocess.run([str(BROWSER_PY), str(FULLWATCH), "list"], cwd=RUDY, capture_output=True,
                             text=True, encoding="utf-8", errors="replace", timeout=LIST_TIMEOUT,
                             creationflags=NO_WINDOW).stdout
    except subprocess.TimeoutExpired as e:
        raise runner.Blocker("TikTok took too long to open the saved collections.") from e
    cols, vids = parse_list(out)
    if not cols:
        raise runner.Blocker("Could not open the saved TikTok collections (maybe signed out).")
    busy = _watching()
    started = False
    if vids and not busy:
        LOCK.write_text(str(time.time()), encoding="utf-8")
        log = open(LOG, "a", encoding="utf-8")  # noqa: SIM115 - handed to the child process
        log.write(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} (RUDY TikTok scout)\n")
        log.flush()
        # The child removes the lock when it ends (cmd /c chain), even if a video fails.
        # One string, not a list: a list makes Python escape the inner quotes as \" which cmd cannot read.
        # cmd /c strips the outer pair of quotes, leaving: "python" "fullwatch" run ... & del "lock".
        cmd = f'cmd /c ""{BROWSER_PY}" "{FULLWATCH}" run --limit {WATCH_PER_RUN} & del "{LOCK}""'
        subprocess.Popen(cmd, cwd=RUDY, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                         creationflags=NO_WINDOW | DETACHED, close_fds=True, env=os.environ.copy())
        started = True
    return {"saves": {"answer": summary(cols, vids, started, busy), "new": len(vids), "collections": cols}}


TIKTOK = {
    "tiktok.check_saves": {
        "department": "scouts",
        "output": "saves",
        "steps": [{"name": "look through saved TikTok collections", "kind": "tool", "fn": _check_saves}],
    },
}
