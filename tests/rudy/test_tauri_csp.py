"""TK-1113: guard the Tauri CSP against unencrypted loopback HTTP.

The desktop webview must not be allowed to open plaintext HTTP
connections (for example http://127.0.0.1:8765) via the Content
Security Policy ``connect-src`` directive. These tests fail if such an
entry is reintroduced.
"""
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TAURI_CONF = REPO_ROOT / "frontend" / "src-tauri" / "tauri.conf.json"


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


def test_connect_src_has_no_plaintext_http():
    connect_src = _connect_src(_load_csp())
    assert "http://" not in connect_src, connect_src


def test_connect_src_has_no_hardcoded_loopback():
    connect_src = _connect_src(_load_csp())
    assert "127.0.0.1:8765" not in connect_src, connect_src


def test_connect_src_keeps_self():
    connect_src = _connect_src(_load_csp())
    assert "'self'" in connect_src, connect_src
