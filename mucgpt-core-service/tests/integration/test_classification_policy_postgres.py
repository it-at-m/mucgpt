"""PostgreSQL lifecycle coverage for shared classification policy activation."""

import asyncio

import pytest
from tests.postgres import isolated_postgres_database

from config.settings import Settings
from core.classification_policy import (
    ClassificationPolicyConflictError,
    activate_configured_policy,
    activate_policy_version,
    get_active_policy,
    stage_configured_policy,
)
from database.session import create_engine_and_session_factory

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_policy_staging_activation_and_stale_replica_rejection() -> None:
    async with isolated_postgres_database(prefix="policy_lifecycle_") as database:
        engine, factory = create_engine_and_session_factory(
            database.settings, application_name="classification-policy-test"
        )
        initial = Settings(
            db=database.db_config,
            classification_policy_generation=1,
            classifications={
                "confidentiality": {
                    "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
                }
            },
        )
        try:
            first, concurrent = await asyncio.gather(
                activate_configured_policy(factory, initial),
                activate_configured_policy(factory, initial),
            )
            assert first.version_id is not None
            assert concurrent.version_id == first.version_id

            proposed = Settings(
                db=database.db_config,
                classification_policy_generation=3,
                classifications={
                    "confidentiality": {
                        "levels": [
                            {"id": "internal", "value": 1, "title": "Staff"},
                            {"id": "public", "value": 0, "title": "Public"},
                        ]
                    }
                },
            )
            staged = await stage_configured_policy(factory, proposed)
            assert staged.version_id is not None
            assert staged.impact_from_generation == 1
            assert staged.impact["added_level_ids"]["confidentiality"] == ["public"]
            assert staged.impact["removed_level_ids"]["confidentiality"] == []
            active_before = await get_active_policy(factory, proposed)
            assert active_before.version_id == first.version_id

            intermediate = Settings(
                db=database.db_config,
                classification_policy_generation=2,
                classifications={
                    "confidentiality": {
                        "levels": [
                            {"id": "internal", "value": 1, "title": "Staff"},
                            {"id": "restricted", "value": 2, "title": "Restricted"},
                        ]
                    }
                },
            )
            await activate_configured_policy(factory, intermediate)

            activated = await activate_policy_version(factory, staged.version_id)
            assert activated.version_id == staged.version_id
            assert activated.impact_from_generation == 1
            active_after = await get_active_policy(factory, initial)
            assert active_after.version_id == staged.version_id
            assert active_after.impact_from_generation == 1

            with pytest.raises(ClassificationPolicyConflictError, match="older"):
                await activate_configured_policy(factory, initial)
        finally:
            await engine.dispose()
