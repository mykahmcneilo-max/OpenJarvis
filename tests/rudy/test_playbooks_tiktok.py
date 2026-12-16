"""TikTok saves scout: plain-words summary from the read-only collection listing."""

from openjarvis.rudy import org
from openjarvis.rudy.playbooks import PLAYBOOKS
from openjarvis.rudy.playbooks_tiktok import parse_list, summary

LISTING = """AI collections: ['AI Toolkit', 'Ai inspiration']
2 unreported videos
https://www.tiktok.com/@chase_ai_/video/7718981798398594318 Ai inspiration
https://www.tiktok.com/@catech628/video/7716014796532927757 AI Toolkit
"""


def test_parses_collections_and_new_videos():
    cols, vids = parse_list(LISTING)
    assert cols == ["AI Toolkit", "Ai inspiration"]
    assert vids == [("chase_ai_", "Ai inspiration"), ("catech628", "AI Toolkit")]


def test_summary_is_plain_words():
    cols, vids = parse_list(LISTING)
    text = summary(cols, vids, started=True, busy=False)
    assert text.startswith("Found 2 saved videos")
    assert "@chase_ai_" in text and "Obsidian" in text
    assert "already been reviewed" in summary(cols, [], started=False, busy=False)
    assert "Still watching" in summary(cols, vids, started=False, busy=True)


def test_scout_is_scheduled_and_army_stays_at_200():
    assert "tiktok.check_saves" in PLAYBOOKS
    seats = org.seats()
    assert len(seats) == 200
    scout = [s for s in seats if s["id"].startswith("tiktok-scout")]
    assert scout and scout[0]["params"]["cycle"] == ["tiktok.check_saves"]
