import json
import os
import tempfile
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from config.settings import (
    DBConfig,
    DocumentConfig,
    ModelsConfig,
    ParserBackendType,
    Settings,
    enrich_model_metadata,
    get_mcp_settings,
    get_redis_settings,
    get_settings,
    get_sso_settings,
)
from mcp_service.config import (
    MCPConfig,
    MCPSourceConfig,
    MCPToolOverride,
    MCPTransport,
)


@pytest.mark.parametrize(
    ("capability_config", "expected"),
    [
        ({}, True),
        ({"supports_temperature": False}, False),
        ({"model_info": {"supports_temperature": False}}, False),
        (
            {
                "supports_temperature": False,
                "model_info": {"supports_temperature": True},
            },
            True,
        ),
    ],
)
def test_temperature_capability_configuration(capability_config, expected) -> None:
    config = ModelsConfig(
        type="openai",
        id="test-model",
        endpoint="https://example.test",
        api_key="test",
        **capability_config,
    )

    assert config.model_info.supports_temperature is expected
    assert config.supports_temperature is expected


def test_mcp_source_config_rejects_duplicate_tool_overrides() -> None:
    with pytest.raises(
        ValidationError, match="duplicate MCP tool override name 'search'"
    ):
        MCPSourceConfig(
            url="https://example.test/mcp",
            transport=MCPTransport.STREAMABLE_HTTP,
            overrides=[
                MCPToolOverride(name="search", group="First"),
                MCPToolOverride(name="search", group="Second"),
            ],
        )


def test_mcp_tool_override_rejects_whitespace_group_but_allows_empty_fallback() -> None:
    with pytest.raises(ValidationError, match="group cannot contain only whitespace"):
        MCPToolOverride(name="search", group=" \t")

    override = MCPToolOverride(name="search", group="")
    assert override.group == ""


def test_mcp_source_config_allows_unique_override_names() -> None:
    source = MCPSourceConfig(
        url="https://example.test/mcp",
        transport=MCPTransport.STREAMABLE_HTTP,
        overrides=[
            MCPToolOverride(name="search", group="Search"),
            MCPToolOverride(name="read", group="Documents"),
        ],
    )

    assert [override.name for override in source.overrides or []] == ["search", "read"]


def test_mcp_source_config_allows_empty_overrides() -> None:
    source = MCPSourceConfig(
        url="https://example.test/mcp",
        transport=MCPTransport.STREAMABLE_HTTP,
        overrides=[],
    )

    assert source.overrides == []


def test_mcp_config_allows_same_override_name_on_different_sources() -> None:
    config = MCPConfig(
        sources={
            source_id: MCPSourceConfig(
                url="https://example.test/mcp",
                transport=MCPTransport.STREAMABLE_HTTP,
                overrides=[MCPToolOverride(name="search", group=source_id)],
            )
            for source_id in ("first", "second")
        }
    )

    assert config.sources is not None
    assert len(config.sources) == 2


