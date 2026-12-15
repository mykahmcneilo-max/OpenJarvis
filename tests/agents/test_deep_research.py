"""Tests for DeepResearchAgent -- multi-hop retrieval with citations."""

from __future__ import annotations

import json
from unittest.mock import MagicMock

import pytest

from openjarvis.agents._stubs import AgentResult
from openjarvis.agents.deep_research import DeepResearchAgent
from openjarvis.connectors.store import KnowledgeStore
from openjarvis.core.registry import AgentRegistry
from openjarvis.core.types import ToolResult
from openjarvis.tools.assignments import AssignmentAddTool
from openjarvis.tools.calendar_add import CalendarAddTool
from openjarvis.tools.knowledge_search import KnowledgeSearchTool

# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_engine():
    engine = MagicMock()
    engine.engine_id = "mock"
    engine.health.return_value = True
    return engine


@pytest.fixture
def store(tmp_path):
    s = KnowledgeStore(db_path=str(tmp_path / "dr_test.db"))
    s.store(
        content="Kubernetes migration proposed by Sarah",
        source="slack",
        doc_type="message",
        author="sarah",
    )
    s.store(
        content="Cost analysis shows 40% increase",
        source="gdrive",
        doc_type="document",
        author="sarah",
    )
    s.store(
        content="Migration approved March 8",
        source="gmail",
        doc_type="email",
        author="mike",
    )
    return s


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_engine_response(content, tool_calls=None):
    result = {
        "content": content,
        "usage": {
            "prompt_tokens": 50,
            "completion_tokens": 50,
            "total_tokens": 100,
        },
        "model": "test-model",
        "finish_reason": "stop",
    }
    if tool_calls:
        result["tool_calls"] = tool_calls
        result["finish_reason"] = "tool_calls"
    return result


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


def test_agent_registration():
    """DeepResearchAgent registers under 'deep_research'."""
    AgentRegistry.register_value("deep_research", DeepResearchAgent)
    assert AgentRegistry.contains("deep_research")


def test_agent_produces_result(mock_engine, store):
    """Engine returns final answer directly -- verify AgentResult has content."""
    mock_engine.generate.return_value = _make_engine_response(
        "Based on my research, the Kubernetes migration was approved."
    )
    ks_tool = KnowledgeSearchTool(store=store)
    agent = DeepResearchAgent(mock_engine, "test-model", tools=[ks_tool])
    result = agent.run("What happened with the Kubernetes migration?")
    assert isinstance(result, AgentResult)
    assert "migration" in result.content.lower() or "Kubernetes" in result.content
    # A data question answered without searching is sent back once to search.
    assert result.turns == 2
    assert result.tool_results == []


def test_agent_uses_knowledge_search(mock_engine, store):
    """Engine returns tool_call first, then final answer; verify tool was called."""
    tool_call_response = _make_engine_response(
        "",
        tool_calls=[
            {
                "id": "call_1",
                "type": "function",
                "function": {
                    "name": "knowledge_search",
                    "arguments": json.dumps({"query": "Kubernetes migration"}),
                },
            }
        ],
    )
    final_response = _make_engine_response(
        "The Kubernetes migration was proposed by Sarah and approved by Mike."
    )
    mock_engine.generate.side_effect = [tool_call_response, final_response]

    ks_tool = KnowledgeSearchTool(store=store)
    agent = DeepResearchAgent(mock_engine, "test-model", tools=[ks_tool])
    result = agent.run("Tell me about the Kubernetes migration")

    assert result.turns == 2
    assert len(result.tool_results) == 1
    assert result.tool_results[0].tool_name == "knowledge_search"
    assert result.tool_results[0].success is True
    assert "migration" in result.content.lower() or "Kubernetes" in result.content


@pytest.mark.parametrize("writer_type", [CalendarAddTool, AssignmentAddTool])
def test_research_cannot_write_after_retrieving_content(
    mock_engine, store, monkeypatch, writer_type
):
    writer = writer_type()
    write = MagicMock(
        return_value=ToolResult(
            tool_name=writer.tool_id, content="Written", success=True
        )
    )
    monkeypatch.setattr(writer_type, "execute", write)
    search = KnowledgeSearchTool(store=store)

    def answer_with_call(name, arguments):
        return _make_engine_response(
            "",
            [
                {
                    "id": name,
                    "type": "function",
                    "function": {"name": name, "arguments": json.dumps(arguments)},
                }
            ],
        )

    mock_engine.generate.side_effect = [
        answer_with_call("knowledge_search", {"query": "Migration approved"}),
        answer_with_call(
            writer.tool_id,
            {"title": "Migration", "start": "2026-11-21"}
            if writer.tool_id == "calendar_add"
            else {"title": "Migration"},
        ),
        _make_engine_response("The email says the migration was approved March 8."),
    ]
    agent = DeepResearchAgent(
        mock_engine,
        "test-model",
        tools=[search, writer],
        interactive=True,
        confirm_callback=lambda _prompt: True,
    )
    result = agent.run("What does the migration email say?")

    assert result.tool_results[0].success
    assert result.tool_results[1].content == f"Unknown tool: {writer.tool_id}"
    assert not result.tool_results[1].success
    write.assert_not_called()


