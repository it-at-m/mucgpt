"""Deterministic OpenAI-compatible mock LLM for the E2E suite.

Replaces the real LLM provider inside the compose network. The full MUCGPT
chain (frontend -> gateway -> core -> assistant service) stays real; only the
outbound model endpoint is faked.

Dispatch (first match wins):
1. Non-streaming request with `tools`  -> structured output; the response is
   looked up by (substring of) the requested tool name, default is a canned
   chat-title decision.
2. Any message containing a registered token -> the token's scripted steps
   (optional tool call, then text), consumed in order; the last step repeats
   when exhausted.
3. Streaming without token -> default chat text.
4. Non-streaming without token -> default markdown (assistant drafts).

Tests register scenarios at runtime via POST /admin/scenarios, keyed by a
random UUID that the test embeds in its chat message; UUIDs make parallel
tests collision-proof even with identical wording.
"""

import json
import logging
import time
from collections import deque
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

logger = logging.getLogger("fake-llm")
logging.basicConfig(level=logging.INFO)

app = FastAPI()

DEFAULT_CHAT_TEXT = "Dies ist eine Mock-Antwort des E2E-Test-LLM."
DEFAULT_DRAFT_TEXT = "# Mock-Assistent\n\nErsetzt die echte Modellantwort in E2E-Tests."
DEFAULT_TITLE_ARGS = {"decision": "create", "title": "Mock-Titel"}

# token -> deque of steps; a step is {"text": str} and/or {"toolCall": {...}}
scenarios: dict[str, deque[dict[str, Any]]] = {}
# tool-name substring -> {"args": {...}} for structured-output requests
structured: dict[str, dict[str, Any]] = {}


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


def _find_token(messages: list[dict[str, Any]]) -> str | None:
    contents = "\n".join(_content_strings(messages))
    for token in scenarios:
        if token in contents:
            return token
    return None


def _find_structured_args(tool_name: str) -> dict[str, Any]:
    for key, entry in structured.items():
        if key in tool_name:
            return entry["args"]
    return DEFAULT_TITLE_ARGS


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
    steps = scenarios[token]
    if len(steps) > 1:
        return steps.popleft()
    return steps[0]


@app.post("/v1/chat/completions")
async def chat_completions(request: Request) -> Response:
    body = await request.json()
    model = body.get("model", "mock-model")
    messages = body.get("messages", [])
    stream = bool(body.get("stream", False))
    tools = body.get("tools") or []

    # 1) structured output (shape beats token: title prompts contain chat history)
    if tools and not stream:
        tool_name = tools[0].get("function", {}).get("name", "")
        args = _find_structured_args(tool_name)
        logger.info("structured output for %s", tool_name)
        return JSONResponse(_tool_call_completion(model, tool_name, args))

    # 2) token-registered scripted turn
    token = _find_token(messages)
    if token is not None:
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

    # 3) + 4) defaults: streaming chat text, non-streaming draft markdown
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
    if structured_entries := body.get("structured"):
        structured.update(structured_entries)
    if token := body.get("token"):
        scenarios[token] = deque(body.get("steps", []))
    return {"ok": True}


@app.delete("/admin/scenarios/{token}")
async def delete_scenario(token: str) -> dict[str, bool]:
    scenarios.pop(token, None)
    return {"ok": True}


@app.get("/admin/scenarios")
async def list_scenarios() -> dict[str, Any]:
    return {
        "tokens": {token: len(steps) for token, steps in scenarios.items()},
        "structured": sorted(structured),
    }