class TestSettings:
    """Test cases for the Settings class and environment variable handling."""

    def test_settings_default_values(self):
        """Test that settings load with default values when no env vars are set."""
        # Clear any existing environment variables
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.version == ""
            assert settings.app_version == "unknown"
            assert settings.frontend_version == "unknown"
            assert settings.assistant_version == "unknown"

    def test_settings_with_env_variables(self):
        """Test that settings respect environment variables."""
        test_version = "test-version-1.0.0"
        test_app_version = "app-1.0.0"
        test_frontend_version = "frontend-2.0.0"
        test_assistant_version = "assistant-3.0.0"

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_VERSION": test_version,
                "MUCGPT_CORE_APP_VERSION": test_app_version,
                "MUCGPT_CORE_FRONTEND_VERSION": test_frontend_version,
                "MUCGPT_CORE_ASSISTANT_VERSION": test_assistant_version,
            },
        ):
            settings = Settings()
            assert settings.version == test_version
            assert settings.app_version == test_app_version
            assert settings.frontend_version == test_frontend_version
            assert settings.assistant_version == test_assistant_version

    def test_settings_with_version_hash_parsing(self):
        """Test that version strings with @sha256 hashes are parsed correctly."""
        test_version = "0.7.1@sha256:b8cac6b90ec35795edcbd0c2a1ffe6805bbecede411d847b2eda7989e10c3816"
        test_app_version = "3.0.0@sha256:abcd1234"
        test_frontend_version = "1.2.3@sha256:abcd1234"
        test_assistant_version = "2.3.4@sha256:efgh5678"

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_VERSION": test_version,
                "MUCGPT_CORE_APP_VERSION": test_app_version,
                "MUCGPT_CORE_FRONTEND_VERSION": test_frontend_version,
                "MUCGPT_CORE_ASSISTANT_VERSION": test_assistant_version,
            },
        ):
            settings = Settings()
            # Should only parse the version part before the @ symbol
            assert settings.version == "0.7.1"
            assert settings.app_version == "3.0.0"
            assert settings.frontend_version == "1.2.3"
            assert settings.assistant_version == "2.3.4"

    def test_get_settings_cached(self):
        """Test that get_settings returns cached instance."""
        # Clear cache first
        get_settings.cache_clear()

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_VERSION": "cached-test-version",
            },
        ):
            settings1 = get_settings()
            settings2 = get_settings()  # Should be the same instance due to caching
            assert settings1 is settings2
            assert settings1.version == "cached-test-version"

    def test_frontend_config_defaults(self):
        """Test frontend configuration defaults."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.env_name == "MUCGPT"
            assert settings.alternative_logo is False
            assert settings.frontend_version == "unknown"
            assert settings.assistant_version == "unknown"

    def test_backend_config_defaults(self):
        """Test backend configuration defaults."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert len(settings.models) == 0
            assert settings.unauthorized_user_redirect_url == ""

    def test_document_timeout_defaults_and_fractional_seconds(self):
        defaults = DocumentConfig()
        assert defaults.ingestion_timeout == 300.0
        assert defaults.deletion_timeout == 90.0
        assert defaults.cleanup_timeout == 60.0
        assert DocumentConfig(cleanup_timeout=0.25).cleanup_timeout == 0.25

    def test_document_guardrail_defaults_to_central_sensitive_content_id(self):
        settings = Settings()

        assert settings.documents.guardrails == ["sensitive_content"]
        assert settings.guardrails["sensitive_content"].enabled is True

    def test_document_guardrails_can_be_disabled_by_omitting_attachments(self):
        settings = Settings(documents={"guardrails": []})

        assert settings.documents.guardrails == []

    def test_document_guardrail_reference_must_resolve(self):
        with pytest.raises(ValidationError, match="undefined guardrail ID"):
            Settings(documents={"guardrails": ["missing"]})

    def test_document_guardrails_reject_duplicate_or_multiple_ids(self):
        with pytest.raises(ValidationError, match="duplicate IDs"):
            DocumentConfig(guardrails=["sensitive_content", "sensitive_content"])
        with pytest.raises(ValidationError, match="Only one document guardrail"):
            Settings(
                guardrails={
                    "sensitive_content": {},
                    "sensitive_content_extra": {},
                },
                documents={
                    "guardrails": ["sensitive_content", "sensitive_content_extra"]
                },
            )

    def test_document_local_guardrail_configuration_requires_migration(self):
        with pytest.raises(ValueError, match="Move each guardrail definition"):
            Settings(
                documents={"guardrails": {"sensitive_content": {"enabled": False}}}
            )

    @pytest.mark.parametrize("filename", ["config.yaml", "shared-config.yaml"])
    def test_yaml_legacy_document_guardrail_is_rejected_when_env_overrides_it(
        self, monkeypatch, filename
    ):
        yaml_content = """
documents:
  guardrails:
    sensitive_content:
      enabled: false
        """
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            (Path(tmpdir) / filename).write_text(yaml_content)
            monkeypatch.chdir(tmpdir)
            with (
                patch.dict(
                    os.environ,
                    {"MUCGPT_CORE_DOCUMENTS__GUARDRAILS": '["sensitive_content"]'},
                    clear=True,
                ),
                pytest.raises(ValueError, match="Move each guardrail definition"),
            ):
                Settings()

    def test_env_legacy_document_guardrail_is_rejected_when_init_overrides_it(self):
        legacy_documents = json.dumps(
            {"guardrails": {"sensitive_content": {"enabled": False}}}
        )
        with (
            patch.dict(
                os.environ,
                {"MUCGPT_CORE_DOCUMENTS": legacy_documents},
                clear=True,
            ),
            pytest.raises(ValueError, match="Move each guardrail definition"),
        ):
            Settings(documents={"guardrails": ["sensitive_content"]})

    def test_nested_env_guardrail_override_cannot_hide_legacy_documents_json(
        self,
    ) -> None:
        legacy_documents = json.dumps(
            {"guardrails": {"sensitive_content": {"enabled": False}}}
        )
        with (
            patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_DOCUMENTS": legacy_documents,
                    "MUCGPT_CORE_DOCUMENTS__GUARDRAILS": '["sensitive_content"]',
                },
                clear=True,
            ),
            pytest.raises(ValueError, match="Move each guardrail definition"),
        ):
            Settings()

    @pytest.mark.parametrize("source", ["environment", "dotenv"])
    @pytest.mark.parametrize("guardrails_key", ["GUARDRAILS", "GuArDrAiLs"])
    def test_case_insensitive_legacy_guardrails_are_rejected_before_nested_override(
        self, monkeypatch, source, guardrails_key
    ):
        legacy_documents = json.dumps(
            {guardrails_key: {"sensitive_content": {"enabled": False}}}
        )
        environment = {
            "MUCGPT_CORE_DOCUMENTS": legacy_documents,
            "MUCGPT_CORE_DOCUMENTS__GUARDRAILS": '["sensitive_content"]',
        }
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            monkeypatch.chdir(tmpdir)
            if source == "dotenv":
                (Path(tmpdir) / ".env").write_text(
                    "\n".join(f"{key}='{value}'" for key, value in environment.items())
                )
            with (
                patch.dict(
                    os.environ,
                    environment if source == "environment" else {},
                    clear=True,
                ),
                pytest.raises(ValueError, match="Move each guardrail definition"),
            ):
                Settings()

    @pytest.mark.parametrize("source", ["environment", "dotenv"])
    def test_case_insensitive_document_guardrail_reference_lists_are_accepted(
        self, monkeypatch, source
    ):
        documents = json.dumps({"GUARDRAILS": ["sensitive_content"]})
        environment = {"MUCGPT_CORE_DOCUMENTS": documents}
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            monkeypatch.chdir(tmpdir)
            if source == "dotenv":
                (Path(tmpdir) / ".env").write_text(
                    f"MUCGPT_CORE_DOCUMENTS='{documents}'\n"
                )
            with patch.dict(
                os.environ, environment if source == "environment" else {}, clear=True
            ):
                settings = Settings()

        assert settings.documents.guardrails == ["sensitive_content"]

    def test_dotenv_legacy_document_guardrail_is_rejected_when_init_overrides_it(
        self, monkeypatch
    ):
        legacy_documents = json.dumps(
            {"guardrails": {"sensitive_content": {"enabled": False}}}
        )
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            (Path(tmpdir) / ".env").write_text(
                f"MUCGPT_CORE_DOCUMENTS='{legacy_documents}'\n"
            )
            monkeypatch.chdir(tmpdir)
            with (
                patch.dict(os.environ, {}, clear=True),
                pytest.raises(ValueError, match="Move each guardrail definition"),
            ):
                Settings(documents={"guardrails": ["sensitive_content"]})

    def test_guardrail_definition_and_document_reference_from_env(self):
        guardrails = json.dumps(
            {
                "sensitive_content": {
                    "enabled": False,
                    "ignored_email_domains": ["example.org"],
                    "disabled_categories": ["phone"],
                }
            }
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_GUARDRAILS": guardrails,
                "MUCGPT_CORE_DOCUMENTS__GUARDRAILS": '["sensitive_content"]',
            },
            clear=True,
        ):
            settings = Settings()

        assert settings.documents.guardrails == ["sensitive_content"]
        assert settings.guardrails["sensitive_content"].enabled is False
        assert settings.guardrails["sensitive_content"].ignored_email_domains == [
            "example.org"
        ]

    def test_db_statement_timeout_must_fit_postgres(self):
        # PostgreSQL stores the value in a signed 32-bit millisecond field.
        assert DBConfig(statement_timeout=0.25)
        assert DBConfig(statement_timeout=2_147_483.647)
        with pytest.raises(ValidationError, match="statement_timeout"):
            DBConfig(statement_timeout=2_147_484)

    def test_document_recovery_defaults_bound_the_sweep(self):
        defaults = DocumentConfig()
        assert defaults.recovery_enabled is True
        assert defaults.recovery_interval_seconds == 300.0
        assert defaults.recovery_stale_after_seconds == 900.0
        assert defaults.recovery_batch_size == 50
        # A row must stay untouched while a queued store write may still settle.
        assert defaults.recovery_stale_after_seconds > defaults.cleanup_timeout

    def test_db_pool_settings_bound_each_process_pool(self):
        defaults = DBConfig()
        assert (defaults.pool_min_size, defaults.pool_max_size) == (4, 20)
        assert defaults.pool_timeout == 30.0
        assert defaults.connect_timeout == 10.0
        assert defaults.statement_timeout == 60.0
        sized = DBConfig(pool_max_size=8, pool_timeout=5, connect_timeout=2.5)
        assert (sized.pool_max_size, sized.pool_timeout) == (8, 5.0)
        assert sized.connect_timeout == 2.5

    def test_db_pool_size_range_is_rejected_at_load(self):
        assert DBConfig(pool_min_size=4, pool_max_size=4)
        with pytest.raises(ValidationError, match="pool_min_size"):
            DBConfig(pool_min_size=5, pool_max_size=4)

    def test_db_engine_sections_default_to_the_chat_weighted_sizes(self):
        db = DBConfig()
        assert (db.chats_engine.pool_size, db.chats_engine.max_overflow) == (5, 5)
        assert (db.catalog_engine.pool_size, db.catalog_engine.max_overflow) == (2, 2)
        assert db.pool_max_idle == 60.0
        assert db.pool_max_waiting == 50

    def test_db_engine_sections_are_configurable(self):
        db = DBConfig(
            chats_engine={"pool_size": 10, "max_overflow": 15},
            catalog_engine={"pool_size": 3, "max_overflow": 4},
        )
        assert (db.chats_engine.pool_size, db.chats_engine.max_overflow) == (10, 15)
        assert (db.catalog_engine.pool_size, db.catalog_engine.max_overflow) == (3, 4)

    def test_partial_engine_sections_keep_their_component_defaults(self):
        db = DBConfig(
            chats_engine={"pool_size": 1},
            catalog_engine={"max_overflow": 0},
        )
        assert (db.chats_engine.pool_size, db.chats_engine.max_overflow) == (1, 5)
        assert (db.catalog_engine.pool_size, db.catalog_engine.max_overflow) == (2, 0)

    def test_db_pool_sections_fall_back_to_shared_keys(self):
        db = DBConfig(
            conversation_pool={"min_size": 4, "max_size": 8},
            document_pool={"min_size": 2},
        )
        conversation = db.resolved_pool(db.conversation_pool)
        assert (conversation.min_size, conversation.max_size) == (4, 8)
        # Unset knobs fall back to the shared db.pool_* values.
        assert (conversation.max_idle, conversation.max_waiting) == (
            db.pool_max_idle,
            db.pool_max_waiting,
        )
        document = db.resolved_pool(db.document_pool)
        assert (document.min_size, document.max_size) == (2, db.pool_max_size)

    def test_db_pool_section_size_range_is_rejected_at_load(self):
        with pytest.raises(ValidationError, match="conversation_pool"):
            DBConfig(conversation_pool={"min_size": 9, "max_size": 8})
        with pytest.raises(ValidationError, match="document_pool"):
            # A per-pool override may not exceed the shared fallback either.
            DBConfig(
                document_pool={"min_size": 10},
                pool_max_size=8,
            )

    @pytest.mark.parametrize(
        "field_name",
        [
            "ingestion_timeout",
            "deletion_timeout",
            "cleanup_timeout",
        ],
    )
    @pytest.mark.parametrize("invalid_value", [float("nan"), float("inf"), 0.0])
    def test_document_timeouts_reject_non_finite_and_non_positive_values(
        self, field_name, invalid_value
    ):
        with pytest.raises(ValidationError):
            DocumentConfig(**{field_name: invalid_value})

    def test_sso_role_defaults_are_unset(self):
        """Test SSO role defaults remain open unless explicitly configured."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.sso.role is None
            assert settings.sso.admin_role is None

    def test_canvas_allowed_html_tags_defaults_to_underline(self):
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.canvas_allowed_html_tags == ["u"]

    def test_canvas_allowed_html_tags_normalizes_case_from_env(self):
        with patch.dict(
            os.environ,
            {"MUCGPT_CORE_CANVAS_ALLOWED_HTML_TAGS": '["U"]'},
            clear=True,
        ):
            settings = Settings()
            assert settings.canvas_allowed_html_tags == ["u"]

    def test_canvas_allowed_html_tags_rejects_bad_names(self):
        for bad in ('["u onclick"]', '["<b>"]', '["U B"]'):
            with patch.dict(
                os.environ,
                {"MUCGPT_CORE_CANVAS_ALLOWED_HTML_TAGS": bad},
                clear=True,
            ):
                with pytest.raises(ValidationError):
                    Settings()

    def test_canvas_allowed_html_tags_rejects_unsupported_tags(self):
        """Config may only restrict the supported registry, never extend it."""
        with patch.dict(
            os.environ,
            {"MUCGPT_CORE_CANVAS_ALLOWED_HTML_TAGS": '["u", "mark"]'},
            clear=True,
        ):
            with pytest.raises(ValidationError, match="not supported by this release"):
                Settings()

    def test_canvas_allowed_html_tags_allows_subset_of_supported(self):
        with patch.dict(
            os.environ,
            {"MUCGPT_CORE_CANVAS_ALLOWED_HTML_TAGS": "[]"},
            clear=True,
        ):
            settings = Settings()
            assert settings.canvas_allowed_html_tags == []

    def test_allowed_link_domains_defaults_to_empty(self):
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.allowed_link_domains == []

    def test_allowed_link_domains_accepts_glob_patterns(self):
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_ALLOWED_LINK_DOMAINS": '["*.muenchen.de", "muenchen-de.example.org", "srv*.muenchen.de"]'
            },
            clear=True,
        ):
            settings = Settings()
            assert settings.allowed_link_domains == [
                "*.muenchen.de",
                "muenchen-de.example.org",
                "srv*.muenchen.de",
            ]

    def test_allowed_link_domains_normalizes_case_from_env(self):
        with patch.dict(
            os.environ,
            {"MUCGPT_CORE_ALLOWED_LINK_DOMAINS": '["*.Muenchen.de"]'},
            clear=True,
        ):
            settings = Settings()
            assert settings.allowed_link_domains == ["*.muenchen.de"]

    def test_allowed_link_domains_rejects_hostname_never_matching_entries(self):
        for bad in (
            '["https://www.muenchen.de"]',
            '["www.muenchen.de:8443"]',
            '["evil@www.muenchen.de"]',
            '["/path"]',
            '["*. muenchen.de"]',
            '["*company.de"]',
            '["*.de"]',
            '["srv*.de"]',
            '["company.de*"]',
            '["münchen.de"]',
            '[""]',
        ):
            with patch.dict(
                os.environ,
                {"MUCGPT_CORE_ALLOWED_LINK_DOMAINS": bad},
                clear=True,
            ):
                with pytest.raises(ValidationError):
                    Settings()

    def test_nested_env_variables(self):
        """Test that nested environment variables work correctly."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_ENV_NAME": "TEST_ENV",
                "MUCGPT_CORE_ALTERNATIVE_LOGO": "true",
            },
        ):
            settings = Settings()
            assert settings.env_name == "TEST_ENV"
            assert settings.alternative_logo is True

    def test_provider_configuration_from_env(self):
        """Test that provider connection settings come from per-field env vars."""
        providers_json = json.dumps(
            {
                "gateway": {"type": "openai", "endpoint": "https://yaml.test"},
                "azure": {"type": "azure", "endpoint": "https://azure.test"},
            }
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_PROVIDERS__GATEWAY__API_KEY": "env-key",
                "MUCGPT_CORE_PROVIDERS__AZURE__API_KEY": "azure-env-key",
                "MUCGPT_CORE_PROVIDERS__AZURE__API_VERSION": "2025-04-01-preview",
                "MUCGPT_CORE_MODELS": "[]",
            },
        ):
            get_settings.cache_clear()
            settings = Settings()

            assert settings.providers["gateway"].type == "openai"
            assert settings.providers["gateway"].api_key.get_secret_value() == "env-key"
            assert str(settings.providers["gateway"].endpoint) == "https://yaml.test/"
            assert settings.providers["azure"].type == "azure"
            assert (
                settings.providers["azure"].api_key.get_secret_value()
                == "azure-env-key"
            )
            assert settings.providers["azure"].api_version == "2025-04-01-preview"

    def test_provider_keys_must_be_lowercase(self):
        """Uppercase provider keys cannot be matched by env overrides.

        Env-var paths are lowercased by pydantic-settings, so uppercase keys
        can only appear via YAML or init values - the validator rejects them
        there.
        """
        with pytest.raises(ValidationError, match="lowercase"):
            Settings(
                providers={
                    "MYPROV": {
                        "type": "openai",
                        "endpoint": "https://example.test",
                        "api_key": "env-key",
                    }
                }
            )

    def test_provider_keys_must_not_contain_double_underscore(self):
        """Keys containing '__' cannot be reached by env overrides.

        pydantic-settings splits MUCGPT_CORE_PROVIDERS__MY__GATEWAY__API_KEY
        into `my` and `gateway`, so an override would never reach `my__gateway`
        and the split `my` entry would fail validation.
        """
        with pytest.raises(ValidationError, match="lowercase"):
            Settings(
                providers={
                    "my__gateway": {
                        "type": "openai",
                        "endpoint": "https://example.test",
                        "api_key": "env-key",
                    }
                }
            )

    def test_non_string_provider_keys_are_rejected(self):
        """Non-string provider keys (e.g. numeric YAML keys) fail validation
        instead of raising an opaque AttributeError on .lower()."""
        with pytest.raises(ValidationError, match="lowercase"):
            Settings(
                providers={
                    123: {
                        "type": "openai",
                        "endpoint": "https://example.test",
                        "api_key": "env-key",
                    }
                }
            )

    def test_non_string_provider_reference_is_rejected(self):
        """A list/mapping `provider` value must fail validation cleanly,
        not raise TypeError from dict.get()."""
        models_json = json.dumps(
            [
                {
                    "provider": ["gateway"],
                    "id": "test-model",
                }
            ]
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": json.dumps(
                    {
                        "gateway": {
                            "type": "openai",
                            "endpoint": "https://gateway.test",
                            "api_key": "provider-key",
                        }
                    }
                ),
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            with pytest.raises(ValidationError, match="provider: <key>"):
                Settings()

    def test_legacy_uppercase_sso_keys_fail_startup(self):
        """Legacy top-level SSO and uppercase ROLE/ADMIN_ROLE abort startup."""
        with pytest.raises(ValidationError, match="'SSO' is no longer read"):
            Settings(**{"SSO": {"ROLE": "mucgpt-user"}})

    def test_legacy_uppercase_role_keys_under_sso_fail_startup(self):
        with pytest.raises(ValidationError, match="no longer read"):
            Settings(sso={"ROLE": "mucgpt-user"})

    def test_model_resolves_provider_reference(self):
        """Model entries pull type/endpoint/api_key/api_version from their provider."""
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://gateway.test",
                    "api_key": "provider-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "test-model",
                    "max_output_tokens": 1000,
                    "max_input_tokens": 2000,
                    "description": "Test model",
                }
            ]
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            get_settings.cache_clear()
            settings = Settings()

            model = settings.models[0]
            assert model.provider == "gateway"
            assert model.type == "openai"
            assert str(model.endpoint) == "https://gateway.test/"
            assert model.api_key.get_secret_value() == "provider-key"
            assert model.id == "test-model"

    def test_model_rejects_inline_provider_fields(self):
        """Inline type/endpoint/api_key on model entries are rejected (hard cut)."""
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "test-model",
                    "endpoint": "https://inline.test",
                    "api_key": "inline-key",
                }
            ]
        )
        with patch.dict(os.environ, {"MUCGPT_CORE_MODELS": models_json}):
            get_settings.cache_clear()
            with pytest.raises(ValidationError, match="provider-level fields"):
                Settings()

    def test_model_requires_provider_reference(self):
        """Model entries without a provider reference are rejected."""
        models_json = json.dumps([{"id": "test-model"}])
        with patch.dict(os.environ, {"MUCGPT_CORE_MODELS": models_json}):
            get_settings.cache_clear()
            with pytest.raises(ValidationError, match="provider"):
                Settings()

    def test_model_rejects_legacy_llm_name_key(self):
        """The renamed `llm_name` key is rejected with a migration pointer."""
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "llm_name": "test-model",
                }
            ]
        )
        with patch.dict(os.environ, {"MUCGPT_CORE_MODELS": models_json}):
            get_settings.cache_clear()
            with pytest.raises(ValidationError, match="renamed from `llm_name`"):
                Settings()

    def test_model_rejects_unknown_provider(self):
        """Unknown provider references fail with the available providers listed."""
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://gateway.test",
                    "api_key": "k",
                }
            }
        )
        models_json = json.dumps([{"provider": "nope", "id": "test-model"}])
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            get_settings.cache_clear()
            with pytest.raises(ValidationError, match="Unknown provider 'nope'"):
                Settings()

    def test_model_configuration_from_env(self):
        """Test model configuration from environment variables."""
        providers_json = json.dumps(
            {
                "test-azure": {
                    "type": "azure",
                    "endpoint": "https://test.example.com",
                    "api_key": "test-key",
                    "api_version": "2025-04-01-preview",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "test-azure",
                    "id": "test-model",
                    "deployment": "test-deployment",
                    "max_output_tokens": 1000,
                    "max_input_tokens": 2000,
                    "display_name": "  Test Model  ",
                    "description": "Test model",
                    "short_description": "  Test summary  ",
                    "input_cost_per_token": 9e-8,
                    "output_cost_per_token": 3.6e-7,
                    "supports_reasoning": False,
                    "supports_temperature": False,
                    "knowledge_cut_off": "2023-09-01",
                }
            ]
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            settings = Settings()

            assert len(settings.models) == 1
            model = settings.models[0]
            assert model.type == "azure"
            assert model.id == "test-model"
            assert str(model.endpoint) == "https://test.example.com/"
            assert model.api_key.get_secret_value() == "test-key"
            assert model.api_version == "2025-04-01-preview"
            assert model.max_output_tokens == 1000
            assert model.max_input_tokens == 2000
            assert model.display_name == "Test Model"
            assert model.description == "Test model"
            assert model.short_description == "Test summary"
            assert model.input_cost_per_token == Decimal("9e-8")
            assert model.output_cost_per_token == Decimal("3.6e-7")
            assert model.supports_reasoning is False
            assert model.supports_temperature is False
            assert model.knowledge_cut_off == "2023-09-01"
            assert model.model_info.auto_enrich_from_model_info_endpoint is True

    def test_model_configuration_enriched_from_info_endpoint(self):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4.1-nano",
                }
            ]
        )

        info_payload = [
            {
                "model_name": "gpt-4.1-nano",
                "model_info": {
                    "max_output_tokens": 32768,
                    "max_input_tokens": 1048576,
                    "version": "2025-04-14",
                    "base_model": "azure/gpt-4.1-nano",
                    "display_name": "GPT-4.1 nano",
                    "description": "Small and fast model",
                    "short_description": "Fast everyday model",
                    "supports_reasoning": True,
                    "supported_reasoning_efforts": ["low", "Medium", "bogus", "high"],
                    "default_reasoning_effort": "low",
                    "input_cost_per_token": 9e-8,
                    "output_cost_per_token": 3.6e-7,
                    "knowledge_cut_off": "2024-07-01",
                },
                "litellm_params": {
                    "input_cost_per_token": "9e-08",
                    "output_cost_per_token": "3.6e-07",
                },
            }
        ]

        with patch("config.settings._load_model_info", return_value=info_payload):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                settings = Settings()
                model = settings.models[0]
                enrich_model_metadata(model)
                assert model.max_output_tokens == 32768
                assert model.max_input_tokens == 1048576
                assert model.description == "Small and fast model"
                assert model.display_name == "GPT-4.1 nano"
                assert model.short_description == "Fast everyday model"
                assert model.supports_reasoning is True
                assert model.input_cost_per_token == Decimal("9e-8")
                assert model.output_cost_per_token == Decimal("3.6e-7")
                assert model.knowledge_cut_off == "2024-07-01"
                assert model.model_info.supported_reasoning_efforts == [
                    "low",
                    "medium",
                    "high",
                ]
                assert model.model_info.default_reasoning_effort == "low"
                assert model.model_info.auto_enrich_from_model_info_endpoint is True

    def test_fallback_reasoning_effort_defaults_to_low_and_is_overridable(self):
        assert Settings().fallback_reasoning_effort == "low"
        with patch.dict(
            os.environ, {"MUCGPT_CORE_FALLBACK_REASONING_EFFORT": "medium"}
        ):
            assert Settings().fallback_reasoning_effort == "medium"
        with patch.dict(
            os.environ, {"MUCGPT_CORE_FALLBACK_REASONING_EFFORT": "extreme"}
        ):
            with pytest.raises(ValidationError):
                Settings()

    def test_configured_reasoning_efforts_win_over_info_endpoint(self):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-6",
                    "supported_reasoning_efforts": ["medium", "high"],
                    "default_reasoning_effort": "medium",
                }
            ]
        )
        info_payload = [
            {
                "model_name": "gpt-6",
                "model_info": {
                    "max_output_tokens": 1000,
                    "max_input_tokens": 2000,
                    "supported_reasoning_efforts": "low, medium",
                    "default_reasoning_effort": "low",
                },
            }
        ]

        with patch("config.settings._load_model_info", return_value=info_payload):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                model = Settings().models[0]
                enrich_model_metadata(model)

        assert model.model_info.supported_reasoning_efforts == ["medium", "high"]
        assert model.model_info.default_reasoning_effort == "medium"

    def test_reasoning_efforts_parsed_from_comma_separated_info(self):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-6",
                }
            ]
        )
        info_payload = [
            {
                "model_name": "gpt-6",
                "model_info": {
                    "max_output_tokens": 1000,
                    "max_input_tokens": 2000,
                    "supported_reasoning_efforts": "low, medium,high",
                    "default_reasoning_effort": "extreme",
                },
            }
        ]

        with patch("config.settings._load_model_info", return_value=info_payload):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                model = Settings().models[0]
                enrich_model_metadata(model)

        assert model.model_info.supported_reasoning_efforts == [
            "low",
            "medium",
            "high",
        ]
        assert model.model_info.default_reasoning_effort is None

    def test_max_reasoning_effort_supported_for_privatemode_style_models(self):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "glm-5.3",
                    "supported_reasoning_efforts": ["none", "low", "high", "max"],
                    "default_reasoning_effort": "max",
                }
            ]
        )
        info_payload = [
            {
                "model_name": "glm-5.3",
                "model_info": {
                    "max_output_tokens": 1000,
                    "max_input_tokens": 2000,
                    "supported_reasoning_efforts": "none, low, high, max",
                    "default_reasoning_effort": "max",
                },
            }
        ]

        with patch("config.settings._load_model_info", return_value=info_payload):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                model = Settings().models[0]
                enrich_model_metadata(model)

        assert model.model_info.supported_reasoning_efforts == [
            "none",
            "low",
            "high",
            "max",
        ]
        assert model.model_info.default_reasoning_effort == "max"

    def test_unknown_reasoning_efforts_still_rejected(self):
        """Configured reasoning efforts are validated; "max" is valid, "extreme" is not."""
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-6",
                    "supported_reasoning_efforts": ["medium", "extreme"],
                    "default_reasoning_effort": "extreme",
                }
            ]
        )

        with pytest.raises(ValidationError):
            ModelsConfig.model_validate(json.loads(models_json)[0])

    def test_model_configuration_missing_metadata_raises_without_info(self):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                }
            ]
        )

        with patch(
            "config.settings._load_model_info",
            side_effect=RuntimeError("network error"),
        ):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                settings = Settings()
                model = settings.models[0]
                with pytest.raises(ValueError):
                    enrich_model_metadata(model)

    def test_model_configuration_auto_enrich_from_model_info_endpoint_disabled_requires_manual_data(
        self,
    ):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                    "model_info": {
                        "auto_enrich_from_model_info_endpoint": False,
                        "max_output_tokens": 1000,
                        "description": "Manual",
                    },
                }
            ]
        )

        with patch("config.settings._load_model_info") as mocked:
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                with pytest.raises(ValueError):
                    Settings()
        mocked.assert_not_called()

    def test_model_configuration_auto_enrich_from_model_info_endpoint_disabled_with_complete_data(
        self,
    ):
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                    "model_info": {
                        "auto_enrich_from_model_info_endpoint": False,
                        "max_output_tokens": 1000,
                        "max_input_tokens": 2000,
                        "description": "Manual",
                        "supports_reasoning": False,
                    },
                }
            ]
        )

        with patch("config.settings._load_model_info") as mocked:
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS": providers_json,
                    "MUCGPT_CORE_MODELS": models_json,
                },
            ):
                settings = Settings()
                model = settings.models[0]
                assert model.max_output_tokens == 1000
                assert model.max_input_tokens == 2000
                assert model.description == "Manual"
                assert model.supports_reasoning is False
        mocked.assert_not_called()

    def test_model_context_usage_thresholds_default(self):
        """Context usage thresholds default to 75/90 when not configured."""
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                    "model_info": {
                        "auto_enrich_from_model_info_endpoint": False,
                        "max_output_tokens": 1000,
                        "max_input_tokens": 2000,
                        "description": "Manual",
                    },
                }
            ]
        )

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            settings = Settings()
            model = settings.models[0]
            assert model.context_warning_threshold_percent == 75
            assert model.context_critical_threshold_percent == 90

    def test_model_context_usage_thresholds_configurable_per_model(self):
        """Context usage thresholds can be overridden per model."""
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                    "model_info": {
                        "auto_enrich_from_model_info_endpoint": False,
                        "max_output_tokens": 1000,
                        "max_input_tokens": 2000,
                        "description": "Manual",
                        "context_warning_threshold_percent": 60,
                        "context_critical_threshold_percent": 80,
                    },
                }
            ]
        )

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            settings = Settings()
            model = settings.models[0]
            assert model.context_warning_threshold_percent == 60
            assert model.context_critical_threshold_percent == 80

    def test_model_context_usage_thresholds_reject_warning_above_critical(self):
        """The warning threshold must stay below the critical threshold."""
        providers_json = json.dumps(
            {
                "gateway": {
                    "type": "openai",
                    "endpoint": "https://exampleproxy/v1",
                    "api_key": "proxy-key",
                }
            }
        )
        models_json = json.dumps(
            [
                {
                    "provider": "gateway",
                    "id": "gpt-4o-mini",
                    "model_info": {
                        "auto_enrich_from_model_info_endpoint": False,
                        "max_output_tokens": 1000,
                        "max_input_tokens": 2000,
                        "description": "Manual",
                        "context_warning_threshold_percent": 90,
                        "context_critical_threshold_percent": 75,
                    },
                }
            ]
        )

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PROVIDERS": providers_json,
                "MUCGPT_CORE_MODELS": models_json,
            },
        ):
            with pytest.raises(ValidationError):
                Settings()

    def test_sso_settings(self):
        """Test SSO settings configuration via nested env vars."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_SSO__ROLE": "custom-role",
            },
        ):
            get_sso_settings.cache_clear()
            get_settings.cache_clear()
            sso_settings = get_sso_settings()
            assert sso_settings.role == "custom-role"

    def test_sso_settings_default(self):
        """Test SSO settings default values."""
        with patch.dict(os.environ, {}, clear=True):
            get_sso_settings.cache_clear()
            get_settings.cache_clear()
            sso_settings = get_sso_settings()
            assert sso_settings.role is None

    def test_mcp_settings(self):
        """Test MCP settings configuration via nested env vars."""
        mcp_json = json.dumps(
            {
                "test": {
                    "url": "https://example.com/mcp",
                    "forward_token": True,
                    "forward_auth_override": "Basic dXNlcjpwYXNz",
                    "transport": MCPTransport.STREAMABLE_HTTP.value,
                    "headers": {
                        "x-api-key": "sk-1234",
                        "X-Test": "true",
                    },
                }
            }
        )
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_MCP__SOURCES": mcp_json,
                "MUCGPT_CORE_MCP__CACHE_TTL": "123",
            },
        ):
            get_mcp_settings.cache_clear()
            get_settings.cache_clear()
            mcp_settings = get_mcp_settings()
            assert mcp_settings.sources is not None
            sources = mcp_settings.sources
            assert len(sources.keys()) == 1
            source = sources["test"]
            assert source.url == "https://example.com/mcp"
            assert source.transport is MCPTransport.STREAMABLE_HTTP
            assert source.forward_token
            override = source.forward_auth_override
            assert override is not None
            assert override.get_secret_value() == "Basic dXNlcjpwYXNz"
            assert source.headers is not None
            assert source.headers["x-api-key"].get_secret_value() == "sk-1234"
            assert source.headers["X-Test"].get_secret_value() == "true"
            assert mcp_settings.cache_ttl == 123

    def test_mcp_settings_forward_auth_override_requires_forward_token(self):
        """forward_auth_override must not be configured without forward_token=true."""
        mcp_json = json.dumps(
            {
                "test": {
                    "url": "https://example.com/mcp",
                    "forward_token": False,
                    "forward_auth_override": "Basic dXNlcjpwYXNz",
                    "transport": MCPTransport.STREAMABLE_HTTP.value,
                }
            }
        )

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_MCP__SOURCES": mcp_json,
            },
        ):
            get_mcp_settings.cache_clear()
            get_settings.cache_clear()
            with pytest.raises(ValueError):
                get_mcp_settings()

    def test_mcp_settings_default(self):
        """Test MCP settings default values."""
        with patch.dict(os.environ, {}, clear=True):
            get_mcp_settings.cache_clear()
            get_settings.cache_clear()
            mcp_settings = get_mcp_settings()
            assert mcp_settings.sources is None
            assert mcp_settings.cache_ttl == 43200

    def test_yaml_configuration_loading(self, monkeypatch):
        """Test that settings can be loaded from YAML configuration file."""
        yaml_content = """
