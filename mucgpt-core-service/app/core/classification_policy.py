"""Persisted, versioned classification policy shared by core consumers.

Policy snapshots are generic: documents are the first consumer, but future
MCP and other integrations can use the same activation history and impact data.
"""

import hashlib
import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config.settings import ClassificationsConfig, Settings
from database.database_models import (
    ActiveClassificationPolicy,
    ClassificationPolicyVersion,
)

_LOCK_NAME = "mucgpt-classification-policy-activation"


class ClassificationPolicyConflictError(RuntimeError):
    """Configured policy conflicts with the policy already active in the DB."""


@dataclass(frozen=True)
class ClassificationPolicy:
    version_id: int | None
    generation: int
    fingerprint: str
    config: ClassificationsConfig
    impact: dict[str, Any]
    impact_from_generation: int | None


def _policy_json(config: ClassificationsConfig) -> dict[str, Any]:
    return config.model_dump(mode="json")


def _fingerprint(policy: dict[str, Any]) -> str:
    canonical = json.dumps(
        policy, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _impact(previous: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    """Report level changes; presentation-only edits do not invalidate consumers."""
    summary: dict[str, Any] = {
        "added_level_ids": {},
        "removed_level_ids": {},
        "retired_level_ids": {},
        "changed_level_ids": {},
    }
    for dimension in ("confidentiality", "personal_data"):
        before = {
            item["id"]: item for item in previous.get(dimension, {}).get("levels", [])
        }
        after = {
            item["id"]: item for item in current.get(dimension, {}).get("levels", [])
        }
        summary["added_level_ids"][dimension] = sorted(after.keys() - before.keys())
        summary["removed_level_ids"][dimension] = sorted(before.keys() - after.keys())
        summary["retired_level_ids"][dimension] = sorted(
            level_id
            for level_id in before.keys() & after.keys()
            if before[level_id].get("supported", True)
            and not after[level_id].get("supported", True)
        )
        summary["changed_level_ids"][dimension] = sorted(
            level_id
            for level_id in before.keys() & after.keys()
            if before[level_id] != after[level_id]
        )
    return summary


def _to_policy(row: ClassificationPolicyVersion) -> ClassificationPolicy:
    return ClassificationPolicy(
        version_id=row.id,
        generation=row.generation,
        fingerprint=row.fingerprint,
        config=ClassificationsConfig.model_validate(row.policy),
        impact=row.impact,
        impact_from_generation=row.impact_from_generation,
    )


def configured_policy(settings: Settings) -> ClassificationPolicy:
    """Build the non-persisted policy used by isolated, lifespan-free tests."""
    policy = _policy_json(settings.classifications)
    return ClassificationPolicy(
        version_id=None,
        generation=settings.classification_policy_generation,
        fingerprint=_fingerprint(policy),
        config=settings.classifications,
        impact=_impact({}, policy),
        impact_from_generation=None,
    )


async def activate_configured_policy(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> ClassificationPolicy:
    """Activate a strictly newer config generation, rejecting stale replicas.

    PostgreSQL serializes activation across replicas. A deployment rollback must
    increment ``classification_policy_generation``; an old replica cannot
    overwrite a newer active policy during rolling deployment.
    """
    policy = _policy_json(settings.classifications)
    fingerprint = _fingerprint(policy)
    generation = settings.classification_policy_generation
    async with session_factory() as session, session.begin():
        bind = session.get_bind()
        if bind.dialect.name == "postgresql":
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtext(:lock_name))"),
                {"lock_name": _LOCK_NAME},
            )
        active = await session.scalar(
            select(ActiveClassificationPolicy).where(ActiveClassificationPolicy.id == 1)
        )
        current_row = None
        if active is not None:
            current_row = await session.get(
                ClassificationPolicyVersion, active.version_id
            )
            if current_row is None:
                raise ClassificationPolicyConflictError(
                    "Active classification policy points to a missing version."
                )
            if generation < current_row.generation:
                raise ClassificationPolicyConflictError(
                    "This instance has an older classification policy generation; "
                    "update its configuration before serving requests."
                )
            if generation == current_row.generation:
                if fingerprint != current_row.fingerprint:
                    raise ClassificationPolicyConflictError(
                        "Classification policy changed without incrementing "
                        "classification_policy_generation."
                    )
                return _to_policy(current_row)

        staged = await session.scalar(
            select(ClassificationPolicyVersion).where(
                ClassificationPolicyVersion.generation == generation
            )
        )
        if staged is not None:
            if staged.fingerprint != fingerprint:
                raise ClassificationPolicyConflictError(
                    "Classification policy generation already exists with different contents."
                )
            if active is None:
                session.add(ActiveClassificationPolicy(id=1, version_id=staged.id))
            else:
                active.version_id = staged.id
            await session.flush()
            return _to_policy(staged)

        impact = _impact(current_row.policy if current_row else {}, policy)
        version = ClassificationPolicyVersion(
            generation=generation,
            fingerprint=fingerprint,
            policy=policy,
            impact=impact,
            impact_from_generation=(
                None if current_row is None else current_row.generation
            ),
        )
        session.add(version)
        await session.flush()
        if active is None:
            session.add(ActiveClassificationPolicy(id=1, version_id=version.id))
        else:
            active.version_id = version.id
        await session.flush()
        return _to_policy(version)


async def stage_configured_policy(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> ClassificationPolicy:
    """Persist a proposed policy without changing the active policy pointer.

    This is the foundation for future admin-led preview/migration workflows.
    Production config currently uses automatic activation; administrative
    callers can stage, inspect ``impact``, migrate consumers, then activate.
    """
    policy = _policy_json(settings.classifications)
    fingerprint = _fingerprint(policy)
    generation = settings.classification_policy_generation
    async with session_factory() as session, session.begin():
        bind = session.get_bind()
        if bind.dialect.name == "postgresql":
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtext(:lock_name))"),
                {"lock_name": _LOCK_NAME},
            )
        active = await session.scalar(
            select(ActiveClassificationPolicy).where(ActiveClassificationPolicy.id == 1)
        )
        current = (
            None
            if active is None
            else await session.get(ClassificationPolicyVersion, active.version_id)
        )
        if current is not None and generation <= current.generation:
            if generation == current.generation and fingerprint == current.fingerprint:
                return _to_policy(current)
            raise ClassificationPolicyConflictError(
                "A staged policy must have a generation newer than the active policy."
            )
        existing = await session.scalar(
            select(ClassificationPolicyVersion).where(
                ClassificationPolicyVersion.generation == generation
            )
        )
        if existing is not None:
            if existing.fingerprint == fingerprint:
                return _to_policy(existing)
            raise ClassificationPolicyConflictError(
                "Classification policy generation already exists with different contents."
            )
        version = ClassificationPolicyVersion(
            generation=generation,
            fingerprint=fingerprint,
            policy=policy,
            impact=_impact(current.policy if current else {}, policy),
            impact_from_generation=None if current is None else current.generation,
        )
        session.add(version)
        await session.flush()
        return _to_policy(version)


