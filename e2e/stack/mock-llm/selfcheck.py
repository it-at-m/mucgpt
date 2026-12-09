"""Self-check for the mock LLM: uv run --with fastapi==0.162.2 --with httpx==0.28.1 python selfcheck.py"""

import ast
import json
from pathlib import Path

from app import DEFAULT_TITLE_ARGS, REGENERATION_MARKER, app
from fastapi.testclient import TestClient

client = TestClient(app)


def check_regeneration_marker_contract() -> None:
    """The mock keys its keep-title default on a string that the core's
    chat-title prompt must compose; drift on either side would silently rename
    chats a test never registered. Verify the marker inside the prompt
    builder's own source (a file-wide search would survive a change that only
    leaves the marker in a stray comment)."""
    router_path = (
        Path(__file__).resolve().parents[3]
        / "mucgpt-core-service"
        / "app"
        / "api"
        / "routers"
        / "generation_router.py"
    )
    if not router_path.is_file():
        print(
            f"WARNING: {router_path} not found (moved, renamed, or this script runs "
            "outside a repo checkout). The title-regeneration marker contract check "
            f"was skipped; the mock's keep-title default may silently drift from the "
            "core chat-title prompt."
        )
        return
    tree = ast.parse(router_path.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
            and node.name == "_build_chat_title_user_content"
        ):
            body = (
                ast.get_source_segment(router_path.read_text(encoding="utf-8"), node)
                or ""
            )
            if REGENERATION_MARKER in body:
                return
            raise AssertionError(
                f"generation_router.py::_build_chat_title_user_content no longer "
                f"composes the title-regeneration marker {REGENERATION_MARKER!r}: "
                "update REGENERATION_MARKER in e2e/stack/mock-llm/app.py or the "
                "'Current chat title' section header in "
                "generation_router.py::_build_chat_title_user_content, then rerun "
                "this selfcheck."
            )
    raise AssertionError(
        "generation_router.py no longer defines _build_chat_title_user_content; "
        "the mock's title-regeneration handling needs re-adaptation."
    )


check_regeneration_marker_contract()


def post_chat(body: dict) -> dict:
    return client.post("/v1/chat/completions", json=body).json()


def assert_eq(actual, expected, label: str) -> None:
    assert actual == expected, f"{label}: {actual!r} != {expected!r}"


# default draft (non-streaming, no tools)
response = post_chat({"model": "m", "messages": [{"role": "user", "content": "x"}]})
assert_eq(response["choices"][0]["finish_reason"], "stop", "draft finish")
assert "Mock-Assistent" in response["choices"][0]["message"]["content"], "draft content"

# token scenario: tool call step, then reply step, repeat when exhausted
token = "00000000-0000-0000-0000-000000000001"
client.post(
    "/admin/scenarios",
    json={
        "token": token,
        "steps": [
            {"toolCall": {"name": "summarize", "args": {"input": "hallo"}}},
            {"text": "Fertig zusammengefasst."},
        ],
    },
)
chat_with_token = {
    "model": "m",
    "messages": [{"role": "user", "content": f"Frage ({token})"}],
}

response = post_chat(chat_with_token)
message = response["choices"][0]["message"]
assert_eq(response["choices"][0]["finish_reason"], "tool_calls", "step1 finish")
assert_eq(message["tool_calls"][0]["function"]["name"], "summarize", "step1 tool name")
assert_eq(
    json.loads(message["tool_calls"][0]["function"]["arguments"]),
    {"input": "hallo"},
    "step1 args",
)

response = post_chat(chat_with_token)
assert_eq(
    response["choices"][0]["message"]["content"],
    "Fertig zusammengefasst.",
    "step2 reply",
)

response = post_chat(chat_with_token)
assert_eq(
    response["choices"][0]["message"]["content"],
    "Fertig zusammengefasst.",
    "exhausted repeats last",
)