version: "yaml-test-1.0"
env_name: "YAML_TEST"
alternative_logo: true
sso:
  role: "yaml-test-role"
redis:
  host: "yaml-redis-host"
  port: 9999
mcp:
  cache_ttl: 999
  sources:
    documents:
      url: "https://yaml.test.example.com/mcp"
      transport: "streamable_http"
      forward_token: true
      forward_auth_override: "Basic dXNlcjpwYXNz"
      headers:
        x-api-key: "yaml-api-key"
      group: "Documents"
      overrides:
        - name: "search_documents"
          group: "Search"
          require_approval: true
          data_classification: "internal"
          run_limit: 3
providers:
  gateway:
    type: "openai"
    endpoint: "https://yaml.test.example.com"
    api_key: "yaml-test-key"
models:
  - provider: "gateway"
    id: "yaml-test-model"
    model_info:
      auto_enrich_from_model_info_endpoint: false
      max_output_tokens: 2000
      max_input_tokens: 4000
      description: "YAML test model"
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            config_path = Path(tmpdir) / "config.yaml"
            config_path.write_text(yaml_content)

            # Change to the temp directory so the config.yaml is found
            monkeypatch.chdir(tmpdir)
            # Clear environment variables that might override
            with patch.dict(os.environ, {}, clear=True):
                settings = Settings()
                assert settings.version == "yaml-test-1.0"
                assert settings.env_name == "YAML_TEST"
                assert settings.alternative_logo is True
                # Verify nested configs loaded from YAML
                assert settings.sso.role == "yaml-test-role"
                assert settings.redis.host == "yaml-redis-host"
                assert settings.redis.port == 9999
                assert settings.mcp.cache_ttl == 999
                assert settings.mcp.sources is not None
                source = settings.mcp.sources["documents"]
                assert source.url == "https://yaml.test.example.com/mcp"
                assert source.transport is MCPTransport.STREAMABLE_HTTP
                assert source.forward_token is True
                assert source.forward_auth_override is not None
                assert (
                    source.forward_auth_override.get_secret_value()
                    == "Basic dXNlcjpwYXNz"
                )
                assert source.headers is not None
                assert source.headers["x-api-key"].get_secret_value() == "yaml-api-key"
                assert source.group == "Documents"
                assert source.overrides is not None
                assert len(source.overrides) == 1
                override = source.overrides[0]
                assert override.name == "search_documents"
                assert override.group == "Search"
                assert override.require_approval is True
                assert override.data_classification == "internal"
                assert override.run_limit == 3
                # Verify models
                assert len(settings.models) == 1
                model = settings.models[0]
                assert model.type == "openai"
                assert model.id == "yaml-test-model"
                assert model.max_output_tokens == 2000
                assert model.max_input_tokens == 4000
                assert model.description == "YAML test model"

    def test_env_variables_override_yaml(self, monkeypatch):
        """Test that environment variables have priority over YAML configuration."""
        yaml_content = """
version: "yaml-version"
env_name: "YAML_ENV"
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            config_path = Path(tmpdir) / "config.yaml"
            config_path.write_text(yaml_content)

            monkeypatch.chdir(tmpdir)
            # Environment variables should override YAML
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_VERSION": "env-version",
                },
            ):
                settings = Settings()
                assert settings.version == "env-version"  # From env
                assert settings.env_name == "YAML_ENV"  # From YAML

    def test_yaml_provider_type_and_endpoint_survive_env_api_key_merge(
        self, monkeypatch
    ):
        """A YAML provider keeps type/endpoint when only its api_key comes from env.

        Guards the YAML/env merge for providers: a regression that drops the
        YAML provider `type` and `endpoint` while merging the per-field env
        override (MUCGPT_CORE_PROVIDERS__<KEY>__API_KEY) must fail here.
        """
        yaml_content = """
