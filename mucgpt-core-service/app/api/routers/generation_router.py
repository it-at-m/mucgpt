import asyncio
import re
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from langfuse import get_client, observe, propagate_attributes
from pydantic import BaseModel, Field, field_validator

from api.api_models import (
    AssistantDraftRequest,
    AssistantDraftResult,
    ChatCompletionMessage,
    ChatTitleRequest,
    ChatTitleResult,
)
from api.exception import llm_error_payload, payload_to_message
from config.settings import InternalTaskModelStrength, get_settings
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.llm_helpers import (
    get_internal_task_model,
    hash_user_id,
    invoke_internal_generation,
    invoke_internal_structured_generation,
    read_prompt_file_with_metadata,
)
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers

logger = getLogger()
router = APIRouter(prefix="/v1")


@observe(
    name="assistant-draft-part-generation",
    capture_input=False,
    capture_output=False,
)
async def _invoke_assistant_draft_part(
    *,
    model_name: str,
    temperature: float,
    messages: list[ChatCompletionMessage],
    user_info: AuthenticationResult,
    trace_tags: list[str],
    run_name: str,
    langfuse_prompt: Any | None = None,
) -> str:
    """Trace wrapper for assistant-draft sub-generations.

    Keeps the three parallel draft calls grouped under one parent endpoint trace.
    """

    return await invoke_internal_generation(
        model_name=model_name,
        temperature=temperature,
        messages=messages,
        user_info=user_info,
        trace_tags=trace_tags,
        run_name=run_name,
        langfuse_prompt=langfuse_prompt,
    )


def _normalize_chat_title(value: str) -> str:
    """Normalize a generated chat title to a short, readable form.

    Mirrors the previous frontend behavior to keep titles consistent.
    """

    max_words = 4
    max_length = 48

    # Basic cleanup and tokenization
    words = (
        value.replace('"', "")
        .replace("'", "")
        .translate({ord(c): " " for c in "!#$%&()*+,./:;<=>?@[]^_`{|}~"})
        .split()
    )

    words = [w for w in words if w]
    words = words[:max_words]

    title = " ".join(words)
    if len(title) > max_length:
        title = title[:max_length].rstrip()

    return title


_FENCE_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_INLINE_CODE = re.compile(r"(`+)[\s\S]*?\1")
_LINK_TITLE = r"[ \t]*(?:\"[^\"]*\"|'[^']*'|\([^)]*\))?[ \t]*"


def _closing_fence(line: str, fence: str) -> bool:
    indent = line[: len(line) - len(line.lstrip(" "))]
    if not re.fullmatch(r" {0,3}", indent):
        return False
    if not line.startswith(f"{indent}{fence}"):
        return False
    run_end = len(indent) + len(fence)
    while run_end < len(line) and line[run_end] == fence[0]:
        run_end += 1
    rest = line[run_end:]
    if fence[0] == "~":
        return re.fullmatch(r"\s*", rest) is not None
    return "`" not in rest


def _code_ranges(text: str) -> list[tuple[int, int]]:
    """Ranges that must stay verbatim: fenced blocks (CommonMark opener and
    closing rules, unterminated fences run to the end) and inline code spans
    with equal-length backtick runs, scanned only outside the fences so
    backticks never pair across a fence. Mirrors the frontend's
    collectVerbatimRanges in canvasHtmlWhitelist.ts."""
    ranges: list[tuple[int, int]] = []
    lines = text.split("\n")
    offset = 0
    index = 0
    while index < len(lines):
        open_match = _FENCE_OPEN.match(lines[index])
        # CommonMark: a backtick fence's info string must not contain backticks.
        opens_fence = open_match is not None and not (
            open_match.group(1)[0] == "`"
            and lines[index].find("`", open_match.end()) != -1
        )
        if not opens_fence:
            offset += len(lines[index]) + 1
            index += 1
            continue
        fence = open_match.group(1)
        end_line = len(lines) - 1
        for scan in range(index + 1, len(lines)):
            if _closing_fence(lines[scan], fence):
                end_line = scan
                break
        start = offset
        end = min(
            offset + sum(len(line) + 1 for line in lines[index : end_line + 1]),
            len(text),
        )
        ranges.append((start, end))
        offset = end
        index = end_line + 1
    free_segments: list[tuple[int, int]] = []
    cursor = 0
    for start, end in ranges:
        if cursor < start:
            free_segments.append((cursor, start))
        cursor = max(cursor, end)
    if cursor < len(text):
        free_segments.append((cursor, len(text)))
    for segment_start, segment_end in free_segments:
        for inline in _INLINE_CODE.finditer(text[segment_start:segment_end]):
            ranges.append(
                (segment_start + inline.start(), segment_start + inline.end())
            )
    ranges.sort()
    return ranges


