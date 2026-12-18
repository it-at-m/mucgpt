from __future__ import annotations

from hashlib import sha256
from typing import Any

from langchain.agents.middleware import ModelRequest, ModelResponse
from langchain_core.messages import AIMessage
from langchain_core.tools import BaseTool

from agent.tools.approval import requires_approval
from config.settings import get_mcp_settings

TOOL_PROVENANCE_METADATA_KEY = "mucgpt_tool_provenance"


def tool_identity(tool: BaseTool) -> dict[str, str] | None:
    """Return the non-secret identity of a tool, or None when it is ambiguous."""
    metadata = tool.metadata or {}
    source_id = metadata.get("mcp_source")
    if source_id is None:
        if "mcp" in metadata:
            return None
        return {"kind": "tool", "name": tool.name}
    if not isinstance(source_id, str):
        return None

    source = (get_mcp_settings().sources or {}).get(source_id)
    if source is None:
        return None

    # Never put an MCP URL (which can contain query-string credentials) in a
    # checkpoint. The digest binds an approval to the configured destination.
    endpoint_digest = sha256(source.url.encode("utf-8")).hexdigest()
    return {
        "kind": "mcp",
        "name": tool.name,
        "source_id": source_id,
        "endpoint_sha256": endpoint_digest,
    }


def tool_identity_for_name(
    tools: list[BaseTool], tool_name: str
) -> dict[str, str] | None:
    """Resolve a unique registered tool identity; duplicate names are unsafe."""
    matches = [tool for tool in tools if tool.name == tool_name]
    if len(matches) != 1:
        return None
    return tool_identity(matches[0])


def record_tool_provenance(
    request: ModelRequest, response: ModelResponse
) -> ModelResponse:
    """Tag model tool calls before HITL middleware checkpoints their interrupt."""
    if not isinstance(response, ModelResponse):
        return response
    tools = [tool for tool in (request.tools or []) if isinstance(tool, BaseTool)]
    result = list(response.result)
    changed = False

    for index, message in enumerate(result):
        if not isinstance(message, AIMessage) or not message.tool_calls:
            continue

        entries: list[dict[str, Any]] = []
        for call in message.tool_calls:
            matches = [
                tool for tool in tools if tool.name == str(call.get("name") or "")
            ]
            if len(matches) == 1:
                if requires_approval(matches[0]):
                    entries.append(
                        {
                            "id": call.get("id"),
                            "identity": tool_identity(matches[0]),
                        }
                    )
            elif any(requires_approval(tool) for tool in matches):
                # A duplicate name cannot prove which registered tool is approved.
                entries.append({"id": call.get("id"), "identity": None})

        if not entries:
            continue
        metadata = {
            **message.response_metadata,
            TOOL_PROVENANCE_METADATA_KEY: entries,
        }
        result[index] = message.model_copy(update={"response_metadata": metadata})
        changed = True

    if not changed:
        return response
    return ModelResponse(
        result=result, structured_response=response.structured_response
    )


def get_tool_identity_for_call(
    message: AIMessage, tool_call_id: Any
) -> dict[str, str] | None:
    """Read exactly one server-recorded identity for a checkpointed call."""
    if not isinstance(tool_call_id, str) or not tool_call_id:
        return None
    entries = message.response_metadata.get(TOOL_PROVENANCE_METADATA_KEY)
    if not isinstance(entries, list):
        return None

    matching_entries = [
        entry
        for entry in entries
        if isinstance(entry, dict) and entry.get("id") == tool_call_id
    ]
    if len(matching_entries) != 1:
        return None
    identity = matching_entries[0].get("identity")
    if not isinstance(identity, dict) or any(
        not isinstance(key, str) or not isinstance(value, str)
        for key, value in identity.items()
    ):
        return None
    return identity