# structured output: token-keyed override; second registration must not wipe
# the token's steps; token without structured registration falls back to default
structured_request = {
    "model": "m",
    "messages": [{"role": "user", "content": f"Titel für ({token})"}],
    "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
}
client.post(
    "/admin/scenarios",
    json={
        "token": token,
        "structured": {"decision": "new_title", "title": "Einwohner-München"},
    },
)
response = post_chat(structured_request)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    {"decision": "new_title", "title": "Einwohner-München"},
    "structured token override",
)
response = post_chat(chat_with_token)
assert_eq(
    response["choices"][0]["message"]["content"],
    "Fertig zusammengefasst.",
    "steps survive structured registration",
)

response = post_chat(
    {"model": "m", "tools": [{"function": {"name": "_UnknownSchema"}}]}
)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    DEFAULT_TITLE_ARGS,
    "structured default without token",
)

# a registered token without structured args also falls back to the default
other_token = "00000000-0000-0000-0000-000000000002"
client.post("/admin/scenarios", json={"token": other_token, "steps": [{"text": "x"}]})
response = post_chat(
    {
        "model": "m",
        "messages": [{"role": "user", "content": f"Titel für ({other_token})"}],
        "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
    }
)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    DEFAULT_TITLE_ARGS,
    "structured default with tokenless steps",
)

# json-mode structured output (langchain default protocol): token-keyed args
# are returned as the message content JSON, name-keyed args serve tokenless
# background calls (e.g. compliance), token wins over name
JSON_MODE_TITLE = {"decision": "new_title", "title": "Journalclub-Bescheid"}
client.post(
    "/admin/scenarios",
    json={"token": token, "structured": JSON_MODE_TITLE},
)
client.post(
    "/admin/scenarios",
    json={
        "name": "_ComplianceVerdictResponse",
        "structured": {"verdict": "passed"},
    },
)


def json_mode_request(content: str, schema_name: str) -> dict:
    return {
        "model": "m",
        "messages": [{"role": "user", "content": content}],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": schema_name, "schema": {}},
        },
    }


response = post_chat(json_mode_request(f"Titel für ({token})", "_ChatTitleDecision"))
assert_eq(
    response["choices"][0]["message"]["content"],
    json.dumps(JSON_MODE_TITLE, ensure_ascii=False),
    "json mode token args",
)
assert_eq(response["choices"][0]["finish_reason"], "stop", "json mode finish")

response = post_chat(
    json_mode_request("Prüfe diesen Bescheid", "_ComplianceVerdictResponse")
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    {"verdict": "passed"},
    "json mode name args",
)

response = post_chat(
    json_mode_request(
        f"Titel ({token}) with compliance context", "_ComplianceVerdictResponse"
    )
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    JSON_MODE_TITLE,
    "json mode token beats name",
)

response = post_chat(json_mode_request("Nichts registriert", "_Unknown"))
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    DEFAULT_TITLE_ARGS,
    "json mode default",
)

# flat response_format (json_object quirk) still resolves the name
client.post(
    "/admin/scenarios",
    json={"name": "FlatSchema", "structured": {"flat": True}},
)
response = post_chat(
    {
        "model": "m",
        "messages": [{"role": "user", "content": "x"}],
        "response_format": {"type": "json_object", "name": "FlatSchema"},
    }
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    {"flat": True},
    "json mode flat name",
)

# streaming shape (default chat text): SSE chunks + usage + [DONE]
stream = client.post(
    "/v1/chat/completions",
    json={"model": "m", "stream": True, "messages": [{"role": "user", "content": "x"}]},
)
body = stream.text
assert body.startswith("data: "), "sse prefix"
assert '"finish_reason":"stop"' in body.replace(" ", ""), "stream stop"
assert '"usage"' in body.replace(" ", ""), "stream usage"
assert body.rstrip().endswith("data: [DONE]"), "stream done"

# streaming with token streams the registered text (reassemble SSE chunks)
stream = client.post("/v1/chat/completions", json={**chat_with_token, "stream": True})
streamed = "".join(
    chunk["choices"][0]["delta"].get("content", "")
    for line in stream.text.splitlines()
    if line.startswith('data: {"')
    for chunk in [json.loads(line[len("data: ") :])]
    if chunk["choices"]
)
assert "Fertig zusammengefasst." in streamed, f"stream token text: {streamed!r}"