providers:
  gateway:
    type: "openai"
    endpoint: "https://yaml.test.example.com"
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            config_path = Path(tmpdir) / "config.yaml"
            config_path.write_text(yaml_content)

            monkeypatch.chdir(tmpdir)
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PROVIDERS__GATEWAY__API_KEY": "env-key",
                    "MUCGPT_CORE_MODELS": "[]",
                },
            ):
                settings = Settings()
                provider = settings.providers["gateway"]
                assert provider.type == "openai"
                assert str(provider.endpoint) == "https://yaml.test.example.com/"
                assert provider.api_key.get_secret_value() == "env-key"

    def teardown_method(self):
        """Clean up after each test."""
        # Clear the cache to ensure tests don't interfere with each other
        get_settings.cache_clear()
        get_sso_settings.cache_clear()
        get_mcp_settings.cache_clear()
        get_redis_settings.cache_clear()


class TestPromptPoolSettings:
    """Test nested prompt-pool configuration."""

    def test_defaults(self):
        with patch.dict(os.environ, {}, clear=True):
            prompts = Settings().prompts

        assert prompts.folders == []

    def test_environment_configuration(self):
        prompt_config = json.dumps(
            {
                "folders": [
                    {
                        "name": "custom",
                        "prompts": [{"name": "example", "label": "staging"}],
                    }
                ]
            }
        )
        with patch.dict(
            os.environ,
            {"MUCGPT_CORE_PROMPTS": prompt_config},
            clear=True,
        ):
            prompts = Settings().prompts

        assert prompts.folders[0].name == "custom"
        assert prompts.folders[0].prompts[0].name == "example"
        assert prompts.folders[0].prompts[0].label == "staging"

    def test_yaml_configuration(self, monkeypatch):
        yaml_content = """
prompts:
  folders:
    - name: "yaml-folder"
      prompts:
        - name: "yaml-prompt"
          label: "latest"
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            (Path(tmpdir) / "config.yaml").write_text(yaml_content)
            monkeypatch.chdir(tmpdir)
            with patch.dict(os.environ, {}, clear=True):
                prompts = Settings().prompts

        assert prompts.folders[0].name == "yaml-folder"
        assert prompts.folders[0].prompts[0].name == "yaml-prompt"
        assert prompts.folders[0].prompts[0].label == "latest"


class TestParserSettings:
    """Test cases for parsing / XBerg configuration."""

    def test_parser_backend_default(self):
        """PARSER_BACKEND defaults to 'none'."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.parser_backend == ParserBackendType.NONE

    def test_xberg_url_and_timeout_defaults(self):
        """XBERG_URL defaults to empty string and XBERG_TIMEOUT to 120.0."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.xberg_url == ""
            assert settings.xberg_timeout == 120.0


class TestComplianceCacheSettings:
    """Test cases for compliance cache configuration."""

    def test_compliance_cache_ttl_default_and_positive_value(self):
        """COMPLIANCE_CACHE_TTL_SECONDS defaults correctly and allows positive values."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.compliance_cache_ttl_seconds == 1800

        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_COMPLIANCE_CACHE_TTL_SECONDS": "300",
            },
        ):
            settings = Settings()
            assert settings.compliance_cache_ttl_seconds == 300

    def test_compliance_cache_ttl_rejects_zero_and_negative(self):
        """COMPLIANCE_CACHE_TTL_SECONDS must be strictly positive."""
        for invalid_ttl in ("0", "-1"):
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_COMPLIANCE_CACHE_TTL_SECONDS": invalid_ttl,
                },
            ):
                with pytest.raises(ValueError):
                    Settings()

    def test_parser_backend_xberg_via_env(self):
        """PARSER_BACKEND can be set to 'xberg' via environment variable."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PARSER_BACKEND": "xberg",
                "MUCGPT_CORE_XBERG_URL": "https://xberg.example.com",
                "MUCGPT_CORE_XBERG_TIMEOUT": "60.5",
            },
        ):
            settings = Settings()
            assert settings.parser_backend == ParserBackendType.XBERG
            assert settings.xberg_url == "https://xberg.example.com"
            assert settings.xberg_timeout == 60.5

    def test_parser_backend_none_via_env(self):
        """PARSER_BACKEND can be explicitly set to 'none' via environment variable."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PARSER_BACKEND": "none",
            },
        ):
            settings = Settings()
            assert settings.parser_backend == ParserBackendType.NONE

    def test_parser_backend_invalid_value_raises(self):
        """An invalid PARSER_BACKEND value raises a validation error."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_PARSER_BACKEND": "invalid_backend",
            },
        ):
            with pytest.raises(Exception):
                Settings()

    def test_parser_settings_from_yaml(self, monkeypatch):
        """Parsing settings can be loaded from a YAML configuration file."""
        yaml_content = """
