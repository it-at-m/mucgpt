"""Reclaim document rows left behind by failed or interrupted operations.

A failed ingestion or deletion keeps its catalog row in ``processing`` or
``deleting`` so the quota slot is only released after every known body is gone.
Nothing used to retry those rows, so a store outage could leave a user at their
library limit forever. This module finishes them once no worker owns them.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import anyio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config.settings import DocumentConfig, Settings, get_settings
from core.document_service import document_deadline, earliest_live_upload
from core.logtools import getLogger
from core.virtual_file_system_helper import (
    delete_document_key,
    is_document_storage_key,
)
from database.database_models import Document
from database.document_catalog import DocumentCatalogManager
from database.document_lock import document_work_lock
from database.document_repo import DocumentRepository

logger = getLogger()


@dataclass(frozen=True)
class DocumentRecoveryReport:
    """Outcome of one recovery sweep."""

    scanned: int = 0
    recovered: int = 0
    busy: int = 0
    failed: int = 0


def known_storage_keys(document: Document) -> tuple[list[str], int]:
    """Split a row's recorded keys into deletable and unusable ones.

    Recovery deletes only server-shaped keys that belong to this document. A
    malformed or foreign key is never passed to storage, so a corrupted row
    cannot remove another document's body. An absent key is not "unusable": only
    entries that were actually recorded and failed the check are counted. A
    recorded entry that is not a string cannot name a body at all and is counted
    as unusable.
    """
    review_state = document.review_state or {}
    recorded: list[object] = [
        document.storage_key,
        *(document.retired_storage_keys or []),
        review_state.get("draft_storage_key"),
        review_state.get("original_storage_key"),
        *(review_state.get("draft_cleanup_keys") or []),
    ]
    present = [key for key in recorded if key is not None]
    # A JSON object or array in a key list is not a key: it is unusable and
    # unhashable, so it must never reach a set membership check.
    valid = {
        key
        for key in present
        if isinstance(key, str) and is_document_storage_key(document.id, key)
    }
    unusable_strings = {
        key for key in present if isinstance(key, str) and key not in valid
    }
    unusable_others = sum(1 for key in present if not isinstance(key, str))
    return sorted(valid), len(unusable_strings) + unusable_others


class DocumentRecoveryService:
    """Finish stale document rows without racing a live worker.

    The per-document advisory lock is the liveness fence for deletion and for the
    storage phase of an upload. Uploads parse without it, so a processing row is
    also left alone until its ingestion deadline has passed. Rows younger than the
    stale threshold are skipped as well, so a queued store write that outlived its
    upload deadline is not raced by recovery on another process.
    """

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        settings: DocumentConfig | None = None,
    ):
        self.session_factory = (
            session_factory
            if session_factory is not None
            else DocumentCatalogManager.get_session_factory()
        )
        self.settings = settings if settings is not None else get_settings().documents
        # Rotate the bounded batch so a row whose cleanup keeps failing cannot
        # occupy every sweep's window and starve newer stale rows.
        self._cursor: tuple[datetime, str] | None = None
        self._pass_cutoff: datetime | None = None

    async def reconcile_once(
        self, *, now: datetime | None = None
    ) -> DocumentRecoveryReport:
        """Run one bounded sweep and report what happened."""
        # Freeze eligibility for a pass: otherwise newly stale rows can keep
        # every batch full indefinitely and prevent retries behind the cursor.
        if self._pass_cutoff is None:
            self._pass_cutoff = (now or datetime.now(UTC)) - timedelta(
                seconds=self.settings.recovery_stale_after_seconds
            )
        async with self.session_factory() as session:
            stale = await DocumentRepository(session).list_stale_lifecycle_rows(
                self._pass_cutoff, self.settings.recovery_batch_size, self._cursor
            )
        recovered = busy = failed = 0
        for document_id, user_id, _created_at in stale:
            try:
                outcome = await self._recover_one(user_id, document_id)
            except Exception:
                failed += 1
                logger.exception("Document recovery failed for %s", document_id)
                continue
            if outcome == "busy":
                busy += 1
            else:
                recovered += 1
        if len(stale) < self.settings.recovery_batch_size:
            # Wrap around to retry failed or busy rows and newly eligible rows
            # that sort before the cursor.
            self._cursor = None
            self._pass_cutoff = None
        else:
            document_id, _, created_at = stale[-1]
            self._cursor = (created_at, document_id)
        report = DocumentRecoveryReport(
            scanned=len(stale), recovered=recovered, busy=busy, failed=failed
        )
        if stale:
            logger.info(
                "Document recovery: scanned=%d recovered=%d busy=%d failed=%d",
                report.scanned,
                report.recovered,
                report.busy,
                report.failed,
            )
        return report

    async def _recover_one(self, user_id: str, document_id: str) -> str:
        # Reclaiming a row is a deletion: bound it with the deletion budget so a
        # stalled store delete cannot hold this lock and stall the whole sweep.
        async with document_deadline(self.settings.deletion_timeout, "recovery"):
            async with document_work_lock(
                self.session_factory, document_id
            ) as acquired:
                if not acquired:
                    return "busy"
                async with self.session_factory() as session:
                    document = await DocumentRepository(session).get_document(
                        user_id, document_id
                    )
                if document is None:
                    return "recovered"
                if document.status not in ("processing", "deleting"):
                    # The row published between selection and the lock; its body
                    # now belongs to a live document and must not be deleted.
                    return "busy"
                storage_keys, unusable = known_storage_keys(document)
                if unusable:
                    logger.warning(
                        "Document %s has %d unusable storage keys; leaving them "
                        "untouched",
                        document_id,
                        unusable,
                    )
                if document.status == "processing":
                    # Without a lock holder or a live upload deadline, this
                    # reservation never finished.
                    async with self.session_factory.begin() as session:
                        repository = DocumentRepository(session)
                        if await repository.upload_in_progress(
                            user_id, document_id, earliest_live_upload(self.settings)
                        ):
                            return "busy"
                        if not await repository.mark_deleting(
                            user_id,
                            document_id,
                            allow_processing=True,
                            cleanup_keys=tuple(storage_keys),
                        ):
                            return "busy"
                for storage_key in storage_keys:
                    await delete_document_key(user_id, document_id, storage_key)
                async with self.session_factory.begin() as session:
                    await DocumentRepository(session).remove_after_cleanup(
                        user_id, document_id
                    )
                logger.info("Recovered stale document row %s", document_id)
                return "recovered"


class DocumentRecoveryRunner:
    """Run recovery sweeps on an interval for the lifetime of the application."""

    _task: asyncio.Task[None] | None = None

    @classmethod
    def start(cls, settings: Settings) -> None:
        if not settings.documents.recovery_enabled or cls._task is not None:
            return
        service = DocumentRecoveryService(settings=settings.documents)
        cls._task = asyncio.create_task(
            cls._run(service, settings.documents.recovery_interval_seconds),
            name="document-recovery",
        )

    @staticmethod
    async def _run(service: DocumentRecoveryService, interval: float) -> None:
        while True:
            await anyio.sleep(interval)
            try:
                await service.reconcile_once()
            except Exception:
                logger.exception("Document recovery sweep failed")

    @classmethod
    async def stop(cls) -> None:
        task, cls._task = cls._task, None
        if task is None:
            return
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        except Exception:
            logger.exception("Document recovery runner stopped with an error")
