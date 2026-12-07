from __future__ import annotations

import hashlib
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from api.api_models import (
    AdminTag,
    AssistantCreate,
    AssistantListSortBy,
    AssistantListSortOrder,
    AssistantResponse,
    AssistantState,
    AssistantUpdate,
    AssistantVersionResponse,
    ComplianceCheckResult,
)
from api.exceptions import (
    AssistantNotFoundException,
    AssistantUnavailableForUseException,
    ComplianceVerificationFailedException,
    DeleteFailedException,
    NotAllowedToAccessException,
    NotOwnerException,
    NoVersionException,
    VersionConflictException,
    VersionNotFoundException,
)
from config.settings import get_settings
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.cache import RedisCache
from core.logtools import getLogger
from core.owner_enrichment import (
    build_owner_details,
    get_missing_owner_cache_ids,
    refresh_owner_details,
)
from database.assistant_repo import AssistantRepository
from database.database_models import AssistantTool
from database.session import get_db_session

logger = getLogger("assistants_router")

router = APIRouter()

_COMPLIANCE_CACHE_KEY_PREFIX = "mucgpt:assistant-compliance:v1:"
_DUPLICATE_NAME_SUFFIX = " [Kopie]"


def _build_compliance_cache_key(prompt_hash: str) -> str:
    return f"{_COMPLIANCE_CACHE_KEY_PREFIX}{prompt_hash}"


def _hash_prompt(system_prompt: str) -> str:
    return hashlib.sha256(system_prompt.encode("utf-8")).hexdigest()


def _state_from_compliance_result(
    compliance_result: dict[str, object] | None,
) -> AssistantState:
    """Map a verified EU AI Act screening result to a version lifecycle state."""
    if compliance_result and compliance_result.get("overall_status") == "error":
        raise ComplianceVerificationFailedException(
            "A compliance check error cannot be saved as an assistant version"
        )
    if (
        compliance_result
        and compliance_result.get("overall_status") == "high_risk_detected"
    ):
        if get_settings().compliance_require_legal_review:
            return AssistantState.PENDING_LEGAL_REVIEW
    return AssistantState.ACTIVE


async def _get_verified_compliance_result(
    *,
    system_prompt: str,
    candidate: ComplianceCheckResult | None,
) -> dict[str, object] | None:
    if candidate is None:
        return None

    expected_prompt_hash = _hash_prompt(system_prompt)
    if candidate.prompt_hash != expected_prompt_hash:
        logger.warning(
            "Discarding compliance result due to prompt hash mismatch. expected=%s provided=%s",
            expected_prompt_hash,
            candidate.prompt_hash,
        )
        return None

    try:
        await RedisCache.init_redis()
        cached = await RedisCache.get_object(
            _build_compliance_cache_key(expected_prompt_hash)
        )
    except Exception:
        logger.warning(
            "Compliance cache unavailable; discarding provided compliance result",
            exc_info=True,
        )
        return None

    if not isinstance(cached, dict):
        logger.warning(
            "Discarding compliance result because no authoritative cached result exists for prompt hash %s",
            expected_prompt_hash,
        )
        return None

    try:
        authoritative = ComplianceCheckResult.model_validate(cached)
    except Exception:
        logger.warning(
            "Discarding malformed compliance cache entry for prompt hash %s",
            expected_prompt_hash,
            exc_info=True,
        )
        return None

    if authoritative.prompt_hash != expected_prompt_hash:
        logger.warning(
            "Discarding compliance result due to inconsistent cached prompt hash for %s",
            expected_prompt_hash,
        )
        return None

    if candidate != authoritative:
        logger.warning(
            "Discarding compliance result because provided payload does not match authoritative cache for prompt hash %s",
            expected_prompt_hash,
        )
        return None

    return authoritative.model_dump()


async def _require_verified_compliance_result(
    *,
    system_prompt: str,
    candidate: ComplianceCheckResult | None,
) -> dict[str, object]:
    settings = get_settings()
    if not settings.compliance_require_verification:
        if candidate is None:
            return {}
        return candidate.model_dump()

    verified = await _get_verified_compliance_result(
        system_prompt=system_prompt,
        candidate=candidate,
    )
    if verified is None:
        raise ComplianceVerificationFailedException(
            "Compliance result is required and could not be verified for the current system prompt"
        )
    return verified