# multi-turn: the newest user message decides the turn's token
second_token = "00000000-0000-0000-0000-000000000003"
client.post(
    "/admin/scenarios",
    json={"token": second_token, "steps": [{"text": "Zweite Antwort."}]},
)
conversation = [
    {"role": "user", "content": f"Erste Frage ({token})"},
    {"role": "assistant", "content": "Fertig zusammengefasst."},
    {"role": "user", "content": f"Zweite Frage ({second_token})"},
]
stream = client.post(
    "/v1/chat/completions",
    json={"model": "m", "stream": True, "messages": conversation},
)
streamed = "".join(
    chunk["choices"][0]["delta"].get("content", "")
    for line in stream.text.splitlines()
    if line.startswith('data: {"')
    for chunk in [json.loads(line[len("data: ") :])]
    if chunk["choices"]
)
assert "Zweite Antwort." in streamed, f"multi-turn newest token: {streamed!r}"

# tool continuation: no newer user message, the original token still applies
continuation = [
    {"role": "user", "content": f"Erste Frage ({token})"},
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
    json={"model": "m", "stream": True, "messages": continuation},
)
streamed = "".join(
    chunk["choices"][0]["delta"].get("content", "")
    for line in stream.text.splitlines()
    if line.startswith('data: {"')
    for chunk in [json.loads(line[len("data: ") :])]
    if chunk["choices"]
)
assert "Fertig zusammengefasst." in streamed, f"tool continuation token: {streamed!r}"

# one-shot atomic registration: token + steps + structured in a single POST
# (the expectChatTurn fixture path)
turn_token = "00000000-0000-0000-0000-000000000004"
TURN_STEPS = [{"text": "Einmalige Registrierung."}]
TURN_TITLE = {"decision": "new_title", "title": "Atomic-Turn"}
client.post(
    "/admin/scenarios",
    json={"token": turn_token, "steps": TURN_STEPS, "structured": TURN_TITLE},
)
response = post_chat(
    {"model": "m", "messages": [{"role": "user", "content": f"Frage ({turn_token})"}]}
)
assert_eq(
    response["choices"][0]["message"]["content"],
    "Einmalige Registrierung.",
    "atomic turn steps",
)
structured_request_turn = {
    "model": "m",
    "messages": [{"role": "user", "content": f"Titel für ({turn_token})"}],
    "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
}
response = post_chat(structured_request_turn)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    TURN_TITLE,
    "atomic turn structured args",
)

# regeneration title decision: the prompt embeds the previous turn first and
# the current turn last, so the CURRENT token must win (rightmost occurrence),
# not registration order
PREV_TOKEN = "00000000-0000-0000-0000-000000000005"
CURR_TOKEN = "00000000-0000-0000-0000-000000000006"
client.post(
    "/admin/scenarios",
    json={
        "token": PREV_TOKEN,
        "steps": [{"text": "Vorherige Antwort."}],
        "structured": {"decision": "new_title", "title": "Alter Titel"},
    },
)
client.post(
    "/admin/scenarios",
    json={
        "token": CURR_TOKEN,
        "steps": [{"text": "Neue Antwort."}],
        "structured": {"decision": "new_title", "title": "Neuer Titel"},
    },
)
regeneration_messages = [
    {
        "role": "user",
        "content": (
            "User message:\n"
            f"Vorherige Frage ({PREV_TOKEN})\n\n"
            "Assistant answer:\nVorherige Antwort.\n\n"
            "Current chat title:\nAlter Titel\n\n"
            "Decide whether the current title still fits.\n\n"
            "User message:\n"
            f"Neue Frage ({CURR_TOKEN})\n\n"
            "Assistant answer:\nNeue Antwort.\n"
        ),
    }
]
response = post_chat(
    {
        "model": "m",
        "messages": regeneration_messages,
        "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
    }
)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    {"decision": "new_title", "title": "Neuer Titel"},
    "regeneration prefers the current turn's token",
)