def _strip_markdown_links(value: str) -> str:
    """Neutralize markdown link/image syntax in generated draft fields.

    Drafts can be shared and their description and system prompt are rendered
    as markdown in other users' browsers. Rendered links and images can
    exfiltrate data on display (issue #228). Unlike the chat/canvas render
    policy, drafts keep no clickable links at all: the fields are metadata
    seen outside an active conversation's approval context, so the strictest
    form is the safe one. Labels allow balanced brackets one level deep.
    Fenced and inline code stays untouched.
    """

    stripped: list[str] = []
    position = 0
    for range_start, range_end in _code_ranges(value):
        if position > range_start:  # already covered (code span inside a fence)
            continue
        if position < range_start:
            stripped.append(
                _strip_markdown_links_outside_code(value[position:range_start])
            )
        stripped.append(value[range_start:range_end])
        position = range_end
    if position < len(value):
        stripped.append(_strip_markdown_links_outside_code(value[position:]))
    return "".join(stripped)


def _strip_markdown_links_outside_code(value: str) -> str:
    value = re.sub(
        rf"!\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\([ \t]*(?:<[^>]*>|(?:[^()\s]|\([^()]*\))+)(?:{_LINK_TITLE})?\)",
        r"\1",
        value,
    )  # images
    value = re.sub(
        rf"\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\([ \t]*(?:<[^>]*>|(?:[^()\s]|\([^()]*\))+)(?:{_LINK_TITLE})?\)",
        r"\1",
        value,
    )  # inline links
    value = re.sub(r"\[([^\]]+)\]\[[^\]]*\]", r"\1", value)  # reference links
    value = re.sub(r"<((?:https?|mailto|xmpp):[^>\s]+)>", r"\1", value)  # autolinks
    value = re.sub(
        r"^\s*\[[^\]]+\]:[ \t]*(?:<[^\s>]*>|(?:[a-z][a-z0-9+.-]*:(?://)?\S+|/\S*|\.{1,2}/\S*)).*$",
        "",
        value,
        flags=re.MULTILINE | re.IGNORECASE,
    )  # link definitions (URL-like destinations only, never `[Policy]: text`)
    value = value.replace("](", "] ")  # no link adjacency must survive conversion
    return value