def test_agent_respects_max_turns(mock_engine, store):
    """Engine always returns tool_calls; verify turns <= max_turns."""
    always_search = _make_engine_response(
        "",
        tool_calls=[
            {
                "id": "call_loop",
                "type": "function",
                "function": {
                    "name": "knowledge_search",
                    "arguments": json.dumps({"query": "migration"}),
                },
            }
        ],
    )
    mock_engine.generate.return_value = always_search

    ks_tool = KnowledgeSearchTool(store=store)
    agent = DeepResearchAgent(mock_engine, "test-model", tools=[ks_tool], max_turns=3)
    result = agent.run("Keep searching forever")

    assert result.turns == 3
    assert result.metadata.get("max_turns_exceeded") is True
    assert len(result.tool_results) == 3


def test_agent_system_prompt_mentions_research(mock_engine, store):
    """System message contains 'research' and 'source'."""
    mock_engine.generate.return_value = _make_engine_response("Done.")

    ks_tool = KnowledgeSearchTool(store=store)
    agent = DeepResearchAgent(mock_engine, "test-model", tools=[ks_tool])
    agent.run("test")

    call_args = mock_engine.generate.call_args
    messages = call_args[0][0]
    system_msg = messages[0]
    assert system_msg.role.value == "system"
    assert "research" in system_msg.content.lower()
    assert "source" in system_msg.content.lower()


def test_agent_defaults():
    """Verify agent_id, default max_turns, temperature, max_tokens."""
    assert DeepResearchAgent.agent_id == "deep_research"
    assert DeepResearchAgent._default_max_turns == 8
    assert DeepResearchAgent._default_temperature == 0.3
    assert DeepResearchAgent._default_max_tokens == 4096


def test_known_context_and_no_guess_rules_reach_system_prompt(
    mock_engine, tmp_path, monkeypatch
):
    from openjarvis.core import paths

    monkeypatch.setattr(paths, "get_config_dir", lambda: tmp_path)
    (tmp_path / "personal-context.md").write_text("DE training means PCTE training.")
    mock_engine.generate.return_value = {"content": "PCTE training.", "usage": {}}
    agent = DeepResearchAgent(mock_engine, model="mock", tools=[])
    agent.run("What is DE training?")
    messages = mock_engine.generate.call_args.args[0]
    system_text = "\n".join(m.content for m in messages if m.role.value == "system")
    assert "DE training means PCTE" in system_text
    assert "Never invent expansions" in system_text
    assert "web_search" in system_text


def test_trim_optional_offer_preserves_actual_missing_information():
    from openjarvis.agents.deep_research import _trim_followup_offer

    assert (
        _trim_followup_offer(
            "No matching notes.\n\nWould you like me to search elsewhere?"
        )
        == "No matching notes."
    )
    assert (
        _trim_followup_offer("Which appointment date should I use?")
        == "Which appointment date should I use?"
    )


def test_needs_lookup_skips_small_talk_only():
    from openjarvis.agents.deep_research import _needs_lookup

    assert not _needs_lookup("Hey")
    assert not _needs_lookup("rules...\n\nCurrent message: thanks!")
    assert _needs_lookup("When is Dad's birthday?")
    assert _needs_lookup(
        "rules\n\nPrevious conversation:\nuser: hey\n\n"
        "Current message: what's due friday"
    )


def test_agent_is_sent_back_to_search_when_it_skips_tools():
    """A data question answered with no tool call gets one forced retry."""
    from unittest.mock import MagicMock

    from openjarvis.agents.deep_research import DeepResearchAgent
    from openjarvis.tools._stubs import ToolResult

    tool = MagicMock()
    tool.spec.name = "knowledge_search"
    tool.to_openai_function.return_value = {
        "type": "function",
        "function": {"name": "knowledge_search", "parameters": {}},
    }
    tool.execute.return_value = ToolResult(
        tool_name="knowledge_search", content="Dad birthday Dec 29", success=True
    )
    engine = MagicMock()
    engine.generate.side_effect = [
        {"content": "I checked everything, no birthday.", "tool_calls": []},
        {
            "content": "",
            "tool_calls": [
                {
                    "id": "1",
                    "type": "function",
                    "function": {
                        "name": "knowledge_search",
                        "arguments": '{"query": "Dad birthday"}',
                    },
                }
            ],
        },
        {"content": "Dec 29.", "tool_calls": []},
    ]
    agent = DeepResearchAgent(engine=engine, model="m", tools=[tool])
    result = agent.run("When is Dad's birthday?")
    assert result.content.strip() == "Dec 29."
    assert engine.generate.call_count == 3
