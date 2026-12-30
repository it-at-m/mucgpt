from __future__ import annotations

import asyncio
import re
from collections.abc import AsyncGenerator, Iterable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import replace
from time import monotonic
from typing import TYPE_CHECKING, Any, Literal, cast
from uuid import UUID, uuid4

from anyio import CancelScope, fail_after
from deepagents import FilesystemPermission
from deepagents.backends import CompositeBackend, StateBackend, StoreBackend
from deepagents.backends.protocol import WriteResult
from deepagents.backends.utils import create_file_data, update_file_data
from fastapi import HTTPException
from langgraph.store.base import GetOp, Item, PutOp
from langgraph.store.memory import InMemoryStore
from langgraph.store.postgres import AsyncPostgresStore
from psycopg import AsyncConnection
from psycopg_pool import AsyncConnectionPool, PoolTimeout

from api.exception import ChatDocumentUnavailableError
from config.settings import Settings, get_settings
from core.document_backend import DOCUMENTS_ROUTE, DocumentBackend
from core.logtools import getLogger
from core.persistance_helpers import _create_connection_args
from database.session import psycopg_pool_kwargs

# These imports are only for type checkers. Deferred annotations avoid needing
# them at runtime, where importing the document service would create a cycle.
if TYPE_CHECKING:
    from api.api_models import ChatCompletionRequest
    from core.auth_models import AuthenticationResult
    from core.document_service import SelectedDocument

logger = getLogger()

_store_checkout_deadline: ContextVar[float | None] = ContextVar(
    "store_checkout_deadline", default=None
)


async def _check_document_store_connection(connection: AsyncConnection) -> None:
    """Apply the fenced writer's checkout budget to the pool's health check.

    The pool catches check errors and returns the connection before retrying.
    Convert deadline cancellation to TimeoutError *inside* the callback so pool
    cleanup runs outside the cancelled scope.
    """
    deadline = _store_checkout_deadline.get()
    if deadline is None:
        await AsyncConnectionPool.check_connection(connection)
    else:
        with fail_after(max(0.0, deadline - monotonic())):
            await AsyncConnectionPool.check_connection(connection)


@asynccontextmanager
async def _fenced_store_connection(
    pool: AsyncConnectionPool, timeout: float | None, deadline: float | None
) -> AsyncGenerator[AsyncConnection]:
    check_deadline = (
        min(deadline, monotonic() + timeout)
        if deadline is not None and timeout is not None
        else deadline
    )
    token = _store_checkout_deadline.set(check_deadline)
    try:
        async with pool.connection(timeout=timeout) as connection:
            _store_checkout_deadline.reset(token)
            token = None
            yield connection
    finally:
        if token is not None:
            _store_checkout_deadline.reset(token)


_SAFE_USER_ID = re.compile(r"[A-Za-z0-9\-_.@+:~]+")
_ENCODED_USER_PREFIX = "utf8:"


def get_document_namespace(user_id: str) -> tuple[str, str]:
    """Scope storage to server-authenticated identity without glob characters.

    Safe IDs are retained verbatim. Other IDs use UTF-8 hex with a reserved
    prefix; IDs already beginning with that prefix are also encoded to avoid
    collisions. Identity is never stripped, case-folded, or Unicode-normalized.
    """
    if not isinstance(user_id, str) or not user_id.strip():
        raise ValueError("A nonempty authenticated user ID is required")
    if not _SAFE_USER_ID.fullmatch(user_id) or user_id.startswith(_ENCODED_USER_PREFIX):
        user_id = _ENCODED_USER_PREFIX + user_id.encode("utf-8").hex()
    return ("user_documents", user_id)


def get_document_storage_key(document_id: str | UUID) -> str:
    """Return the canonical UUID key after CompositeBackend strips the mount."""
    canonical_id = document_id if isinstance(document_id, UUID) else UUID(document_id)
    return f"/{canonical_id}.txt"


def get_document_review_storage_key(
    document_id: str | UUID, review_id: str | UUID | None = None
) -> str:
    """Return a non-public draft key isolated from the published body."""
    canonical_id = document_id if isinstance(document_id, UUID) else UUID(document_id)
    canonical_review_id = (
        review_id
        if isinstance(review_id, UUID)
        else UUID(review_id)
        if review_id is not None
        else uuid4()
    )
    return f"/{canonical_id}.review-{canonical_review_id}.txt"


def get_document_path(document_id: str | UUID) -> str:
    """Return a stable public path; filenames and user IDs never enter the path."""
    return DOCUMENTS_ROUTE.rstrip("/") + get_document_storage_key(document_id)