@router.post(
    "/generations/assistant-draft",
    summary="Generate an assistant draft from a prompt seed",
    description=(
        "Generate a complete assistant system prompt, title, and description from a short prompt seed. "
        "This endpoint performs only LLM-based text generation and does not persist data."
    ),
    response_model=AssistantDraftResult,
)
async def generate_assistant_draft(
    request: AssistantDraftRequest,
    user_info: AuthenticationResult = Depends(authenticate_user),
) -> AssistantDraftResult:
    """Generate a full assistant draft from a short prompt seed."""

    langfuse = get_client()
    trace_id = langfuse.create_trace_id()
    with langfuse.start_as_current_observation(
        name="assistant-draft-generation",
        input=request.prompt_seed,
        trace_context={"trace_id": trace_id},
    ) as observation:
        with propagate_attributes(
            user_id=hash_user_id(user_info.user_id),
            tags=["assistant-draft"],
            trace_name="assistant-draft-generation",
        ):
            settings = get_settings()

            try:
                model_name = get_internal_task_model(
                    settings, InternalTaskModelStrength.STRONG
                )
                system_prompt_system = read_prompt_file_with_metadata(
                    "assistant_systemprompt.md"
                )
                description_system = read_prompt_file_with_metadata(
                    "assistant_description.md"
                )
                title_system = read_prompt_file_with_metadata("assistant_name.md")

                base_user_content = "Funktion: " + request.prompt_seed

                generated_system_prompt, description, title = await asyncio.gather(
                    _invoke_assistant_draft_part(
                        model_name=model_name,
                        temperature=1.0,
                        messages=[
                            ChatCompletionMessage(
                                role="system", content=system_prompt_system.content
                            ),
                            ChatCompletionMessage(
                                role="user", content=base_user_content
                            ),
                        ],
                        user_info=user_info,
                        trace_tags=["assistant-draft", "system-prompt"],
                        run_name="assistant-draft-system-prompt",
                        langfuse_prompt=system_prompt_system.langfuse_prompt,
                    ),
                    _invoke_assistant_draft_part(
                        model_name=model_name,
                        temperature=1.0,
                        messages=[
                            ChatCompletionMessage(
                                role="system", content=description_system.content
                            ),
                            ChatCompletionMessage(
                                role="user", content=base_user_content
                            ),
                        ],
                        user_info=user_info,
                        trace_tags=["assistant-draft", "description"],
                        run_name="assistant-draft-description",
                        langfuse_prompt=description_system.langfuse_prompt,
                    ),
                    _invoke_assistant_draft_part(
                        model_name=model_name,
                        temperature=1.0,
                        messages=[
                            ChatCompletionMessage(
                                role="system", content=title_system.content
                            ),
                            ChatCompletionMessage(
                                role="user", content=base_user_content
                            ),
                        ],
                        user_info=user_info,
                        trace_tags=["assistant-draft", "title"],
                        run_name="assistant-draft-title",
                        langfuse_prompt=title_system.langfuse_prompt,
                    ),
                )

                result = AssistantDraftResult(
                    title=title,
                    description=_strip_markdown_links(description),
                    system_prompt=_strip_markdown_links(generated_system_prompt),
                )
                observation.update(output=result.model_dump())
                return result
            except Exception as e:  # pragma: no cover - integration
                logger.exception("Exception in /generations/assistant-draft")
                payload = llm_error_payload(ex=e, logger=logger)
                raise HTTPException(status_code=500, detail=payload_to_message(payload))


_TITLE_TURN_LIMIT = 2
_TITLE_MESSAGE_LIMIT = 2000


