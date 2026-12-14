"""Persisted, content-addressed classification catalog snapshots.

Snapshots are generic: documents are the first consumer, but future MCP and
other integrations can record the catalog identity they depended on.

A snapshot is keyed by the catalog's *meaning* (which levels exist, their ``id``,
``value`` rank and ``supported`` flag), not by its presentation. Editing a
title, description, icon, color or the list order therefore reuses the stored
snapshot and never affects stored assignments: consumers validate what an
assignment meant, and presentation is served from the running configuration.

There is no activation step and no generation counter. Every snapshot is
immutable and resolvable by ``version_id``; startup only stores catalogs it has
not seen before. Rolling back the configuration is an ordinary configuration
rollback that resolves an existing snapshot again.
"""

import hashlib
import json
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config.settings import ClassificationsConfig, Settings
from core.logtools import getLogger
from database.database_models import ClassificationPolicyVersion

logger = getLogger(__name__)


@dataclass(frozen=True)
class ClassificationCatalog:
    """Catalog snapshot a process classifies against.

    ``version_id`` is ``None`` when the catalog was never stored (before
    startup registration or in isolated tests); consumers may persist that
    absence.
    """

    version_id: int | None
    fingerprint: str
    config: ClassificationsConfig


@dataclass(frozen=True)
class ClassificationCatalogChanges:
    """Semantic differences between two catalogs, grouped per dimension.

    Presentation-only edits (title, description, ``info_url``, icon, color and
    list order) never appear here; they do not change what stored assignments
    mean.
    """

    added_level_ids: dict[str, list[str]]
    removed_level_ids: dict[str, list[str]]
    retired_level_ids: dict[str, list[str]]
    rank_changed_level_ids: dict[str, list[str]]

    def invalidates_stored_assignments(self) -> bool:
        """Whether stored assignments may no longer be interpretable."""
        return any(
            ids
            for group in (
                self.removed_level_ids,
                self.retired_level_ids,
                self.rank_changed_level_ids,
            )
            for ids in group.values()
        )


# Catalog registered by this process at startup. Consumers resolve it through
# ``current_catalog``; tests register their own catalog to control the process.
_registered_catalog: ClassificationCatalog | None = None


def _policy_json(config: ClassificationsConfig) -> dict[str, Any]:
    return config.model_dump(mode="json")