def is_document_storage_key(document_id: str | UUID, storage_key: str) -> bool:
    """Accept only canonical bodies and server-shaped immutable review keys."""
    canonical_id = document_id if isinstance(document_id, UUID) else UUID(document_id)
    if storage_key == get_document_storage_key(canonical_id):
        return True
    prefix = f"/{canonical_id}.review-"
    if not storage_key.startswith(prefix) or not storage_key.endswith(".txt"):
        return False
    try:
        UUID(storage_key[len(prefix) : -4])
    except ValueError:
        return False
    return True


@asynccontextmanager
async def store_operation(operation: str) -> AsyncGenerator[None]:
    """Report document-store pool state when it cannot supply a connection.

    ``PoolTimeout`` means the operation never reached PostgreSQL, so logging the
    pool counters distinguishes saturation from an unreachable database without
    inspecting session payloads.
    """
    try:
        yield
    except PoolTimeout:
        FileStoreManager.log_pool_timeout(operation)
        raise


def create_document_backend(user_id: str) -> StoreBackend:
    """Writable ingestion backend, usable outside graph execution.

    Callers must resolve ownership server-side and use get_document_storage_key.
    This application backend is not protected by agent filesystem permissions.
    """
    namespace = get_document_namespace(user_id)
    return StoreBackend(
        store=FileStoreManager.get_store(), namespace=lambda _runtime: namespace
    )


async def delete_document_body(user_id: str, document_id: str | UUID) -> None:
    """Idempotently delete one canonical key, including an uncertain upload write.

    StoreBackend's recursive delete reports missing files as errors. Compensation
    instead uses the store's exact-key deletion, which also succeeds when absent.
    Ownership/lifecycle coordination belongs to the document service.
    """
    async with store_operation("delete document body"):
        await FileStoreManager.get_store().adelete(
            get_document_namespace(user_id), get_document_storage_key(document_id)
        )


async def read_document_storage_text(user_id: str, storage_key: str) -> str:
    """Read one owner-scoped extracted-text object without exposing its key."""
    async with store_operation("read document body"):
        item = await FileStoreManager.get_store().aget(
            get_document_namespace(user_id), storage_key
        )
    if item is None or not isinstance(item.value, dict):
        raise ValueError("Document body is unavailable")
    content = item.value.get("content")
    if not isinstance(content, str):
        raise ValueError("Document body is invalid")
    return content


async def delete_document_storage_key(user_id: str, storage_key: str) -> None:
    """Delete an exact server-selected storage key after lifecycle publication."""
    async with store_operation("delete document key"):
        await FileStoreManager.get_store().adelete(
            get_document_namespace(user_id), storage_key
        )


async def delete_document_key(user_id: str, document_id: str, storage_key: str) -> None:
    """Idempotently delete one known body or draft key of a document."""
    if storage_key == get_document_storage_key(document_id):
        await delete_document_body(user_id, document_id)
    else:
        await delete_document_storage_key(user_id, storage_key)


class DocumentStoreWriteFencedError(RuntimeError):
    """The catalog row no longer permits this body write."""


def _row_accepts_write(
    row: dict[str, Any] | None, status: str, storage_key: str, revision: str | None
) -> bool:
    """Whether the row still belongs to the operation that planned this write."""
    if row is None or row.get("status") != status:
        return False
    if status == "processing":
        return True
    if status == "ready":
        return storage_key in (row.get("retired_storage_keys") or [])
    state = row.get("review_state") or {}
    return state.get("revision") == revision and storage_key in (
        state.get("draft_cleanup_keys") or []
    )


