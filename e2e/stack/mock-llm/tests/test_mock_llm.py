"""Behavioral tests for the deterministic E2E fake LLM."""

import ast
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from app import (
    DEFAULT_TITLE_ARGS,
    KEEP_TITLE_ARGS,
    REGENERATION_MARKER,
    app,
    requests_by_token,
    scenarios,
    structured_by_name,
    structured_by_token,
)
from fastapi.testclient import TestClient

CHAT_TITLE_SCHEMA = "_ChatTitleDecision"
COMPLIANCE_SCHEMA = "_ComplianceVerdictResponse"


@pytest.fixture
def client() -> Iterator[TestClient]:
    """Give each test isolated scenario registries and an app client."""
    scenarios.clear()
    structured_by_token.clear()
    requests_by_token.clear()
    structured_by_name.clear()
    with TestClient(app) as test_client:
        yield test_client
    scenarios.clear()
    structured_by_token.clear()
    requests_by_token.clear()
    structured_by_name.clear()


def register(client: TestClient, body: dict[str, Any]) -> None:
    response = client.post("/admin/scenarios", json=body)
    assert response.status_code == 200, response.text


def post_chat(client: TestClient, body: dict[str, Any]) -> dict[str, Any]:
    response = client.post("/v1/chat/completions", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def json_mode_request(content: str, schema_name: str) -> dict[str, Any]:
    return {
        "model": "mock-model",
        "messages": [{"role": "user", "content": content}],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": schema_name, "schema": {}},
        },
    }


def streamed_text(response_text: str) -> str:
    return "".join(
        chunk["choices"][0]["delta"].get("content", "")
        for line in response_text.splitlines()
        if line.startswith('data: {"')
        for chunk in [json.loads(line[len("data: ") :])]
        if chunk["choices"]
    )


def test_default_and_scripted_tool_then_text(client: TestClient) -> None:
    default = post_chat(
        client,
        {"model": "mock-model", "messages": [{"role": "user", "content": "x"}]},
    )
    assert default["choices"][0]["finish_reason"] == "stop"
    assert "Mock-Assistent" in default["choices"][0]["message"]["content"]

    token = "test-scripted-turn"
    register(
        client,
        {
            "token": token,
            "steps": [
                {"toolCall": {"name": "summarize", "args": {"input": "hallo"}}},
                {"text": "Fertig zusammengefasst."},
            ],
        },
    )
    request = {
        "model": "mock-model",
        "messages": [{"role": "user", "content": f"Frage (mock: {token})"}],
    }

    tool_response = post_chat(client, request)
    message = tool_response["choices"][0]["message"]
    assert tool_response["choices"][0]["finish_reason"] == "tool_calls"
    assert message["tool_calls"][0]["function"]["name"] == "summarize"
    assert json.loads(message["tool_calls"][0]["function"]["arguments"]) == {
        "input": "hallo"
    }

    text_response = post_chat(client, request)
    assert text_response["choices"][0]["message"]["content"] == (
        "Fertig zusammengefasst."
    )
    assert post_chat(client, request)["choices"][0]["message"]["content"] == (
        "Fertig zusammengefasst."
    )


def test_structured_outputs_resolve_by_token_then_schema(client: TestClient) -> None:
    token = "test-structured-token"
    title_args = {"decision": "new_title", "title": "Einwohner-München"}
    register(
        client,
        {
            "token": token,
            "steps": [{"text": "Die Antwort."}],
            "structured": title_args,
        },
    )
    register(
        client,
        {"name": COMPLIANCE_SCHEMA, "structured": {"verdict": "passed"}},
    )

    tool_request = {
        "model": "mock-model",
        "messages": [{"role": "user", "content": f"Titel ({token})"}],
        "tools": [{"function": {"name": CHAT_TITLE_SCHEMA, "parameters": {}}}],
    }
    tool_response = post_chat(client, tool_request)
    tool_args = tool_response["choices"][0]["message"]["tool_calls"][0]["function"][
        "arguments"
    ]
    assert json.loads(tool_args) == title_args

    # Registering structured output must not overwrite the scripted chat steps.
    chat_response = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [{"role": "user", "content": f"Frage ({token})"}],
        },
    )
    assert chat_response["choices"][0]["message"]["content"] == "Die Antwort."

    named_response = post_chat(
        client, json_mode_request("Prüfe diesen Bescheid", COMPLIANCE_SCHEMA)
    )
    assert json.loads(named_response["choices"][0]["message"]["content"]) == {
        "verdict": "passed"
    }

    # A token registration takes precedence over a schema-name registration.
    token_response = post_chat(
        client,
        json_mode_request(f"Titel ({token})", COMPLIANCE_SCHEMA),
    )
    assert json.loads(token_response["choices"][0]["message"]["content"]) == (
        title_args
    )

    flat_name = "FlatSchema"
    register(client, {"name": flat_name, "structured": {"flat": True}})
    flat_response = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [{"role": "user", "content": "x"}],
            "response_format": {"type": "json_object", "name": flat_name},
        },
    )
    assert json.loads(flat_response["choices"][0]["message"]["content"]) == {
        "flat": True
    }