parser_backend: "xberg"
xberg_url: "https://yaml-xberg.example.com"
xberg_timeout: 30.0
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            config_path = Path(tmpdir) / "config.yaml"
            config_path.write_text(yaml_content)

            monkeypatch.chdir(tmpdir)
            with patch.dict(os.environ, {}, clear=True):
                settings = Settings()
                assert settings.parser_backend == ParserBackendType.XBERG
                assert settings.xberg_url == "https://yaml-xberg.example.com"
                assert settings.xberg_timeout == 30.0

    def test_env_overrides_yaml_for_parser(self, monkeypatch):
        """Environment variables override YAML for parsing settings."""
        yaml_content = """
parser_backend: "xberg"
xberg_url: "https://yaml-xberg.example.com"
xberg_timeout: 30.0
"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            config_path = Path(tmpdir) / "config.yaml"
            config_path.write_text(yaml_content)

            monkeypatch.chdir(tmpdir)
            with patch.dict(
                os.environ,
                {
                    "MUCGPT_CORE_PARSER_BACKEND": "none",
                    "MUCGPT_CORE_XBERG_TIMEOUT": "999.9",
                },
            ):
                settings = Settings()
                assert settings.parser_backend == ParserBackendType.NONE
                assert settings.xberg_timeout == 999.9
                assert (
                    settings.xberg_url == "https://yaml-xberg.example.com"
                )  # from YAML

    def teardown_method(self):
        get_settings.cache_clear()


class TestTranscriptionSettings:
    """Test cases for browser transcription feature flag configuration."""

    def test_transcription_enabled_default(self):
        """TRANSCRIPTION_ENABLED defaults to False."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.transcription_enabled is False

    def test_transcription_enabled_via_env(self):
        """TRANSCRIPTION_ENABLED can be enabled via environment variable."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_TRANSCRIPTION_ENABLED": "true",
            },
        ):
            settings = Settings()
            assert settings.transcription_enabled is True

    def teardown_method(self):
        get_settings.cache_clear()


class TestAiActComplianceCheckSettings:
    """Test cases for AI Act compliance check frontend feature flag configuration."""

    def test_ai_act_compliance_check_enabled_default(self):
        """AI_ACT_COMPLIANCE_CHECK_ENABLED defaults to True."""
        with patch.dict(os.environ, {}, clear=True):
            settings = Settings()
            assert settings.ai_act_compliance_check_enabled is True

    def test_ai_act_compliance_check_enabled_via_env(self):
        """AI_ACT_COMPLIANCE_CHECK_ENABLED can be disabled via environment variable."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_AI_ACT_COMPLIANCE_CHECK_ENABLED": "false",
            },
        ):
            settings = Settings()
            assert settings.ai_act_compliance_check_enabled is False

    def teardown_method(self):
        get_settings.cache_clear()