async def activate_policy_version(
    session_factory: async_sessionmaker[AsyncSession], version_id: int
) -> ClassificationPolicy:
    """Activate a staged version only if it advances the shared generation."""
    async with session_factory() as session, session.begin():
        bind = session.get_bind()
        if bind.dialect.name == "postgresql":
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtext(:lock_name))"),
                {"lock_name": _LOCK_NAME},
            )
        target = await session.get(ClassificationPolicyVersion, version_id)
        if target is None:
            raise ClassificationPolicyConflictError(
                "Classification policy version does not exist."
            )
        active = await session.scalar(
            select(ActiveClassificationPolicy).where(ActiveClassificationPolicy.id == 1)
        )
        current = (
            None
            if active is None
            else await session.get(ClassificationPolicyVersion, active.version_id)
        )
        if current is not None and target.generation < current.generation:
            raise ClassificationPolicyConflictError(
                "An older classification policy cannot be reactivated."
            )
        if current is not None and target.generation == current.generation:
            if target.id == current.id:
                return _to_policy(target)
            raise ClassificationPolicyConflictError(
                "Classification policy generation is already active."
            )
        if active is None:
            session.add(ActiveClassificationPolicy(id=1, version_id=target.id))
        else:
            active.version_id = target.id
        await session.flush()
        return _to_policy(target)


async def get_active_policy(
    session_factory: async_sessionmaker[AsyncSession],
    fallback_settings: Settings,
) -> ClassificationPolicy:
    """Read the shared active policy, with a config fallback for isolated tests."""
    try:
        async with session_factory() as session:
            return await get_active_policy_from_session(session, fallback_settings)
    except OperationalError as exc:
        # Lightweight unit/router fixtures create only the document table and
        # bypass production lifespan/migrations. Production startup activates a
        # policy before accepting traffic, so do not mask other DB failures.
        message = str(exc.orig).lower()
        if "classification_policy_versions" not in message:
            raise
    return configured_policy(fallback_settings)


async def get_active_policy_from_session(
    session: AsyncSession, fallback_settings: Settings
) -> ClassificationPolicy:
    """Read the active snapshot using a caller-owned session."""
    if not isinstance(session, AsyncSession):
        return configured_policy(fallback_settings)
    try:
        result = await session.execute(
            select(ClassificationPolicyVersion)
            .join(
                ActiveClassificationPolicy,
                ActiveClassificationPolicy.version_id == ClassificationPolicyVersion.id,
            )
            .where(ActiveClassificationPolicy.id == 1)
        )
        row = result.scalar_one_or_none()
    except OperationalError as exc:
        if "classification_policy_versions" not in str(exc.orig).lower():
            raise
        row = None
    if row is not None:
        return _to_policy(row)
    return configured_policy(fallback_settings)


async def get_policy_version_config(
    session_factory: async_sessionmaker[AsyncSession], version_id: int | None
) -> ClassificationsConfig | None:
    """Load the immutable catalog that gave historical document IDs meaning."""
    if version_id is None:
        return None
    async with session_factory() as session:
        return await get_policy_version_config_from_session(session, version_id)


async def get_policy_version_config_from_session(
    session: AsyncSession, version_id: int | None
) -> ClassificationsConfig | None:
    """Load a historical snapshot from a caller-owned session."""
    if version_id is None:
        return None
    row = await session.get(ClassificationPolicyVersion, version_id)
    return None if row is None else ClassificationsConfig.model_validate(row.policy)
