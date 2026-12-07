from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest

from config.settings import ClassificationsConfig, Settings
from core import classification_policy
from core.classification_policy import (
    ClassificationCatalog,
    configured_catalog,
    current_catalog,
    get_policy_version_config,
    get_policy_version_config_from_session,
    get_policy_version_configs,
    reset_registered_catalog,
    semantic_changes,
)


def catalog(
    confidentiality: list[dict[str, Any]],
    personal_data: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Serialize a catalog the way the policy module stores it."""
    return ClassificationsConfig.model_validate(
        {
            "confidentiality": {"levels": confidentiality},
            "personal_data": {"levels": personal_data or []},
        }
    ).model_dump(mode="json")


def test_presentation_edits_keep_the_same_catalog_snapshot():
    """Labels, icons, colors, descriptions and order never change meaning."""
    base = catalog(
        [
            {"id": "internal", "value": 1, "title": "Internal"},
            {"id": "secret", "value": 2, "title": "Secret"},
        ]
    )
    relabelled = catalog(
        [
            {
                "id": "secret",
                "value": 2,
                "title": "Strictly confidential",
                "description": "Requires explicit approval.",
                "info_url": "https://intranet.example.org/secret",
                "icon": "lock-closed",
                "color": "danger",
            },
            {"id": "internal", "value": 1, "title": "Internal use only"},
        ]
    )

    changes = semantic_changes(base, relabelled)

    assert not changes.invalidates_stored_assignments()
    assert all(
        not ids
        for ids in (
            *changes.added_level_ids.values(),
            *changes.removed_level_ids.values(),
            *changes.retired_level_ids.values(),
            *changes.rank_changed_level_ids.values(),
        )
    )


def test_semantic_edits_are_reported_per_dimension():
    previous = catalog(
        [
            {"id": "internal", "value": 1, "title": "Internal"},
            {"id": "secret", "value": 2, "title": "Secret"},
            {"id": "old", "value": 3, "title": "Old"},
        ],
        personal_data=[{"id": "none", "value": 0, "title": "None"}],
    )
    current = catalog(
        [
            {"id": "internal", "value": 1, "title": "Internal use only"},
            {"id": "secret", "value": 2, "title": "Secret", "supported": False},
            {"id": "public", "value": 0, "title": "Public"},
        ],
        personal_data=[{"id": "none", "value": 1, "title": "None"}],
    )

    changes = semantic_changes(previous, current)

    assert changes.added_level_ids["confidentiality"] == ["public"]
    assert changes.removed_level_ids["confidentiality"] == ["old"]
    assert changes.retired_level_ids["confidentiality"] == ["secret"]
    assert changes.rank_changed_level_ids["confidentiality"] == []
    assert changes.rank_changed_level_ids["personal_data"] == ["none"]
    assert changes.invalidates_stored_assignments()


def test_added_levels_do_not_invalidate_stored_assignments():
    previous = catalog([{"id": "internal", "value": 1, "title": "Internal"}])
    current = catalog(
        [
            {"id": "internal", "value": 1, "title": "Internal"},
            {"id": "public", "value": 0, "title": "Public"},
        ]
    )

    changes = semantic_changes(previous, current)

    assert changes.added_level_ids["confidentiality"] == ["public"]
    assert not changes.invalidates_stored_assignments()


def test_configured_catalog_has_no_snapshot_until_registered():
    settings = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            }
        }
    )

    registered = configured_catalog(settings)

    assert registered.version_id is None
    assert registered.config is settings.classifications
    assert len(registered.fingerprint) == 64


def test_current_catalog_uses_the_snapshot_this_process_registered(monkeypatch):
    settings = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            }
        }
    )
    configured = configured_catalog(settings)
    registered = ClassificationCatalog(
        version_id=7,
        fingerprint=configured.fingerprint,
        config=settings.classifications,
    )

    monkeypatch.setattr(classification_policy, "_registered_catalog", registered)
    assert current_catalog(settings) is registered

    reset_registered_catalog()
    assert current_catalog(settings) == configured


def test_current_catalog_falls_back_to_settings_without_registration(monkeypatch):
    settings = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            }
        }
    )
    monkeypatch.setattr(classification_policy, "_registered_catalog", None)

    assert current_catalog(settings) == configured_catalog(settings)


@pytest.mark.asyncio
async def test_resolving_no_snapshot_id_returns_none():
    assert await get_policy_version_config(MagicMock(), None) is None
    assert await get_policy_version_config_from_session(MagicMock(), None) is None


@pytest.mark.asyncio
async def test_resolving_snapshots_in_one_statement_deduplicates_ids():
    policy = catalog(
        confidentiality=[{"id": "internal", "value": 1, "title": "Internal"}]
    )
    rows = [
        MagicMock(id=3, policy=policy),
        MagicMock(id=7, policy=policy),
    ]
    session = MagicMock(scalars=AsyncMock(return_value=MagicMock(all=lambda: rows)))

    resolved = await get_policy_version_configs(session, [3, 7, 3, None])

    assert set(resolved) == {3, 7}
    assert resolved[3].confidentiality.levels[0].id == "internal"
    session.scalars.assert_awaited_once()
    statement = session.scalars.await_args.args[0]
    params = statement.compile().params
    compiled_ids = sorted(
        value
        for values in params.values()
        for value in (values if isinstance(values, list) else [values])
    )
    assert compiled_ids == [3, 7]


@pytest.mark.asyncio
async def test_resolving_no_snapshot_ids_skips_the_database():
    session = MagicMock()
    assert await get_policy_version_configs(session, [None, None]) == {}
    session.scalars.assert_not_called()