class TestRedisSettings:
    """Test cases for Redis configuration (nested under Settings)."""

    def test_redis_settings_via_nested_env(self):
        """Test that Redis settings can be configured via nested env vars."""
        with patch.dict(
            os.environ,
            {
                "MUCGPT_CORE_REDIS__HOST": "env-redis-host",
                "MUCGPT_CORE_REDIS__PORT": "1234",
                "MUCGPT_CORE_REDIS__USERNAME": "env-user",
                "MUCGPT_CORE_REDIS__PASSWORD": "env-pass",
            },
        ):
            get_settings.cache_clear()
            get_redis_settings.cache_clear()
            redis = get_redis_settings()
            assert redis.host == "env-redis-host"
            assert redis.port == 1234
            assert redis.username is not None
            assert redis.username.get_secret_value() == "env-user"
            assert redis.password is not None
            assert redis.password.get_secret_value() == "env-pass"

    def test_redis_settings_defaults(self):
        """Test Redis default values."""
        with patch.dict(os.environ, {}, clear=True):
            get_settings.cache_clear()
            get_redis_settings.cache_clear()
            redis = get_redis_settings()
            assert redis.host is None
            assert redis.port == 6379
            assert redis.username is None
            assert redis.password is None

    def teardown_method(self):
        get_settings.cache_clear()
        get_redis_settings.cache_clear()


class TestAnnouncementSettings:
    @pytest.mark.parametrize(
        "announcements",
        [
            {
                "info": {
                    "message": "Hinweis",
                    "starts_at": "2026-10-16T12:00:00+02:00",
                    "ends_at": "2026-10-16T11:00:00+02:00",
                }
            },
            {"info": {"message": "Hinweis", "starts_at": "2026-10-16T12:00:00"}},
            {"info": {"message": "Hinweis", "start_at": "2026-10-16T12:00:00+02:00"}},
        ],
        ids=[
            "ends_before_start",
            "missing_timezone",
            "misspelled_key",
        ],
    )
    def test_rejects_invalid_announcements(self, announcements):
        with pytest.raises(ValidationError):
            Settings(announcements=announcements)
