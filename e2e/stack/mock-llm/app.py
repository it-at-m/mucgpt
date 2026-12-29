"""Deterministic OpenAI-compatible mock LLM for the E2E suite.

Replaces the real LLM provider inside the compose network. The full MUCGPT
chain (frontend -> gateway -> core -> assistant service) stays real; only the
outbound model endpoint is faked.

Dispatch (first match wins):
1. Non-streaming request with `response_format` (langchain structured-output
   JSON mode, e.g. chat-title, compliance) -> the parsed JSON object in
   message.content; args come from the current turn's token (the prompt
   region of the last "User message:" section), else from the schema name,
   else the phase default: "keep_title" for title regeneration requests
   (they embed "Current chat title:"), "new_title" with a canned title for
   first title generations.
2. Non-streaming request with `tools` (function-calling protocol) -> same
   precedence as 1, the tool function name takes the schema name's place.
3. Chat requests: the newest user message selects the turn (an unregistered
   follow-up question gets the default answer, it never replays an older
   turn's registration); the token's scripted steps are consumed in order
   (optional tool call, then text); the last step repeats when exhausted.
4. Streaming without token -> default chat text.
5. Non-streaming without token -> default markdown (assistant drafts).

Tests register scenarios at runtime via POST /admin/scenarios, keyed by a
random UUID that the test embeds in its chat message; UUIDs make parallel
tests collision-proof even with identical wording. When several tokens
appear in one message (title prompts compose previous turns first, current
turn last), the rightmost occurrence wins. Schema-name-keyed structured
responses ("structured" under a "name") serve background calls that carry no
token, e.g. compliance checks; those registrations are global, so register
and use them within a single test.
"""

import json
import logging
import time
from collections import deque
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

logger = logging.getLogger("fake-llm")
logging.basicConfig(level=logging.INFO)

app = FastAPI()

DEFAULT_CHAT_TEXT = "Dies ist eine Mock-Antwort des E2E-Test-LLM."
DEFAULT_DRAFT_TEXT = "# Mock-Assistent\n\nErsetzt die echte Modellantwort in E2E-Tests."

# token -> deque of steps; a step is {"text": str} and/or {"toolCall": {...}}
scenarios: dict[str, deque[dict[str, Any]]] = {}
# token -> structured-output args for requests whose messages contain the
# token (used for per-chat title generation)
structured_by_token: dict[str, dict[str, Any]] = {}
# schema name -> structured-output args for tokenless structured requests
# (e.g. compliance checks); langchain sends the schema name inside
# response_format.json_schema.name
structured_by_name: dict[str, dict[str, Any]] = {}

# token -> recorded chat completions for that turn (one entry per model call:
# {"messages": ..., "tools": [...]}); lets e2e tests assert what the model
# actually saw, e.g. that a skill prompt was injected
requests_by_token: dict[str, list[dict[str, Any]]] = {}

# Defaults for unregistered structured title requests, by phase:
# first title generation gets the canned rename (a test that never registers
# notices the miss); a regeneration request (it embeds "Current chat title:")
# keeps the current title, because silently renaming a chat a test did not
# register breaks the chat-list assertions of parallel tests — stable by
# default.
DEFAULT_TITLE_ARGS = {"decision": "new_title", "title": "Mock-Titel"}
KEEP_TITLE_ARGS = {"decision": "keep_title", "title": None}

# The core's title-regeneration prompt embeds the current title under this
# heading; a first title generation has no such section. The heading is
# composed in mucgpt-core-service/app/api/routers/generation_router.py
# (_build_chat_title_user_content) — selfcheck.py verifies that this marker
# still matches that prompt text.
REGENERATION_MARKER = "Current chat title:"


def _title_default(messages: list[dict[str, Any]]) -> dict[str, Any]:
    # The marker counts only as a section header: the core composes
    # "Current chat title:\n<old title>" as its own "\n\n"-separated
    # paragraph. An ordinary question merely mentioning the phrase stays a
    # first-title request.
    return (
        KEEP_TITLE_ARGS if _has_regeneration_section(messages) else DEFAULT_TITLE_ARGS
    )


def _has_regeneration_section(messages: list[dict[str, Any]]) -> bool:
    return any(
        any(
            segment.startswith(REGENERATION_MARKER) for segment in content.split("\n\n")
        )
        for content in _content_strings(messages)
    )


def _content_strings(messages: list[dict[str, Any]]) -> list[str]:
    parts: list[str] = []
    for message in messages:
        content = message.get("content")
        if isinstance(content, str):
            parts.append(content)
        elif isinstance(content, list):
            parts.extend(
                str(item.get("text", "")) for item in content if isinstance(item, dict)
            )
    return parts