# unregistered regeneration request keeps the current title (stable by
# default), while an unregistered first title generation still proposes the
# canned rename
response = post_chat(
    {
        "model": "m",
        "messages": [
            {
                "role": "user",
                "content": "User message:\nFrage (keine-token)\n\nCurrent chat title:\nAlter Titel",
            }
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "_ChatTitleDecision", "schema": {}},
        },
    }
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    {"decision": "keep_title", "title": None},
    "unregistered regeneration keeps title",
)
response = post_chat(
    {
        "model": "m",
        "messages": [
            {"role": "user", "content": "Frage ganz ohne Titel-Vergangenheit"}
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "_ChatTitleDecision", "schema": {}},
        },
    }
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    DEFAULT_TITLE_ARGS,
    "unregistered first title proposes rename",
)

# the marker counts only as a section header: a first question merely
# mentioning the phrase stays on the first-title path
response = post_chat(
    {
        "model": "m",
        "messages": [
            {
                "role": "user",
                "content": "Erkläre mir den Abschnitt Current chat title: aus der E2E-Doku",
            }
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "_ChatTitleDecision", "schema": {}},
        },
    }
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    DEFAULT_TITLE_ARGS,
    "inline marker mention stays first-title",
)

# unregistered second chat turn: only the newest user message decides, so the
# turn-1 registration must not replay for an unregistered follow-up question
stream = client.post(
    "/v1/chat/completions",
    json={
        "model": "m",
        "stream": True,
        "messages": [
            {"role": "user", "content": f"Erste Frage ({token})"},
            {"role": "assistant", "content": "Fertig zusammengefasst."},
            {"role": "user", "content": "Unregistrierte Folgefrage"},
        ],
    },
)
streamed = "".join(
    chunk["choices"][0]["delta"].get("content", "")
    for line in stream.text.splitlines()
    if line.startswith('data: {"')
    for chunk in [json.loads(line[len("data: ") :])]
    if chunk["choices"]
)
assert "Fertig zusammengefasst." not in streamed, (
    f"unregistered turn replayed: {streamed!r}"
)
assert "Mock-Antwort des E2E-Test-LLM" in streamed, (
    f"unregistered turn default: {streamed!r}"
)

# structured scoping: a regeneration prompt composed from an older turn only
# (current turn unregistered) must not rename with the old registration
regeneration_only_prev = [
    {
        "role": "user",
        "content": (
            "User message:\n"
            f"Erste Frage ({token})\n\n"
            "Assistant answer:\nFertig zusammengefasst.\n\n"
            "Current chat title:\nAlter Titel\n\n"
            "Decide whether the current title still fits.\n\n"
            "User message:\n"
            "Neue Frage ohne Token\n\n"
            "Assistant answer:\nNeue Antwort.\n"
        ),
    }
]
response = post_chat(
    {
        "model": "m",
        "messages": regeneration_only_prev,
        "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
    }
)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    {"decision": "keep_title", "title": None},
    "structured scoping: old token's args not replayed",
)

# token-keyed compliance decisions (the expectCompliance fixture contract):
# every structured compliance call whose messages contain the token gets the
# registered verdict, regardless of schema
compliance_token = "00000000-0000-0000-0000-000000000007"
client.post(
    "/admin/scenarios",
    json={"token": compliance_token, "structured": {"verdict": "passed"}},
)
response = post_chat(
    json_mode_request(
        f"Here is the system prompt to be evaluated:\nBEGIN ASSISTANT SYSTEM PROMPT\n[Bescheidhilfe (mock: {compliance_token})]\nEND ASSISTANT SYSTEM PROMPT",
        "_ComplianceVerdictResponse",
    )
)
assert_eq(
    json.loads(response["choices"][0]["message"]["content"]),
    {"verdict": "passed"},
    "token-keyed compliance verdict",
)

# registration guard: structured without token or schema name is rejected,
# and a rejected update leaves both registries untouched
before = client.get("/admin/scenarios").json()
response = client.post(
    "/admin/scenarios",
    json={"structured": {"verdict": "passed"}},
)
assert_eq(response.status_code, 400, "structured without key rejected")
assert_eq(
    client.get("/admin/scenarios").json(),
    before,
    "rejected registration changes nothing",
)

# admin listing + delete
listing = client.get("/admin/scenarios").json()
assert token in listing["tokens"], "listing tokens"
client.delete(f"/admin/scenarios/{token}")
assert token not in client.get("/admin/scenarios").json()["tokens"], "delete"

print("fake-llm selfcheck OK")
