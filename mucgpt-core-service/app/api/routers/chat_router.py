import asyncio
from collections.abc import AsyncGenerator
from contextlib import suppress
from typing import Annotated

from ag_ui.encoder import EventEncoder
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from langfuse import get_client, propagate_attributes
from pydantic import ValidationError
from redis.asyncio.lock import Lock
from redis.exceptions import LockError

from agent.agent_executor import build_resume_decisions
from api.ag_ui_input import (
    ParsedChatRequest,
    bind_media_parts,
    is_native_run_input,
    parse_run_agent_input,
    resume_payloads,
    supports_vision_for_model,
    to_chat_completion_request,
)
from api.api_models import (
    ApprovedImagesUpsertRequest,
    CanvasContentUpsertRequest,
    CanvasResponse,
    ChatCompletionMessage,
    ChatCompletionRequest,
    ChatTitleResult,
    ConversationAssistantRebindRequest,
    ConversationFavoriteRequest,
    ConversationMessage,
    ConversationMetadata,
    ConversationRenameRequest,
    ToolApprovalResumeEntry,
)
from api.exception import reraise_if_database_busy
from config.model_provider import ModelRegistry, ModelsConfigurationException
from config.settings import get_settings
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.cache import RedisCache
from core.conversation_run_lock import (
    CONVERSATION_RUN_LOCK_PREFIX as CONVERSATION_RUN_LOCK_PREFIX,
)
from core.conversation_run_lock import (
    CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS,
    CONVERSATION_RUN_LOCK_WAIT_SECONDS,
    create_conversation_run_lock,
)
from core.llm_helpers import hash_user_id
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers
from core.stream_cleanup import close_stream
from core.virtual_file_system_helper import get_documents_for_agent
from database.conversation_repo import ConversationRepository
from database.fenced_checkpointer import ConversationDeletedError
from init_app import init_agent

logger = getLogger()
router = APIRouter(prefix="/v1")

CANVAS_REVISIONS_MAX_BYTES = 512 * 1024


def get_temperature_from_request(request: ChatCompletionRequest) -> float:
    """Convert creativity to temperature based on the selected model.

    Args:
        request: The chat completion request

    Returns:
        The temperature value to use for the LLM call
    """
    # If creativity is provided, convert it to temperature based on the model
    if request.creativity:
        settings = get_settings()
        # Find the model configuration
        selected_model_name = request.model or settings.models[0].id
        model_config = next(
            (m for m in settings.models if m.id == selected_model_name), None
        )

        if model_config:
            try:
                return model_config.get_temperature_for_creativity(request.creativity)
            except ValueError:
                logger.warning(
                    f"Invalid creativity level '{request.creativity}', using default 'medium'"
                )
                return model_config.get_temperature_for_creativity("medium")
        else:
            # Model not found, use default mapping
            logger.warning(
                f"Model '{request.model}' not found in configuration, using default temperature mapping"
            )
            default_temps = {
                "low": 0.0,
                "medium": 0.5,
                "high": 1.0,
            }
            return default_temps.get(request.creativity, 0.5)

    # Fall back to temperature if provided (backward compatibility)
    if request.temperature is not None:
        return request.temperature

    # Default temperature
    return 0.5