def test_structured_outputs_use_defaults_when_unregistered(
    client: TestClient,
) -> None:
    tool_response = post_chat(
        client,
        {
            "model": "mock-model",
            "tools": [{"function": {"name": "_UnknownSchema"}}],
        },
    )
    tool_args = tool_response["choices"][0]["message"]["tool_calls"][0]["function"][
        "arguments"
    ]
    assert json.loads(tool_args) == DEFAULT_TITLE_ARGS

    token = "registered-without-structured-output"
    register(client, {"token": token, "steps": [{"text": "x"}]})
    token_response = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [{"role": "user", "content": f"Titel ({token})"}],
            "tools": [{"function": {"name": CHAT_TITLE_SCHEMA, "parameters": {}}}],
        },
    )
    token_args = token_response["choices"][0]["message"]["tool_calls"][0]["function"][
        "arguments"
    ]
    assert json.loads(token_args) == DEFAULT_TITLE_ARGS

    json_response = post_chat(
        client, json_mode_request("Nichts registriert", "_Unknown")
    )
    assert json.loads(json_response["choices"][0]["message"]["content"]) == (
        DEFAULT_TITLE_ARGS
    )


def test_streaming_and_latest_turn_token_selection(client: TestClient) -> None:
    default_response = client.post(
        "/v1/chat/completions",
        json={
            "model": "mock-model",
            "stream": True,
            "messages": [{"role": "user", "content": "x"}],
        },
    )
    assert default_response.text.startswith("data: ")
    assert '"finish_reason":"stop"' in default_response.text.replace(" ", "")
    assert '"usage"' in default_response.text.replace(" ", "")
    assert default_response.text.rstrip().endswith("data: [DONE]")

    first_token = "streamed-first-turn"
    second_token = "streamed-second-turn"
    register(
        client,
        {
            "token": first_token,
            "steps": [
                {"toolCall": {"name": "summarize", "args": {}}},
                {"text": "Erste gestreamte Antwort."},
            ],
        },
    )
    register(
        client,
        {"token": second_token, "steps": [{"text": "Zweite Antwort."}]},
    )
    first_turn = {
        "model": "mock-model",
        "messages": [{"role": "user", "content": f"Frage ({first_token})"}],
    }

    # Consume the scripted tool call; the continuation has no newer user
    # message and must still resolve to the original turn's token.
    first_response = post_chat(client, first_turn)
    assert first_response["choices"][0]["finish_reason"] == "tool_calls"
    continuation = [
        {"role": "user", "content": f"Frage ({first_token})"},
        {
            "role": "assistant",
            "tool_calls": [
                {
                    "id": "call_mock",
                    "type": "function",
                    "function": {"name": "summarize", "arguments": "{}"},
                }
            ],
        },
        {"role": "tool", "content": "tool output"},
    ]
    stream = client.post(
        "/v1/chat/completions",
        json={"model": "mock-model", "stream": True, "messages": continuation},
    )
    assert "Erste gestreamte Antwort." in streamed_text(stream.text)

    conversation = [
        {"role": "user", "content": f"Erste Frage ({first_token})"},
        {"role": "assistant", "content": "Erste Antwort."},
        {"role": "user", "content": f"Zweite Frage ({second_token})"},
    ]
    multi_turn_stream = client.post(
        "/v1/chat/completions",
        json={"model": "mock-model", "stream": True, "messages": conversation},
    )
    assert "Zweite Antwort." in streamed_text(multi_turn_stream.text)

    unregistered_turn = client.post(
        "/v1/chat/completions",
        json={
            "model": "mock-model",
            "stream": True,
            "messages": [
                {"role": "user", "content": f"Erste Frage ({first_token})"},
                {"role": "assistant", "content": "Erste Antwort."},
                {"role": "user", "content": "Nicht registrierte Folgefrage"},
            ],
        },
    )
    answer = streamed_text(unregistered_turn.text)
    assert "Erste gestreamte Antwort." not in answer
    assert "Mock-Antwort des E2E-Test-LLM" in answer


