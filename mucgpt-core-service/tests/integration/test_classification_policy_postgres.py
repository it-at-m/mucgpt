"""PostgreSQL lifecycle coverage for content-addressed classification catalogs."""

import asyncio
import os

import pytest
from tests.postgres import IsolatedPostgresDatabase, isolated_postgres_database

from config.settings import Settings
from core.classification_policy import (
    get_policy_version_config,
    register_catalog,
    reset_registered_catalog,
)
from database.session import create_engine_and_session_factory

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"),
        reason="real PostgreSQL opt-in required",
    ),
]


def _catalog_settings(
    database: IsolatedPostgresDatabase,
    levels: list[dict[str, object]],
) -> Settings:
    return Settings(
        db=database.db_config,
        classifications={"confidentiality": {"levels": levels}},
    )


@pytest.mark.asyncio
async def test_catalog_snapshots_are_content_addressed_and_keep_history() -> None:
    async with isolated_postgres_database(prefix="catalog_lifecycle_") as database:
        engine, factory = create_engine_and_session_factory(
            database.settings, application_name="classification-catalog-test"
        )
        try:
            base = _catalog_settings(
                database, [{"id": "internal", "value": 1, "title": "Internal"}]
            )
            first, concurrent = await asyncio.gather(
                register_catalog(factory, base),
                register_catalog(factory, base),
            )
            assert first.version_id is not None
            assert concurrent.version_id == first.version_id

            relabelled = _catalog_settings(
                database,
                [
                    {
                        "id": "internal",
                        "value": 1,
                        "title": "Internal use only",
                        "description": "Only inside the organisation.",
                        "icon": "lock-closed",
                    }
                ],
            )
            unchanged = await register_catalog(factory, relabelled)
            assert unchanged.version_id == first.version_id
            assert unchanged.fingerprint == first.fingerprint

            expanded = _catalog_settings(
                database,
                [
                    {"id": "internal", "value": 1, "title": "Internal use only"},
                    {"id": "public", "value": 0, "title": "Public"},
                ],
            )
            extended = await register_catalog(factory, expanded)
            assert extended.version_id not in {None, first.version_id}

            historical = await get_policy_version_config(factory, first.version_id)
            assert historical is not None
            assert [level.id for level in historical.confidentiality.levels] == [
                "internal"
            ]
            assert historical.confidentiality.levels[0].title == "Internal"

            # Rolling back to the previous catalog resolves its existing snapshot
            # instead of storing a new one.
            rolled_back = await register_catalog(factory, base)
            assert rolled_back.version_id == first.version_id
        finally:
            reset_registered_catalog()
            await engine.dispose()