@router.post(
    "/assistant/create",
    response_model=AssistantResponse,
    summary="Create a new AI assistant",
    description="""
    Create a new AI assistant with specified configuration, tools, and owners.

    """,
    responses={
        200: {"description": "The created assistant with all associated data"},
        401: {"description": "Unauthorized"},
    },
    tags=["Assistants"],
)
async def createAssistant(
    assistant: AssistantCreate,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
):  # Create a new assistant using the repository
    logger.info(f"Creating assistant for user {user_info.user_id}")
    try:
        owner_lookup_cache: dict[str, dict[str, Any] | None] = {}
        assistant_repo = AssistantRepository(
            db
        )  # Prepare owner_ids: include the creating user if not already present
        owner_ids = list(assistant.owner_ids) if assistant.owner_ids else []
        if user_info.user_id not in owner_ids:
            owner_ids.append(user_info.user_id)

        is_visible: bool = (
            assistant.is_visible if assistant.is_visible is not None else True
        )

        new_assistant = await assistant_repo.create(
            hierarchical_access=assistant.hierarchical_access or [],
            owner_ids=owner_ids,
            is_visible=is_visible,
        )
        assistant_id: str = str(new_assistant.id)
        verified_compliance_result = await _require_verified_compliance_result(
            system_prompt=assistant.system_prompt,
            candidate=assistant.compliance_check_result,
        )
        if not verified_compliance_result:
            verified_compliance_result = None

        # Create the first version with the actual assistant data
        first_version = await assistant_repo.create_assistant_version(
            new_assistant,
            name=assistant.name,
            description=assistant.description or "",
            info_link=assistant.info_link,
            system_prompt=assistant.system_prompt,
            creativity=assistant.creativity,
            default_model=assistant.default_model,
            examples=assistant.examples or [],
            quick_prompts=assistant.quick_prompts or [],
            tags=assistant.tags or [],
            compliance_check_result=verified_compliance_result,
            compliance_confirmation=assistant.compliance_confirmation is True,
            state=_state_from_compliance_result(verified_compliance_result),
            state_changed_by=user_info.user_id,
        )  # Add tools if specified
        if assistant.tools:
            for tool_data in assistant.tools:
                # Handle both dictionary and ToolBase objects
                tool_id = (
                    tool_data.get("id") if isinstance(tool_data, dict) else tool_data.id
                )
                tool_config = (
                    tool_data.get("config")
                    if isinstance(tool_data, dict)
                    else tool_data.config
                )

                assistant_tool = AssistantTool(
                    assistant_version=first_version,
                    tool_id=tool_id,
                    config=tool_config,
                )
                db.add(assistant_tool)

        await assistant_repo.record_audit_event(
            assistant_id=assistant_id,
            actor_user_id=user_info.user_id,
            actor_name=user_info.name,
            action="created",
            after={"version": first_version.version, "owner_ids": owner_ids},
            assistant_version=first_version.version,
        )

        await db.commit()
        await db.refresh(new_assistant)
        # first_version is already committed and refreshed by create_assistant_version

        # Get assistant with owners safely
        assistant_with_owners = await assistant_repo.get_with_owners(assistant_id)
        if assistant_with_owners is None:
            raise AssistantNotFoundException(assistant_id)
        owner_ids = [owner.user_id for owner in assistant_with_owners.owners]
        await refresh_owner_details(owner_ids, db)
        await db.commit()

        # Commit expires ORM instances; re-fetch before reading attributes.
        assistant_record = await assistant_repo.get(assistant_id)
        assistant_with_owners = await assistant_repo.get_with_owners(assistant_id)
        latest_version = await assistant_repo.get_latest_version(assistant_id)

        if assistant_record is None:
            raise AssistantNotFoundException(assistant_id)
        if latest_version is None:
            raise NoVersionException(assistant_id)
        if assistant_with_owners is None:
            raise AssistantNotFoundException(assistant_id)

        owners_detailed = await build_owner_details(
            owner_ids,
            owner_lookup_cache,
            owners=assistant_with_owners.owners,
        )

        # Create explicit response model        # Build AssistantVersionResponse
        assistant_version_response = AssistantVersionResponse(
            id=assistant_id,
            version=latest_version.version,
            created_at=latest_version.created_at,
            name=latest_version.name,
            description=latest_version.description or "",
            info_link=latest_version.info_link,
            system_prompt=latest_version.system_prompt,
            hierarchical_access=assistant_record.hierarchical_access or [],
            creativity=latest_version.creativity,
            default_model=latest_version.default_model,
            examples=latest_version.examples or [],
            quick_prompts=latest_version.quick_prompts or [],
            tags=latest_version.tags or [],
            tools=assistant_repo.get_tools_from_version(latest_version),
            owner_ids=owner_ids,
            owners_detailed=owners_detailed,
            is_visible=is_visible,
            compliance_check_result=latest_version.compliance_check_result,
            compliance_confirmation=latest_version.compliance_confirmation,
            state=latest_version.state,
            state_changed_by=latest_version.state_changed_by,
            state_change_reason=latest_version.state_change_reason,
        )  # Build AssistantResponse
        response = AssistantResponse(
            id=assistant_id,
            created_at=assistant_record.created_at,
            updated_at=assistant_record.updated_at,
            hierarchical_access=assistant_record.hierarchical_access or [],
            is_visible=is_visible,
            admin_tags=assistant_record.admin_tags or [],
            owner_ids=owner_ids,
            owners_detailed=owners_detailed,
            subscriptions_count=getattr(assistant_record, "subscriptions_count", 0)
            or 0,
            latest_version=assistant_version_response,
        )

        logger.info(f"Assistant created with ID: {new_assistant.id}")
        return response
    except Exception as e:
        logger.error(f"Error creating assistant: {e}")
        await db.rollback()
        raise