def _semantic_view(policy: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """Return the part of the catalog that stored assignments depend on.

    Levels are sorted by id so reordering the configured list is presentation.
    """
    return {
        dimension: sorted(
            (
                {
                    "id": level["id"],
                    "value": level["value"],
                    "supported": level.get("supported", True),
                }
                for level in scheme.get("levels", [])
            ),
            key=lambda level: level["id"],
        )
        for dimension, scheme in policy.items()
    }


def _fingerprint(policy: dict[str, Any]) -> str:
    canonical = json.dumps(
        _semantic_view(policy),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def semantic_changes(
    previous: dict[str, Any], current: dict[str, Any]
) -> ClassificationCatalogChanges:
    """Compare two serialized catalogs by meaning.

    Presentation-only differences are intentionally ignored: they neither
    require a new snapshot nor invalidate stored assignments.
    """
    before = {
        dimension: {level["id"]: level for level in levels}
        for dimension, levels in _semantic_view(previous).items()
    }
    after = {
        dimension: {level["id"]: level for level in levels}
        for dimension, levels in _semantic_view(current).items()
    }

    added: dict[str, list[str]] = {}
    removed: dict[str, list[str]] = {}
    retired: dict[str, list[str]] = {}
    rank_changed: dict[str, list[str]] = {}
    for dimension in sorted(before.keys() | after.keys()):
        before_levels = before.get(dimension, {})
        after_levels = after.get(dimension, {})
        common = before_levels.keys() & after_levels.keys()
        added[dimension] = sorted(after_levels.keys() - before_levels.keys())
        removed[dimension] = sorted(before_levels.keys() - after_levels.keys())
        retired[dimension] = sorted(
            level_id
            for level_id in common
            if before_levels[level_id]["supported"]
            and not after_levels[level_id]["supported"]
        )
        rank_changed[dimension] = sorted(
            level_id
            for level_id in common
            if before_levels[level_id]["value"] != after_levels[level_id]["value"]
        )
    return ClassificationCatalogChanges(
        added_level_ids=added,
        removed_level_ids=removed,
        retired_level_ids=retired,
        rank_changed_level_ids=rank_changed,
    )


def _to_catalog(row: ClassificationPolicyVersion) -> ClassificationCatalog:
    return ClassificationCatalog(
        version_id=row.id,
        fingerprint=row.fingerprint,
        config=ClassificationsConfig.model_validate(row.policy),
    )


def configured_catalog(settings: Settings) -> ClassificationCatalog:
    """Build the non-persisted catalog used before registration or in tests."""
    policy = _policy_json(settings.classifications)
    return ClassificationCatalog(
        version_id=None,
        fingerprint=_fingerprint(policy),
        config=settings.classifications,
    )


def current_catalog(settings: Settings) -> ClassificationCatalog:
    """The catalog this process registered at startup, or the given settings.

    Registration is process state: consumers must persist the catalog they
    actually classify against, and a request must not silently switch to a
    catalog another replica wrote. When nothing was registered (isolated tests,
    or callers before startup) the settings are the catalog.
    """
    return _registered_catalog or configured_catalog(settings)


def reset_registered_catalog() -> None:
    """Forget the in-process registration (tests and restarts)."""
    global _registered_catalog
    _registered_catalog = None


def _log_catalog_change(
    catalog: ClassificationCatalog,
    previous: dict[str, Any],
    current: dict[str, Any],
) -> None:
    changes = semantic_changes(previous, current)
    if changes.invalidates_stored_assignments():
        logger.warning(
            "Classification catalog snapshot %s changes the meaning of stored "
            "classifications (removed=%s, retired=%s, rank_changed=%s); "
            "affected assignments stay unavailable until they are classified again.",
            catalog.version_id,
            changes.removed_level_ids,
            changes.retired_level_ids,
            changes.rank_changed_level_ids,
        )
    else:
        logger.info(
            "Classification catalog snapshot %s registered (added=%s)",
            catalog.version_id,
            changes.added_level_ids,
        )


async def register_catalog(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> ClassificationCatalog:
    """Store the configured catalog if its meaning has not been stored yet.

    Content addressing keeps registration idempotent: concurrent replicas, pod
    restarts and rollbacks all resolve the same snapshot, and a label-only edit
    neither stores a row nor reports a change.
    """
    global _registered_catalog
    policy = _policy_json(settings.classifications)
    fingerprint = _fingerprint(policy)
    previous: dict[str, Any] | None = None
    inserted = False
    raced = False
    try:
        async with session_factory() as session, session.begin():
            latest = await session.scalar(
                select(ClassificationPolicyVersion)
                .order_by(ClassificationPolicyVersion.id.desc())
                .limit(1)
            )
            previous = None if latest is None else latest.policy
            row = await session.scalar(
                select(ClassificationPolicyVersion).where(
                    ClassificationPolicyVersion.fingerprint == fingerprint
                )
            )
            if row is None:
                row = ClassificationPolicyVersion(
                    fingerprint=fingerprint, policy=policy
                )
                session.add(row)
                await session.flush()
                inserted = True
    except IntegrityError:
        # A concurrent replica stored this catalog first; reuse its snapshot.
        raced = True
        async with session_factory() as session:
            row = await session.scalar(
                select(ClassificationPolicyVersion).where(
                    ClassificationPolicyVersion.fingerprint == fingerprint
                )
            )
            if row is None:
                raise

    catalog = _to_catalog(row)
    _registered_catalog = catalog
    if inserted:
        if previous is None:
            logger.info(
                "Stored initial classification catalog snapshot %s",
                catalog.version_id,
            )
        else:
            _log_catalog_change(catalog, previous, policy)
    elif (
        not raced and previous is not None and row.fingerprint != _fingerprint(previous)
    ):
        # This replica runs a catalog that is not the latest stored one, e.g. a
        # rollback. Report the difference; the snapshot itself is already known.
        _log_catalog_change(catalog, previous, policy)
    return catalog


async def get_policy_version_config(
    session_factory: async_sessionmaker[AsyncSession], version_id: int | None
) -> ClassificationsConfig | None:
    """Load the immutable catalog that gave stored classifications meaning."""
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


async def get_policy_version_configs(
    session: AsyncSession, version_ids: Iterable[int | None]
) -> dict[int, ClassificationsConfig]:
    """Load several immutable catalogs by id through one caller-owned session.

    Consumers revalidate a whole selection per request; one statement per
    distinct snapshot keeps that off the per-document path.
    """
    wanted = {version_id for version_id in version_ids if version_id is not None}
    if not wanted:
        return {}
    result = await session.scalars(
        select(ClassificationPolicyVersion).where(
            ClassificationPolicyVersion.id.in_(wanted)
        )
    )
    return {
        row.id: ClassificationsConfig.model_validate(row.policy) for row in result.all()
    }
