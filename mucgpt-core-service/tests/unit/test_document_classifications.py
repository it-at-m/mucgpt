import pytest

from config.settings import Settings
from core import document_service


def settings() -> Settings:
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


def test_unsupported_personal_data_can_be_reviewed_but_not_published(monkeypatch):
    monkeypatch.setattr(document_service, "get_settings", settings)
    assert document_service._validate_source_classifications(
        "internal", "sensitive-personal"
    ) == ("internal", "sensitive-personal")
    with pytest.raises(document_service.DocumentClassificationError, match="unknown"):
        document_service._validate_source_classifications("internal", "unknown")
    with pytest.raises(
        document_service.DocumentClassificationError, match="final personal-data"
    ):
        document_service._validate_final_classifications(
            source_confidentiality_level_id="internal",
            source_personal_data_level_id="sensitive-personal",
            confidentiality_level_id="internal",
            personal_data_level_id="sensitive-personal",
        )


def test_final_classification_cannot_lower_confidentiality_but_can_lower_personal_data(
    monkeypatch,
):
    monkeypatch.setattr(document_service, "get_settings", settings)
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