@router.post(
    "/assistant/{id}/duplicate",
    response_model=AssistantResponse,
    summary="Duplicate an AI assistant",
    description="""
    Create a private copy of the latest version of an accessible assistant,
    owned only by the current user.
    """,
    tags=["Assistants"],
    responses={
        200: {"description": "The duplicated assistant"},
        401: {"description": "Unauthorized"},
        403: {
            "description": "User is not allowed to access the assistant or it is inactive"
        },
        404: {"description": "Assistant not found"},
    },
)
async def duplicateAssistant(
    id: str,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
) -> AssistantResponse:
    logger.info(f"Duplicating assistant with ID: {id} for user {user_info.user_id}")
    assistant_repo = AssistantRepository(db)
    source_assistant = await assistant_repo.get(id)

    if not source_assistant:
        raise AssistantNotFoundException(id)
    if not await source_assistant.is_allowed_for_user(
        user_info.department
    ) and not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotAllowedToAccessException(id)

    source_version = await assistant_repo.get_latest_version(id)
    if source_version is None:
        raise NoVersionException(id)
    if source_version.state == AssistantState.INACTIVE:
        raise AssistantUnavailableForUseException(id, source_version.state)

    try:
        new_assistant = await assistant_repo.create(
            hierarchical_access=[],
            owner_ids=[user_info.user_id],
            is_visible=False,
        )
        new_assistant_id = str(new_assistant.id)
        new_version = await assistant_repo.create_assistant_version(
            new_assistant,
            name=f"{source_version.name}{_DUPLICATE_NAME_SUFFIX}",
            description=source_version.description or "",
            info_link=source_version.info_link,
            system_prompt=source_version.system_prompt,
            creativity=source_version.creativity,
            default_model=source_version.default_model,
            examples=source_version.examples or [],
            quick_prompts=source_version.quick_prompts or [],
            tags=source_version.tags or [],
            compliance_check_result=source_version.compliance_check_result,
            compliance_confirmation=bool(source_version.compliance_confirmation),
            state=source_version.state,
            state_changed_by=user_info.user_id,
        )
        for tool in assistant_repo.get_tools_from_version(source_version):
            db.add(
                AssistantTool(
                    assistant_version=new_version,
                    tool_id=tool["id"],
                    config=tool["config"],
                )
            )

        await assistant_repo.record_audit_event(
            assistant_id=new_assistant_id,
            actor_user_id=user_info.user_id,
            actor_name=user_info.name,
            action="duplicated",
            after={"source_assistant_id": id, "version": new_version.version},
            assistant_version=new_version.version,
        )

        await db.flush()
        await refresh_owner_details([user_info.user_id], db)
        response = await getAssistant(id=new_assistant_id, db=db, user_info=user_info)
        await db.commit()
    except Exception as e:
        logger.error(f"Error duplicating assistant {id}: {e}")
        await db.rollback()
        raise

    logger.info(f"Assistant {id} duplicated as {new_assistant_id}")
    return response


@router.post(
    "/assistant/{id}/delete",
    response_model=dict,
    summary="Delete an AI assistant",
    description="""
    Delete an existing AI assistant. Only owners of the assistant can delete it.

    **Security:**
    - Requires authentication
    - Only owners can delete assistants
    - Cascading delete removes all associations

    **Note:** This action is irreversible.
    """,
    tags=["Assistants"],
    responses={
        200: {"description": "Confirmation message of successful deletion"},
        401: {"description": "Unauthorized"},
        403: {"description": "User is not an owner of the assistant"},
        404: {"description": "Assistant not found"},
        500: {"description": "Failed to delete the assistant"},
    },
)
async def deleteAssistant(
    id: str,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
):
    logger.info(f"Deleting assistant with ID: {id} by user {user_info.user_id}")
    assistant_repo = AssistantRepository(db)
    assistant = await assistant_repo.get_for_update(id)

    if not assistant:
        raise AssistantNotFoundException(id)

    if not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotOwnerException()

    success = await assistant_repo.delete(id)

    if not success:
        raise DeleteFailedException(id)

    await assistant_repo.record_audit_event(
        assistant_id=id,
        actor_user_id=user_info.user_id,
        actor_name=user_info.name,
        action="deleted",
    )

    await db.commit()
    logger.info(f"Assistant with ID {id} successfully deleted")
    return {"message": f"Assistant with ID {id} successfully deleted"}


