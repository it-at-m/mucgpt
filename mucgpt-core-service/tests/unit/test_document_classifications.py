import pytest
from pydantic import ValidationError

from config.settings import Settings
from core import document_service


def settings(*, trusted: bool = False) -> Settings:
    return Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                    {
                        "id": "retired-secret",
                        "value": 3,
                        "title": "Retired secret",
                        "supported": False,
                    },
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "personal", "value": 1, "title": "Personal data"},
                    {
                        "id": "sensitive-personal",
                        "value": 2,
                        "title": "Sensitive personal data",
                        "supported": False,
                    },
                ]
            },
        },
        documents={
            "trusted_remediation_enabled": trusted,
            "trusted_remediation_personal_data_levels": (
                ["sensitive-personal"] if trusted else []
            ),
        },
    )


def test_source_classification_requires_configured_supported_confidentiality(
    monkeypatch,
):
    monkeypatch.setattr(document_service, "get_settings", settings)

    with pytest.raises(document_service.DocumentClassificationError, match="required"):
        document_service._validate_source_classifications(None, "personal")
    with pytest.raises(document_service.DocumentClassificationError, match="unknown"):
        document_service._validate_source_classifications("unknown", "personal")
    with pytest.raises(
        document_service.DocumentClassificationError, match="confidentiality"
    ):
        document_service._validate_source_classifications("retired-secret", "personal")


def test_unsupported_personal_data_needs_explicit_trusted_remediation(monkeypatch):
    monkeypatch.setattr(document_service, "get_settings", lambda: settings())
    with pytest.raises(
        document_service.DocumentClassificationError, match="not supported"
    ):
        document_service._validate_source_classifications(
            "internal", "sensitive-personal"
        )

    approved = settings(trusted=True)
    monkeypatch.setattr(document_service, "get_settings", lambda: approved)
    assert document_service._validate_source_classifications(
        "internal", "sensitive-personal"
    ) == ("internal", "sensitive-personal")


def test_trusted_remediation_allowlist_must_name_configured_levels():
    with pytest.raises(ValidationError, match="configured personal_data level IDs"):
        Settings(
            documents={
                "trusted_remediation_enabled": True,
                "trusted_remediation_personal_data_levels": ["missing"],
            }
        )
    with pytest.raises(ValidationError, match="requires"):
        Settings(
            documents={
                "trusted_remediation_personal_data_levels": ["personal"],
            },
            classifications={
                "personal_data": {
                    "levels": [{"id": "personal", "value": 1, "title": "Personal"}]
                }
            },
        )
    with pytest.raises(ValidationError, match="sensitive_content.enabled: true"):
        Settings(
            documents={
                "trusted_remediation_enabled": True,
                "trusted_remediation_personal_data_levels": ["personal"],
                "guardrails": {"sensitive_content": {"enabled": False}},
            },
            classifications={
                "personal_data": {
                    "levels": [{"id": "personal", "value": 1, "title": "Personal"}]
                }
            },
        )


def test_final_classification_cannot_lower_confidentiality_but_can_lower_personal_data(
    monkeypatch,
):
    monkeypatch.setattr(
        document_service, "get_settings", lambda: settings(trusted=True)
    )
    with pytest.raises(
        document_service.DocumentClassificationError, match="cannot be lowered"
    ):
        document_service._validate_final_classifications(
            source_confidentiality_level_id="confidential",
            source_personal_data_level_id="sensitive-personal",
            confidentiality_level_id="internal",
            personal_data_level_id="personal",
        )

    assert document_service._validate_final_classifications(
        source_confidentiality_level_id="confidential",
        source_personal_data_level_id="sensitive-personal",
        confidentiality_level_id="confidential",
        personal_data_level_id="none",
    ) == (
        "confidential",
        "sensitive-personal",
        "confidential",
        "none",
    )


def test_unconfigured_dimensions_are_ignored(monkeypatch):
    monkeypatch.setattr(document_service, "get_settings", lambda: Settings())
    assert document_service._validate_final_classifications(
        source_confidentiality_level_id="historic-source",
        source_personal_data_level_id="historic-data",
        confidentiality_level_id="historic-final",
        personal_data_level_id="historic-result",
    ) == (None, None, None, None)
