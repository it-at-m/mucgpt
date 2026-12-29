"""Tests for the skill mechanism: registry, tool exclusion, prompt injection."""

import asyncio
import threading
from typing import Any, cast
from unittest.mock import AsyncMock, patch

import pytest
from langchain.agents.middleware import AgentState, ModelRequest
from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.runtime import Runtime

from agent.middleware import (
    RequestContext,
    _ainject_skill_prompts,
    _apply_request_system_prompt,
    _inject_skill_prompts,
)
from agent.tools.mcp import McpLoader
from agent.tools.skills import BRAINSTORMING_METADATA, BRAINSTORMING_SKILL, SKILL_TOOLS
from agent.tools.tools import ToolCollection
from core.auth import AuthenticationResult


def _request(
    enabled: list[str] | None, system_prompt: str | None = None
) -> ModelRequest[Any]:
    context = RequestContext(enabled_tools=enabled, system_prompt=system_prompt)
    return ModelRequest(
        model=FakeListChatModel(responses=["ok"]),
        messages=[SystemMessage(content="system prompt"), HumanMessage(content="hi")],
        tools=[],
        state=cast("AgentState[Any]", {}),
        runtime=Runtime(context=context),
    )


def test_registry_contains_brainstorming_skill() -> None:
    assert BRAINSTORMING_SKILL in SKILL_TOOLS
    assert BRAINSTORMING_SKILL.display("deutsch") == BRAINSTORMING_METADATA["deutsch"]
    # unknown languages fall back to english
    assert BRAINSTORMING_SKILL.display("spanish") == BRAINSTORMING_METADATA["english"]


def test_skills_are_never_built_as_callable_tools() -> None:
    collection = ToolCollection(FakeListChatModel(responses=["ok"]))
    tools = collection._build_tools()
    assert BRAINSTORMING_SKILL.id not in [tool.name for tool in tools]

    user = AuthenticationResult(user_id="u", token="t", department="d")
    with patch.object(
        McpLoader, "load_mcp_tools", new_callable=AsyncMock, return_value=[]
    ) as load_mcp_tools:
        resolved = asyncio.run(
            collection.get_tools(user, enabled_tools=[BRAINSTORMING_SKILL.id])
        )
    load_mcp_tools.assert_awaited_once_with(user_info=user)
    assert BRAINSTORMING_SKILL.id not in [tool.name for tool in resolved]


def test_inject_skill_prompts_adds_enabled_skill_after_system_prompt() -> None:
    request = _apply_request_system_prompt(_request(["Brainstorming"]))
    patched = _inject_skill_prompts(request)

    messages = patched.messages
    assert messages[0] == SystemMessage(content="system prompt")
    assert isinstance(messages[1], SystemMessage)
    assert "mucgptbrainstorming" in messages[1].content
    # the user message stays behind the injections
    assert messages[2] == HumanMessage(content="hi")


def test_inject_skill_prompts_skips_disabled_and_unknown() -> None:
    for enabled in (None, [], ["Vereinfachen"], ["Unknown"]):
        patched = _inject_skill_prompts(_apply_request_system_prompt(_request(enabled)))
        assert [type(m) for m in patched.messages] == [SystemMessage, HumanMessage]


def test_ainject_skill_prompts_resolves_prompts_off_the_event_loop(monkeypatch) -> None:
    from core.lf_prompts import PromptPool

    original_resolve = PromptPool.get_resolved_prompt
    started = threading.Event()
    release = threading.Event()
    worker_thread_ids: list[int] = []

    def blocking_resolve(name: str, folder_name: str | None = None):
        worker_thread_ids.append(threading.get_ident())
        started.set()
        release.wait(timeout=0.5)
        return original_resolve(name, folder_name)

    monkeypatch.setattr(PromptPool, "get_resolved_prompt", blocking_resolve)

    async def run() -> ModelRequest[Any]:
        task = asyncio.create_task(
            _ainject_skill_prompts(
                _apply_request_system_prompt(_request(["Brainstorming"]))
            )
        )
        try:
            # Let the middleware start prompt resolution. It must yield while
            # the deliberately blocked synchronous lookup runs in a worker.
            await asyncio.sleep(0)
            assert not task.done()
            assert await asyncio.to_thread(started.wait, timeout=1)
        finally:
            release.set()
        return await task

    patched = asyncio.run(run())

    assert worker_thread_ids
    assert all(thread_id != threading.get_ident() for thread_id in worker_thread_ids)
    assert isinstance(patched.messages[1], SystemMessage)
    assert "mucgptbrainstorming" in patched.messages[1].content


def test_ainject_skill_prompts_skips_disabled_skills(monkeypatch) -> None:
    from core.lf_prompts import PromptPool

    monkeypatch.setattr(
        PromptPool,
        "get_resolved_prompt",
        lambda *_args, **_kwargs: pytest.fail("disabled skill prompt was loaded"),
    )

    patched = asyncio.run(_ainject_skill_prompts(_request([])))

    assert patched.messages == [
        SystemMessage(content="system prompt"),
        HumanMessage(content="hi"),
    ]


def test_repeated_cycles_do_not_accumulate() -> None:
    # the real flow re-applies the request system prompt on every model call,
    # which strips leading system messages (including a previous injection)
    request = _request(["Brainstorming"], system_prompt="system prompt")
    for _ in range(3):
        request = _apply_request_system_prompt(request)
        request = _inject_skill_prompts(request)
    skill_messages = [
        m
        for m in request.messages
        if isinstance(m, SystemMessage) and "mucgptbrainstorming" in str(m.content)
    ]
    assert len(skill_messages) == 1
