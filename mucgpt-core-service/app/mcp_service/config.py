from enum import StrEnum

from pydantic import (
    BaseModel,
    ConfigDict,
    PositiveInt,
    SecretStr,
    field_validator,
    model_validator,
)

from config.classification import (
    DEFAULT_DATA_CLASSIFICATION,
    DataClassification,
)


class MCPTransport(StrEnum):
    SSE = "sse"
    STREAMABLE_HTTP = "streamable_http"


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