@router.post(
    "/assistant/{id}/update",
    response_model=AssistantResponse,
    summary="Update an AI assistant",
    description="""
    Update an existing AI assistant's configuration, tools, or owners.

    **Security:**
    - Requires authentication
    - Only owners can update assistants

    **Note:** When updating tools or owners, the entire list is replaced.
    """,
    tags=["Assistants"],
    responses={
        200: {"description": "The updated assistant with all current data"},
        401: {"description": "Unauthorized"},
        403: {"description": "User is not an owner of the assistant"},
        404: {"description": "Assistant not found"},
        409: {"description": "Version conflict detected"},
        500: {"description": "Assistant has no versions and cannot be updated"},
    },
)
async def updateAssistant(
    id: str,
    assistant_update: AssistantUpdate,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
) -> AssistantResponse:
    logger.info(f"Updating assistant with ID: {id} by user {user_info.user_id}")
    owner_lookup_cache: dict[str, dict[str, Any] | None] = {}
    assistant_repo = AssistantRepository(db)
    # Lock the parent row before reading the latest version so owner updates
    # serialize with administrative state changes.
    assistant = await assistant_repo.get_for_update(id)

    if not assistant:
        raise AssistantNotFoundException(id)

    if not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotOwnerException()

    is_visible: bool = (
        assistant_update.is_visible if assistant_update.is_visible is not None else True
    )
    # Get latest version safely
    latest_version = await assistant_repo.get_latest_version(id)
    if not latest_version:
        raise NoVersionException()
    if latest_version.state == AssistantState.INACTIVE:
        raise AssistantUnavailableForUseException(id, latest_version.state)

    if assistant_update.version != latest_version.version:
        raise VersionConflictException(
            assistant_update.version, latest_version.version
        )  # Handle global properties using the repository update method

    effective_system_prompt = (
        assistant_update.system_prompt
        if assistant_update.system_prompt is not None
        else latest_version.system_prompt
    )
    system_prompt_changed = (
        assistant_update.system_prompt is not None
        and assistant_update.system_prompt != latest_version.system_prompt
    )

    existing_compliance_result: ComplianceCheckResult | None = None
    if latest_version.compliance_check_result:
        try:
            existing_compliance_result = ComplianceCheckResult.model_validate(
                latest_version.compliance_check_result
            )
        except Exception:
            logger.warning(
                "Discarding malformed persisted compliance result for assistant %s version %s",
                id,
                latest_version.version,
                exc_info=True,
            )

    approved_version = latest_version
    if latest_version.state != AssistantState.ACTIVE or not existing_compliance_result:
        approved_version = await assistant_repo.get_active_version_for_prompt(
            id, effective_system_prompt
        )
        if approved_version is not None and approved_version.compliance_check_result:
            try:
                existing_compliance_result = ComplianceCheckResult.model_validate(
                    approved_version.compliance_check_result
                )
            except Exception:
                logger.warning(
                    "Discarding malformed historical compliance result for assistant %s version %s",
                    id,
                    approved_version.version,
                    exc_info=True,
                )
                approved_version = latest_version

    inherited_active_approval = (
        not system_prompt_changed
        and approved_version is not None
        and approved_version.state == AssistantState.ACTIVE
        and existing_compliance_result is not None
        and existing_compliance_result.prompt_hash
        == _hash_prompt(effective_system_prompt)
    )

    if inherited_active_approval:
        # An active version already represents an approved decision for this
        # exact prompt. Do not make unchanged metadata updates depend on the
        # short-lived Redis verification cache.
        compliance_check_result = existing_compliance_result.model_dump()
    elif assistant_update.compliance_check_result is not None:
        compliance_check_result = await _require_verified_compliance_result(
            system_prompt=effective_system_prompt,
            candidate=assistant_update.compliance_check_result,
        )
    elif system_prompt_changed:
        settings = get_settings()
        if settings.compliance_require_verification:
            raise ComplianceVerificationFailedException(
                "A verified compliance result is required when changing the system prompt"
            )
        compliance_check_result = None
    else:
        compliance_check_result = await _require_verified_compliance_result(
            system_prompt=latest_version.system_prompt,
            candidate=existing_compliance_result,
        )
        if not compliance_check_result:
            compliance_check_result = latest_version.compliance_check_result

    if assistant_update.compliance_confirmation is not None:
        compliance_confirmation = assistant_update.compliance_confirmation
    elif system_prompt_changed:
        compliance_confirmation = False
    else:
        compliance_confirmation = bool(
            getattr(latest_version, "compliance_confirmation", False)
        )

    if system_prompt_changed or (
        assistant_update.compliance_check_result is not None
        and not inherited_active_approval
    ):
        state = _state_from_compliance_result(compliance_check_result)
    else:
        state = latest_version.state

    # Owner updates may refresh the parent ORM row and expire related instances.
    # Keep the immutable version values before changing parent-level properties.
    previous_version = {
        "name": latest_version.name,
        "description": latest_version.description,
        "info_link": latest_version.info_link,
        "system_prompt": latest_version.system_prompt,
        "creativity": latest_version.creativity,
        "default_model": latest_version.default_model,
        "examples": latest_version.examples,
        "quick_prompts": latest_version.quick_prompts,
        "tags": latest_version.tags,
    }
    previous_owner_ids = await assistant_repo.get_owner_ids(id)
    previous_parent = {
        "owner_ids": previous_owner_ids,
        "hierarchical_access": assistant.hierarchical_access or [],
        "is_visible": assistant.is_visible,
    }

    await assistant_repo.update(
        assistant_id=id,
        hierarchical_access=assistant_update.hierarchical_access,
        owner_ids=assistant_update.owner_ids,
        is_visible=is_visible,
        assistant=assistant,
    )

    # Create a new version with updated data
    # Using the latest_version already retrieved above
    new_version = await assistant_repo.create_assistant_version(
        assistant=assistant,
        name=assistant_update.name
        if assistant_update.name is not None
        else previous_version["name"],
        description=assistant_update.description
        if assistant_update.description is not None
        else previous_version["description"],
        info_link=(
            assistant_update.info_link  # ""/whitespace is normalized to None (cleared)
            if "info_link" in assistant_update.model_fields_set
            else previous_version["info_link"]
        ),
        system_prompt=assistant_update.system_prompt
        if assistant_update.system_prompt is not None
        else previous_version["system_prompt"],
        creativity=assistant_update.creativity
        if assistant_update.creativity is not None
        else previous_version["creativity"],
        default_model=(
            None
            if assistant_update.default_model == ""
            else (
                assistant_update.default_model
                if assistant_update.default_model is not None
                else previous_version["default_model"]
            )
        ),
        examples=assistant_update.examples
        if assistant_update.examples is not None
        else previous_version["examples"],
        quick_prompts=assistant_update.quick_prompts
        if assistant_update.quick_prompts is not None
        else previous_version["quick_prompts"],
        tags=assistant_update.tags
        if assistant_update.tags is not None
        else previous_version["tags"],
        compliance_check_result=compliance_check_result,
        compliance_confirmation=compliance_confirmation,
        state=state,
        state_changed_by=user_info.user_id,
    )  # Handle tools for the new version
    if assistant_update.tools is not None:
        for tool_data in assistant_update.tools:
            assistant_tool = AssistantTool(
                assistant_version=new_version,
                tool_id=tool_data.id,
                config=tool_data.config,
            )
            db.add(assistant_tool)

    next_owner_ids = (
        list(dict.fromkeys(assistant_update.owner_ids))
        if assistant_update.owner_ids is not None
        else previous_owner_ids
    )
    next_parent = {
        "owner_ids": next_owner_ids,
        "hierarchical_access": assistant.hierarchical_access or [],
        "is_visible": assistant.is_visible,
    }
    changed_fields = [
        field
        for field in (
            "name",
            "description",
            "info_link",
            "system_prompt",
            "creativity",
            "default_model",
            "examples",
            "quick_prompts",
            "tags",
            "tools",
        )
        if getattr(assistant_update, field) is not None
        or (field == "info_link" and "info_link" in assistant_update.model_fields_set)
    ]
    changed_fields.extend(
        field
        for field in ("owner_ids", "hierarchical_access", "is_visible")
        if previous_parent[field] != next_parent[field]
    )
    await assistant_repo.record_audit_event(
        assistant_id=id,
        actor_user_id=user_info.user_id,
        actor_name=user_info.name,
        action="version_created",
        before={
            "version": latest_version.version,
            "changed_fields": changed_fields,
            "parent": previous_parent,
        },
        after={"version": new_version.version, "parent": next_parent},
        assistant_version=new_version.version,
    )

    await db.commit()
    await db.refresh(assistant)

    # Get assistant with owners and latest version safely
    assistant_with_owners = await assistant_repo.get_with_owners(assistant.id)
    latest_version = await assistant_repo.get_latest_version(assistant.id)
    if assistant_with_owners is None:
        raise AssistantNotFoundException(assistant.id)
    if latest_version is None:
        raise NoVersionException(assistant.id)
    owner_ids = [owner.user_id for owner in assistant_with_owners.owners]
    await refresh_owner_details(owner_ids, db)
    await db.commit()
    assistant_with_owners = await assistant_repo.get_with_owners(assistant.id)
    if assistant_with_owners is None:
        raise AssistantNotFoundException(assistant.id)
    owners_detailed = await build_owner_details(
        owner_ids,
        owner_lookup_cache,
        owners=assistant_with_owners.owners,
    )

    # Create explicit response model
    # Build AssistantVersionResponse
    assistant_version_response = AssistantVersionResponse(
        id=id,
        version=latest_version.version,
        created_at=latest_version.created_at,
        name=latest_version.name,
        description=latest_version.description or "",
        info_link=latest_version.info_link,
        system_prompt=latest_version.system_prompt,
        hierarchical_access=assistant.hierarchical_access or [],
        creativity=latest_version.creativity,
        default_model=latest_version.default_model,
        examples=latest_version.examples or [],
        quick_prompts=latest_version.quick_prompts or [],
        tags=latest_version.tags or [],
        tools=assistant_repo.get_tools_from_version(latest_version),
        owner_ids=owner_ids,
        owners_detailed=owners_detailed,
        is_visible=is_visible,
        compliance_check_result=latest_version.compliance_check_result,
        compliance_confirmation=latest_version.compliance_confirmation,
        state=latest_version.state,
        state_changed_by=latest_version.state_changed_by,
        state_change_reason=latest_version.state_change_reason,
    )

    # Build AssistantResponse
    response = AssistantResponse(
        id=id,
        created_at=assistant.created_at,
        updated_at=assistant.updated_at,
        hierarchical_access=assistant.hierarchical_access or [],
        is_visible=is_visible,
        admin_tags=assistant.admin_tags or [],
        owner_ids=owner_ids,
        owners_detailed=owners_detailed,
        subscriptions_count=getattr(assistant, "subscriptions_count", 0) or 0,
        latest_version=assistant_version_response,
    )

    logger.info(f"Assistant with ID {id} updated successfully")
    return response


