import logging
from unittest.mock import AsyncMock, MagicMock, call

import pytest
from deepagents.backends import CompositeBackend, StateBackend, StoreBackend
from deepagents.backends.utils import create_file_data
from deepagents.middleware.filesystem import FilesystemMiddleware
from langchain.agents import create_agent
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.store.memory import InMemoryStore
from tests.fakes.scripted_chat_model import (
    ScriptedChatModel,
    message,
)
from tests.fakes.scripted_chat_model import (
    text as scripted_text,
)

from agent.deep_agent import _ConfiguredLangChainDeepAgentGraph
from agent.middleware import RequestContext
from core.document_backend import DocumentBackend
from core.lf_prompts import ResolvedPrompt

NAMESPACE = ("user_documents", "owner")
SELECTED_KEY = "/12345678-1234-4234-8234-123456789abc.txt"
OTHER_KEY = "/87654321-4321-4321-8321-cba987654321.txt"
SELECTED_PATH = "/documents" + SELECTED_KEY
OTHER_PATH = "/documents" + OTHER_KEY


def tool_response(name, args, tool_call_id):
    return AIMessage(
        content="",
        tool_calls=[
            {"name": name, "args": args, "id": tool_call_id, "type": "tool_call"}
        ],
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("asynchronous", [False, True])
async def test_document_read_defaults_at_agent_tool_boundary(monkeypatch, asynchronous):
    lines = "".join(f"source line {number}\n" for number in range(1, 211))
    store = InMemoryStore()
    store.put(NAMESPACE, SELECTED_KEY, create_file_data(lines))
    store.put(NAMESPACE, "/scratch.txt", create_file_data(lines))
    backend = CompositeBackend(
        default=StoreBackend(store=store, namespace=lambda _: NAMESPACE),
        routes={
            "/documents/": DocumentBackend(
                store=store, namespace=lambda _: NAMESPACE, allowed_paths=[SELECTED_KEY]
            )
        },
    )
    calls = [
        ("default", {"file_path": SELECTED_PATH}),
        ("next", {"file_path": SELECTED_PATH, "offset": 100}),
        ("explicit", {"file_path": SELECTED_PATH, "limit": 150}),
        ("explicit-upstream-default", {"file_path": SELECTED_PATH, "limit": 1000}),
        ("zero", {"file_path": SELECTED_PATH, "limit": 0}),
        ("alias", {"file_path": "/./documents/" + SELECTED_KEY.lstrip("/")}),
        ("scratch", {"file_path": "/scratch.txt"}),
        ("unattached", {"file_path": OTHER_PATH}),
    ]
    model = ScriptedChatModel(
        script=[
            message(
                tool_response("read_file", {**args, "status_message": "Reading"}, id)
            )
            for id, args in calls
        ]
        + [scripted_text("done")]
    )
    monkeypatch.setattr("agent.middleware.ModelRegistry.get_model", lambda *_: model)
    monkeypatch.setattr(
        "agent.middleware.ModelRegistry.normalize_model_settings", lambda _m, s: s
    )
    monkeypatch.setattr(
        "agent.deep_agent.PromptPool.get_resolved_prompt",
        lambda *_: ResolvedPrompt(content="instructions"),
    )
    graph = _ConfiguredLangChainDeepAgentGraph(
        llm=model, tools=[], logger=logging.getLogger(), backend=backend, debug=False
    )
    inputs = {"messages": [("user", "Read the document.")]}
    result = (
        await graph.agent.ainvoke(inputs, context=RequestContext())
        if asynchronous
        else graph.agent.invoke(inputs, context=RequestContext())
    )
    results = {
        item.tool_call_id: item
        for item in result["messages"]
        if isinstance(item, ToolMessage)
    }
    assert "@@ lines 1-100 of 210 | next offset 100 @@" in results["default"].content
    assert "@@ lines 101-200 of 210 | next offset 200 @@" in results["next"].content
    assert "@@ lines 1-150 of 210 | next offset 150 @@" in results["explicit"].content
    assert "@@ lines 1-210 of 210 @@" in results["explicit-upstream-default"].content
    assert results["zero"].status == "success"
    assert "source line 1" not in results["zero"].content
    assert "@@ lines 1-100 of 210 | next offset 100 @@" in results["alias"].content
    assert "@@ lines 1-210 of 210 @@" in results["scratch"].content
    assert results["unattached"].status == "error"
    assert "permission denied" in results["unattached"].content


@pytest.mark.asyncio
@pytest.mark.parametrize("asynchronous", [False, True])
async def test_grep_then_read_window_and_resume_use_only_attached_body(asynchronous):
    """Exercise real tool dispatch, mount routing, and model-visible pagination."""
    lines = [f"source line {number}\n" for number in range(1, 211)]
    lines[200] = "needle.* selected match\n"
    text = "".join(lines)
    store = InMemoryStore()
    store.put(NAMESPACE, SELECTED_KEY, create_file_data(text))
    store.put(NAMESPACE, OTHER_KEY, create_file_data("needle.* private text"))
    recording_store = MagicMock(wraps=store)
    recording_store.aget = AsyncMock(wraps=store.aget)
    recording_store.search.side_effect = AssertionError("namespace search forbidden")
    recording_store.asearch = AsyncMock(
        side_effect=AssertionError("namespace search forbidden")
    )
    backend = CompositeBackend(
        default=StateBackend(),
        routes={
            "/documents/": DocumentBackend(
                store=recording_store,
                namespace=lambda _: NAMESPACE,
                allowed_paths=[SELECTED_KEY],
            )
        },
    )
    model = ScriptedChatModel(
        script=[
            message(
                tool_response(
                    "grep",
                    {
                        "pattern": "needle.*",
                        "path": "/documents/",
                        "output_mode": "content",
                    },
                    "search",
                )
            ),
            message(
                tool_response(
                    "read_file",
                    {"file_path": SELECTED_PATH, "offset": 198, "limit": 5},
                    "window",
                )
            ),
            message(
                tool_response(
                    "read_file",
                    {"file_path": SELECTED_PATH, "offset": 203, "limit": 7},
                    "resume",
                )
            ),
            message(
                tool_response("read_file", {"file_path": OTHER_PATH}, "unattached")
            ),
            scripted_text("done"),
        ]
    )
    agent = create_agent(
        model=model,
        middleware=[FilesystemMiddleware(backend=backend)],
    )
    inputs = {"messages": [("user", "Find the phrase and inspect nearby lines.")]}
    result = await agent.ainvoke(inputs) if asynchronous else agent.invoke(inputs)
    messages = {
        message.tool_call_id: message
        for message in result["messages"]
        if isinstance(message, ToolMessage)
    }

    search = messages["search"]
    assert search.status == "success"
    assert SELECTED_PATH in search.content
    assert "201" in search.content and "needle.* selected match" in search.content
    assert OTHER_PATH not in search.content and "private text" not in search.content

    window = messages["window"]
    assert window.status == "success"
    for number in range(199, 204):
        source = lines[number - 1].rstrip("\n")
        assert source in window.content
    assert "source line 198" not in window.content
    assert "source line 204" not in window.content
    assert "@@ lines 199-203 of 210 | next offset 203 @@" in window.content

    resume = messages["resume"]
    assert resume.status == "success"
    for number in range(204, 211):
        assert f"source line {number}" in resume.content
    assert "source line 203" not in resume.content
    assert "next offset" not in resume.content
    assert messages["unattached"].status == "error"
    assert "permission denied" in messages["unattached"].content
    assert "private text" not in messages["unattached"].content

    expected_calls = [call(NAMESPACE, SELECTED_KEY)] * 3
    if asynchronous:
        assert recording_store.aget.await_args_list == expected_calls
        recording_store.get.assert_not_called()
    else:
        assert recording_store.get.call_args_list == expected_calls
        recording_store.aget.assert_not_called()
    recording_store.search.assert_not_called()
    recording_store.asearch.assert_not_called()
    recording_store.put.assert_not_called()
    recording_store.aput.assert_not_called()
    assert result.get("files", {}) == {}
