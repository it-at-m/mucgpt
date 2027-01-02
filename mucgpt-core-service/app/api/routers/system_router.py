import hashlib
from datetime import UTC, datetime

from fastapi import APIRouter, Depends

from api.api_models import (
    AnnouncementDTO,
    AnnouncementsResponse,
    ClassificationLevelDTO,
    ClassificationSchemeDTO,
    ClassificationsDTO,
    ConfigResponse,
    ModelsDTO,
    WarningAnnouncementDTO,
)
from config.settings import (
    AnnouncementConfig,
    ClassificationLevelConfig,
    ParserBackendType,
    get_settings,
)
from config.transcription_models import KNOWN_TRANSCRIPTION_MODEL_IDS
from core.auth import authenticate_user
from core.logtools import getLogger

router = APIRouter()
settings = get_settings()
logger = getLogger(__name__)

# Warnings about transcription misconfiguration must not repeat on every
# /config request; two states exist (missing model, unknown model id).
_warned_transcription: set[str] = set()


def _warn_transcription_once(key: str, message: str) -> None:
    """Logs a transcription configuration warning only once per process."""
    if key in _warned_transcription:
        return
    _warned_transcription.add(key)
    logger.warning(message)


def _classification_scheme_dto(
    levels: list[ClassificationLevelConfig],
) -> ClassificationSchemeDTO:
    """Orders configured levels by rank for deterministic client rendering."""
    return ClassificationSchemeDTO(
        levels=[
            ClassificationLevelDTO(
                id=level.id,
                value=level.value,
                title=level.title,
                description=level.description,
                info_url=level.info_url,
                icon=level.icon,
                color=level.color,
                supported=level.supported,
            )
            for level in sorted(levels, key=lambda item: item.value)
        ]
    )


@router.get(
    "/config",
    summary="Get application configuration",
    description="This endpoint returns the configuration of the application.",
    response_model=ConfigResponse,
    responses={
        200: {
            "description": "Successful Response. RELEASE_NOTES must be configured newest to oldest; the version page opens the first entry by default.",
            "content": {
                "application/json": {
                    "examples": {
                        "populated": {
                            "summary": "Newest release note first",
                            "value": {
                                "release_notes": [
                                    {"version": "2.0.3", "content": "Latest changes"}
                                ]
                            },
                        },
                        "empty": {
                            "summary": "No release notes",
                            "value": {"release_notes": []},
                        },
                    }
                }
            },
        },
        401: {"description": "Unauthorized"},
    },
)
async def get_config(user_info=Depends(authenticate_user)) -> ConfigResponse:
    """Builds the application config response (feature flags, versions, links and model list)."""
    # Availability is evaluated against the frontend's model registry: a set but
    # unknown id would otherwise announce a model the frontend refuses to run.
    if settings.transcription_enabled and not settings.transcription_model:
        _warn_transcription_once(
            "missing-model",
            "transcription_enabled is turned on but transcription_model is not set; "
            "transcription is disabled. There is no default — set transcription_model to an id "
            "from the frontend's transcription model list.",
        )
    elif (
        settings.transcription_enabled
        and settings.transcription_model not in KNOWN_TRANSCRIPTION_MODEL_IDS
    ):
        _warn_transcription_once(
            f"unknown-model:{settings.transcription_model}",
            f"transcription_model '{settings.transcription_model}' is not a known model of the "
            "frontend's transcription model list; transcription is disabled. "
            "Set transcription_model to a known id.",
        )
    response = ConfigResponse(
        env_name=settings.env_name,
        alternative_logo=settings.alternative_logo,
        app_version=settings.app_version,
        core_version=settings.version,
        frontend_version=settings.frontend_version,
        assistant_version=settings.assistant_version,
        # Keep the configured order: the frontend opens the first note by default.
        release_notes=[note.model_dump() for note in settings.release_notes],
        document_processing_enabled=settings.parser_backend != ParserBackendType.NONE,
        # Effective availability: the flag needs a known model id (registry-checked).
        transcription_enabled=(
            settings.transcription_enabled
            and settings.transcription_model is not None
            and settings.transcription_model in KNOWN_TRANSCRIPTION_MODEL_IDS
        ),
        transcription_model=settings.transcription_model,
        ai_act_compliance_check_enabled=settings.ai_act_compliance_check_enabled,
        classifications=ClassificationsDTO(
            confidentiality=_classification_scheme_dto(
                settings.classifications.confidentiality.levels
            ),
            personal_data=_classification_scheme_dto(
                settings.classifications.personal_data.levels
            ),
        ),
        footer_link_url=settings.footer_link_url,
        footer_label=settings.footer_label,
        faq_url=settings.faq_url,
        incident_report_url=settings.incident_report_url,
        feature_request_url=settings.feature_request_url,
        contact_mail_url=settings.contact_mail_url,
        admin_role=settings.sso.admin_role,
        ad2image_url=settings.ad2image_url,
        owner_profile_url_template=settings.owner_profile_url_template,
        canvas_content_max_chars=settings.canvas_content_max_chars,
        canvas_editor_max_chars=settings.canvas_editor_max_chars,
        canvas_export_image_max_bytes=settings.canvas_export_image_max_bytes,
        canvas_allowed_html_tags=sorted(settings.canvas_allowed_html_tags),
        allowed_link_domains=sorted(settings.allowed_link_domains),
    )

    models = settings.models
    for model in models:
        dto = ModelsDTO(
            id=model.id,
            llm_name=model.id,
            display_name=model.display_name,
            max_output_tokens=model.max_output_tokens,
            max_input_tokens=model.max_input_tokens,
            context_warning_threshold_percent=model.context_warning_threshold_percent,
            context_critical_threshold_percent=model.context_critical_threshold_percent,
            description=model.description,
            short_description=model.short_description,
            input_cost_per_token=model.input_cost_per_token,
            output_cost_per_token=model.output_cost_per_token,
            supports_reasoning=model.supports_reasoning,
            supported_reasoning_efforts=model.model_info.supported_reasoning_efforts,
            default_reasoning_effort=model.model_info.default_reasoning_effort,
            knowledge_cut_off=model.knowledge_cut_off,
        )
        response.models.append(dto)
    return response


def _announcement_id(announcement: AnnouncementConfig) -> str:
    """Changes with message and start, so a dismissed announcement shows again."""
    starts_at = announcement.starts_at
    start = starts_at.astimezone(UTC).isoformat() if starts_at else ""
    content = f"{start}\n{announcement.message}"
    return hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]


@router.get(
    "/announcements",
    summary="Get the active announcements",
    description="Returns the configured info and warning while they are inside their time window, otherwise null for the respective kind.",
    response_model=AnnouncementsResponse,
    responses={
        200: {"description": "Successful Response"},
        401: {"description": "Unauthorized"},
    },
)
async def get_announcements(
    user_info=Depends(authenticate_user),
) -> AnnouncementsResponse:
    now = datetime.now(UTC)
    info = settings.announcements.info
    warning = settings.announcements.warning
    return AnnouncementsResponse(
        info=AnnouncementDTO(id=_announcement_id(info), message=info.message)
        if info.is_active(now)
        else None,
        warning=WarningAnnouncementDTO(
            id=_announcement_id(warning),
            message=warning.message,
            closable=warning.closable,
        )
        if warning.is_active(now)
        else None,
    )


@router.get(
    "/health",
    summary="Health check",
    description="This endpoint can be used to check the health of the application.",
    responses={
        200: {"description": "Successful Response"},
    },
)
def health_check() -> str:
    """Returns "OK" to signal the service is up."""
    return "OK"