def test_streamed_tool_calls(client: TestClient) -> None:
    token = "streamed-tool-call"
    register(
        client,
        {
            "token": token,
            "steps": [{"toolCall": {"name": "summarize", "args": {"input": "x"}}}],
        },
    )
    response = client.post(
        "/v1/chat/completions",
        json={
            "model": "mock-model",
            "stream": True,
            "messages": [{"role": "user", "content": f"Frage ({token})"}],
        },
    )
    assert '"tool_calls"' in response.text
    assert '"finish_reason":"tool_calls"' in response.text.replace(" ", "")
    assert response.text.rstrip().endswith("data: [DONE]")


def test_title_generation_and_regeneration_defaults(client: TestClient) -> None:
    previous_token = "previous-title-turn"
    current_token = "current-title-turn"
    register(
        client,
        {
            "token": previous_token,
            "steps": [{"text": "Vorherige Antwort."}],
            "structured": {"decision": "new_title", "title": "Alter Titel"},
        },
    )
    register(
        client,
        {
            "token": current_token,
            "steps": [{"text": "Neue Antwort."}],
            "structured": {"decision": "new_title", "title": "Neuer Titel"},
        },
    )
    regeneration_prompt = (
        "User message:\n"
        f"Vorherige Frage ({previous_token})\n\n"
        "Assistant answer:\nVorherige Antwort.\n\n"
        "Current chat title:\nAlter Titel\n\n"
        "Decide whether the current title still fits.\n\n"
        "User message:\n"
        f"Neue Frage ({current_token})\n\n"
        "Assistant answer:\nNeue Antwort.\n"
    )
    regeneration_response = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [{"role": "user", "content": regeneration_prompt}],
            "tools": [{"function": {"name": CHAT_TITLE_SCHEMA, "parameters": {}}}],
        },
    )
    title_args = regeneration_response["choices"][0]["message"]["tool_calls"][0][
        "function"
    ]["arguments"]
    assert json.loads(title_args) == {
        "decision": "new_title",
        "title": "Neuer Titel",
    }

    unregistered_regeneration = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [
                {
                    "role": "user",
                    "content": "User message:\nFrage ohne Token\n\n"
                    "Current chat title:\nAlter Titel",
                }
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": CHAT_TITLE_SCHEMA, "schema": {}},
            },
        },
    )
    assert (
        json.loads(unregistered_regeneration["choices"][0]["message"]["content"])
        == KEEP_TITLE_ARGS
    )

    first_title = post_chat(
        client,
        json_mode_request("Frage ohne Titel-Vergangenheit", CHAT_TITLE_SCHEMA),
    )
    assert json.loads(first_title["choices"][0]["message"]["content"]) == (
        DEFAULT_TITLE_ARGS
    )

    inline_marker = post_chat(
        client,
        json_mode_request(
            "Erkläre den Abschnitt Current chat title: aus der Doku",
            CHAT_TITLE_SCHEMA,
        ),
    )
    assert json.loads(inline_marker["choices"][0]["message"]["content"]) == (
        DEFAULT_TITLE_ARGS
    )

    old_token_only_prompt = (
        "User message:\n"
        f"Erste Frage ({previous_token})\n\n"
        "Assistant answer:\nVorherige Antwort.\n\n"
        "Current chat title:\nAlter Titel\n\n"
        "Decide whether the current title still fits.\n\n"
        "User message:\nNeue Frage ohne Token\n\n"
        "Assistant answer:\nNeue Antwort.\n"
    )
    old_token_response = post_chat(
        client,
        {
            "model": "mock-model",
            "messages": [{"role": "user", "content": old_token_only_prompt}],
            "tools": [{"function": {"name": CHAT_TITLE_SCHEMA, "parameters": {}}}],
        },
    )
    old_token_args = old_token_response["choices"][0]["message"]["tool_calls"][0][
        "function"
    ]["arguments"]
    assert json.loads(old_token_args) == KEEP_TITLE_ARGS


