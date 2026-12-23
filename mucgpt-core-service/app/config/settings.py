import json
import logging
import re
from decimal import Decimal
from enum import StrEnum
from functools import lru_cache
from typing import Annotated, Any, Literal, NamedTuple
from urllib.parse import urljoin, urlsplit

import httpx
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    PositiveInt,
    PrivateAttr,
    SecretStr,
    TypeAdapter,
    ValidationInfo,
    field_validator,
    model_validator,
)
from pydantic.fields import FieldInfo
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
    YamlConfigSettingsSource,
)

from guardrails.sensitive_content.models import SensitiveContentCategory

MODEL_INFO_TIMEOUT_SECONDS = 8.0
PositiveSeconds = Annotated[float, Field(gt=0, allow_inf_nan=False)]
NonNegativeInt = Annotated[int, Field(ge=0)]
_LEGACY_DOCUMENT_GUARDRAIL_MESSAGE = (
    "documents.guardrails now contains guardrail IDs. Move each guardrail "
    "definition to the top-level guardrails section and reference its ID "
    "under documents.guardrails."
)

# Plain HTML tag name without attributes or brackets (canvas_allowed_html_tags).
_HTML_TAG_NAME = re.compile(r"^[a-z][a-z0-9]*$")

# allowed_link_domains sanity check: entries are glob-style patterns and
# everything except '*' is interpreted literally, so even regex syntax never
# escapes it — only the typo shapes that can never match a hostname (scheme,
# port, userinfo, path, whitespace) fail.
_LINK_PATTERN_INVALID = re.compile(r"[\s:/@]")

# Raw HTML tags the canvas editor schema understands (mirrors
# CANVAS_SUPPORTED_HTML_TAGS in mucgpt-frontend canvasHtmlWhitelist.ts;
# core and frontend are updated in sync). canvas_allowed_html_tags may only
# restrict this set — a tag the editor schema does not know cannot be
# rendered, serialized, or exported. Extending it requires a release.
SUPPORTED_CANVAS_HTML_TAGS: frozenset[str] = frozenset({"u"})


class MCPTransport(StrEnum):
    SSE = "sse"
    STREAMABLE_HTTP = "streamable_http"


class ParserBackendType(StrEnum):
    NONE = "none"
    XBERG = "xberg"


class InternalTaskModelStrength(StrEnum):
    WEAK = "weak"
    STRONG = "strong"


ReasoningEffort = Literal["none", "minimal", "low", "medium", "high", "max"]
# Ascending order; used to clamp a requested effort to the nearest supported one.
REASONING_EFFORT_ORDER: tuple[ReasoningEffort, ...] = (
    "none",
    "minimal",
    "low",
    "medium",
    "high",
    "max",
)


_logger = logging.getLogger(__name__)
_positive_int_adapter = TypeAdapter(PositiveInt)
_decimal_adapter = TypeAdapter(Decimal)


class ModelInfo(BaseModel):
    auto_enrich_from_model_info_endpoint: bool = True
    max_output_tokens: PositiveInt | None = None
    max_input_tokens: PositiveInt | None = None
    display_name: str | None = None
    description: str | None = None
    short_description: str | None = None
    internal_task_model_strength: InternalTaskModelStrength | None = None
    input_cost_per_token: Decimal | None = None
    output_cost_per_token: Decimal | None = None
    supports_reasoning: bool | None = None
    supported_reasoning_efforts: list[ReasoningEffort] | None = None
    default_reasoning_effort: ReasoningEffort | None = None
    supports_temperature: bool = True
    # Whether the model can consume image input. The AG-UI run-input mapper
    # enforces this as a fail-closed gate before the run starts (a deliberate
    # deviation from the spec's "skip unusable parts" rule, kept for privacy).
    supports_vision: bool = False
    knowledge_cut_off: str | None = None
    # Creativity to temperature mappings
    creativity_low_temperature: float | None = None
    creativity_medium_temperature: float | None = None
    creativity_high_temperature: float | None = None
    context_warning_threshold_percent: int = Field(default=75, ge=1, le=100)
    context_critical_threshold_percent: int = Field(default=90, ge=1, le=100)

    @model_validator(mode="after")
    def check_threshold_order(self) -> "ModelInfo":
        """Enforces warning < critical context thresholds."""
        if (
            self.context_warning_threshold_percent
            >= self.context_critical_threshold_percent
        ):
            raise ValueError(
                "context_warning_threshold_percent must be lower than "
                "context_critical_threshold_percent"
            )
        return self


DeepAgentBuiltinTool = Literal[
    "write_todos",
    "ls",
    "read_file",
    "write_file",
    "edit_file",
    "delete",
    "glob",
    "grep",
    "execute",
    "task",
]


DEFAULT_BUILTIN_TOOL_RUN_LIMITS: dict[DeepAgentBuiltinTool, int | None] = {
    "read_file": 20,
    "grep": 20,
}


class DeepAgentModelConfig(BaseModel):
    """Model-specific Deep Agents harness configuration."""

    enabled_builtin_tools: set[DeepAgentBuiltinTool] = Field(default_factory=set)
    builtin_tool_run_limits: dict[DeepAgentBuiltinTool, PositiveInt | None] = Field(
        default_factory=DEFAULT_BUILTIN_TOOL_RUN_LIMITS.copy
    )
    enable_subagents: bool = False
    enable_summarization: bool | None = False

    @field_validator("builtin_tool_run_limits", mode="before")
    @staticmethod
    def merge_builtin_tool_run_limits(value):
        # Partial overrides retain defaults; explicit null disables one limit,
        # and null for the whole section disables all of them.
        if value is None:
            return {}
        if isinstance(value, dict):
            return {**DEFAULT_BUILTIN_TOOL_RUN_LIMITS, **value}
        return value


class ProviderConfig(BaseModel):
    """Connection settings for one AI provider (gateway, Azure resource, ...)."""

    type: Literal["openai", "azure"]
    endpoint: HttpUrl
    api_key: SecretStr
    api_version: str = ""

    @field_validator("type", mode="before")
    @staticmethod
    def normalize_type(value):
        """Accepts any casing and normalizes the provider type to lowercase."""
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("api_key", mode="before")
    @staticmethod
    def parse_secret(value):
        """Coerces plain strings into SecretStr for the api_key field."""
        if isinstance(value, str):
            return SecretStr(value)
        return value


# Fields that used to live on each model entry. They are provider-level now and
# must not be configured per model anymore (see models[].provider).
_PROVIDER_LEVEL_FIELDS = frozenset({"type", "endpoint", "api_key", "api_version"})


