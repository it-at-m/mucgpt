"""Self-check for the mock LLM: uv run --with fastapi==0.162.2 --with httpx==0.28.1 python selfcheck.py"""

import json

from app import DEFAULT_TITLE_ARGS, app
from fastapi.testclient import TestClient

client = TestClient(app)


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

# structured output: shape beats token, substring key match, default fallback
client.post(
    "/admin/scenarios",
    json={
        "structured": {
            "ChatTitleDecision": {
                "args": {"decision": "create", "title": "Einwohner-München"}
            }
        }
    },
)
structured_request = {
    "model": "m",
    "messages": [{"role": "user", "content": f"Titel für ({token})"}],
    "tools": [{"function": {"name": "_ChatTitleDecision", "parameters": {}}}],
}
response = post_chat(structured_request)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    {"decision": "create", "title": "Einwohner-München"},
    "structured registered",
)
response = post_chat(
    {"model": "m", "tools": [{"function": {"name": "_UnknownSchema"}}]}
)
assert_eq(
    json.loads(
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    ),
    DEFAULT_TITLE_ARGS,
    "structured default",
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

# admin listing + delete
listing = client.get("/admin/scenarios").json()
assert token in listing["tokens"], "listing tokens"
client.delete(f"/admin/scenarios/{token}")
assert token not in client.get("/admin/scenarios").json()["tokens"], "delete"

print("fake-llm selfcheck OK")