async def get_messages_for_agent(
    request: ChatCompletionRequest, user_id: str
) -> list[ChatCompletionMessage]:
    """Authorize the conversation and pick the messages the agent receives.

    A stateless request (``persist=False``) runs on the full client history. A
    persisted conversation is seeded with the full history on its first turn so
    existing browser-held turns are retained; once state exists, only the newest
    user message is appended to avoid duplicating it. The system prompt is always
    passed along; the agent applies it per request and never stores it.
    Retired/foreign IDs are rejected. This prepares new turns, not replace/resume
    operations; local history edits do not rewind an existing checkpoint.
    """
    if not request.persist:
        return request.messages

    conversation_id = request.conversation_id
    if conversation_id is None:
        raise HTTPException(
            status_code=400,
            detail="conversation_id is required when persist is enabled.",
        )

    # Verify ownership without refreshing activity. The endpoint does that only
    # after the agent run completes successfully.
    authorized = await PersistanceHelpers.verify_user_in_conversation(
        user_id,
        conversation_id,
        request.assistant_id,
        refresh_activity=False,
    )
    if not authorized:
        raise HTTPException(
            status_code=403,
            detail=f"User {user_id} is not authorized to access conversation {conversation_id}",
        )

    if not await PersistanceHelpers.mark_retention_activity(user_id, conversation_id):
        raise HTTPException(status_code=403, detail="Conversation access denied")

    # The canvas is saved implicitly with every persisted turn. A truncated
    # canvas (editor document beyond the persistence limit) carries only the
    # beginning of the document: persisting it would silently destroy the tail,
    # so the stored copy is left untouched.
    if request.canvas is not None and not request.canvas.truncated:
        await PersistanceHelpers.upsert_canvas(
            conversation_id, request.canvas.content, user_id
        )

    if await PersistanceHelpers.has_checkpoint(conversation_id):
        # keep the current system prompt, the agent applies it per request so
        # changed assistant or custom prompts also reach existing chats
        system_messages = [m for m in request.messages if m.role == "system"]
        return [*system_messages, request.messages[-1]]
    return request.messages


async def _save_document_selection(
    request: ChatCompletionRequest,
    user_id: str,
    document_ids: list[str],
    document_names: dict[str, str] | None = None,
) -> None:
    """Save only validated selections for persisted, live owned conversations.

    The selection is saved on every persisted turn: the per-turn agent mount is
    built from the request field alone, while this record only restores the
    selection when the chat is reopened.
    """
    if not request.persist:
        return
    conversation_id = request.conversation_id
    # Omitted document_ids means "no document feature"; an explicitly empty list
    # means "detach all previously selected documents".
    if conversation_id is None:
        return
    if "document_ids" not in request.model_fields_set and not document_ids:
        return
    async with PersistanceHelpers._get_session_factory().begin() as session:
        if not await ConversationRepository(session).set_document_ids(
            user_id, conversation_id, document_ids, document_names
        ):
            raise HTTPException(status_code=403, detail="Conversation access denied")


@router.get(
    "/conversations",
    summary="List the caller's conversations",
    response_model=list[ConversationMetadata],
)
async def list_conversations(
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
    response: Response,
) -> list[ConversationMetadata]:
    """Return the authenticated user's conversations as metadata (no messages),
    most recently active first."""
    rows = await PersistanceHelpers.get_conversations_for_user(user_info.user_id)
    response.headers["Cache-Control"] = "no-store"
    return [ConversationMetadata(**row) for row in rows]