class _ChatTitleDecision(BaseModel):
    """Structured decision of the model about the chat title.

    Returning an explicit decision instead of a plain title prevents the model
    from accidentally "renaming" a title by rephrasing it, and lets the router
    skip persistence entirely when the title is kept.
    """

    decision: Literal["keep_title", "new_title"]
    title: str | None = Field(
        None,
        max_length=200,
        description=(
            'The new title, required when decision is "new_title"; '
            'must be null when decision is "keep_title".'
        ),
    )

    @field_validator("title")
    @classmethod
    def _limit_title_length(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if len(stripped.split()) > 4:
            raise ValueError("The title must not exceed 4 words")
        return stripped


def _truncate_title_text(value: str) -> str:
    """Bound the length of a single message inside the title prompt."""

    text = value.strip()
    if len(text) <= _TITLE_MESSAGE_LIMIT:
        return text
    return f"{text[:_TITLE_MESSAGE_LIMIT]} …"


def _build_chat_title_user_content(request: ChatTitleRequest) -> str:
    """Assemble the user content for chat title generation.

    When a current title is supplied (title regeneration), the model decides
    between keeping it and proposing a new one.
    """

    parts: list[str] = []
    if request.system_message:
        parts.append(f"System prompt:\n{_truncate_title_text(request.system_message)}")
    if request.current_title:
        parts.append(
            "Current chat title:\n"
            f"{_truncate_title_text(request.current_title)}\n\n"
            "Decide whether the current chat title still fits the conversation "
            'below. Return decision "keep_title" with no title if it does. Only '
            'return decision "new_title" with a new title if the current one '
            "no longer fits the conversation."
        )
    for turn in (request.previous_turns or [])[-_TITLE_TURN_LIMIT:]:
        parts.append(f"User message:\n{_truncate_title_text(turn.query)}")
        parts.append(f"Assistant answer:\n{_truncate_title_text(turn.answer)}")
    parts.append(f"User message:\n{_truncate_title_text(request.query)}")
    parts.append(f"Assistant answer:\n{_truncate_title_text(request.answer)}")
    if request.language:
        parts.append(
            "Title language:\n"
            f"Write the chat title in the language with ISO 639 code "
            f'"{request.language}".'
        )
    return "\n\n".join(parts)


@router.post(
    "/generations/chat-title",
    summary="Generate a chat title from the last turn",
    description=(
        "Generate a short, descriptive chat title based on the latest user "
        "question and assistant answer. When a current title and prior turns are "
        "supplied, the model decides whether the existing title still fits."
    ),
    response_model=ChatTitleResult,
)
async def generate_chat_title(
    request: ChatTitleRequest,
    user_info: AuthenticationResult = Depends(authenticate_user),
) -> ChatTitleResult:
    """Generate and normalize a chat title from the last user/assistant turn."""

    langfuse = get_client()
    trace_id = langfuse.create_trace_id()
    with langfuse.start_as_current_observation(
        name="chat-title-generation",
        input={
            "query": request.query,
            "answer": request.answer,
            "current_title": request.current_title,
            "previous_turns": [
                turn.model_dump() for turn in (request.previous_turns or [])
            ]
            or None,
            "language": request.language,
        },
        trace_context={"trace_id": trace_id},
    ) as observation:
        with propagate_attributes(
            user_id=hash_user_id(user_info.user_id),
            tags=["chat-title", f"session_id:{request.conversation_id}"],
            trace_name="chat-title-generation",
        ):
            settings = get_settings()
            system_prompt = read_prompt_file_with_metadata("chat_title.md")

            messages: list[ChatCompletionMessage] = [
                ChatCompletionMessage(role="system", content=system_prompt.content),
                ChatCompletionMessage(
                    role="user", content=_build_chat_title_user_content(request)
                ),
            ]

            try:
                model_name = get_internal_task_model(
                    settings, InternalTaskModelStrength.WEAK
                )
                try:
                    decision = await invoke_internal_structured_generation(
                        model_name=model_name,
                        temperature=0.0,
                        messages=messages,
                        user_info=user_info,
                        trace_tags=["chat-title"],
                        run_name="chat-title-generation",
                        schema=_ChatTitleDecision,
                        langfuse_prompt=system_prompt.langfuse_prompt,
                    )
                except Exception:
                    # A failed or schema-violating structured response must never
                    # corrupt the title: fall back to keeping the current title,
                    # or to the normalized query when no title exists yet.
                    logger.warning(
                        "chat-title: structured generation failed; falling back",
                        exc_info=True,
                    )
                    decision = _ChatTitleDecision(
                        decision="keep_title" if request.current_title else "new_title",
                        title=None,
                    )

                keep_title = decision.decision == "keep_title" and request.current_title
                if keep_title:
                    # Nothing changed: skip persistence so any (also server-side)
                    # rename stays untouched.
                    normalized = request.current_title
                else:
                    normalized = _normalize_chat_title(decision.title or "")
                    should_persist = True
                    if not normalized:
                        if request.current_title:
                            # An unusable replacement must not overwrite a usable
                            # existing title or fall back to the current query.
                            normalized = request.current_title
                            should_persist = False
                        else:
                            normalized = (
                                _normalize_chat_title(request.query) or "New Chat"
                            )

                    # Persist the title, scoped to the requesting user. A False
                    # result means the conversation already exists and belongs to
                    # someone else.
                    if should_persist:
                        title_persisted = (
                            await PersistanceHelpers.set_chat_title_for_conversation(
                                conversation_id=request.conversation_id,
                                user_id=user_info.user_id,
                                title=normalized,
                            )
                        )
                        if not title_persisted:
                            logger.warning(
                                "chat-title: user %s may not set the title for conversation %s",
                                user_info.user_id,
                                request.conversation_id,
                            )
                            raise HTTPException(
                                status_code=403,
                                detail="Not allowed to modify this conversation",
                            )

                result = ChatTitleResult(title=normalized)
                observation.update(
                    output={**result.model_dump(), "decision": decision.decision}
                )
                return result
            except HTTPException:
                raise
            except Exception as e:  # pragma: no cover - integration
                logger.exception("Exception in /generations/chat-title")
                payload = llm_error_payload(ex=e, logger=logger)
                raise HTTPException(status_code=500, detail=payload_to_message(payload))