@router.get(
    "/assistant/{id}/configuration",
    response_model=AssistantResponse,
    summary="Resolve an assistant configuration for use",
    tags=["Assistants"],
    responses={
        403: {"description": "Assistant is inactive"},
        451: {"description": "Assistant is pending lifecycle review"},
    },
)
async def get_assistant_configuration_for_use(
    id: str,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
) -> AssistantResponse:
    """Return the latest configuration only when its immutable state is active."""
    assistant_repo = AssistantRepository(db)
    assistant = await assistant_repo.get(id)
    if not assistant:
        raise AssistantNotFoundException(id)
    if not await assistant.is_allowed_for_user(
        user_info.department
    ) and not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotAllowedToAccessException(id)

    latest_version = await assistant_repo.get_latest_version(id)
    if latest_version is None or latest_version.state != AssistantState.ACTIVE:
        raise AssistantUnavailableForUseException(
            id,
            latest_version.state if latest_version is not None else None,
        )
    return await getAssistant(id=id, db=db, user_info=user_info)


@router.get(
    "/assistant",
    response_model=list[AssistantResponse],
    summary="Get all accessible assistants",
    description="""
    Retrieve all AI assistants that the current user has access to based on their department
    and organizational hierarchy.

    """,
    responses={
        200: {"description": "List of all accessible assistants"},
        401: {"description": "Unauthorized"},
    },
    tags=["Assistants"],
)
async def getAllAssistants(
    search: str | None = Query(
        None,
        description="Search term matched against latest version title, description, and tags.",
    ),
    sort_by: AssistantListSortBy = Query(
        "subscriptions",
        description="Sort assistants by title, updated timestamp, or subscriptions.",
    ),
    sort_order: AssistantListSortOrder = Query(
        "desc", description="Sort order, ascending or descending."
    ),
    offset: int = Query(0, ge=0, description="Number of items to skip."),
    limit: int = Query(
        200,
        ge=1,
        le=500,
        description="Maximum number of items to return.",
    ),
    exclude_owned: bool = Query(
        False,
        description="Exclude assistants owned by the authenticated user.",
    ),
    exclude_subscribed: bool = Query(
        False,
        description="Exclude assistants subscribed by the authenticated user.",
    ),
    admin_tags: list[AdminTag] | None = Query(
        None,
        description="Only return assistants matching at least one of these admin tags.",
    ),
    priority_admin_tags: list[AdminTag] | None = Query(
        None,
        description="Prioritize assistants matching at least one of these admin tags.",
    ),
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
):
    logger.info(f"Fetching all accessible assistants for user {user_info.user_id}")
    owner_lookup_cache: dict[str, dict[str, Any] | None] = {}
    assistant_repo = AssistantRepository(db)
    assistants = (
        await assistant_repo.get_all_possible_assistants_for_user_with_department(
            user_info.department,
            search=search,
            sort_by=sort_by,
            sort_order=sort_order,
            offset=offset,
            limit=limit,
            exclude_owned_by_user_id=user_info.user_id if exclude_owned else None,
            exclude_subscribed_by_user_id=user_info.user_id
            if exclude_subscribed
            else None,
            admin_tags=admin_tags,
            priority_admin_tags=priority_admin_tags,
        )
    )

    # Create explicit response models
    response_list = []
    for assistant in assistants:
        latest_version = assistant.versions[0] if assistant.versions else None
        if latest_version:
            is_visible = (
                assistant.is_visible if assistant.is_visible is not None else True
            )
            assistant_id = str(assistant.id)
            owner_ids = [owner.user_id for owner in assistant.owners]
            owners_detailed = await build_owner_details(
                owner_ids,
                owner_lookup_cache,
                owners=assistant.owners,
            )
            # Build AssistantVersionResponse
            assistant_version_response = AssistantVersionResponse(
                id=assistant_id,
                version=latest_version.version,
                created_at=latest_version.created_at,
                name=latest_version.name,
                description=latest_version.description or "",
                info_link=latest_version.info_link,
                system_prompt=latest_version.system_prompt,
                hierarchical_access=assistant.hierarchical_access or [],
                creativity=latest_version.creativity,
                default_model=latest_version.default_model,
                examples=latest_version.examples or [],
                quick_prompts=latest_version.quick_prompts or [],
                tags=latest_version.tags or [],
                tools=assistant_repo.get_tools_from_version(latest_version),
                owner_ids=owner_ids,
                owners_detailed=owners_detailed,
                is_visible=is_visible,
                compliance_check_result=latest_version.compliance_check_result,
                compliance_confirmation=latest_version.compliance_confirmation,
                state=latest_version.state,
                state_changed_by=latest_version.state_changed_by,
                state_change_reason=latest_version.state_change_reason,
            )

            # Build AssistantResponse
            response = AssistantResponse(
                id=assistant_id,
                created_at=assistant.created_at,
                updated_at=assistant.updated_at,
                hierarchical_access=assistant.hierarchical_access or [],
                is_visible=is_visible,
                admin_tags=assistant.admin_tags or [],
                owner_ids=owner_ids,
                owners_detailed=owners_detailed,
                subscriptions_count=getattr(assistant, "subscriptions_count", 0) or 0,
                latest_version=assistant_version_response,
            )
            response_list.append(response)

    logger.info(
        f"Returning {len(response_list)} accessible assistants for user {user_info.user_id}"
    )
    return response_list