def test_compliance_token_registration_and_admin_lifecycle(
    client: TestClient,
) -> None:
    token = "compliance-token"
    register(client, {"token": token, "structured": {"verdict": "passed"}})
    response = post_chat(
        client,
        json_mode_request(
            "System prompt under review (mock: compliance-token)",
            COMPLIANCE_SCHEMA,
        ),
    )
    assert json.loads(response["choices"][0]["message"]["content"]) == {
        "verdict": "passed"
    }

    before = client.get("/admin/scenarios").json()
    invalid_registration = client.post(
        "/admin/scenarios", json={"structured": {"verdict": "passed"}}
    )
    assert invalid_registration.status_code == 400
    assert client.get("/admin/scenarios").json() == before

    listing = client.get("/admin/scenarios").json()
    assert token in listing["tokens"]
    delete_response = client.delete(f"/admin/scenarios/{token}")
    assert delete_response.status_code == 200
    assert token not in client.get("/admin/scenarios").json()["tokens"]


def test_title_regeneration_marker_matches_core_prompt_builder() -> None:
    repository_root = Path(__file__).resolve().parents[4]
    router_path = (
        repository_root
        / "mucgpt-core-service"
        / "app"
        / "api"
        / "routers"
        / "generation_router.py"
    )
    if not router_path.is_file():
        pytest.skip(f"Core title prompt source not found: {router_path}")

    source = router_path.read_text(encoding="utf-8")
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
            and node.name == "_build_chat_title_user_content"
        ):
            body = ast.get_source_segment(source, node) or ""
            assert REGENERATION_MARKER in body, (
                "Update REGENERATION_MARKER in app.py or the title section header "
                "in generation_router.py::_build_chat_title_user_content."
            )
            return

    pytest.fail(
        "generation_router.py no longer defines _build_chat_title_user_content; "
        "the mock's title-regeneration handling needs re-adaptation."
    )


def test_chat_requests_are_recorded_per_token(client: TestClient) -> None:
    """Chat completions record messages and tools under the turn's token."""
    token = "test-request-recording"
    other_token = "test-request-recording-other"
    register(client, {"token": token, "steps": [{"text": "Antwort"}]})
    register(client, {"token": other_token, "steps": [{"text": "Andere"}]})
    messages = [{"role": "user", "content": f"Frage (mock: {token})"}]
    tools = [{"type": "function", "function": {"name": "Vereinfachen"}}]

    post_chat(client, {"model": "mock-model", "messages": messages})
    streamed = client.post(
        "/v1/chat/completions",
        json={
            "model": "mock-model",
            "messages": messages,
            "tools": tools,
            "stream": True,
        },
    )
    assert streamed.status_code == 200

    response = client.get(f"/admin/requests/{token}")
    assert response.status_code == 200
    recorded = response.json()["requests"]
    assert len(recorded) == 2
    assert recorded[0] == {"messages": messages, "tools": []}
    assert recorded[1] == {"messages": messages, "tools": tools}

    # structured-output and function-calling protocol requests are not chat
    # turns and stay unrecorded
    structured = client.post(
        "/v1/chat/completions",
        json={
            "model": "mock-model",
            "messages": messages,
            "response_format": {"json_schema": {"name": "_ChatTitleDecision"}},
        },
    )
    assert structured.status_code == 200
    protocol = client.post(
        "/v1/chat/completions",
        json={"model": "mock-model", "messages": messages, "tools": tools},
    )
    assert protocol.status_code == 200
    assert len(client.get(f"/admin/requests/{token}").json()["requests"]) == 2

    # recordings are per token
    assert client.get(f"/admin/requests/{other_token}").json() == {"requests": []}

    # unregistered tokens expose no recordings, and deleting the scenario
    # drops its recordings with it
    assert client.get("/admin/requests/unknown").json() == {"requests": []}
    delete = client.delete(f"/admin/scenarios/{token}")
    assert delete.status_code == 200
    assert client.get(f"/admin/requests/{token}").json() == {"requests": []}
