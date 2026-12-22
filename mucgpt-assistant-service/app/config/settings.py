from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import (
    BaseModel,
    Field,
    NonNegativeInt,
    PositiveFloat,
    PositiveInt,
    SecretStr,
    model_validator,
)
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
    YamlConfigSettingsSource,
)

# ---------------------------------------------------------------------------
# Nested sub-configuration models (BaseModel, NOT BaseSettings)
# ---------------------------------------------------------------------------


class SSOConfig(BaseModel):
    """SSO configuration (nested under sso key in YAML)."""

    role: str | None = None
    admin_role: str | None = None
    user_id_claim: str = "user_id"
    organization_unit_claim: str = "organization_unit"


class DBConfig(BaseModel):
    """Database configuration (nested under db key in YAML)."""

    host: str
    port: int = 5432
    name: str
    user: str
    password: SecretStr
    # Single pool for all assistant-service requests. pool_size connections
    # stay open after use; max_overflow extra connections are opened on
    # demand and closed after use. Keep the sum across replicas below the
    # server's max_connections.
    pool_size: PositiveInt = 5
    max_overflow: NonNegativeInt = 5
    # Seconds to wait for a pooled connection; exhausted waits return 429.
    pool_timeout: PositiveFloat = 30.0
    schema: str | None = None  # ty: ignore[invalid-attribute-override]


class RedisConfig(BaseModel):
    """Redis configuration (nested under redis key in YAML)."""

    host: str | None = None
    port: int = 6379
    username: str | None = None
    password: SecretStr | None = None


class LDAPConfig(BaseModel):
    """LDAP configuration (nested under ldap key in YAML)."""

    enabled: bool = False
    host: str | None = None
    port: int = 636
    use_ssl: bool = True
    start_tls: bool = False
    verify_ssl: bool = True
    ca_cert_file: str | None = None
    bind_dn: str | None = None
    bind_password: SecretStr | None = None
    search_base: str = "dc=example,dc=org"
    search_filter: str = "(objectClass=organizationalUnit)"
    display_attribute: str = "ou"
    shortname_attribute: str = "departmentCode"
    parent_attribute: str | None = None
    additional_attributes: list[str] | None = None
    required_attributes: list[str] = Field(default_factory=list)
    ignored_ou_prefixes: list[str] = Field(default_factory=lambda: ["_"])
    ignored_ou_suffixes: list[str] = Field(default_factory=lambda: ["-xxx"])
    ignored_ou_shortname_exceptions: list[str] = Field(default_factory=list)
    cache_ttl: int = 14 * 24 * 60 * 60
    page_size: int = 500
    connect_timeout: float = 5.0
    read_timeout: float = 10.0
    user_search_base: str | None = None
    user_search_filter: str = "(objectClass=person)"
    user_search_attributes: list[str] = Field(
        default_factory=lambda: [
            "givenName",
            "sn",
            "mail",
            "userId",
            "organizationUnit",
        ]
    )
    user_id_attribute: str = "userId"
    user_given_name_attribute: str = "givenName"
    user_surname_attribute: str = "sn"
    user_mail_attribute: str = "mail"
    user_organizational_unit_attribute: str = "organizationUnit"


# Backward-compatible aliases so existing imports keep working
SSOSettings = SSOConfig
RedisSettings = RedisConfig
LDAPSettings = LDAPConfig


# ---------------------------------------------------------------------------
# Main Settings class – single BaseSettings that loads everything
# ---------------------------------------------------------------------------


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        extra="ignore",
        case_sensitive=False,
        env_prefix="MUCGPT_ASSISTANT_",
        env_file=".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        env_nested_delimiter="__",
        nested_model_default_partial_update=True,
        yaml_file="config.yaml",
        yaml_file_encoding="utf-8",
    )

    # General settings
    unauthorized_user_redirect_url: str = ""
    log_config: str = str(Path(__file__).resolve().parent.parent / "logconf.yaml")
    owner_cache_refresh_on_read: bool = False
    compliance_require_verification: bool = True
    compliance_require_legal_review: bool = True

    # Nested sub-configurations
    db: DBConfig
    sso: SSOConfig = Field(default_factory=SSOConfig)
    redis: RedisConfig = Field(default_factory=RedisConfig)
    ldap: LDAPConfig = Field(default_factory=LDAPConfig)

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

    @classmethod
    def _settings_build_values(
        cls,
        sources: tuple[PydanticBaseSettingsSource, ...],
        init_kwargs: dict[str, Any],
    ) -> dict[str, Any]:
        if "SSO" in init_kwargs or any(
            isinstance(s, YamlConfigSettingsSource) and "SSO" in s.yaml_data
            for s in sources
        ):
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
        return (
            init_settings,
            env_settings,
            YamlConfigSettingsSource(settings_cls),
            dotenv_settings,
        )


# ---------------------------------------------------------------------------
# Cached getters (backward-compatible)
# ---------------------------------------------------------------------------


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()


@lru_cache(maxsize=1)
def get_sso_settings() -> SSOConfig:
    """Return cached SSO Settings instance."""
    return get_settings().sso


@lru_cache(maxsize=1)
def get_ldap_settings() -> LDAPConfig:
    """Return cached LDAP Settings instance."""
    return get_settings().ldap


@lru_cache(maxsize=1)
def get_redis_settings() -> RedisConfig:
    """Return cached Redis Settings instance."""
    return get_settings().redis