@router.get(
    "/assistant/{id}",
    response_model=AssistantResponse,
    summary="Get a specific assistant",
    description="""
    Retrieve detailed information about a specific AI assistant by its ID.

    """,
    tags=["Assistants"],
    responses={
        200: {"description": "Detailed information about the requested assistant"},
        401: {"description": "Unauthorized"},
        403: {"description": "User is not allowed to access the assistant"},
        404: {"description": "Assistant not found"},
    },
)
async def getAssistant(
    id: str,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
):
    logger.info(f"Fetching assistant with ID: {id} for user {user_info.user_id}")
    owner_lookup_cache: dict[str, dict[str, Any] | None] = {}
    assistant_repo = AssistantRepository(db)
    assistant = await assistant_repo.get(id)

    if not assistant:
        raise AssistantNotFoundException(
            id
        )  # Check if the user is allowed to access this assistant
    if not await assistant.is_allowed_for_user(
        user_info.department
    ) and not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotAllowedToAccessException(id)

    # Get assistant with owners safely
    assistant_with_owners = await assistant_repo.get_with_owners(id)
    # Get latest version safely
    latest_version = await assistant_repo.get_latest_version(id)
    if assistant_with_owners is None:
        raise AssistantNotFoundException(id)
    if latest_version is None:
        raise NoVersionException(id)
    owner_ids = [owner.user_id for owner in assistant_with_owners.owners]

    settings = get_settings()
    if settings.owner_cache_refresh_on_read:
        missing_owner_ids = get_missing_owner_cache_ids(
            owner_ids,
            assistant_with_owners.owners,
        )
        if missing_owner_ids:
            await refresh_owner_details(missing_owner_ids, db)
            await db.commit()
            # Session commit expires ORM state; reload entities used below.
            assistant = await assistant_repo.get(id)
            latest_version = await assistant_repo.get_latest_version(id)
            assistant_with_owners = await assistant_repo.get_with_owners(id)
            if assistant is None:
                raise AssistantNotFoundException(id)
            if latest_version is None:
                raise NoVersionException(id)
            if assistant_with_owners is None:
                raise AssistantNotFoundException(id)

    owners_detailed = await build_owner_details(
        owner_ids,
        owner_lookup_cache,
        owners=assistant_with_owners.owners,
    )

    is_visible: bool = (
        bool(assistant.is_visible) if assistant.is_visible is not None else True
    )

    # Create explicit response model
    # Build AssistantVersionResponse
    assistant_version_response = AssistantVersionResponse(
        id=id,
        version=latest_version.version,
        created_at=latest_version.created_at,
        name=latest_version.name,
        description=latest_version.description or "",
        info_link=latest_version.info_link,
        system_prompt=latest_version.system_prompt,
        hierarchical_access=assistant.hierarchical_access or [],
        creativity=latest_version.creativity,
        default_model=latest_version.default_model,
        examples=latest_version.examples or [],
        quick_prompts=latest_version.quick_prompts or [],
        tags=latest_version.tags or [],
        tools=assistant_repo.get_tools_from_version(latest_version),
        owner_ids=owner_ids,
        owners_detailed=owners_detailed,
        is_visible=is_visible,
        compliance_check_result=latest_version.compliance_check_result,
        compliance_confirmation=latest_version.compliance_confirmation,
        state=latest_version.state,
        state_changed_by=latest_version.state_changed_by,
        state_change_reason=latest_version.state_change_reason,
    )  # Build AssistantResponse
    response = AssistantResponse(
        id=id,
        created_at=assistant.created_at,
        updated_at=assistant.updated_at,
        hierarchical_access=assistant.hierarchical_access or [],
        is_visible=is_visible,
        admin_tags=assistant.admin_tags or [],
        owner_ids=owner_ids,
        owners_detailed=owners_detailed,
        subscriptions_count=getattr(assistant, "subscriptions_count", 0) or 0,
        latest_version=assistant_version_response,
    )

    logger.info(f"Returning assistant with ID: {id}")
    return response