def _find_chat_token(messages: list[dict[str, Any]]) -> str | None:
    # Only the newest user message decides the chat turn: a multi-turn
    # conversation carries every turn's token in its history, so an
    # unregistered follow-up question must not replay an older turn's
    # registration. Tool continuations have no newer user message and still
    # resolve to that turn's token.
    for message in reversed(messages):
        if message.get("role") != "user":
            continue
        return _find_token_in("\n".join(_content_strings([message])))
    return None


def _current_turn_region(text: str) -> str:
    # Title prompts compose previous turns first and the current turn last,
    # each introduced by "User message:"; only the last such section decides.
    return text.rsplit("\n\nUser message:\n", 1)[-1]


def _find_title_token(messages: list[dict[str, Any]]) -> str | None:
    # Same within one composed prompt: the current turn's chunk wins; the
    # rightmost occurrence beats earlier ones regardless of registration
    # order.
    for message in reversed(messages):
        contents = "\n".join(_content_strings([message]))
        region = _current_turn_region(contents)
        candidates = [
            token
            for token in list(scenarios) + list(structured_by_token)
            if token and token in region
        ]
        if candidates:
            return max(candidates, key=region.rfind)
    return None


def _find_token_in(text: str) -> str | None:
    candidates = [
        token
        for token in list(scenarios) + list(structured_by_token)
        if token and token in text
    ]
    if not candidates:
        return None
    return max(candidates, key=text.rfind)


def _schema_name(response_format: dict[str, Any]) -> str | None:
    if schema := response_format.get("json_schema"):
        return schema.get("name")
    return response_format.get("name")


def _structured_args(
    messages: list[dict[str, Any]], token: str | None, schema_name: str | None
) -> dict[str, Any]:
    # Key presence instead of truthiness: an explicitly registered {} must be
    # served as configured; only an absent registration falls back.
    if token is not None and token in structured_by_token:
        return structured_by_token[token]
    if schema_name is not None and schema_name in structured_by_name:
        return structured_by_name[schema_name]
    return _title_default(messages)


def _usage(completion_tokens: int) -> dict[str, int]:
    return {
        "prompt_tokens": 10,
        "completion_tokens": completion_tokens,
        "total_tokens": 10 + completion_tokens,
    }


def _chunk(
    model: str, delta: dict[str, Any], finish_reason: str | None
) -> dict[str, Any]:
    return {
        "id": "chatcmpl-mock",
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": model,
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}],
    }


def _sse(model: str, payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


async def _stream_text(model: str, text: str) -> Response:
    chunks = [text[i : i + 20] for i in range(0, len(text), 20)] or [""]
    body = _sse(model, _chunk(model, {"role": "assistant", "content": ""}, None))
    for piece in chunks:
        body += _sse(model, _chunk(model, {"content": piece}, None))
    body += _sse(model, _chunk(model, {}, "stop"))
    body += _sse(
        model,
        {
            "id": "chatcmpl-mock",
            "object": "chat.completion.chunk",
            "created": int(time.time()),
            "model": model,
            "choices": [],
            "usage": _usage(len(chunks)),
        },
    )
    body += "data: [DONE]\n\n"
    return Response(body, media_type="text/event-stream")


async def _stream_tool_call(model: str, name: str, args: dict[str, Any]) -> Response:
    body = _sse(model, _chunk(model, {"role": "assistant", "content": ""}, None))
    body += _sse(
        model,
        _chunk(
            model,
            {
                "tool_calls": [
                    {
                        "index": 0,
                        "id": "call_mock",
                        "type": "function",
                        "function": {"name": name, "arguments": json.dumps(args)},
                    }
                ]
            },
            None,
        ),
    )
    body += _sse(model, _chunk(model, {}, "tool_calls"))
    body += "data: [DONE]\n\n"
    return Response(body, media_type="text/event-stream")


def _text_completion(model: str, text: str) -> dict[str, Any]:
    return {
        "id": "chatcmpl-mock",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
        "usage": _usage(len(text)),
    }


def _tool_call_completion(
    model: str, name: str, args: dict[str, Any]
) -> dict[str, Any]:
    return {
        "id": "chatcmpl-mock",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model,
        "choices": [
            {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_mock",
                            "type": "function",
                            "function": {"name": name, "arguments": json.dumps(args)},
                        }
                    ],
                },
                "finish_reason": "tool_calls",
            }
        ],
        "usage": _usage(len(name)),
    }


def _next_step(token: str) -> dict[str, Any]:
    steps = scenarios.get(token)
    if steps and len(steps) > 1:
        return steps.popleft()
    return steps[0] if steps else {}


