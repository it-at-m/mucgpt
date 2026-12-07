from types import SimpleNamespace
from typing import cast

import pytest

from config.settings import Settings
from core import document_service
from database.database_models import Document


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


def test_final_classification_must_keep_confidentiality_but_can_change_personal_data(
    monkeypatch,
):
    monkeypatch.setattr(document_service, "get_settings", settings)
    with pytest.raises(
        document_service.DocumentClassificationError, match="cannot be changed"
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
    monkeypatch.setattr(
        document_service, "get_settings", lambda: Settings(classifications={})
    )
    assert document_service._validate_final_classifications(
        source_confidentiality_level_id="historic-source",
        source_personal_data_level_id="historic-data",
        confidentiality_level_id="historic-final",
        personal_data_level_id="historic-result",
    ) == (None, None, None, None)


def test_final_personal_data_level_must_keep_its_recorded_rank(monkeypatch):
    monkeypatch.setattr(document_service, "get_settings", settings)
    active = settings().classifications
    recorded = settings().classifications
    recorded.personal_data.levels[1].value = 2

    def validate(final_config):
        return document_service._validate_final_classifications(
            source_confidentiality_level_id="internal",
            source_personal_data_level_id="personal",
            confidentiality_level_id="internal",
            personal_data_level_id="personal",
            config=active,
            final_config=final_config,
        )

    with pytest.raises(document_service.DocumentClassificationError) as error:
        validate(recorded)
    assert error.value.reason == "reranked"

    assert validate(active) == ("internal", "personal", "internal", "personal")
    # A snapshot that never contained the level cannot report a previous rank.
    assert validate(Settings(classifications={}).classifications) == (
        "internal",
        "personal",
        "internal",
        "personal",
    )


def test_recorded_source_confidentiality_stays_usable_only_while_meaningful():
    active = settings().classifications

    assert document_service._recorded_source_confidentiality_is_usable(
        "confidential", config=active, source_config=active
    )
    assert not document_service._recorded_source_confidentiality_is_usable(
        "unknown", config=active, source_config=active
    )

    retired = settings().classifications
    retired.confidentiality.levels[1].supported = False
    assert not document_service._recorded_source_confidentiality_is_usable(
        "confidential", config=retired, source_config=active
    )

    reranked = settings().classifications
    reranked.confidentiality.levels[1].value = 7
    assert not document_service._recorded_source_confidentiality_is_usable(
        "confidential", config=reranked, source_config=active
    )

    removed = settings().classifications
    removed.confidentiality.levels = [
        level for level in removed.confidentiality.levels if level.id != "confidential"
    ]
    assert not document_service._recorded_source_confidentiality_is_usable(
        "confidential", config=removed, source_config=active
    )


def test_replacement_confidentiality_must_be_owner_chosen_supported_and_not_lower():
    active = settings().classifications

    with pytest.raises(
        document_service.DocumentClassificationError, match="no longer available"
    ):
        document_service._replacement_source_confidentiality(
            recorded_level_id="confidential",
            requested_level_id=None,
            config=active,
        )
    with pytest.raises(document_service.DocumentClassificationError, match="unknown"):
        document_service._replacement_source_confidentiality(
            recorded_level_id="confidential",
            requested_level_id="unknown",
            config=active,
        )
    with pytest.raises(
        document_service.DocumentClassificationError, match="not supported"
    ):
        document_service._replacement_source_confidentiality(
            recorded_level_id="confidential",
            requested_level_id="retired-secret",
            config=active,
        )
    with pytest.raises(
        document_service.DocumentClassificationError, match="cannot be lower"
    ):
        document_service._replacement_source_confidentiality(
            recorded_level_id="confidential",
            requested_level_id="internal",
            config=active,
        )
    assert (
        document_service._replacement_source_confidentiality(
            recorded_level_id="internal",
            requested_level_id="confidential",
            config=active,
        )
        == "confidential"
    )
    # After a rank change, re-confirming the same level under its new rank works.
    assert (
        document_service._replacement_source_confidentiality(
            recorded_level_id="confidential",
            requested_level_id="confidential",
            config=active,
        )
        == "confidential"
    )


def test_source_snapshot_keeps_the_one_that_interprets_the_level():
    recorded = settings().classifications
    extended = settings().classifications
    extended.confidentiality.levels.append(
        extended.confidentiality.levels[0].model_copy(
            update={"id": "new-level", "value": 9}
        )
    )

    def resolve(level_id, *, recorded_config=recorded, active_config=extended):
        return document_service._resolve_source_snapshot(
            dimension="confidentiality",
            level_id=level_id,
            recorded_version_id=5,
            recorded_config=recorded_config,
            active_version_id=9,
            active_config=active_config,
        )

    # The recorded snapshot still interprets the level: keep it, even when the
    # active catalog knows more levels.
    assert resolve("internal") == (5, recorded)

    # A level that only exists in the active catalog belongs to it.
    assert resolve("new-level") == (9, extended)

    # Nothing was recorded for the dimension.
    assert resolve(None) == (5, recorded)

    # A re-ranked level keeps the snapshot that recorded its original rank.
    reranked = settings().classifications
    reranked.confidentiality.levels[1].value = 7
    assert resolve("confidential", active_config=reranked) == (5, recorded)

    # A disabled dimension cannot constrain its ids.
    empty = Settings(classifications={}).classifications
    assert resolve("historic", recorded_config=empty, active_config=empty) == (5, empty)

    # No catalog knows the id: refuse instead of guessing a snapshot.
    with pytest.raises(
        document_service.DocumentClassificationError, match="no longer available"
    ):
        resolve("unknown-level")


def test_source_snapshot_ids_prefer_each_dimension_reference():
    row = SimpleNamespace(
        source_policy_version_id=4,
        source_confidentiality_policy_version_id=7,
        source_personal_data_policy_version_id=None,
    )
    # The shared reference only fills a dimension that has none of its own.
    assert document_service._source_snapshot_ids(cast(Document, row)) == (7, 4)