@router.get(
    "/assistant/{id}/version/{version}",
    response_model=AssistantVersionResponse,
    summary="Get a specific version of an AI assistant",
    description="""
    Retrieve a specific version of an existing AI assistant.

    **Security:**
    - Requires authentication
    - User must have access to the assistant
    """,
    tags=["Assistants"],
    responses={
        200: {"description": "The requested assistant version"},
        401: {"description": "Unauthorized"},
        403: {"description": "User is not allowed to access the assistant"},
        404: {"description": "Assistant or version not found"},
    },
)
async def get_assistant_version(
    id: str,
    version: int,
    db: AsyncSession = Depends(get_db_session),
    user_info: AuthenticationResult = Depends(authenticate_user),
):
    logger.info(
        f"Fetching version {version} of assistant {id} for user {user_info.user_id}"
    )
    owner_lookup_cache: dict[str, dict[str, Any] | None] = {}
    assistant_repo = AssistantRepository(db)
    assistant = await assistant_repo.get(id)

    if not assistant:
        raise AssistantNotFoundException(id)

    if not await assistant.is_allowed_for_user(
        user_info.department
    ) and not await assistant_repo.is_owner(id, user_info.user_id):
        raise NotAllowedToAccessException(id)

    assistant_version = await assistant_repo.get_assistant_version(id, version)

    if not assistant_version:
        raise VersionNotFoundException(id, version)

    # Get assistant with owners safely for the owner_ids field
    assistant_with_owners = await assistant_repo.get_with_owners(id)
    if assistant_with_owners is None:
        raise AssistantNotFoundException(id)
    owner_ids = [owner.user_id for owner in assistant_with_owners.owners]

    settings = get_settings()
    if settings.owner_cache_refresh_on_read:
        missing_owner_ids = get_missing_owner_cache_ids(
            owner_ids,
            assistant_with_owners.owners,
        )
        if missing_owner_ids:
            await refresh_owner_details(missing_owner_ids, db)
            await db.commit()
            # Session commit expires ORM state; reload entities used below.
            assistant = await assistant_repo.get(id)
            assistant_version = await assistant_repo.get_assistant_version(id, version)
            assistant_with_owners = await assistant_repo.get_with_owners(id)
            if assistant is None:
                raise AssistantNotFoundException(id)
            if assistant_version is None:
                raise VersionNotFoundException(id, version)
            if assistant_with_owners is None:
                raise AssistantNotFoundException(id)

    owners_detailed = await build_owner_details(
        owner_ids,
        owner_lookup_cache,
        owners=assistant_with_owners.owners,
    )

    # Create explicit response model
    response = AssistantVersionResponse(
        id=id,
        version=assistant_version.version,
        created_at=assistant_version.created_at,
        name=assistant_version.name,
        description=assistant_version.description or "",
        info_link=assistant_version.info_link,
        system_prompt=assistant_version.system_prompt,
        hierarchical_access=assistant.hierarchical_access or [],
        creativity=assistant_version.creativity,
        default_model=assistant_version.default_model,
        examples=assistant_version.examples or [],
        quick_prompts=assistant_version.quick_prompts or [],
        tags=assistant_version.tags or [],
        tools=assistant_repo.get_tools_from_version(assistant_version),
        owner_ids=owner_ids,
        owners_detailed=owners_detailed,
        is_visible=assistant.is_visible,
        compliance_check_result=assistant_version.compliance_check_result,
        compliance_confirmation=assistant_version.compliance_confirmation,
        state=assistant_version.state,
        state_changed_by=assistant_version.state_changed_by,
        state_change_reason=assistant_version.state_change_reason,
    )

    logger.info(f"Returning version {version} of assistant {id}")
    return response
