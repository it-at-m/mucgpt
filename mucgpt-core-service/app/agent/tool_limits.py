from collections.abc import Mapping
from typing import Annotated, Any, NotRequired, cast

from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain.agents.middleware.tool_call_limit import ToolCallLimitState
from langchain.agents.middleware.types import AgentState, PrivateStateAttr
from langchain.tools.tool_node import ToolCallRequest
from langchain_core.messages import AIMessage, ToolCall
from langchain_core.tools import BaseTool

DEFAULT_TOOL_RUN_LIMIT = 10


class ToolRunLimitState(AgentState):
    thread_tool_call_count: NotRequired[Annotated[dict[str, int], PrivateStateAttr]]
    run_tool_call_count: NotRequired[Annotated[dict[str, int], PrivateStateAttr]]


class ToolRunLimitMiddleware(ToolCallLimitMiddleware):
    """Use LangChain's limiter with a budget that survives approval pauses."""

    # Same fields as LangChain's schema, with the run counter checkpointed.
    state_schema = cast(type[ToolCallLimitState], ToolRunLimitState)

    def before_agent(self, state, runtime):
        # This entry hook runs for a new turn, but is skipped on Command(resume=...).
        return {"run_tool_call_count": {}}

    async def abefore_agent(self, state, runtime):
        return self.before_agent(state, runtime)

    def within_budget(self, request: ToolCallRequest) -> bool:
        """Approval predicate: interrupt only for calls this limiter lets through.

        Approval interrupts run before this limiter's after_model hook, so
        without it the user would approve calls that are then blocked.
        """
        return self.allows(request.state, request.tool_call)

    def allows(self, state: Mapping[str, Any], tool_call: ToolCall) -> bool:
        """Mirror after_model's decision for one call of the latest AI message."""
        last_ai_message = next(
            (m for m in reversed(state["messages"]) if isinstance(m, AIMessage)),
            None,
        )
        if last_ai_message is None:
            return True
        count_key = self.tool_name or "__all__"
        _allowed, blocked, _thread, _run = self._separate_tool_calls(
            last_ai_message.tool_calls,
            state.get("thread_tool_call_count", {}).get(count_key, 0),
            state.get("run_tool_call_count", {}).get(count_key, 0),
        )
        return tool_call["id"] not in {call["id"] for call in blocked}


class MultiToolRunLimitMiddleware(ToolCallLimitMiddleware):
    """Apply independent per-run limits through one visible middleware hook."""

    state_schema = cast(type[ToolCallLimitState], ToolRunLimitState)

    def __init__(self, tool_limits: Mapping[str, int], *, middleware_name: str):
        if not tool_limits:
            raise ValueError("At least one tool run limit is required")
        # The parent requires one limit to initialize its middleware machinery;
        # each actual limit is enforced by a per-tool helper below.
        super().__init__(run_limit=1)
        self.tool_limits = dict(tool_limits)
        self.middleware_name = middleware_name
        self._limiters = {
            name: ToolCallLimitMiddleware(tool_name=name, run_limit=limit)
            for name, limit in self.tool_limits.items()
        }

    @property
    def name(self) -> str:
        return self.middleware_name

    def before_agent(self, state, runtime):
        return {"run_tool_call_count": {}}

    async def abefore_agent(self, state, runtime):
        return self.before_agent(state, runtime)

    def after_model(self, state, runtime) -> dict[str, Any] | None:
        last_ai_message = next(
            (
                m
                for m in reversed(state.get("messages", []))
                if isinstance(m, AIMessage)
            ),
            None,
        )
        if last_ai_message is None or not last_ai_message.tool_calls:
            return None

        thread_counts = dict(state.get("thread_tool_call_count", {}))
        run_counts = dict(state.get("run_tool_call_count", {}))
        blocked_messages = []
        matched_call = False

        for tool_call in last_ai_message.tool_calls:
            limiter = self._limiters.get(tool_call["name"])
            if limiter is None:
                continue
            matched_call = True
            result = limiter.after_model(
                {
                    "messages": [AIMessage(content="", tool_calls=[tool_call])],
                    "thread_tool_call_count": thread_counts,
                    "run_tool_call_count": run_counts,
                },
                runtime,
            )
            if result is None:
                continue
            thread_counts = result.get("thread_tool_call_count", thread_counts)
            run_counts = result.get("run_tool_call_count", run_counts)
            blocked_messages.extend(result.get("messages", []))

        if not matched_call:
            return None
        updates: dict[str, Any] = {
            "thread_tool_call_count": thread_counts,
            "run_tool_call_count": run_counts,
        }
        if blocked_messages:
            updates["messages"] = blocked_messages
        return updates

    async def aafter_model(self, state, runtime):
        return self.after_model(state, runtime)

    def within_budget(self, request: ToolCallRequest) -> bool:
        return self.allows(request.state, request.tool_call)

    def allows(self, state: Mapping[str, Any], tool_call: ToolCall) -> bool:
        limiter = self._limiters.get(tool_call["name"])
        if limiter is None:
            return True
        last_ai_message = next(
            (m for m in reversed(state["messages"]) if isinstance(m, AIMessage)),
            None,
        )
        if last_ai_message is None:
            return True
        count_key = tool_call["name"]
        _allowed, blocked, _thread, _run = limiter._separate_tool_calls(
            last_ai_message.tool_calls,
            state.get("thread_tool_call_count", {}).get(count_key, 0),
            state.get("run_tool_call_count", {}).get(count_key, 0),
        )
        return tool_call["id"] not in {call["id"] for call in blocked}


def tool_run_limit_middleware(
    tools: list[BaseTool],
) -> dict[str, ToolRunLimitMiddleware]:
    # One limiter per name: duplicate middleware names fail agent creation, so
    # tools sharing a name (e.g. from two MCP sources) share the strictest limit.
    limits: dict[str, int] = {}
    for tool in tools:
        metadata = tool.metadata or {}
        limit = metadata.get("run_limit", DEFAULT_TOOL_RUN_LIMIT)
        if limit is not None:
            existing_limit = limits.get(tool.name)
            limits[tool.name] = (
                limit if existing_limit is None else min(limit, existing_limit)
            )
    return {
        name: ToolRunLimitMiddleware(tool_name=name, run_limit=limit)
        for name, limit in limits.items()
    }
