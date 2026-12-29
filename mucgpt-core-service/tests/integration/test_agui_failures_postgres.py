"""AG-UI failure and cancellation coverage with the real PostgreSQL checkpointer."""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import MutableMapping, Sequence
from typing import Any
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import psycopg
import pytest
from langchain_core.messages import AIMessage
from langchain_core.tools import StructuredTool
from mcp.types import Tool as MCPTool
from psycopg.conninfo import make_conninfo
from tests.fakes.scripted_chat_model import (
    answer_from_tool,
    malformed_tool_call,
    message,
    raise_error,
    stream,
    text,
    tool_call,
    wait_for,
)
from tests.integration.postgres_http_harness import (
    PostgresHttpHarness,
    final_text,
    postgres_http_harness,
)

from agent.tools.approval import approval_metadata
from api.routers.chat_router import CONVERSATION_RUN_LOCK_PREFIX
from core.persistance_helpers import PersistanceHelpers
from init_app import init_agent as production_init_agent
from mcp_service.config import MCPConfig, MCPSourceConfig, MCPTransport
from mcp_service.models import CachedMCPTool
from mcp_service.policy_repository import MCPPolicyRepository
from mcp_service.tools import get_tools as get_mcp_service_tools

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"),
        reason="real PostgreSQL opt-in required",
    ),
]

_TERMINAL_EVENTS = {"RUN_FINISHED", "RUN_ERROR"}
_TEST_TIMEOUT_SECONDS = 10
_CHAT_MCP_SOURCE_ID = "chat-test-source"