class ModelsConfig(BaseModel):
    provider: str = ""
    deep_agent: DeepAgentModelConfig = Field(default_factory=DeepAgentModelConfig)
    type: str = Field(..., min_length=1)
    # Identifier used for requests (chat request `model` field) and internal
    # references; it is also the model string sent to the provider. The
    # human-readable counterpart for the frontend is model_info.display_name.
    id: str = Field(..., min_length=1)
    deployment: str = ""
    endpoint: HttpUrl
    api_key: SecretStr
    api_version: str = ""
    model_info: ModelInfo = Field(default_factory=ModelInfo)
    _metadata_enriched: bool = PrivateAttr(default=False)

    @field_validator("api_key", mode="before")
    @staticmethod
    def parse_secret(value):
        """Coerces plain strings into SecretStr for the api_key field."""
        if isinstance(value, str):
            return SecretStr(value)
        return value

    @model_validator(mode="before")
    @staticmethod
    def bundle_model_info(data):
        """Normalizes flat model entries into the nested model_info payload before validation."""
        if not isinstance(data, dict):
            return data

        info_fields = {
            "auto_enrich_from_model_info_endpoint",
            "auto_enrich",
            "max_output_tokens",
            "max_input_tokens",
            "display_name",
            "description",
            "short_description",
            "internal_task_model_strength",
            "input_cost_per_token",
            "output_cost_per_token",
            "supports_reasoning",
            "supported_reasoning_efforts",
            "default_reasoning_effort",
            "supports_temperature",
            "supports_vision",
            "knowledge_cut_off",
            "creativity_low_temperature",
            "creativity_medium_temperature",
            "creativity_high_temperature",
            "context_warning_threshold_percent",
            "context_critical_threshold_percent",
        }

        existing_info = data.get("model_info")
        if isinstance(existing_info, ModelInfo):
            info_payload: dict[str, Any] = existing_info.model_dump()
        elif isinstance(existing_info, dict):
            info_payload = dict(existing_info)
        else:
            info_payload = {}

        for field in info_fields:
            if field in data:
                info_payload.setdefault(field, data.pop(field))

        if (
            "auto_enrich_from_model_info_endpoint" not in info_payload
            and "auto_enrich" in info_payload
        ):
            info_payload["auto_enrich_from_model_info_endpoint"] = info_payload.pop(
                "auto_enrich"
            )

        data["model_info"] = info_payload
        return data

    @model_validator(mode="after")
    @staticmethod
    def ensure_model_metadata(model: "ModelsConfig") -> "ModelsConfig":
        """Ensure model metadata is consistent before optional enrichment."""

        info = model.model_info
        info.display_name = (info.display_name or "").strip() or None
        info.description = (info.description or "").strip() or None
        info.short_description = (info.short_description or "").strip() or None

        if _has_complete_metadata(info):
            return model

        if not info.auto_enrich_from_model_info_endpoint:
            missing_fields = _missing_metadata_fields(info)
            raise ValueError(
                "Model metadata incomplete and auto_enrich_from_model_info_endpoint disabled: "
                + ", ".join(sorted(missing_fields))
            )

        return model

    @property
    def max_output_tokens(self) -> PositiveInt | None:
        """Delegates max output tokens to the nested model info."""
        return self.model_info.max_output_tokens

    @max_output_tokens.setter
    def max_output_tokens(self, value: PositiveInt | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.max_output_tokens = value

    @property
    def max_input_tokens(self) -> PositiveInt | None:
        """Delegates max context tokens to the nested model info."""
        return self.model_info.max_input_tokens

    @max_input_tokens.setter
    def max_input_tokens(self, value: PositiveInt | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.max_input_tokens = value

    @property
    def context_warning_threshold_percent(self) -> int:
        """Delegates the context-window warning threshold to the model info."""
        return self.model_info.context_warning_threshold_percent

    @context_warning_threshold_percent.setter
    def context_warning_threshold_percent(self, value: int) -> None:
        """Stores the value in the nested model info."""
        self.model_info.context_warning_threshold_percent = value

    @property
    def context_critical_threshold_percent(self) -> int:
        """Delegates the context-window critical threshold to the model info."""
        return self.model_info.context_critical_threshold_percent

    @context_critical_threshold_percent.setter
    def context_critical_threshold_percent(self, value: int) -> None:
        """Stores the value in the nested model info."""
        self.model_info.context_critical_threshold_percent = value

    @property
    def display_name(self) -> str | None:
        """Delegates the human-readable model name to the nested model info."""
        return self.model_info.display_name

    @display_name.setter
    def display_name(self, value: str | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.display_name = (value or "").strip() or None

    @property
    def description(self) -> str | None:
        """Delegates the model description to the nested model info."""
        return self.model_info.description

    @description.setter
    def description(self, value: str | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.description = (value or "").strip() or None

    @property
    def short_description(self) -> str | None:
        """Delegates the short model description to the nested model info."""
        return self.model_info.short_description

    @short_description.setter
    def short_description(self, value: str | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.short_description = (value or "").strip() or None

    @property
    def input_cost_per_token(self) -> Decimal | None:
        """Delegates input token cost to the nested model info."""
        return self.model_info.input_cost_per_token

    @input_cost_per_token.setter
    def input_cost_per_token(self, value: Decimal | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.input_cost_per_token = value

    @property
    def output_cost_per_token(self) -> Decimal | None:
        """Delegates output token cost to the nested model info."""
        return self.model_info.output_cost_per_token

    @output_cost_per_token.setter
    def output_cost_per_token(self, value: Decimal | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.output_cost_per_token = value

    @property
    def supports_reasoning(self) -> bool | None:
        """Delegates the reasoning capability flag to the nested model info."""
        return self.model_info.supports_reasoning

    @supports_reasoning.setter
    def supports_reasoning(self, value: bool | None) -> None:
        """Stores the value in the nested model info."""
        self.model_info.supports_reasoning = value

    @property
    def supports_temperature(self) -> bool:
        """Delegates the configured temperature capability to the model info."""
        return self.model_info.supports_temperature

    @supports_temperature.setter
    def supports_temperature(self, value: bool) -> None:
        """Stores the configured temperature capability in the model info."""
        self.model_info.supports_temperature = value

    @property
    def knowledge_cut_off(self) -> str | None:
        """Delegates the knowledge cutoff date to the nested model info."""
        return self.model_info.knowledge_cut_off

    @knowledge_cut_off.setter
    def knowledge_cut_off(self, value: str | None) -> None:
        """Stores the value in the nested model info."""
        cleaned = (value or "").strip() or None
        self.model_info.knowledge_cut_off = cleaned

    def get_temperature_for_creativity(self, creativity: str) -> float:
        """Convert creativity level to temperature value for this model.

        Args:
            creativity: One of "low", "medium", "high"

        Returns:
            Temperature value for the given creativity level

        Raises:
            ValueError: If creativity level is invalid
        """
        # Default temperature values if not configured
        default_temps = {
            "low": 0.0,
            "medium": 0.5,
            "high": 1.0,
        }

        if creativity not in default_temps:
            raise ValueError(
                f"Invalid creativity level: {creativity}. Must be one of: low, medium, high"
            )

        # Use model-specific temperature if configured, otherwise use default
        if creativity == "low":
            return (
                self.model_info.creativity_low_temperature
                if self.model_info.creativity_low_temperature is not None
                else default_temps["low"]
            )
        elif creativity == "medium":
            return (
                self.model_info.creativity_medium_temperature
                if self.model_info.creativity_medium_temperature is not None
                else default_temps["medium"]
            )
        else:  # high
            return (
                self.model_info.creativity_high_temperature
                if self.model_info.creativity_high_temperature is not None
                else default_temps["high"]
            )


class SSOConfig(BaseModel):
    """SSO configuration (nested under SSO key in YAML)."""

    role: str | None = None
    admin_role: str | None = None
    user_id_claim: str = "user_id"
    organization_unit_claim: str = "organization_unit"


DataClassification = Literal["public", "internal", "confidential"]
DEFAULT_DATA_CLASSIFICATION: DataClassification = "public"


class MCPToolOverride(BaseModel):
    """Configuration for overriding an individual MCP tool's metadata."""

    name: str
    description: str | None = None
    group: str | None = None
    require_approval: bool | None = None
    data_classification: DataClassification | None = None
    run_limit: PositiveInt | None = None

    @field_validator("group")
    @staticmethod
    def validate_group(value: str | None) -> str | None:
        """Reject whitespace-only group names while allowing empty fallback values."""
        if value and not value.strip():
            raise ValueError("group cannot contain only whitespace")
        return value


class MCPSourceConfig(BaseModel):
    """Single MCP source configuration."""

    model_config = ConfigDict(extra="forbid")

    url: str
    transport: MCPTransport
    forward_token: bool = False
    forward_auth_override: SecretStr | None = None
    headers: dict[str, SecretStr] | None = None
    group: str | None = None
    require_approval: bool = False
    data_classification: DataClassification = DEFAULT_DATA_CLASSIFICATION
    allowed_tools: list[str] | None = None
    overrides: list[MCPToolOverride] | None = None
    run_limit: PositiveInt | None = None

    @field_validator("forward_auth_override", mode="before")
    @staticmethod
    def parse_forward_auth_override(value):
        """Coerces plain strings into SecretStr for forward auth overrides."""
        if isinstance(value, str):
            return SecretStr(value)
        return value

    @field_validator("headers", mode="before")
    @staticmethod
    def parse_secret_headers(value):
        """Coerces every header value into SecretStr."""
        if value is None:
            return None
        if not isinstance(value, dict):
            return value

        parsed: dict[str, SecretStr] = {}
        for key, header_value in value.items():
            if isinstance(header_value, SecretStr):
                parsed[key] = header_value
            elif isinstance(header_value, str):
                parsed[key] = SecretStr(header_value)
            else:
                parsed[key] = SecretStr(str(header_value))
        return parsed

    @model_validator(mode="after")
    @staticmethod
    def validate_source_config(source: "MCPSourceConfig") -> "MCPSourceConfig":
        """Reject ambiguous per-tool overrides and no-op auth configuration."""
        override_names: set[str] = set()
        for override in source.overrides or []:
            if override.name in override_names:
                raise ValueError(f"duplicate MCP tool override name {override.name!r}")
            override_names.add(override.name)

        if source.forward_auth_override is not None and not source.forward_token:
            raise ValueError(
                "forward_auth_override requires forward_token=true to avoid no-op auth configuration"
            )
        return source


class MCPConfig(BaseModel):
    """MCP configuration (nested under MCP key in YAML)."""

    sources: dict[str, MCPSourceConfig] | None = None
    cache_ttl: int = 12 * 60 * 60  # 12h in s
    force_reload: bool = (
        False  # If true, bypass cache reads and refresh tools by default
    )


class RedisConfig(BaseModel):
    """Redis configuration (nested under REDIS key in YAML)."""

    host: str | None = None
    port: int = 6379
    username: SecretStr | None = None
    password: SecretStr | None = None


class ResolvedPool(NamedTuple):
    """A pool's size knobs with the shared fallbacks filled in."""

    min_size: int
    max_size: int
    max_idle: float
    max_waiting: int


class PoolConfig(BaseModel):
    """Size knobs for one psycopg connection pool.

    ``None`` falls back to the shared ``db.pool_*`` settings, which stay the
    single source of sizing when a pool section is omitted.
    """

    # Always-open DB connections the pool keeps alive.
    min_size: PositiveInt | None = None
    # Hard cap on open connections; further requests queue, then fail.
    max_size: PositiveInt | None = None
    # Seconds after which an unused connection beyond min_size is closed.
    max_idle: PositiveSeconds | None = None
    # Requests queued waiting for a connection; 0 means unbounded.
    max_waiting: NonNegativeInt | None = None


class EnginePoolConfig(BaseModel):
    """Size knobs for one SQLAlchemy engine's connection pool."""

    # Always-open DB connections the pool retains after use.
    pool_size: PositiveInt = 5
    # Extra connections opened on demand beyond pool_size, closed after use.
    max_overflow: NonNegativeInt = 10


class ChatsEnginePoolConfig(EnginePoolConfig):
    """Chats/canvas engine defaults; a partial section keeps these."""

    max_overflow: NonNegativeInt = 5


class CatalogEnginePoolConfig(EnginePoolConfig):
    """Document catalog engine defaults; a partial section keeps these."""

    pool_size: PositiveInt = 2
    max_overflow: NonNegativeInt = 2


class DBConfig(BaseModel):
    """PostgreSQL configuration (nested under db key in YAML)."""

    host: str = "checkpoint-postgres"
    port: int = 5432
    name: str = "checkpoints"
    user: str = "admin"
    password: SecretStr = SecretStr("admin")
    # Shared fallbacks for the psycopg pools (conversation persistence and
    # document store). Every replica holds its own pools, so the sum across
    # replicas plus unpooled document-lock sessions must stay below the
    # server's max_connections.
    pool_min_size: PositiveInt = 4
    pool_max_size: PositiveInt = 20
    # Seconds after which an unused connection beyond min_size is closed.
    pool_max_idle: PositiveSeconds = 60.0
    # Requests queued waiting for a pooled connection; 0 means unbounded.
    pool_max_waiting: NonNegativeInt = 50
    # Seconds to wait for a pooled connection before failing the operation.
    pool_timeout: PositiveSeconds = 30.0
    # Bounds one TCP/TLS connect attempt so a pool worker cannot hang forever.
    connect_timeout: PositiveSeconds = 10.0
    # Bounds one statement on the catalog/conversation engine, so a lock wait or
    # slow query cannot hold a pooled connection. It does not cover transaction
    # finalization: deferred work at COMMIT runs outside the statement limit.
    statement_timeout: PositiveSeconds = 60.0
    # Per-component overrides of the shared pool fallbacks.
    conversation_pool: PoolConfig = Field(default_factory=PoolConfig)
    document_pool: PoolConfig = Field(default_factory=PoolConfig)
    # The two SQLAlchemy engines are configured separately: chats/canvas serves
    # every history, title, favorite and canvas request; the catalog serves
    # only the document library.
    chats_engine: ChatsEnginePoolConfig = Field(default_factory=ChatsEnginePoolConfig)
    catalog_engine: CatalogEnginePoolConfig = Field(
        default_factory=CatalogEnginePoolConfig
    )

    @field_validator("statement_timeout")
    @classmethod
    def check_statement_timeout_fits_postgres(cls, value: float) -> float:
        """Reject a value PostgreSQL would refuse when the engine connects."""
        if round(value * 1000) > 2_147_483_647:
            raise ValueError("db.statement_timeout must not exceed 2147483.647 seconds")
        return value

    @model_validator(mode="after")
    def check_pool_sizes(self) -> "DBConfig":
        """Reject a range psycopg_pool would refuse when the pools are created."""
        if self.pool_min_size > self.pool_max_size:
            raise ValueError("db.pool_min_size must not exceed db.pool_max_size")
        for name in ("conversation_pool", "document_pool"):
            resolved = self.resolved_pool(getattr(self, name))
            if resolved.min_size > resolved.max_size:
                raise ValueError(
                    f"db.{name}.min_size must not exceed db.{name}.max_size"
                )
        return self

    def resolved_pool(self, pool: PoolConfig) -> ResolvedPool:
        """Fill in the per-pool unset knobs from the shared fallbacks."""
        return ResolvedPool(
            min_size=(
                pool.min_size if pool.min_size is not None else self.pool_min_size
            ),
            max_size=(
                pool.max_size if pool.max_size is not None else self.pool_max_size
            ),
            max_idle=(
                pool.max_idle if pool.max_idle is not None else self.pool_max_idle
            ),
            max_waiting=(
                pool.max_waiting
                if pool.max_waiting is not None
                else self.pool_max_waiting
            ),
        )


class SensitiveContentGuardrailConfig(BaseModel):
    """Detect personal data and secrets in extracted document text."""

    enabled: bool = True
    # Own organisation's addresses (e.g. "muenchen.de") appear in nearly every
    # official letter; ignoring them avoids flagging every upload.
    ignored_email_domains: list[str] = Field(default_factory=list)
    disabled_categories: list[SensitiveContentCategory] = Field(default_factory=list)


class DocumentConfig(BaseModel):
    """Bounds for the extracted-text document library (not the legacy /parse API)."""

    max_upload_bytes: PositiveInt = 100 * 1024 * 1024
    max_text_bytes: PositiveInt = 5 * 1024 * 1024
    parser_response_max_bytes: PositiveInt = 10 * 1024 * 1024
    preview_max_chars: PositiveInt = 1000
    ingestion_timeout: PositiveSeconds = 300.0
    deletion_timeout: PositiveSeconds = 90.0
    cleanup_timeout: PositiveSeconds = 60.0
    # Retry stale processing/deleting rows so quota slots return without manual
    # intervention. Rows are only reclaimed once no worker holds their lock.
    recovery_enabled: bool = True
    recovery_interval_seconds: PositiveSeconds = 300.0
    recovery_stale_after_seconds: PositiveSeconds = 900.0
    recovery_batch_size: PositiveInt = 50
    # IDs from the top-level guardrail registry that are enabled for documents.
    guardrails: list[str] = Field(default_factory=lambda: ["sensitive_content"])

    @field_validator("guardrails", mode="before")
    @classmethod
    def reject_document_local_guardrails(cls, value: Any) -> Any:
        """Require guardrail definitions to live in the central registry."""
        if isinstance(value, dict):
            raise ValueError(_LEGACY_DOCUMENT_GUARDRAIL_MESSAGE)
        return value

    @field_validator("guardrails")
    @classmethod
    def validate_document_guardrail_ids(cls, value: list[str]) -> list[str]:
        """Reject duplicate IDs rather than silently applying one twice."""
        if len(value) != len(set(value)):
            raise ValueError("documents.guardrails must not contain duplicate IDs")
        return value


# Classification levels are referenced by `id`, while `value` is the comparable
# rank. Ids and icon names share the same lowercase slug shape.
_CLASSIFICATION_SLUG = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$")
_GUARDRAIL_ID = re.compile(r"^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$")

ClassificationColor = Literal[
    "neutral", "info", "success", "warning", "danger", "brand"
]

# JavaScript clients parse the rank as a Number; above 2**53 - 1 distinct ranks
# would collapse to the same value.
_MAX_SAFE_RANK = 2**53 - 1


class ClassificationLevelConfig(BaseModel):
    """One configured level of a classification dimension."""

    model_config = ConfigDict(extra="forbid")

    # Stable reference used by stored classifications and other configuration.
    id: str
    # Comparable rank (higher means more sensitive); never reuse a value. Capped
    # at the largest integer JavaScript represents exactly so distinct ranks
    # stay distinguishable in the JSON /config response.
    value: int = Field(..., ge=0, le=_MAX_SAFE_RANK)
    title: str
    description: str | None = None
    info_url: str | None = None
    # Fluent icon slug; the frontend maps unknown slugs to its default icon.
    icon: str | None = None
    color: ClassificationColor = "neutral"
    # False keeps existing classifications readable but disallows new final
    # assignments. Document review may accept unsupported personal-data sources.
    supported: bool = True

    @field_validator("id")
    @classmethod
    def validate_id(cls, value: str) -> str:
        """Requires a lowercase slug so ids stay stable across title edits."""
        if not _CLASSIFICATION_SLUG.fullmatch(value):
            raise ValueError(
                f"Invalid classification level id {value!r}: use a lowercase slug "
                "such as 'public' or 'strictly-confidential'."
            )
        return value

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        """Rejects blank titles; they are the only label users see."""
        title = value.strip()
        if not title:
            raise ValueError("Classification level title must not be empty.")
        if len(title) > 120:
            raise ValueError(
                "Classification level title must be at most 120 characters."
            )
        return title

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        """Trims descriptions and normalizes blank values to None."""
        if value is None:
            return None
        description = value.strip()
        if len(description) > 1000:
            raise ValueError(
                "Classification level description must be at most 1000 characters."
            )
        return description or None

    @field_validator("info_url")
    @classmethod
    def validate_info_url(cls, value: str | None) -> str | None:
        """Restricts guidance links to absolute http(s) URLs."""
        if value is None:
            return None
        try:
            parsed = urlsplit(value)
            # Accessing `port` raises for a non-numeric or out-of-range port.
            parsed.port
        except ValueError:
            parsed = None
        if (
            parsed is None
            or parsed.scheme not in {"http", "https"}
            # `netloc` alone is not enough: "https://:443/guide" has a port but
            # no hostname.
            or not parsed.hostname
        ):
            raise ValueError(
                f"Invalid classification level info_url {value!r}: use an absolute "
                "http(s) URL with a hostname."
            )
        return value

    @field_validator("icon")
    @classmethod
    def validate_icon(cls, value: str | None) -> str | None:
        """Restricts icons to slugs the frontend registry can resolve."""
        if value is None:
            return None
        if not _CLASSIFICATION_SLUG.fullmatch(value):
            raise ValueError(
                f"Invalid classification level icon {value!r}: use a Fluent icon "
                "slug such as 'lock-closed'."
            )
        return value


class ClassificationSchemeConfig(BaseModel):
    """Levels of one classification dimension (e.g. confidentiality)."""

    model_config = ConfigDict(extra="forbid")

    # Empty means the dimension is not configured for this deployment.
    levels: list[ClassificationLevelConfig] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_levels(self) -> "ClassificationSchemeConfig":
        """Rejects ambiguous catalogs and unusable dimensions at startup."""
        if not self.levels:
            return self

        ids = [level.id for level in self.levels]
        duplicate_ids = sorted({value for value in ids if ids.count(value) > 1})
        if duplicate_ids:
            raise ValueError(
                "Duplicate classification level id(s): "
                + ", ".join(duplicate_ids)
                + ". Every level of a dimension needs a unique id."
            )

        values = [level.value for level in self.levels]
        duplicate_values = sorted(
            {value for value in values if values.count(value) > 1}
        )
        if duplicate_values:
            raise ValueError(
                "Duplicate classification level value(s): "
                + ", ".join(str(value) for value in duplicate_values)
                + ". Every level of a dimension needs a unique value."
            )

        if not any(level.supported for level in self.levels):
            raise ValueError(
                "At least one classification level must be supported: true. "
                "Otherwise the dimension cannot be used for new classifications."
            )
        return self


class ClassificationsConfig(BaseModel):
    """Deployment-defined classification dimensions exposed to clients."""

    model_config = ConfigDict(extra="forbid")

    confidentiality: ClassificationSchemeConfig = Field(
        default_factory=ClassificationSchemeConfig
    )
    personal_data: ClassificationSchemeConfig = Field(
        default_factory=ClassificationSchemeConfig
    )


class PromptConfig(BaseModel):
    """A prompt inside a Langfuse folder."""

    name: str
    label: str = "production"


class PromptFolderConfig(BaseModel):
    """A Langfuse folder and the prompts loaded from it."""

    name: str
    prompts: list[PromptConfig]


class PromptPoolConfig(BaseModel):
    """Configured Langfuse prompt folders."""

    folders: list[PromptFolderConfig] = Field(default_factory=list)


class ReleaseNoteConfig(BaseModel):
    """A release-note entry shown by the frontend."""

    version: str = Field(..., min_length=1)
    content: str = Field(..., min_length=1)


# Backward-compatible aliases
SSOSettings = SSOConfig
MCPSettings = MCPConfig
RedisSettings = RedisConfig


def _reject_legacy_document_guardrails(source_data: dict[str, Any]) -> None:
    """Reject obsolete nested guardrail definitions in one settings source."""
    documents = _get_case_insensitive(source_data, "documents")
    guardrails = (
        _get_case_insensitive(documents, "guardrails")
        if isinstance(documents, dict)
        else None
    )
    if isinstance(guardrails, dict):
        raise ValueError(_LEGACY_DOCUMENT_GUARDRAIL_MESSAGE)


def _get_case_insensitive(data: dict[str, Any], key: str) -> Any:
    return next(
        (
            value
            for candidate, value in data.items()
            if isinstance(candidate, str) and candidate.casefold() == key
        ),
        None,
    )


def _reject_raw_environment_guardrails(source: PydanticBaseSettingsSource) -> None:
    """Inspect a raw JSON documents env value before nested env vars merge in."""
    env_vars = getattr(source, "env_vars", None)
    if not isinstance(env_vars, dict):
        return
    documents_key = f"{source.config.get('env_prefix', '')}documents".lower()
    raw_documents = next(
        (value for key, value in env_vars.items() if key.lower() == documents_key),
        None,
    )
    if isinstance(raw_documents, str):
        try:
            raw_documents = json.loads(raw_documents)
        except json.JSONDecodeError:
            # Leave malformed values to the settings source's normal parser error.
            return
    if isinstance(raw_documents, dict):
        _reject_legacy_document_guardrails({"documents": raw_documents})


class _GuardrailCheckingSettingsSource(PydanticBaseSettingsSource):
    """Check an individual source before pydantic-settings merges source values."""

    def __init__(self, source: PydanticBaseSettingsSource):
        super().__init__(source.settings_cls)
        self.source = source
        # Preserve source names in pydantic-settings' source-state bookkeeping.
        self.__name__ = type(source).__name__

    def get_field_value(
        self, field: FieldInfo, field_name: str
    ) -> tuple[Any, str, bool]:
        return self.source.get_field_value(field, field_name)

    def __call__(self) -> dict[str, Any]:
        self.source._set_current_state(self.current_state)
        self.source._set_settings_sources_data(self.settings_sources_data)
        _reject_raw_environment_guardrails(self.source)
        source_data = self.source()
        _reject_legacy_document_guardrails(source_data)
        return source_data


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="MUCGPT_CORE_",
        extra="ignore",
        case_sensitive=False,
        env_file=".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        env_nested_delimiter="__",
        nested_model_default_partial_update=True,
        yaml_file="config.yaml",
        yaml_file_encoding="utf-8",
    )
    # General settings
    version: str = Field(default="")
    log_config: str = "logconf.yaml"

    # Frontend settings
    env_name: str = "MUCGPT"
    alternative_logo: bool = False
    app_version: str = "unknown"
    frontend_version: str = "unknown"
    assistant_version: str = "unknown"
    # Keep the configured order: the frontend opens the first note by default.
    release_notes: list[ReleaseNoteConfig] = Field(default_factory=list)
    footer_link_url: str | None = None
    footer_label: str | None = None
    faq_url: str | None = None
    incident_report_url: str | None = None
    feature_request_url: str | None = None
    contact_mail_url: str | None = None
    ad2image_url: str | None = None
    owner_profile_url_template: str | None = None

    # Backend settings
    unauthorized_user_redirect_url: str = ""
    # Provider-level connection settings (endpoint, credentials). Must be declared
    # before models so the models validator can resolve provider references.
    providers: dict[str, ProviderConfig] = Field(default_factory=dict)
    models: list[ModelsConfig] = []
    # Reasoning effort for reasoning models when neither the request nor the model
    # sets one. None omits the parameter so the provider default applies.
    fallback_reasoning_effort: ReasoningEffort | None = "low"
    memory_service_url: str = ""
    prompts: PromptPoolConfig = Field(default_factory=PromptPoolConfig)
    # Central guardrail definitions, keyed by stable IDs referenced from
    # attachment points such as documents.guardrails.
    guardrails: dict[str, SensitiveContentGuardrailConfig] = Field(
        default_factory=lambda: {"sensitive_content": SensitiveContentGuardrailConfig()}
    )

    # Parsing
    parser_backend: ParserBackendType = ParserBackendType.NONE
    xberg_url: str = ""
    xberg_timeout: float = 120.0
    # Total wall-clock limit for one /v1/parse request. xberg_timeout only bounds
    # HTTP inactivity, so a trickling response needs its own deadline.
    parse_timeout: PositiveSeconds = 180.0

    # Frontend feature flags
    # Enables the browser-based speech-to-text UI. Transcription runs fully
    # client-side; the backend only gates the feature via this flag and announces
    # the single transcription model, whose id must match an entry of the
    # frontend's TRANSCRIPTION_MODELS list (no audio is uploaded).
    transcription_enabled: bool = False
    # The one Hugging Face model id (see the frontend TRANSCRIPTION_MODELS list)
    # used for transcription by every user. There is no default and no fallback:
    # core and frontend are updated in sync, and an unset id simply keeps the
    # feature disabled. Defaults to the NVIDIA Canary 180M Flash ONNX export in
    # the examples below: multilingual (en/de/fr/es), good German WER, and it
    # runs entirely on WASM — no WebGPU needed.
    transcription_model: str | None = None
    ai_act_compliance_check_enabled: bool = True
    compliance_cache_enabled: bool = True
    compliance_cache_ttl_seconds: PositiveInt = 30 * 60
    # Bound concurrent one-time browser chat imports across all core instances.
    # Each lease expires so a crashed worker cannot consume a slot forever.
    chat_migration_max_concurrent_imports: PositiveInt = 4
    chat_migration_slot_ttl_seconds: PositiveInt = 5 * 60

    # Canvas
    # Maximum persisted canvas content length (characters); the agent tools and
    # the CanvasState request model derive their caps from this.
    canvas_content_max_chars: PositiveInt = 256 * 1024
    # Editor input limit (characters). The export endpoint caps the serialized
    # markdown/html at 4× this to leave headroom for markup and separators.
    canvas_editor_max_chars: PositiveInt = 512 * 1024
    # Maximum size (bytes) of a single image the export converters embed or
    # fetch server-side; the frontend applies the same limit when it inlines
    # approved images as data URIs, so both sides degrade oversized images
    # consistently and the export cannot be blown up by one huge payload.
    canvas_export_image_max_bytes: PositiveInt = 5 * 1024 * 1024
    # HTML tag names the canvas allows inside its GFM markdown (e.g. <u> for
    # underline, which GFM cannot express). Entries must be lowercase plain tag
    # names without attributes; everything else the canvas tools reject and the
    # frontend sanitizer escapes to literal text. An empty list disables raw
    # HTML in the canvas entirely.
    canvas_allowed_html_tags: list[str] = ["u"]

    # Glob-style host patterns ('*' matches any sequence of characters,
    # everything else is literal) whose links render clickable without URL
    # sanitization; matched in full against the URL hostname. "*.company.de"
    # covers subdomains, the apex needs its own entry; invalid shapes fail
    # startup validation.
    allowed_link_domains: list[str] = []

    # Nested sub-configurations
    sso: SSOConfig = Field(default_factory=SSOConfig)
    mcp: MCPConfig = Field(default_factory=MCPConfig)
    redis: RedisConfig = Field(default_factory=RedisConfig)
    db: DBConfig = Field(default_factory=DBConfig)
    documents: DocumentConfig = Field(default_factory=DocumentConfig)
    # Central confidentiality and personal-data classification catalogs. Empty
    # by default; deployments configure the levels they actually use.
    classifications: ClassificationsConfig = Field(
        default_factory=ClassificationsConfig
    )

    @model_validator(mode="before")
    @classmethod
    def reject_legacy_sso_keys(cls, data):
        """Fails startup on legacy uppercase SSO keys instead of ignoring them.

        Uppercase keys are silently dropped by the lowercase rename, which
        would leave sso.role/admin_role unset and silently skip the role
        check in authenticate(). Rejecting them enforces the migration.
        """
        if not isinstance(data, dict):
            return data
        if "SSO" in data:
            raise ValueError("Top-level 'SSO' is no longer read. Rename it to 'sso'.")
        sso = data.get("sso")
        if isinstance(sso, dict) and ("ROLE" in sso or "ADMIN_ROLE" in sso):
            raise ValueError(
                "Keys 'ROLE' and 'ADMIN_ROLE' under 'sso' are no longer read. "
                "Rename them to 'role' and 'admin_role'."
            )
        return data

    @field_validator("canvas_allowed_html_tags", mode="before")
    @classmethod
    def normalize_canvas_allowed_html_tags(cls, value):
        """Lowercases and stringifies entries so YAML/env can carry 'U' or ['u', 'ins']."""
        if not isinstance(value, list):
            return value
        return [entry.lower() if isinstance(entry, str) else entry for entry in value]

    @model_validator(mode="after")
    @staticmethod
    def validate_canvas_allowed_html_tags(settings) -> "Settings":
        """Whitespace-free plain tag names only; and every entry must be one the
        editor schema supports: config may restrict the whitelist, never extend
        it (a tag the frontend does not understand would silently degrade)."""
        for tag in settings.canvas_allowed_html_tags:
            if not isinstance(tag, str) or not _HTML_TAG_NAME.match(tag):
                raise ValueError(
                    f"Invalid canvas_allowed_html_tags entry {tag!r}: entries must be "
                    "lowercase plain HTML tag names without attributes or brackets."
                )
            if tag not in SUPPORTED_CANVAS_HTML_TAGS:
                raise ValueError(
                    f"canvas_allowed_html_tags entry {tag!r} is not supported by this "
                    f"release. Supported tags: {sorted(SUPPORTED_CANVAS_HTML_TAGS)}. "
                    "Extending the whitelist requires a core+frontend release."
                )
        return settings

    @model_validator(mode="after")
    @staticmethod
    def validate_document_guardrails(settings: "Settings") -> "Settings":
        """Ensure document attachment IDs resolve to centrally defined guardrails."""
        for guardrail_id in settings.guardrails:
            if not _GUARDRAIL_ID.fullmatch(guardrail_id):
                raise ValueError(
                    f"Invalid guardrail ID {guardrail_id!r}: use a lowercase "
                    "snake_case ID such as 'sensitive_content'."
                )
        unresolved = sorted(
            set(settings.documents.guardrails) - set(settings.guardrails)
        )
        if unresolved:
            raise ValueError(
                "documents.guardrails references undefined guardrail ID(s): "
                f"{', '.join(unresolved)}. Define them in the top-level guardrails section."
            )
        if len(settings.documents.guardrails) > 1:
            raise ValueError(
                "Only one document guardrail is currently supported; configure one "
                "ID under documents.guardrails."
            )
        return settings

    @field_validator("allowed_link_domains", mode="before")
    @classmethod
    def normalize_allowed_link_domains(cls, value):
        """Lowercases entries so YAML/env can carry 'WWW.Muenchen.de'."""
        if not isinstance(value, list):
            return value
        return [entry.lower() if isinstance(entry, str) else entry for entry in value]

    @model_validator(mode="after")
    @staticmethod
    def validate_allowed_link_domains(settings) -> "Settings":
        """Glob pattern sanity: the frontend ports the same '*' translation,
        so arbitrary regex syntax is a harmless literal — but entries
        containing scheme/port/userinfo/path characters can never match a
        hostname, non-ASCII entries can never match (URL hosts are punycode),
        and a '*' whose remainder holds fewer than two dots reaches lookalike
        hosts such as 'evil-company.de', always a config mistake."""
        for domain in settings.allowed_link_domains:
            if (
                not isinstance(domain, str)
                or not domain
                or not domain.isascii()
                or _LINK_PATTERN_INVALID.search(domain)
            ):
                raise ValueError(
                    f"Invalid allowed_link_domains entry {domain!r}: entries are "
                    "glob-style host patterns like '*.company.de' where '*' matches "
                    "any sequence of characters. Lowercase ASCII hostnames only (use "
                    "punycode 'xn--' A-labels for IDN) — empty entries, scheme, port, "
                    "userinfo, path and whitespace never match — and a '*' must be "
                    "followed by at least two dots so the pattern ends in a fixed "
                    "domain ('*.de' or 'company.de*' are not allowed)."
                )
            if "*" in domain and domain[domain.rfind("*") + 1 :].count(".") < 2:
                raise ValueError(
                    f"Invalid allowed_link_domains entry {domain!r}: a '*' must be "
                    "followed by at least two dots ('*.de' or 'company.de*' would "
                    "also match lookalike hosts)."
                )
        return settings

    # Customize settings sources to prioritize YAML config
    @classmethod
    def _settings_build_values(
        cls,
        sources: tuple[PydanticBaseSettingsSource, ...],
        init_kwargs: dict[str, Any],
    ) -> dict[str, Any]:
        for source in sources:
            yaml_source = (
                source.source
                if isinstance(source, _GuardrailCheckingSettingsSource)
                else source
            )
            if isinstance(yaml_source, YamlConfigSettingsSource):
                _reject_legacy_document_guardrails(yaml_source.yaml_data)
        has_legacy_yaml_sso = False
        for source in sources:
            yaml_source = (
                source.source
                if isinstance(source, _GuardrailCheckingSettingsSource)
                else source
            )
            if (
                isinstance(yaml_source, YamlConfigSettingsSource)
                and "SSO" in yaml_source.yaml_data
            ):
                has_legacy_yaml_sso = True
                break
        if "SSO" in init_kwargs or has_legacy_yaml_sso:
            return {"SSO": {}}
        return super()._settings_build_values(sources, init_kwargs)

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        """Prioritizes init values, then env vars, then the YAML file, then .env."""
        yaml_sources = (
            YamlConfigSettingsSource(settings_cls),
            YamlConfigSettingsSource(settings_cls, yaml_file="shared-config.yaml"),
        )
        sources = (
            init_settings,
            env_settings,
            *yaml_sources,
            dotenv_settings,
        )
        return tuple(
            source
            if isinstance(source, YamlConfigSettingsSource)
            else _GuardrailCheckingSettingsSource(source)
            for source in sources
        )

    @field_validator("providers", mode="before")
    @staticmethod
    def validate_provider_keys(value):
        """Rejects provider keys that cannot be matched by env-var overrides.

        pydantic-settings lowercases env-var name segments, so an uppercase
        YAML key would silently split into a second entry and miss overrides
        like MUCGPT_CORE_PROVIDERS__<KEY>__API_KEY.
        """
        if not isinstance(value, dict):
            return value
        offending = [
            key
            for key in value
            if not isinstance(key, str) or key != key.lower() or "__" in key
        ]
        if offending:
            raise ValueError(
                "provider keys must be lowercase strings without '__' so env "
                "overrides (MUCGPT_CORE_PROVIDERS__<KEY>__API_KEY) match them: "
                + ", ".join(str(key) for key in offending)
            )
        return value

    @field_validator("models", mode="before")
    @staticmethod
    def resolve_model_providers(value, info: ValidationInfo):
        """Resolves provider references and rejects per-model provider fields.

        Connection settings (type/endpoint/api_key/api_version) live in the
        providers section; model entries reference them via `provider`. This
        keeps api_key overridable per provider via environment variables
        (MUCGPT_CORE_PROVIDERS__<KEY>__API_KEY), which is impossible for list
        entries.
        """
        if not isinstance(value, list):
            return value

        providers = info.data.get("providers") or {}
        resolved: list[dict[str, Any] | ModelsConfig] = []
        for entry in value:
            if not isinstance(entry, dict):
                resolved.append(entry)
                continue

            inline = _PROVIDER_LEVEL_FIELDS & entry.keys()
            if inline:
                raise ValueError(
                    "models[] entries must not configure provider-level fields "
                    f"({', '.join(sorted(inline))}); reference a provider via "
                    "`provider: <key>` and configure it in the providers section"
                )

            if "llm_name" in entry:
                raise ValueError(
                    "models[] entries use `id` (renamed from `llm_name`). "
                    "Rename the key to `id`."
                )

            provider_name = entry.get("provider")
            if not isinstance(provider_name, str) or not provider_name:
                raise ValueError(
                    "models[] entries require `provider: <key>` referencing the "
                    "providers section"
                )
            provider = providers.get(provider_name)
            if provider is None:
                raise ValueError(
                    f"Unknown provider {provider_name!r} in models[] entry "
                    f"{entry.get('id', '<unnamed>')!r}. Available providers: "
                    + (", ".join(sorted(providers)) if providers else "(none)")
                )
            resolved.append({**provider.model_dump(), **entry})
        return resolved

    @field_validator(
        "version", "app_version", "frontend_version", "assistant_version", mode="before"
    )
    @staticmethod
    def parse_version(value: str) -> str:
        """Parse version string to extract only the version number before @sha256."""
        if not isinstance(value, str):
            return value
        # Split by '@' and take the first part to remove the sha256 hash
        return value.split("@")[0]


def enrich_model_metadata(model: ModelsConfig) -> None:
    """Populate missing metadata for a model via the remote info endpoint."""

    info = model.model_info
    info.description = (info.description or "").strip() or None

    if getattr(model, "_metadata_enriched", False):
        return

    if _has_complete_metadata(info):
        model._metadata_enriched = True
        return

    if not info.auto_enrich_from_model_info_endpoint:
        model._metadata_enriched = True
        return

    try:
        entry = _fetch_remote_model_entry(model)
    except RuntimeError as exc:  # pragma: no cover - defended via unit tests
        raise ValueError(
            "Unable to enrich model configuration. Provide max_input_tokens, "
            "max_output_tokens, and description directly or ensure the model info "
            f"endpoint at {model.endpoint} is reachable."
        ) from exc

    if entry is None:
        raise ValueError(
            f"Model {model.id} not found in info endpoint at {model.endpoint}. "
            "Provide the missing metadata directly."
        )

    _apply_model_info(model, entry)

    missing_fields = _missing_metadata_fields(info)
    if missing_fields:
        raise ValueError(
            "Model metadata incomplete after enrichment: "
            + ", ".join(sorted(missing_fields))
        )

    info.description = (info.description or "").strip() or None
    model._metadata_enriched = True


def _has_complete_metadata(model_info: ModelInfo) -> bool:
    """True when token limits and a non-empty description are all present."""
    return (
        model_info.max_output_tokens is not None
        and model_info.max_input_tokens is not None
        and bool((model_info.description or "").strip())
    )


def _missing_metadata_fields(model_info: ModelInfo) -> list[str]:
    """Lists the required metadata fields that are still unset."""
    missing = []
    if model_info.max_output_tokens is None:
        missing.append("max_output_tokens")
    if model_info.max_input_tokens is None:
        missing.append("max_input_tokens")
    if not (model_info.description or "").strip():
        missing.append("description")
    return missing


def _apply_model_info(model: ModelsConfig, entry: dict[str, Any]) -> None:
    """Fills unset ModelInfo fields from a (LiteLLM-style) info entry without overwriting YAML."""
    model_info = entry.get("model_info") or {}
    litellm_params = entry.get("litellm_params") or {}
    info = model.model_info

    if info.max_output_tokens is None:
        info.max_output_tokens = _coerce_positive_int(
            model_info.get("max_output_tokens") or model_info.get("max_tokens")
        )

    if info.max_input_tokens is None:
        info.max_input_tokens = _coerce_positive_int(
            model_info.get("max_input_tokens") or model_info.get("max_tokens")
        )

    if info.input_cost_per_token is None:
        info.input_cost_per_token = _coerce_decimal(
            _first_non_null(
                model_info.get("input_cost_per_token"),
                litellm_params.get("input_cost_per_token"),
            )
        )

    if info.output_cost_per_token is None:
        info.output_cost_per_token = _coerce_decimal(
            _first_non_null(
                model_info.get("output_cost_per_token"),
                litellm_params.get("output_cost_per_token"),
            )
        )

    if info.supports_reasoning is None:
        info.supports_reasoning = _coerce_bool(model_info.get("supports_reasoning"))

    if info.supported_reasoning_efforts is None:
        info.supported_reasoning_efforts = _coerce_reasoning_efforts(
            model_info.get("supported_reasoning_efforts")
        )

    if info.default_reasoning_effort is None:
        info.default_reasoning_effort = _coerce_reasoning_effort(
            model_info.get("default_reasoning_effort")
        )

    if info.knowledge_cut_off is None:
        info.knowledge_cut_off = _coerce_str(
            _first_non_null(
                model_info.get("knowledge_cut_off"),
                entry.get("knowledge_cut_off"),
            )
        )

    if not (info.display_name or "").strip():
        info.display_name = _coerce_str(model_info.get("display_name"))

    if not (info.description or "").strip():
        info.description = _build_description(entry, model.id)

    if not (info.short_description or "").strip():
        info.short_description = _coerce_str(model_info.get("short_description"))


def _coerce_positive_int(value: Any) -> PositiveInt | None:
    """Best-effort positive-int coercion; invalid input yields None (logged)."""
    if value is None:
        return None
    try:
        return _positive_int_adapter.validate_python(value)
    except Exception:  # pragma: no cover - defensive
        _logger.debug("Invalid positive int received from model info: %s", value)
        return None


def _coerce_decimal(value: Any) -> Decimal | None:
    """Best-effort decimal coercion; invalid input yields None (logged)."""
    if value is None:
        return None
    try:
        return _decimal_adapter.validate_python(value)
    except Exception:  # pragma: no cover - defensive
        _logger.debug("Invalid decimal received from model info: %s", value)
        return None


def _coerce_bool(value: Any) -> bool | None:
    """Parses bools/numbers/yes-no strings; unknown shapes yield None."""
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "1", "yes", "y"}:
            return True
        if lowered in {"false", "0", "no", "n"}:
            return False
        return None
    if isinstance(value, int | float):
        return bool(value)
    return None


def _coerce_str(value: Any) -> str | None:
    """Strips and returns strings; other values stringified, empties yield None."""
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip() or None
    return str(value).strip() or None


def _coerce_reasoning_effort(value: Any) -> ReasoningEffort | None:
    """Parses a single reasoning effort; unknown values yield None (logged)."""
    cleaned = _coerce_str(value)
    if cleaned is None:
        return None
    lowered = cleaned.lower()
    if lowered in REASONING_EFFORT_ORDER:
        return lowered
    _logger.debug("Invalid reasoning effort received from model info: %s", value)
    return None


def _coerce_reasoning_efforts(value: Any) -> list[ReasoningEffort] | None:
    """Parses a list or comma-separated string of efforts; empty results yield None."""
    if value is None:
        return None
    raw = value.split(",") if isinstance(value, str) else value
    if not isinstance(raw, list | tuple | set):
        _logger.debug("Invalid reasoning efforts received from model info: %s", value)
        return None
    efforts: list[ReasoningEffort] = []
    for item in raw:
        effort = _coerce_reasoning_effort(item)
        if effort is not None and effort not in efforts:
            efforts.append(effort)
    return efforts or None


def _first_non_null(*values: Any) -> Any:
    """First non-null argument, else None."""
    for value in values:
        if value is not None:
            return value
    return None


def _build_description(entry: dict[str, Any], fallback_name: str) -> str:
    """Takes the description from the info entry, falling back to the model name."""
    model_info = entry.get("model_info") or {}

    return (
        _coerce_str(model_info.get("description"))
        or _coerce_str(entry.get("description"))
        or _coerce_str(entry.get("model_name"))
        or fallback_name
    )


def _fetch_remote_model_entry(model: ModelsConfig) -> dict[str, Any] | None:
    """Fetches the model-info endpoint and returns the entry matching this model."""
    info_payload = _load_model_info(model.endpoint, model.api_key)
    return _match_model_entry(info_payload, model)


def _load_model_info(
    endpoint: HttpUrl, api_key: SecretStr | None
) -> list[dict[str, Any]]:
    """Calls the LiteLLM model/info endpoint and returns its data list."""
    info_url = urljoin(endpoint.unicode_string(), "model/info")

    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key.get_secret_value()}"

    try:
        with httpx.Client(timeout=MODEL_INFO_TIMEOUT_SECONDS) as client:
            response = client.get(info_url, headers=headers)
            response.raise_for_status()
    except httpx.TimeoutException as exc:  # pragma: no cover - network
        raise RuntimeError(f"Request to {info_url} timed out") from exc
    except httpx.HTTPStatusError as exc:  # pragma: no cover - network
        raise RuntimeError(
            f"Info endpoint {info_url} returned {exc.response.status_code}"
        ) from exc
    except httpx.RequestError as exc:  # pragma: no cover - network
        raise RuntimeError(f"Failed to call {info_url}: {exc}") from exc

    payload = response.json()
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise RuntimeError(f"Unexpected payload from {info_url}: missing 'data' list")
    return payload["data"]


def _match_model_entry(
    payload: list[dict[str, Any]], model: ModelsConfig
) -> dict[str, Any] | None:
    """Picks the payload entry matching id/deployment (exact, then substring)."""
    desired_names = {
        name.lower()
        for name in [model.id, model.deployment]
        if isinstance(name, str) and name
    }

    def _candidates(entry: dict[str, Any]) -> list[str]:
        """Collects every usable lowercase name of one payload entry."""
        model_info = entry.get("model_info") or {}
        litellm_params = entry.get("litellm_params") or {}
        names = [
            entry.get("model_name"),
            model_info.get("key"),
            model_info.get("base_model"),
            litellm_params.get("model"),
        ]
        return [name.lower() for name in names if isinstance(name, str) and name]

    # First pass: exact matches only
    for entry in payload:
        entry_names = _candidates(entry)
        for desired in desired_names:
            for candidate in entry_names:
                if desired == candidate:
                    return entry
    # Second pass: substring matches as fallback
    for entry in payload:
        entry_names = _candidates(entry)
        for desired in desired_names:
            for candidate in entry_names:
                if desired in candidate or candidate in desired:
                    return entry

    return None


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    settings = Settings()
    return settings


@lru_cache(maxsize=1)
def get_sso_settings() -> SSOConfig:
    """Return cached SSO Settings instance."""
    return get_settings().sso


@lru_cache(maxsize=1)
def get_mcp_settings() -> MCPConfig:
    """Return cached MCP Settings instance."""
    return get_settings().mcp


@lru_cache(maxsize=1)
def get_redis_settings() -> RedisConfig:
    """Return cached RedisSettings instance."""
    return get_settings().redis
