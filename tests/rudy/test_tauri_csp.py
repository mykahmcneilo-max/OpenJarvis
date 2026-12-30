"""TK-1113: guard which plaintext HTTP addresses the Tauri CSP allows.

The app window talks to RUDY's own server on this PC over plain HTTP, so
those exact loopback addresses must stay in ``connect-src`` or the app
cannot load its data. Every other ``http:`` source must stay out.
"""
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TAURI_CONF = REPO_ROOT / "frontend" / "src-tauri" / "tauri.conf.json"

# 8000: the live server (JARVIS_PORT in lib.rs). 8765: still called by
# rudy-feed.ts and StudioPage.tsx.
RUDY_SERVERS = {"http://127.0.0.1:8000", "http://127.0.0.1:8765"}


def _load_csp():
    assert TAURI_CONF.is_file(), f"missing tauri config: {TAURI_CONF}"
    data = json.loads(TAURI_CONF.read_text(encoding="utf-8"))
    return data["app"]["security"]["csp"]


def _connect_src(csp):
    for directive in csp.split(";"):
        directive = directive.strip()
        if directive.startswith("connect-src"):
            return directive
    return ""


def test_tauri_conf_exists():
    assert TAURI_CONF.is_file()


def test_connect_src_allows_only_rudy_servers_over_http():
    sources = _connect_src(_load_csp()).split()[1:]
    assert {s for s in sources if s.startswith("http:")} == RUDY_SERVERS, sources


def test_connect_src_keeps_self():
    connect_src = _connect_src(_load_csp())
    assert "'self'" in connect_src, connect_src