@app.post("/v1/chat/completions")
async def chat_completions(request: Request) -> Response:
    body = await request.json()
    model = body.get("model", "mock-model")
    messages = body.get("messages", [])
    stream = bool(body.get("stream", False))
    tools = body.get("tools") or []
    response_format = body.get("response_format")

    # 1) structured JSON mode (langchain default protocol): the registered
    #    args object goes into message.content as JSON; token-keyed wins
    #    over schema-name-keyed
    if response_format and not stream:
        token = _find_title_token(messages)
        schema_name = _schema_name(response_format)
        args = _structured_args(messages, token, schema_name)
        logger.info(
            "json structured output (token=%s, schema=%s)",
            token[:8] if token else "-",
            schema_name,
        )
        return JSONResponse(
            _text_completion(model, json.dumps(args, ensure_ascii=False))
        )

    # 2) function-calling protocol: same precedence, the tool function name
    #    takes the schema name's place
    if tools and not stream:
        tool_name = tools[0].get("function", {}).get("name", "")
        token = _find_title_token(messages)
        args = _structured_args(messages, token, tool_name)
        logger.info(
            "structured output for %s (token=%s)",
            tool_name,
            token[:8] if token else "-",
        )
        return JSONResponse(_tool_call_completion(model, tool_name, args))

    # 3) token-registered scripted turn (newest user message decides; see
    #    _find_chat_token for the multi-turn rationale)
    token = _find_chat_token(messages)
    if token is not None:
        requests_by_token.setdefault(token, []).append(
            {"messages": messages, "tools": tools}
        )
        step = _next_step(token)
        logger.info("scenario %s (stream=%s)", token[:8], stream)
        tool_call = step.get("toolCall")
        if tool_call is not None:
            if stream:
                return await _stream_tool_call(
                    model, tool_call["name"], tool_call["args"]
                )
            return JSONResponse(
                _tool_call_completion(model, tool_call["name"], tool_call["args"])
            )
        text = step.get("text", DEFAULT_CHAT_TEXT)
        if stream:
            return await _stream_text(model, text)
        return JSONResponse(_text_completion(model, text))

    # 4) + 5) defaults: streaming chat text, non-streaming draft markdown
    text = DEFAULT_CHAT_TEXT if stream else DEFAULT_DRAFT_TEXT
    logger.info("default response (stream=%s)", stream)
    if stream:
        return await _stream_text(model, text)
    return JSONResponse(_text_completion(model, text))


@app.get("/v1/model/info")
async def model_info() -> dict[str, Any]:
    return {
        "max_input_tokens": 128000,
        "max_output_tokens": 16384,
        "description": "Mock model for E2E tests",
    }


@app.post("/admin/scenarios")
async def register_scenario(body: dict[str, Any]) -> dict[str, bool]:
    # Validate the whole payload before mutating either registry: a failed
    # combined update must not leave structured args next to old steps.
    token = body.get("token")
    name = body.get("name")
    structured_args = body.get("structured")
    steps = body.get("steps")

    if structured_args is not None and not isinstance(structured_args, dict):
        raise HTTPException(status_code=400, detail="structured must be an object")
    if steps is not None and not isinstance(steps, list):
        raise HTTPException(status_code=400, detail="steps must be a list")
    if token is not None and not isinstance(token, str):
        raise HTTPException(status_code=400, detail="token must be a string")
    if name is not None and not isinstance(name, str):
        raise HTTPException(status_code=400, detail="name must be a string")
    if token is not None and name is not None:
        raise HTTPException(
            status_code=400, detail="token and name are mutually exclusive"
        )
    if structured_args is not None and token is None and name is None:
        raise HTTPException(
            status_code=400, detail="structured requires a token or a schema name"
        )
    if token is None and structured_args is None:
        raise HTTPException(status_code=400, detail="token or structured is required")
    if name is not None and structured_args is None:
        raise HTTPException(status_code=400, detail="name requires structured")

    if structured_args is not None:
        if token is not None:
            structured_by_token[token] = structured_args
        elif name is not None:
            structured_by_name[name] = structured_args
    if token is not None:
        if steps is not None:
            scenarios[token] = deque(steps)
        else:
            scenarios.setdefault(token, deque())
    return {"ok": True}


@app.delete("/admin/scenarios/{token}")
async def delete_scenario(token: str) -> dict[str, bool]:
    scenarios.pop(token, None)
    structured_by_token.pop(token, None)
    requests_by_token.pop(token, None)
    return {"ok": True}


@app.get("/admin/requests/{token}")
async def get_recorded_requests(token: str) -> dict[str, Any]:
    return {"requests": requests_by_token.get(token, [])}


@app.get("/admin/scenarios")
async def list_scenarios() -> dict[str, Any]:
    return {
        "tokens": {token: len(steps) for token, steps in scenarios.items()},
        "structured": {
            "by_name": sorted(structured_by_name),
            "by_token": sorted(structured_by_token),
        },
    }