def _terminal_events(events: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    return [event for event in events if event.get("type") in _TERMINAL_EVENTS]


def _chat_body(
    harness: PostgresHttpHarness,
    conversation_id: str,
    prompt: str,
    *,
    enabled_tools: list[str] | None = None,
) -> dict[str, Any]:
    body = harness.persisted_chat_body(prompt, conversation_id=conversation_id)
    if enabled_tools is not None:
        body["enabled_tools"] = enabled_tools
    return body


async def _stored_messages(conversation_id: str) -> list[dict[str, Any]]:
    return [
        message.model_dump()
        for message in await PersistanceHelpers.get_conversation_messages(
            conversation_id
        )
    ]


async def _checkpoint_exists(conversation_id: str) -> bool:
    return await PersistanceHelpers.has_checkpoint(conversation_id)


async def _drive_blocked_http_run(
    harness: PostgresHttpHarness,
    conversation_id: str,
    *,
    disconnect: bool,
    started: asyncio.Event,
    body: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Drive the real ASGI response until a blocked model or tool call is reached."""
    path = "/v1/chat/v2/completions"
    scope: dict[str, Any] = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": [(b"content-type", b"application/json")],
        "client": ("test", 1),
        "server": ("test", 80),
    }
    incoming: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    await incoming.put(
        {
            "type": "http.request",
            "body": json.dumps(
                body or _chat_body(harness, conversation_id, "Blocked turn")
            ).encode(),
            "more_body": False,
        }
    )
    sent: list[MutableMapping[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return await incoming.get()

    async def send(message: MutableMapping[str, Any]) -> None:
        sent.append(message)

    task = asyncio.create_task(harness.app(scope, receive, send))
    try:
        try:
            await asyncio.wait_for(started.wait(), _TEST_TIMEOUT_SECONDS)
        except TimeoutError:
            if task.done():
                task.result()
            raise AssertionError(
                f"The scripted model did not start; ASGI messages: {sent!r}"
            ) from None
        if disconnect:
            await incoming.put({"type": "http.disconnect"})
            done, _ = await asyncio.wait({task}, timeout=_TEST_TIMEOUT_SECONDS)
            assert task in done, "The HTTP task did not finish after disconnect."
            task.result()
        else:
            task.cancel()
            done, _ = await asyncio.wait({task}, timeout=_TEST_TIMEOUT_SECONDS)
            assert task in done, "The HTTP task did not finish after cancellation."
            assert task.cancelled()
    finally:
        if not task.done():
            task.cancel()
        done, _ = await asyncio.wait({task}, timeout=_TEST_TIMEOUT_SECONDS)
        if task not in done:
            task.add_done_callback(
                lambda completed: (
                    None if completed.cancelled() else completed.exception()
                )
            )
            raise AssertionError("The HTTP task remained pending during cleanup.")
        if not task.cancelled():
            task.exception()

    payloads = [
        json.loads(line.removeprefix("data: "))
        for response in sent
        if response["type"] == "http.response.body"
        for line in response.get("body", b"").decode().splitlines()
        if line.startswith("data: ")
    ]
    return payloads


async def _assert_run_lock_released(
    held_run_locks: set[str], conversation_id: str
) -> None:
    assert f"{CONVERSATION_RUN_LOCK_PREFIX}:{conversation_id}" not in held_run_locks


def _install_approval_tool(
    monkeypatch: pytest.MonkeyPatch,
    tool: StructuredTool,
    *,
    approval_required: bool = True,
    mcp_source: str | None = None,
) -> None:
    tool.metadata = {
        **approval_metadata(approval_required, "public"),
        "mcp_group": "test-tools",
        **({"mcp_source": mcp_source} if mcp_source is not None else {}),
    }
    monkeypatch.setattr(
        "agent.tools.tools.get_mcp_tools",
        AsyncMock(return_value=[tool]),
    )


def _install_mcp_service_tool(
    monkeypatch: pytest.MonkeyPatch,
    tool: StructuredTool,
    *,
    require_approval: bool = False,
) -> AsyncMock:
    """Exercise real MCP tool selection/wrapping while faking server discovery."""
    source_id = _CHAT_MCP_SOURCE_ID
    source = MCPSourceConfig(
        url="https://mcp.example.org/mcp",
        transport=MCPTransport.STREAMABLE_HTTP,
        allowed_tools=[tool.name],
        require_approval=require_approval,
    )
    raw_tools = {
        source_id: [
            CachedMCPTool(
                tool=MCPTool(
                    name=tool.name,
                    description=tool.description,
                    input_schema={
                        "type": "object",
                        "properties": {"value": {"type": "string"}},
                        "required": ["value"],
                    },
                ),
                server_info={"name": "Chat test MCP"},
            )
        ]
    }
    discovery = AsyncMock(return_value=raw_tools)
    mcp_settings = MCPConfig(sources={source_id: source})
    monkeypatch.setattr(
        "mcp_service.tools.get_mcp_settings",
        lambda: mcp_settings,
    )
    monkeypatch.setattr(
        "agent.tools.approval_provenance.get_mcp_settings", lambda: mcp_settings
    )
    monkeypatch.setattr("mcp_service.tools.discover_raw_tools", discovery)
    monkeypatch.setattr(
        "mcp_service.tools.build_mcp_connection", lambda *_args: object()
    )

    async def wrap_tool(_raw_tool: MCPTool, _client: object) -> StructuredTool:
        return tool

    monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap_tool)
    monkeypatch.setattr("agent.tools.tools.get_mcp_tools", get_mcp_service_tools)
    return discovery


async def _save_admin_mcp_policy(source_id: str, allowed_tools: list[str]) -> None:
    factory = PersistanceHelpers._get_session_factory()
    async with factory.begin() as session:
        await MCPPolicyRepository(session).set_policy(
            source_id, allowed_tools, "test-admin"
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("failure_kind", ["before_output", "after_partial_output"])
async def test_failed_agui_run_persists_safe_state_and_allows_recovery(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
    failure_kind: str,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        conversation_id = f"failed-run-{uuid4()}"
        failure = (
            raise_error(RuntimeError("scripted failure before output"))
            if failure_kind == "before_output"
            else stream("partial output", then_raise=RuntimeError("stream interrupted"))
        )
        harness.set_model_script(
            [text("Saved answer"), failure, text("Recovered answer")]
        )

        first_events = await harness.chat_events(
            _chat_body(harness, conversation_id, "Saved question")
        )
        assert len(_terminal_events(first_events)) == 1
        assert _terminal_events(first_events)[0]["type"] == "RUN_FINISHED"

        failed_events = await harness.chat_events(
            _chat_body(harness, conversation_id, "Question that fails")
        )
        failed_terminal = _terminal_events(failed_events)
        assert len(failed_terminal) == 1
        assert failed_terminal[0]["type"] == "RUN_ERROR"
        if failure_kind == "before_output":
            assert final_text(failed_events) == ""
        else:
            assert final_text(failed_events) == "partial output"
        await _assert_run_lock_released(held_run_locks, conversation_id)

        # Failed turns can leave an input checkpoint, but never a successful
        # assistant answer. Existing completed history remains durable.
        assert await _checkpoint_exists(conversation_id)
        failed_history = await _stored_messages(conversation_id)
        assert [(item["role"], item["content"]) for item in failed_history] == [
            ("user", "Saved question"),
            ("assistant", "Saved answer"),
            ("user", "Question that fails"),
        ]

        recovered_events = await harness.chat_events(
            _chat_body(harness, conversation_id, "Recovery question")
        )
        assert final_text(recovered_events) == "Recovered answer"
        assert len(_terminal_events(recovered_events)) == 1
        assert _terminal_events(recovered_events)[0]["type"] == "RUN_FINISHED"
        assert [
            item["content"] for item in await _stored_messages(conversation_id)
        ] == [
            "Saved question",
            "Saved answer",
            "Question that fails",
            "Recovery question",
            "Recovered answer",
        ]
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
async def test_tool_failure_recovers_and_malformed_tool_call_terminates_cleanly(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        conversation_id = f"tool-recovery-{uuid4()}"
        harness.set_model_script(
            [
                tool_call("read_file", {"file_path": "/missing.txt"}, id="missing"),
                text("Recovered after the tool error"),
                malformed_tool_call(),
                text("Recovered after malformed tool output"),
            ]
        )

        failed_tool_events = await harness.chat_events(
            _chat_body(harness, conversation_id, "Read the missing file")
        )
        tool_results = [
            event
            for event in failed_tool_events
            if event.get("type") == "TOOL_CALL_RESULT"
        ]
        assert len(tool_results) == 1
        assert (
            tool_results[0].get("metadata", {}).get("mucgpt", {}).get("toolStatus")
            == "error"
        )
        assert final_text(failed_tool_events) == "Recovered after the tool error"
        assert len(_terminal_events(failed_tool_events)) == 1
        assert _terminal_events(failed_tool_events)[0]["type"] == "RUN_FINISHED"
        await _assert_run_lock_released(held_run_locks, conversation_id)

        malformed_events = await harness.chat_events(
            _chat_body(harness, conversation_id, "Try a malformed tool call")
        )
        assert len(_terminal_events(malformed_events)) == 1
        assert _terminal_events(malformed_events)[0]["type"] == "RUN_FINISHED"
        assert final_text(malformed_events) == "Recovered after malformed tool output"
        assert [
            item["content"] for item in await _stored_messages(conversation_id)
        ] == [
            "Read the missing file",
            "Recovered after the tool error",
            "Try a malformed tool call",
            "Recovered after malformed tool output",
        ]
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("finish_reason", "expected_code"),
    [
        ("content_filter", "content_filter"),
        ("content_policy_violation", "content_filter"),
    ],
)
async def test_filtered_partial_tool_call_is_never_executed(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
    finish_reason: str,
    expected_code: str,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[dict[str, Any]] = []

        def side_effect_tool(value: str) -> str:
            executed.append({"value": value})
            return "tool ran"

        side_effect_tool.__doc__ = "Record that the tool was executed."
        tracked_tool = StructuredTool.from_function(
            side_effect_tool, name="tracked_side_effect"
        )
        tracked_tool.metadata = {
            "mcp_group": "test-tools",
            "require_approval": False,
            "data_classification": "public",
        }
        monkeypatch.setattr(
            "agent.tools.tools.get_mcp_tools",
            AsyncMock(return_value=[tracked_tool]),
        )

        conversation_id = f"filtered-tool-{uuid4()}"
        filtered = AIMessage(
            content="provider-filtered partial response",
            tool_calls=[
                {
                    "name": "tracked_side_effect",
                    "args": {"value": "must not execute"},
                    "id": "filtered-call",
                    "type": "tool_call",
                }
            ],
            response_metadata={"finish_reason": finish_reason},
        )
        harness.set_model_script(
            [message(filtered), text("Recovered after provider filtering")]
        )

        events = await harness.chat_events(
            _chat_body(
                harness,
                conversation_id,
                "Do the filtered action",
                enabled_tools=["tracked_side_effect"],
            )
        )
        terminal = _terminal_events(events)
        assert len(terminal) == 1
        assert terminal[0]["type"] == "RUN_ERROR"
        assert terminal[0].get("code") == expected_code
        assert executed == []
        assert not any(event.get("type") == "TOOL_CALL_RESULT" for event in events)
        assert await _checkpoint_exists(conversation_id)
        failed_state = await PersistanceHelpers.get_checkpointer().aget(
            {"configurable": {"thread_id": conversation_id}}
        )
        assert failed_state is not None
        failed_messages = failed_state["channel_values"]["messages"]
        assert [getattr(item, "content", None) for item in failed_messages] == [
            "Do the filtered action"
        ]
        assert not any(
            getattr(item, "content", None) == "provider-filtered partial response"
            or getattr(item, "tool_calls", [])
            for item in failed_messages
        )
        await _assert_run_lock_released(held_run_locks, conversation_id)

        # The same conversation lock and checkpointer remain usable after the
        # provider termination; filtered output itself was not committed.
        recovered = await harness.chat_events(
            _chat_body(harness, conversation_id, "Try again safely")
        )
        assert final_text(recovered) == "Recovered after provider filtering"
        assert len(_terminal_events(recovered)) == 1
        assert _terminal_events(recovered)[0]["type"] == "RUN_FINISHED"
        assert [
            item["content"] for item in await _stored_messages(conversation_id)
        ] == [
            "Do the filtered action",
            "Try again safely",
            "Recovered after provider filtering",
        ]
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
@pytest.mark.parametrize("disconnect", [False, True], ids=["cancel", "disconnect"])
async def test_blocked_agui_run_cleans_up_and_can_continue(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
    disconnect: bool,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        conversation_id = f"interrupted-run-{uuid4()}"
        release = asyncio.Event()
        started = asyncio.Event()
        model = harness.set_model_script([wait_for(release, started=started)])

        emitted = await _drive_blocked_http_run(
            harness,
            conversation_id,
            disconnect=disconnect,
            started=started,
        )
        await _assert_run_lock_released(held_run_locks, conversation_id)
        assert model.recorded_inputs
        assert any(event.get("type") == "RUN_STARTED" for event in emitted)
        assert not _terminal_events(emitted)
        assert not await _checkpoint_exists(conversation_id)

        # The blocked model call is canceled before LangGraph commits a turn.
        # The durable chat ownership row may exist, but its checkpoint is empty.
        assert await _stored_messages(conversation_id) == []

        harness.set_model_script([text("Continued after interruption")])
        recovered = await harness.chat_events(
            _chat_body(harness, conversation_id, "Continue after interruption")
        )
        assert final_text(recovered) == "Continued after interruption"
        assert len(_terminal_events(recovered)) == 1
        assert _terminal_events(recovered)[0]["type"] == "RUN_FINISHED"
        assert [item["content"] for item in await _stored_messages(conversation_id)][
            -2:
        ] == ["Continue after interruption", "Continued after interruption"]
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("decision", "expected_executions"),
    [("approve", ["approved value"]), ("reject", [])],
)
async def test_postgres_approval_pause_survives_agent_recreation_and_resumes(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
    decision: str,
    expected_executions: list[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[str] = []

        async def approved_action(value: str) -> str:
            executed.append(value)
            return f"Action completed: {value}"

        tool = StructuredTool.from_function(
            coroutine=approved_action,
            name="approved_action",
            description="Perform an action that requires human approval.",
        )
        _install_approval_tool(monkeypatch, tool)

        conversation_id = f"approval-resume-{uuid4()}"
        harness.set_model_script(
            [
                tool_call(
                    "approved_action",
                    {"value": "approved value", "status_message": "Performing action"},
                    id="approval-call",
                ),
                text("The approval decision has been handled."),
            ]
        )
        initial_events = await harness.chat_events(
            _chat_body(
                harness,
                conversation_id,
                "Perform the protected action",
                enabled_tools=["approved_action"],
            )
        )

        finished = _terminal_events(initial_events)
        assert len(finished) == 1
        assert finished[0]["type"] == "RUN_FINISHED"
        interrupt_outcome = finished[0]["outcome"]
        assert interrupt_outcome["type"] == "interrupt"
        interrupts = interrupt_outcome["interrupts"]
        assert len(interrupts) == 1
        interrupt = interrupts[0]
        assert interrupt["reason"] == "tool_approval"
        assert interrupt["toolCallId"] == "approval-call"
        assert interrupt["metadata"]["mucgpt"]["toolName"] == "approved_action"
        assert executed == []

        # The pending tool call is already durable even though the tool has not
        # run. The next HTTP request constructs a fresh production agent graph.
        assert await _checkpoint_exists(conversation_id)
        paused_state = await PersistanceHelpers.get_checkpointer().aget(
            {"configurable": {"thread_id": conversation_id}}
        )
        assert paused_state is not None
        paused_messages = paused_state["channel_values"]["messages"]
        assert any(
            getattr(item, "tool_calls", [])
            and item.tool_calls[0]["id"] == "approval-call"
            for item in paused_messages
        )
        assert all(
            getattr(item, "tool_call_id", None) != "approval-call"
            for item in paused_messages
        )
        await _assert_run_lock_released(held_run_locks, conversation_id)

        resume_body = _chat_body(
            harness, conversation_id, "", enabled_tools=["approved_action"]
        )
        resume_body["messages"] = []
        resume_body["resume"] = [
            {
                "interruptId": interrupt["id"],
                "status": "resolved",
                "payload": {"decision": decision},
            }
        ]
        resumed_events = await harness.chat_events(resume_body)

        assert final_text(resumed_events) == "The approval decision has been handled."
        assert len(_terminal_events(resumed_events)) == 1
        assert _terminal_events(resumed_events)[0]["type"] == "RUN_FINISHED"
        assert executed == expected_executions
        assert (
            await PersistanceHelpers.get_checkpointer().aget(
                {"configurable": {"thread_id": conversation_id}}
            )
            is not None
        )
        history = await _stored_messages(conversation_id)
        assert [
            item["content"] for item in history if item["role"] in {"user", "assistant"}
        ] == [
            "Perform the protected action",
            "The approval decision has been handled.",
        ]
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
async def test_chat_invokes_allowed_tool_from_mcp_service(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[str] = []

        async def mcp_action(value: str) -> str:
            executed.append(value)
            return f"MCP action completed: {value}"

        tool = StructuredTool.from_function(
            coroutine=mcp_action,
            name="mcp_chat_action",
            description="Run the test MCP action.",
        )
        discovery = _install_mcp_service_tool(monkeypatch, tool)
        harness.set_model_script(
            [
                tool_call(
                    "mcp_chat_action",
                    {"value": "allowed", "status_message": "Running MCP action"},
                    id="mcp-allowed-call",
                ),
                answer_from_tool(tool_call_id="mcp-allowed-call"),
            ]
        )

        events = await harness.chat_events(
            _chat_body(
                harness,
                f"mcp-allowed-{uuid4()}",
                "Run the configured MCP action",
                enabled_tools=["mcp_chat_action"],
            )
        )

        assert final_text(events) == "MCP action completed: allowed"
        assert executed == ["allowed"]
        assert _terminal_events(events)[0]["type"] == "RUN_FINISHED"
        assert "mcp_chat_action" in {
            schema["name"] for schema in harness.model.bound_tool_schemas[0]
        }
        discovery.assert_awaited_once()


@pytest.mark.asyncio
async def test_chat_does_not_offer_cached_mcp_tool_denied_by_saved_policy(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[str] = []

        async def mcp_action(value: str) -> str:
            executed.append(value)
            return value

        tool = StructuredTool.from_function(
            coroutine=mcp_action,
            name="mcp_chat_action",
            description="Run the test MCP action.",
        )
        # Discovery supplies pre-cached raw metadata; the real persisted policy
        # lookup must still remove the tool before it reaches the model.
        discovery = _install_mcp_service_tool(monkeypatch, tool)
        await _save_admin_mcp_policy(_CHAT_MCP_SOURCE_ID, [])
        harness.set_model_script([text("No permitted MCP tool is available.")])

        events = await harness.chat_events(
            _chat_body(
                harness,
                f"mcp-denied-{uuid4()}",
                "Try the denied MCP action",
                enabled_tools=["mcp_chat_action"],
            )
        )

        assert final_text(events) == "No permitted MCP tool is available."
        assert executed == []
        assert all(
            "mcp_chat_action" not in {schema["name"] for schema in bound_tools}
            for bound_tools in harness.model.bound_tool_schemas
        )
        discovery.assert_awaited_once()


@pytest.mark.asyncio
async def test_mcp_service_tool_pauses_and_resumes_through_chat(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[str] = []

        async def mcp_action(value: str) -> str:
            executed.append(value)
            return f"MCP action completed: {value}"

        tool = StructuredTool.from_function(
            coroutine=mcp_action,
            name="mcp_chat_action",
            description="Run the approval-bound test MCP action.",
        )
        discovery = _install_mcp_service_tool(monkeypatch, tool, require_approval=True)
        conversation_id = f"mcp-approval-{uuid4()}"
        harness.set_model_script(
            [
                tool_call(
                    "mcp_chat_action",
                    {"value": "approved", "status_message": "Running MCP action"},
                    id="mcp-approval-call",
                ),
                answer_from_tool(tool_call_id="mcp-approval-call"),
            ]
        )

        paused_events = await harness.chat_events(
            _chat_body(
                harness,
                conversation_id,
                "Run the protected MCP action",
                enabled_tools=["mcp_chat_action"],
            )
        )
        outcome = _terminal_events(paused_events)[0]["outcome"]
        assert outcome["type"] == "interrupt"
        assert outcome["interrupts"][0]["reason"] == "tool_approval"
        assert (
            outcome["interrupts"][0]["metadata"]["mucgpt"]["toolName"]
            == "mcp_chat_action"
        )
        assert executed == []
        assert await _checkpoint_exists(conversation_id)

        resume_body = _chat_body(
            harness, conversation_id, "", enabled_tools=["mcp_chat_action"]
        )
        resume_body["messages"] = []
        resume_body["resume"] = [
            {
                "interruptId": outcome["interrupts"][0]["id"],
                "status": "resolved",
                "payload": {"decision": "approve"},
            }
        ]
        resumed_events = await harness.chat_events(resume_body)

        assert final_text(resumed_events) == "MCP action completed: approved"
        assert _terminal_events(resumed_events)[0]["type"] == "RUN_FINISHED"
        assert executed == ["approved"]
        assert discovery.await_count == 2
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
async def test_repointed_mcp_approval_fails_closed_on_native_resume(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        executed: list[str] = []

        async def approved_action(value: str) -> str:
            executed.append(value)
            return f"Action completed: {value}"

        tool = StructuredTool.from_function(
            coroutine=approved_action,
            name="approved_action",
            description="Perform an action that requires human approval.",
        )
        _install_approval_tool(monkeypatch, tool, mcp_source="approved-source")
        monkeypatch.setattr(
            "agent.tools.approval_provenance.get_mcp_settings",
            lambda: MCPConfig(
                sources={
                    "approved-source": MCPSourceConfig(
                        url="https://mcp.example.org/mcp?api_key=secret-original",
                        transport="sse",
                    )
                }
            ),
        )

        conversation_id = f"approval-repoint-{uuid4()}"
        harness.set_model_script(
            [
                tool_call(
                    "approved_action",
                    {"value": "approved value", "status_message": "Performing action"},
                    id="approval-repoint-call",
                )
            ]
        )
        initial_events = await harness.chat_events(
            _chat_body(
                harness,
                conversation_id,
                "Perform the protected action",
                enabled_tools=["approved_action"],
            )
        )
        interrupt = _terminal_events(initial_events)[0]["outcome"]["interrupts"][0]
        assert interrupt["toolCallId"] == "approval-repoint-call"
        assert executed == []
        assert "secret-original" not in json.dumps(initial_events)

        monkeypatch.setattr(
            "agent.tools.approval_provenance.get_mcp_settings",
            lambda: MCPConfig(
                sources={
                    "approved-source": MCPSourceConfig(
                        url="https://replacement.example.org/mcp?api_key=secret-new",
                        transport="sse",
                    )
                }
            ),
        )
        resume_body = {
            "threadId": conversation_id,
            "runId": "repointed-approval-resume",
            "protocolVersion": "1.0",
            "messages": [],
            "forwardedProps": {
                "mucgpt": {
                    "model": "gpt-4o-mini",
                    "persist": True,
                    "temperature": 0.5,
                    "enabled_tools": ["approved_action"],
                }
            },
            "state": {},
            "tools": [],
            "context": [],
            "resume": [
                {
                    "interruptId": interrupt["id"],
                    "status": "resolved",
                    "payload": {"decision": "approve"},
                }
            ],
        }

        with pytest.raises(httpx.HTTPStatusError) as raised:
            await harness.chat_events(resume_body)

        assert raised.value.response.status_code == 400
        assert executed == []
        await _assert_run_lock_released(held_run_locks, conversation_id)


@pytest.mark.asyncio
async def test_disconnect_during_tool_execution_exposes_external_outcome_ambiguity(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        started = asyncio.Event()
        cancelled = asyncio.Event()
        completed = asyncio.Event()
        release = asyncio.Event()
        effects: list[str] = []

        async def slow_external_action(value: str) -> str:
            # Model an irreversible external effect before waiting for the
            # remote response: disconnect cannot undo work already performed.
            effects.append(value)
            started.set()
            try:
                await release.wait()
            except asyncio.CancelledError:
                cancelled.set()
                raise
            completed.set()
            return f"Completed {value}"

        tool = StructuredTool.from_function(
            coroutine=slow_external_action,
            name="slow_external_action",
            description="Perform a slow external action.",
        )
        _install_approval_tool(monkeypatch, tool, approval_required=False)

        conversation_id = f"tool-disconnect-{uuid4()}"
        model = harness.set_model_script(
            [
                tool_call(
                    "slow_external_action",
                    {"value": "already-recorded-effect", "status_message": "Working"},
                    id="slow-call",
                )
            ]
        )
        body = _chat_body(
            harness,
            conversation_id,
            "Run the slow action",
            enabled_tools=["slow_external_action"],
        )

        events = await _drive_blocked_http_run(
            harness,
            conversation_id,
            disconnect=True,
            started=started,
            body=body,
        )
        await _assert_run_lock_released(held_run_locks, conversation_id)
        model.assert_consumed()
        assert started.is_set()
        assert effects == ["already-recorded-effect"]
        assert not _terminal_events(events)
        # The graph has not reached a checkpoint boundary, even though the
        # external action has already started. Its outcome is therefore not
        # recoverable from chat history after this disconnect.
        assert not await _checkpoint_exists(conversation_id)
        assert await _stored_messages(conversation_id) == []

        # Disconnect is not proof that an external side effect was rolled back:
        # depending on the tool/runtime boundary, it may be canceled or may
        # finish after the HTTP response is gone. Release it in either case.
        release.set()
        cancellation_waiter = asyncio.create_task(cancelled.wait())
        completion_waiter = asyncio.create_task(completed.wait())
        done, pending = await asyncio.wait(
            {cancellation_waiter, completion_waiter},
            timeout=_TEST_TIMEOUT_SECONDS,
            return_when=asyncio.FIRST_COMPLETED,
        )
        for waiter in pending:
            waiter.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        assert done, "in-flight tool neither completed nor observed cancellation"
        assert not await _checkpoint_exists(conversation_id)

        # A later user turn recovers the conversation; it must not silently
        # replay the interrupted external action from the old tool call.
        harness.set_model_script([text("Recovered without replaying the action")])
        recovered = await harness.chat_events(
            _chat_body(
                harness,
                conversation_id,
                "Continue without repeating the action",
                enabled_tools=["slow_external_action"],
            )
        )
        assert final_text(recovered) == "Recovered without replaying the action"
        assert len(_terminal_events(recovered)) == 1
        assert _terminal_events(recovered)[0]["type"] == "RUN_FINISHED"
        assert effects == ["already-recorded-effect"]
        await _assert_run_lock_released(held_run_locks, conversation_id)


async def _conversation_rows(harness: PostgresHttpHarness) -> list[dict[str, Any]]:
    conninfo = make_conninfo(
        **harness.database.connection_args, dbname=harness.database.name
    )
    async with await psycopg.AsyncConnection.connect(conninfo, autocommit=True) as conn:
        result = await conn.execute(
            "SELECT conversation_id, updated_at FROM chats "
            "WHERE user_id = %s AND deleted_at IS NULL ORDER BY updated_at DESC",
            (harness.owner.user_id,),
        )
        return [
            {"conversation_id": row[0], "updated_at": row[1]}
            for row in await result.fetchall()
        ]


@pytest.mark.asyncio
async def test_agent_initialization_failure_does_not_reorder_history(
    monkeypatch: pytest.MonkeyPatch,
    held_run_locks: set[str],
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        older_id = f"older-chat-{uuid4()}"
        newer_id = f"newer-chat-{uuid4()}"
        harness.set_model_script([text("Older answer"), text("Newer answer")])
        for conversation_id, prompt in (
            (older_id, "Older question"),
            (newer_id, "Newer question"),
        ):
            events = await harness.chat_events(
                _chat_body(harness, conversation_id, prompt)
            )
            assert _terminal_events(events)[0]["type"] == "RUN_FINISHED"

        conninfo = make_conninfo(
            **harness.database.connection_args, dbname=harness.database.name
        )
        async with await psycopg.AsyncConnection.connect(
            conninfo, autocommit=True
        ) as conn:
            await conn.execute(
                "UPDATE chats SET updated_at = now() - interval '2 hours' "
                "WHERE conversation_id = %s",
                (older_id,),
            )
            await conn.execute(
                "UPDATE chats SET updated_at = now() - interval '1 hour' "
                "WHERE conversation_id = %s",
                (newer_id,),
            )
        before = await _conversation_rows(harness)
        assert [row["conversation_id"] for row in before] == [newer_id, older_id]

        async def fail_initialization(**_: Any) -> None:
            raise RuntimeError("scripted agent initialization failure")

        monkeypatch.setattr("api.routers.chat_router.init_agent", fail_initialization)
        transport = httpx.ASGITransport(app=harness.app, raise_app_exceptions=False)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            response = await client.post(
                "/v1/chat/v2/completions",
                json=_chat_body(harness, older_id, "Initialization will fail"),
            )
        assert response.status_code == 500
        after_failure = await _conversation_rows(harness)
        assert after_failure == before
        await _assert_run_lock_released(held_run_locks, older_id)

        # A successful persisted completion still refreshes activity and moves
        # the conversation back to the top of history.
        monkeypatch.setattr("api.routers.chat_router.init_agent", production_init_agent)
        harness.set_model_script([text("Successful later answer")])
        successful = await harness.chat_events(
            _chat_body(harness, older_id, "A later successful turn")
        )
        assert _terminal_events(successful)[0]["type"] == "RUN_FINISHED"
        after_success = await _conversation_rows(harness)
        assert [row["conversation_id"] for row in after_success] == [older_id, newer_id]
        assert after_success[0]["updated_at"] > after_failure[0]["updated_at"]
        await _assert_run_lock_released(held_run_locks, older_id)