async def document_store_write(
    user_id: str,
    document_id: str,
    storage_key: str,
    text: str,
    *,
    deadline: float | None = None,
    status: Literal["processing", "ready", "pending_review"] = "processing",
    revision: str | None = None,
) -> WriteResult:
    """Write a document body atomically with its catalog lifecycle check.

    The normal store is backed by a pool and batches writes in a background
    task. That makes cancellation of its caller insufficient to prove a queued
    write cannot land later. Lease one store connection, lock and validate the
    catalog row on it, and bind StoreBackend's write to that same connection.
    The body write and lifecycle check then commit or roll back together.

    The row must still have the caller's ``status``. Review writes must also have
    recorded ``storage_key`` for cleanup, and a pending review must still be at
    ``revision``. A write that outlived its request therefore cannot replace or
    outlive the text of a later review step.

    ``deadline`` is the caller's absolute monotonic deadline, or ``None`` when
    the operation is unbounded. The checkout wait and health check are capped
    at the time left. After the connection is
    leased, the write is bounded by the smaller of ``ingestion_timeout`` and the
    time left: the task runs outside the caller's cancel scope and cancels
    itself at that point, so a stall between statements cannot outlive it
    either. Each statement also gets a server-side limit, so a wedged statement
    is ended by the server. A commit the server stalls while finalizing remains
    outside both bounds.
    """
    canonical_id = str(UUID(document_id))
    if not is_document_storage_key(canonical_id, storage_key):
        raise ValueError("Document storage key does not match its catalog row")

    pool = FileStoreManager.get_pool()
    checkout_timeout = None
    if deadline is not None:
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError("Document write deadline expired before checkout")
        checkout_timeout = min(pool.timeout, remaining)
    async with store_operation("write document body"):
        async with _fenced_store_connection(
            pool, checkout_timeout, deadline
        ) as connection:
            # The pool is configured with dict_row; its unparameterized type
            # cannot express that row factory to the store's generic signature.
            connection = cast("AsyncConnection[dict[str, Any]]", connection)
            # Compute the budget after the connection is leased: waiting for the
            # pool must not extend the caller's deadline.
            budget = get_settings().documents.ingestion_timeout
            if deadline is not None:
                budget = min(budget, max(0.0, deadline - monotonic()))
            limit_ms = max(1, round(budget * 1000))
            # Bound the whole write, not only its statements: the task runs
            # outside the caller's cancel scope, so only its own deadline ends a
            # stall between statements. Cancelling rolls the transaction back and
            # releases the catalog row lock.
            with fail_after(budget):
                async with connection.transaction():
                    # Server-side bound on each statement: a wedged statement is
                    # ended after at most this budget instead of holding the
                    # connection and the catalog row lock indefinitely.
                    await connection.execute(
                        "SELECT set_config('statement_timeout', %s, true)",
                        (str(limit_ms),),
                    )
                    cursor = await connection.execute(
                        "SELECT status, review_state, retired_storage_keys "
                        "FROM documents "
                        "WHERE id = %s AND user_id = %s FOR UPDATE",
                        (canonical_id, user_id),
                    )
                    row = await cursor.fetchone()
                    if not _row_accepts_write(row, status, storage_key, revision):
                        raise DocumentStoreWriteFencedError(
                            "Document is no longer accepting this write"
                        )

                    # AsyncPostgresStore constructed with a connection (not a pool)
                    # runs abatch on this exact connection. Do not use aput here:
                    # it queues work independently of this transaction.
                    transaction_store = AsyncPostgresStore(conn=connection)
                    backend = StoreBackend(
                        store=transaction_store,
                        namespace=lambda _runtime: get_document_namespace(user_id),
                    )
                    try:
                        namespace = get_document_namespace(user_id)
                        item = cast(
                            "Item | None",
                            (
                                await transaction_store.abatch(
                                    [GetOp(namespace, storage_key)]
                                )
                            )[0],
                        )
                        file_data = (
                            create_file_data(text)
                            if item is None
                            else update_file_data(
                                backend._convert_store_item_to_file_data(item), text
                            )
                        )
                        file_data["encoding"] = "utf-8"
                        value = backend._convert_file_data_to_store_value(file_data)
                        await transaction_store.abatch(
                            [PutOp(namespace, storage_key, value)]
                        )
                        return WriteResult(path=storage_key)
                    finally:
                        # Its constructor starts an idle batch worker even though
                        # this path only uses direct abatch calls. Avoid retaining
                        # one idle worker task per document upload.
                        batch_task = transaction_store._task
                        if batch_task is not None and not batch_task.done():
                            batch_task.cancel()
                            await asyncio.gather(batch_task, return_exceptions=True)


async def get_documents_for_agent(
    request: ChatCompletionRequest, user_info: AuthenticationResult
) -> list[SelectedDocument]:
    """Resolve this turn's attachments before any conversation persistence."""
    if not request.document_ids:
        return []

    # The service and repository import filesystem helpers themselves.
    from core.document_service import (
        DocumentSelection,
        DocumentService,
        DocumentUnavailableError,
        InvalidDocumentSelectionError,
    )
    from database.document_catalog import DocumentCatalogManager
    from database.document_repo import DocumentRepository

    session_factory = DocumentCatalogManager.get_session_factory()
    try:
        # A published body never changes under its storage key, so reading first and
        # confirming the keys afterwards yields a consistent snapshot without
        # holding a database session per attached document.
        async def resolve() -> DocumentSelection:
            async with session_factory() as session:
                return await DocumentService(
                    DocumentRepository(session)
                ).resolve_selected_documents(user_info, request.document_ids)

        selection = await resolve()
        # A document republished while it is read is read once more.
        for _ in range(2):
            snapshots = []
            read_error: ValueError | None = None
            for document in selection.documents:
                if document.storage_key is None:
                    raise ValueError("Document storage metadata is unavailable")
                try:
                    text = await read_document_storage_text(
                        user_info.user_id, document.storage_key
                    )
                except ValueError as exc:
                    # A concurrent deletion or republication removes the old body.
                    read_error = exc
                    break
                snapshots.append(replace(document, text_snapshot=text))

            current = await resolve()
            if [(doc.id, doc.storage_key) for doc in current.documents] == [
                (doc.id, doc.storage_key) for doc in selection.documents
            ]:
                if read_error is not None:
                    raise read_error
                return snapshots
            selection = current
        raise HTTPException(
            status_code=409,
            detail="A selected document is being updated. Retry the request.",
        )
    except InvalidDocumentSelectionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DocumentUnavailableError as exc:
        raise ChatDocumentUnavailableError(str(exc)) from exc