@router.get(
    "/conversations/{conversation_id}/messages",
    summary="Get conversation messages",
    response_model=list[ConversationMessage],
    response_model_exclude_defaults=True,
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def get_conversation_messages(
    conversation_id: str,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> list[ConversationMessage]:
    """Return the user/assistant chain from the conversation's latest checkpoint."""
    if not await PersistanceHelpers.is_user_in_conversation(
        user_info.user_id, conversation_id
    ):
        raise HTTPException(status_code=403, detail="Conversation access denied")

    try:
        messages = await PersistanceHelpers.get_conversation_messages(conversation_id)
    except ConversationDeletedError as exc:
        raise HTTPException(status_code=404, detail="Conversation not found") from exc
    if not messages:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return messages


@router.patch(
    "/conversations/{conversation_id}",
    summary="Rename conversation",
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def rename_conversation(
    conversation_id: str,
    request: ConversationRenameRequest,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> ChatTitleResult:
    """Persist a manual rename without creating or reviving conversations."""
    renamed = await PersistanceHelpers.rename_conversation(
        conversation_id, user_info.user_id, request.title
    )
    if not renamed:
        if await PersistanceHelpers.conversation_exists(conversation_id):
            raise HTTPException(status_code=403, detail="Conversation access denied")
        raise HTTPException(status_code=404, detail="Conversation not found")
    return ChatTitleResult(title=request.title)


@router.patch(
    "/conversations/{conversation_id}/assistant",
    summary="Re-bind conversation to an assistant",
    status_code=204,
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def rebind_conversation_assistant(
    conversation_id: str,
    request: ConversationAssistantRebindRequest,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> None:
    """Point an existing conversation's assistant association at another assistant.

    Used when chats move to a different assistant; never creates or revives
    conversations.
    """
    rebound = await PersistanceHelpers.set_conversation_assistant(
        conversation_id, user_info.user_id, request.assistant_id
    )
    if not rebound:
        if await PersistanceHelpers.conversation_exists(conversation_id):
            raise HTTPException(status_code=403, detail="Conversation access denied")
        raise HTTPException(status_code=404, detail="Conversation not found")


@router.put(
    "/conversations/{conversation_id}/favorite",
    summary="Set conversation favorite state",
    status_code=204,
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def put_conversation_favorite(
    conversation_id: str,
    request: ConversationFavoriteRequest,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> Response:
    """Persist whether the authenticated owner protects this conversation."""
    await _authorize_conversation_access(conversation_id, user_info.user_id)
    if not await PersistanceHelpers.set_favorite(
        user_info.user_id, conversation_id, request.favorite
    ):
        raise HTTPException(status_code=404, detail="Conversation not found")
    return Response(status_code=204)


@router.delete(
    "/conversations/{conversation_id}",
    summary="Delete conversation",
    status_code=204,
    responses={
        403: {"description": "Forbidden"},
        404: {"description": "Not found"},
        500: {"description": "Internal Server Error"},
    },
)
async def delete_conversation(
    conversation_id: str,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> None:
    """Return 204 after atomic erasure/retirement, including an owner's retry.

    Unknown IDs return 404, other owners receive 403, and cleanup failures return
    500 with the protected ownership row retained for retry. The conversation's
    canvas row (content plus revision rings) is cascaded inside the same
    transaction.
    """
    try:
        result = await PersistanceHelpers.erase_conversation(
            conversation_id, user_info.user_id
        )
    except Exception as e:
        reraise_if_database_busy(e)
        logger.exception(
            "Failed to delete checkpoint state for conversation %s", conversation_id
        )
        raise HTTPException(
            status_code=500, detail="Failed to delete conversation"
        ) from e

    if result == "missing":
        raise HTTPException(status_code=404, detail="Conversation not found")
    if result == "forbidden":
        raise HTTPException(status_code=403, detail="Conversation access denied")


async def _authorize_conversation_access(conversation_id: str, user_id: str) -> None:
    """404 for missing conversations, 403 for foreign ones."""
    if not await PersistanceHelpers.conversation_exists(conversation_id):
        raise HTTPException(status_code=404, detail="Conversation not found")
    if not await PersistanceHelpers.is_user_in_conversation(user_id, conversation_id):
        raise HTTPException(status_code=403, detail="Conversation access denied")


@router.put(
    "/conversations/{conversation_id}/approved-images",
    summary="Replace conversation approved image URLs",
    status_code=204,
    responses={
        403: {"description": "Forbidden"},
        404: {"description": "Not found"},
    },
)
async def put_conversation_approved_images(
    conversation_id: str,
    request: ApprovedImagesUpsertRequest,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> Response:
    """Wholesale-overwrite the image decision lists (max 100 each)."""
    await _authorize_conversation_access(conversation_id, user_info.user_id)
    if not await PersistanceHelpers.set_approved_images(
        user_info.user_id,
        conversation_id,
        request.approved_images,
        request.rejected_images,
    ):
        raise HTTPException(status_code=404, detail="Conversation not found")
    return Response(status_code=204)


@router.get(
    "/conversations/{conversation_id}/canvas",
    summary="Get conversation canvas",
    response_model=CanvasResponse,
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def get_conversation_canvas(
    conversation_id: str,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> CanvasResponse:
    """Return the canvas document stored for the conversation.

    An empty content means an empty canvas: the row can exist with empty
    content because revisions are stored before any document, and an open
    empty editor is a legitimate persisted state.
    """
    await _authorize_conversation_access(conversation_id, user_info.user_id)

    canvas = await PersistanceHelpers.get_canvas(conversation_id)
    if canvas is None:
        raise HTTPException(status_code=404, detail="Canvas not found")
    return CanvasResponse(content=canvas.content, updated_at=canvas.updated_at)


@router.put(
    "/conversations/{conversation_id}/canvas",
    summary="Autosave conversation canvas content",
    status_code=204,
    responses={
        403: {"description": "Forbidden"},
        404: {"description": "Not found"},
    },
)
async def put_conversation_canvas(
    conversation_id: str,
    request: CanvasContentUpsertRequest,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> Response:
    """Persist the current canvas document (content autosave).

    Called on a debounce while the user edits and once after each agent run,
    so the stored copy always represents the current view. A truncated
    document is not persisted: it carries only the beginning and overwriting
    the stored copy would silently destroy the tail.
    """
    await _authorize_conversation_access(conversation_id, user_info.user_id)

    if request.truncated:
        return Response(status_code=204)

    await PersistanceHelpers.upsert_canvas(
        conversation_id, request.content, user_info.user_id
    )
    return Response(status_code=204)


@router.get(
    "/conversations/{conversation_id}/canvas/revisions",
    summary="Get conversation canvas revisions",
    responses={403: {"description": "Forbidden"}, 404: {"description": "Not found"}},
)
async def get_conversation_canvas_revisions(
    conversation_id: str,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> dict | None:
    """Return the client-owned revision rings for the conversation's canvas."""
    await _authorize_conversation_access(conversation_id, user_info.user_id)

    revisions = await PersistanceHelpers.get_canvas_revisions(conversation_id)
    if revisions is None:
        raise HTTPException(status_code=404, detail="Canvas revisions not found")
    return revisions


@router.put(
    "/conversations/{conversation_id}/canvas/revisions",
    summary="Replace conversation canvas revisions",
    status_code=204,
    responses={
        403: {"description": "Forbidden"},
        404: {"description": "Not found"},
        413: {"description": "Revisions payload too large"},
    },
)
async def put_conversation_canvas_revisions(
    conversation_id: str,
    request: Request,
    revisions: dict,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> Response:
    """Wholesale-overwrite the client-owned revision rings (max 512 KB)."""
    await _authorize_conversation_access(conversation_id, user_info.user_id)

    if len(await request.body()) > CANVAS_REVISIONS_MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Canvas revisions exceed the maximum payload size of 512 KB",
        )

    await PersistanceHelpers.upsert_canvas_revisions(
        conversation_id, revisions, user_info.user_id
    )
    return Response(status_code=204)


@router.post(
    "/chat/v2/completions",
    summary="Create chat completion",
    description="AG-UI endpoint for chat completions (native RunAgentInput or legacy envelope)",
    response_class=StreamingResponse,
    responses={
        200: {"description": "Successful Response"},
        400: {"description": "Bad Request"},
        403: {"description": "Forbidden"},
        404: {"description": "Selected documents unavailable"},
        409: {"description": "Another request is still running for this conversation"},
        500: {"description": "Internal Server Error"},
    },
)
async def ag_ui_chat_endpoint(
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
    request: Request,
) -> StreamingResponse:
    """Validate/authorize a turn and stream AG-UI events, regardless of the stream flag.

    The body is either a native AG-UI ``RunAgentInput`` (declared by
    ``protocolVersion``) or MUCGPT's legacy chat envelope; both are normalized
    onto the same internal model (see ``api.ag_ui_input``) so every
    request-side gate runs identically under both shapes.

    Gate order: model capability → image binding → document selection →
    conversation ownership/persistence. Persistence follows the same
    append-only preparation as v1. Closing the response iterator also closes
    the executor during errors or disconnects.
    """
    parsed = await _parse_chat_request(request)
    chat_request = parsed.request
    if not chat_request.conversation_id:
        raise HTTPException(status_code=400, detail="conversation_id is required")
    approval_answers = parsed.resume_entries or chat_request.resume or []
    is_resume = bool(parsed.native_resume_entries or approval_answers)
    if is_resume and not chat_request.persist:
        raise HTTPException(
            status_code=400,
            detail="Only persisted conversations can continue a paused run",
        )
    if not is_resume and not chat_request.messages:
        raise HTTPException(status_code=400, detail="messages must not be empty")
    if not is_resume and not chat_request.messages[-1].role == "user":
        raise HTTPException(
            status_code=400, detail="Last message must be from the user (role='user')"
        )

    try:
        ModelRegistry.get_model(chat_request.model)
    except ModelsConfigurationException as exc:
        detail = str(exc)
        status_code = 400
        if "not initialized" in detail.lower():
            status_code = 500
        raise HTTPException(status_code=status_code, detail=detail) from exc

    run_lock = (
        await _lock_conversation_run(chat_request.conversation_id)
        if chat_request.persist
        else None
    )
    try:
        # Fail-closed vision gate, right after the model-capability gate and before
        # any persistence side effect: deliberate deviation from the AG-UI "skip
        # unusable parts" rule (see api.ag_ui_input module docstring).
        bind_media_parts(
            chat_request,
            parsed.pending_media,
            supports_vision_for_model(chat_request.model),
        )

        document_selection = await get_documents_for_agent(chat_request, user_info)
        if is_resume:
            if not await PersistanceHelpers.is_user_in_conversation(
                user_info.user_id, chat_request.conversation_id
            ):
                raise HTTPException(
                    status_code=403, detail="Conversation access denied"
                )
            messages_for_agent = []
        else:
            messages_for_agent = await get_messages_for_agent(
                chat_request, user_info.user_id
            )

        agent = await init_agent(
            user_info=user_info,
            model_name=chat_request.model,
            persist=chat_request.persist,
            document_selection=document_selection,
        )
        resume_decisions = None
        generic_resume = None
        if is_resume:
            try:
                pending_approvals = await agent.get_pending_approvals(
                    chat_request.conversation_id
                )
                if parsed.native_resume_entries and not pending_approvals:
                    generic_resume = parsed.native_resume_payloads
                else:
                    if parsed.native_resume_entries:
                        approval_answers = [
                            ToolApprovalResumeEntry.model_validate(
                                entry.model_dump(by_alias=True)
                            )
                            for entry in parsed.native_resume_entries
                        ]
                    resume_decisions = build_resume_decisions(
                        pending_approvals,
                        approval_answers,
                    )
            except (ValidationError, ValueError) as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            if not await PersistanceHelpers.mark_retention_activity(
                user_info.user_id, chat_request.conversation_id
            ):
                raise HTTPException(
                    status_code=403, detail="Conversation access denied"
                )
        await _save_document_selection(
            chat_request,
            user_info.user_id,
            [document.id for document in document_selection],
            {document.id: document.filename for document in document_selection},
        )
        events = agent.run_agui_with_streaming(
            messages=messages_for_agent,
            temperature=get_temperature_from_request(chat_request),
            model=chat_request.model,
            user_info=user_info,
            conversation_id=chat_request.conversation_id,
            enabled_tools=chat_request.enabled_tools or [],
            assistant_id=chat_request.assistant_id,
            data_sources=(
                [source.model_dump() for source in chat_request.data_sources]
                if chat_request.data_sources
                else None
            ),
            canvas=chat_request.canvas,
            reasoning_effort=chat_request.reasoning_effort,
            run_id=parsed.run_id,
            language=chat_request.language,
            # a resume sends no messages to the agent, but the request still has
            # the current prompt; without it the rest of the run would miss it
            system_prompt=(
                "\n\n".join(
                    m.content for m in chat_request.messages if m.role == "system"
                )
                if chat_request.messages
                else None
            ),
            resume=generic_resume,
            resume_decisions=resume_decisions,
        )
    except BaseException:
        await _unlock_conversation_run(run_lock)
        raise
    encoder = EventEncoder(accept=request.headers.get("accept", ""))

    async def event_generator() -> AsyncGenerator[str]:
        """Encode AG-UI events and close their source on completion or cancellation."""
        lock_renewal_stop = asyncio.Event()
        lock_renewal = (
            asyncio.create_task(
                _renew_conversation_run_lock(run_lock, lock_renewal_stop)
            )
            if run_lock is not None
            else None
        )
        langfuse = get_client()
        tags = (
            [f"assistant-{chat_request.assistant_id}"]
            if chat_request.assistant_id is not None
            else ["default-assistant"]
        )
        trace_id = langfuse.create_trace_id()
        try:
            with langfuse.start_as_current_observation(
                name="Agent",
                as_type="agent",
                input=messages_for_agent[-1].content
                if messages_for_agent
                else approval_answers,
                trace_context={"trace_id": trace_id},
            ):
                with propagate_attributes(
                    user_id=hash_user_id(user_info.user_id),
                    tags=tags,
                    session_id=chat_request.conversation_id,
                    trace_name="Agent",
                ):
                    async for event in events:
                        if chat_request.persist and event.type == "RUN_FINISHED":
                            conversation_id = chat_request.conversation_id
                            assert conversation_id is not None
                            try:
                                await PersistanceHelpers.touch_conversation_activity(
                                    user_info.user_id, conversation_id
                                )
                            except Exception:
                                logger.exception(
                                    "Failed to refresh conversation activity after a completed run"
                                )
                        yield encoder.encode(event)
        finally:
            lock_renewal_stop.set()
            if lock_renewal is not None:
                lock_renewal.cancel()
                with suppress(asyncio.CancelledError):
                    await lock_renewal
            try:
                await close_stream(events)
            finally:
                await _unlock_conversation_run(run_lock)
            # The root observation must end before its completed span can be flushed.
            await asyncio.to_thread(langfuse.flush)

    return StreamingResponse(event_generator(), media_type=encoder.get_content_type())


async def _lock_conversation_run(conversation_id: str) -> Lock:
    """One run per conversation across all instances; the timeout only frees a crashed run's lock."""
    redis = await RedisCache.get_redis()
    lock = create_conversation_run_lock(
        redis,
        conversation_id,
        timeout=CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS,
        blocking_timeout=CONVERSATION_RUN_LOCK_WAIT_SECONDS,
    )
    if not await lock.acquire():
        raise HTTPException(
            status_code=409,
            detail="Another request is still running for this conversation",
        )
    return lock


async def _unlock_conversation_run(lock: Lock | None) -> None:
    if lock is None:
        return
    try:
        await lock.release()
    except LockError:
        logger.warning("Conversation run lock expired before the run ended")


async def _renew_conversation_run_lock(lock: Lock, stop: asyncio.Event) -> None:
    """Keep a persisted conversation's run lock alive while it streams."""
    while not stop.is_set():
        await asyncio.sleep(CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS / 2)
        if stop.is_set():
            return
        try:
            if not await lock.extend(
                CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS, replace_ttl=True
            ):
                logger.warning("Conversation run lock could not be renewed")
                return
        except LockError:
            logger.warning("Conversation run lock expired before it could be renewed")
            return
        except Exception:
            logger.exception("Conversation run lock renewal failed")
            return


async def _parse_chat_request(request: Request) -> ParsedChatRequest:
    """Parse the request body in either supported shape (see api.ag_ui_input).

    Malformed input of either shape is rejected through the transport error
    path (HTTP 422, matching FastAPI's validation contract) before a stream
    exists, per the AG-UI run-input contract. Protocol-version negotiation
    failures use 400 (a semantic rejection, not a schema validation).
    """
    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Invalid JSON body") from exc

    if is_native_run_input(body):
        run_input = parse_run_agent_input(body)
        chat_request, pending_media = to_chat_completion_request(run_input)
        return ParsedChatRequest(
            request=chat_request,
            pending_media=pending_media,
            run_id=run_input.run_id,
            native_resume_entries=list(run_input.resume or []),
            native_resume_payloads=resume_payloads(run_input),
        )

    if (
        isinstance(body, dict)
        and isinstance(body.get("messages"), list)
        and any(
            isinstance(message, dict) and "media_blocks" in message
            for message in body.get("messages", [])
        )
    ):
        raise HTTPException(
            status_code=422,
            detail="media_blocks are only supported in native AG-UI run input",
        )

    try:
        legacy_request = ChatCompletionRequest.model_validate(body)
        return ParsedChatRequest(
            request=legacy_request,
            resume_entries=legacy_request.resume or [],
        )
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid request: {exc}") from exc
