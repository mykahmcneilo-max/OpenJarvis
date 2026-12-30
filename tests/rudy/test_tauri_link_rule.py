"""TK-645: guard which links the app may hand to Windows to open.

The Tauri shell plugin wraps the ``open`` rule as ``^rule$`` and opens
anything that matches, so a loose rule could launch files or programs.
"""
import json
import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
TAURI_CONF = REPO_ROOT / "frontend" / "src-tauri" / "tauri.conf.json"

NOTE = "obsidian://open?vault=Jarvis%20Notes&file="

ALLOWED = [
    "https://example.com",
    "https://example.com/a/b?x=1&y=2#top",
    "https://en.wikipedia.org/wiki/Rust_(language)",
    "http://127.0.0.1:8000/health",
    "http://localhost:8000",
    "mailto:a@b.com",
    "mailto:first.last+tag@mail.example.com",
    "mailto:a@b.com?subject=Hello%20there",
    "mailto:a@b.com?subject=Hi&body=Yo%0Athere",
    "tel:5551234567",
    "tel:+1 (555) 123-4567",
    NOTE + "Agents%2FStatus%20Board",
]

BLOCKED = [
    "",
    "https:/evil",
    "https:?evil",
    "https:///evil",
    "https://",
    "https://a.com/x y",
    "https://a.com/\nfile",
    "https://a.com\n",
    'https://a.com/"&calc',
    "https://a.com/\\\\host\\share",
    "x https://a.com",
    "file:///C:/Windows/System32/calc.exe",
    "C:\\Windows\\System32\\calc.exe",
    "\\\\host\\share\\x.exe",
    "javascript:alert(1)",
    "ms-msdt:/id",
    "mailto:",
    "mailto:a@b.com?attach=secret.txt",
    "mailto:a@b.com?subject=Hi&attach=secret.txt",
    'mailto:a@b.com?subject="x',
    "tel:../../x",
    "tel:",
    "obsidian://open?vault=Other&file=x",
    NOTE,
    NOTE + "x&cmd=1",
    NOTE + "a/b",
]


def _opens(link):
    data = json.loads(TAURI_CONF.read_text(encoding="utf-8"))
    rule = data["plugins"]["shell"]["open"]
    # \Z, not $: Python's $ accepts a trailing newline, the plugin's does not.
    # Not fullmatch: it would hide a missing group around the alternatives.
    return re.search(rf"^{rule}\Z", link) is not None


@pytest.mark.parametrize("link", ALLOWED)
def test_normal_links_open(link):
    assert _opens(link)


@pytest.mark.parametrize("link", BLOCKED)
def test_unsafe_links_are_refused(link):
    assert not _opens(link)