def create_backend(
    user_id: str,
    selected_document_ids: Iterable[str | UUID] = (),
    selected_document_snapshots: dict[str, str] | None = None,
) -> CompositeBackend:
    """Build an agent filesystem with immutable per-run document snapshots."""
    namespace = get_document_namespace(user_id)
    if selected_document_snapshots is None:
        document_store = FileStoreManager.get_store()
    else:
        document_store = InMemoryStore()
    for document_id, text in (selected_document_snapshots or {}).items():
        document_store.put(
            namespace, get_document_storage_key(document_id), create_file_data(text)
        )
    return CompositeBackend(
        default=StateBackend(),
        routes={
            DOCUMENTS_ROUTE: DocumentBackend(
                store=document_store,
                namespace=lambda _runtime: namespace,
                allowed_paths=[
                    get_document_storage_key(document_id)
                    for document_id in selected_document_ids
                ],
            )
        },
    )


def create_permissions(
    selected_document_ids: Iterable[str | UUID],
) -> list[FilesystemPermission]:
    """Expose only server-verified selected UUID files, keeping scratch access.

    The exact mount-root allowance permits ls/glob/grep before their results
    are filtered. It does not grant reads to any descendants. With no selected
    documents the mount is denied and hidden from root listings.
    """
    paths = sorted(
        {get_document_path(document_id) for document_id in selected_document_ids}
    )
    rules = []
    if paths:
        rules.append(
            FilesystemPermission(
                operations=["read"],
                paths=[DOCUMENTS_ROUTE.rstrip("/"), DOCUMENTS_ROUTE, *paths],
                mode="allow",
            )
        )
    rules.append(
        FilesystemPermission(
            operations=["read", "write"],
            paths=[DOCUMENTS_ROUTE.rstrip("/"), DOCUMENTS_ROUTE + "**"],
            mode="deny",
        )
    )
    return rules


class FileStoreManager:
    """Own the PostgreSQL store for documents shared across a user's chats."""

    _pool: AsyncConnectionPool | None = None
    _file_store: AsyncPostgresStore | None = None

    @staticmethod
    async def init(settings: Settings) -> None:
        """Publish the store only after setup succeeds; failed startup is retryable."""
        if FileStoreManager._pool is not None:
            return

        pool = AsyncConnectionPool(
            conninfo="",
            **psycopg_pool_kwargs(
                settings, settings.db.resolved_pool(settings.db.document_pool)
            ),
            open=False,
            check=_check_document_store_connection,
            kwargs=_create_connection_args(settings, "mucgpt-document-store"),
        )
        try:
            await pool.open()
            store = AsyncPostgresStore(conn=pool)  # ty: ignore[invalid-argument-type]
        except BaseException:
            with CancelScope(shield=True):
                await pool.close()
            raise

        FileStoreManager._pool = pool
        FileStoreManager._file_store = store
        logger.info("FileStoreManager initialized (pool %s)", pool.get_stats())

    @staticmethod
    async def close() -> None:
        """Close the independently owned pool and clear store readiness."""
        pool = FileStoreManager._pool
        try:
            if pool is not None:
                await pool.close()
        finally:
            FileStoreManager._pool = None
            FileStoreManager._file_store = None

    @staticmethod
    def log_pool_timeout(operation: str) -> None:
        """Report document-store pool counters when an operation gets no connection."""
        pool = FileStoreManager._pool
        if pool is None:
            logger.error("Document store pool unavailable during %s", operation)
            return
        try:
            stats: dict[str, Any] = dict(pool.get_stats())
        except Exception:  # diagnostics must never mask the pool timeout
            stats = {"stats": "unavailable"}
        logger.error(
            "Document store pool could not supply a connection during %s: %s",
            operation,
            stats,
        )

    @staticmethod
    def get_store() -> AsyncPostgresStore:
        """Return the document store, raising until initialization has succeeded."""
        if FileStoreManager._file_store is None:
            raise RuntimeError("FileStoreManager not initialized")
        return FileStoreManager._file_store

    @staticmethod
    def get_pool() -> AsyncConnectionPool:
        """Return the pool so a fenced write can share its connection/transaction."""
        if FileStoreManager._pool is None:
            raise RuntimeError("FileStoreManager not initialized")
        return FileStoreManager._pool
