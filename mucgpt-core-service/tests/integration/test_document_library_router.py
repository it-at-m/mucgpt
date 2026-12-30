"""Library HTTP behavior using real catalog SQL and an in-memory body store."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from anyio import CancelScope, run, sleep
from deepagents.backends.utils import create_file_data
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langgraph.store.memory import InMemoryStore
from psycopg_pool import PoolTimeout
from sqlalchemy import Table, create_engine, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as SQLAlchemyPoolTimeoutError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from api.routers import document_router
from backend import database_busy_exception_handler
from config.settings import Settings
from core import document_service as services
from core import virtual_file_system_helper
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.virtual_file_system_helper import (
    FileStoreManager,
    get_document_namespace,
    get_document_path,
    get_document_storage_key,
)
from database.database_models import Base, Document
from database.document_repo import DocumentQuotaExceededError, DocumentRepository

pytestmark = pytest.mark.integration


@pytest.fixture
def library_api(monkeypatch):
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine, tables=[cast("Table", Document.__table__)])

    @asynccontextmanager
    async def session_scope():
        with Session(engine) as session:
            yield MagicMock(execute=AsyncMock(side_effect=session.execute))

    @asynccontextmanager
    async def transaction():
        with Session(engine) as session:
            try:
                yield MagicMock(execute=AsyncMock(side_effect=session.execute))
                session.commit()
            except BaseException:
                session.rollback()
                raise

    session_factory = MagicMock(side_effect=session_scope, begin=transaction)
    session_factory.locked_ids = set()

    @asynccontextmanager
    async def work_lock(_factory, document_id, **_):
        if document_id in session_factory.locked_ids:
            yield False
            return
        session_factory.locked_ids.add(document_id)
        try:
            yield True
        finally:
            session_factory.locked_ids.remove(document_id)

    monkeypatch.setattr(services, "document_work_lock", work_lock)
    service = services.DocumentLibraryService(session_factory)
    factory = MagicMock(return_value=service)
    monkeypatch.setattr(document_router, "DocumentLibraryService", factory)
    memory_store = InMemoryStore()
    store = MagicMock(wraps=memory_store)
    store.aget = AsyncMock(wraps=memory_store.aget)
    store.adelete = AsyncMock(wraps=memory_store.adelete)
    monkeypatch.setattr(FileStoreManager, "_file_store", store)
    owner = AuthenticationResult(
        user_id="demo-user-5", token="secret", department="shared"
    )
    api = FastAPI()
    api.include_router(document_router.router)
    api.dependency_overrides[authenticate_user] = lambda: owner
    app = FastAPI()
    app.mount("/api", api)
    try:
        with TestClient(app) as client:
            yield client, api, service, engine, store, owner, factory
    finally:
        engine.dispose()


def add_document(
    engine,
    owner,
    *,
    status="ready",
    slot=0,
    document_id=None,
    guardrails=None,
):
    document_id = document_id or str(uuid4())
    with Session(engine) as session:
        session.add(
            Document(
                id=document_id,
                user_id=owner,
                slot=slot,
                filename=f"document-{slot}.pdf",
                mime_type="application/pdf",
                original_size=100,
                text_length=5000 if status == "ready" else None,
                preview="initial excerpt" if status == "ready" else None,
                preview_kind="initial_excerpt" if status == "ready" else None,
                storage_key=get_document_storage_key(document_id),
                status=status,
                created_at=datetime(2026, 1, 1, tzinfo=UTC),
                guardrails=guardrails,
            )
        )
        session.commit()
    return document_id


def rows(engine):
    with Session(engine) as session:
        return list(session.scalars(select(Document)).all())


def set_classification(engine, document_id, **fields):
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        for key, value in fields.items():
            setattr(row, key, value)
        session.commit()


def test_listing_explains_why_a_document_cannot_be_attached(library_api, monkeypatch):
    client, _, _, engine, _, owner, _ = library_api
    monkeypatch.setattr(
        services,
        "get_settings",
        lambda: Settings(
            classifications={
                "confidentiality": {
                    "levels": [
                        {"id": "internal", "value": 1, "title": "Internal"},
                        {
                            "id": "retired",
                            "value": 2,
                            "title": "Retired",
                            "supported": False,
                        },
                    ]
                },
                "personal_data": {
                    "levels": [
                        {"id": "none", "value": 0, "title": "None"},
                        {
                            "id": "sensitive",
                            "value": 1,
                            "title": "Sensitive",
                            "supported": False,
                        },
                    ]
                },
            }
        ),
    )
    classified = add_document(engine, owner.user_id, slot=0)
    set_classification(
        engine,
        classified,
        source_confidentiality_level_id="internal",
        source_personal_data_level_id="none",
        confidentiality_level_id="internal",
        personal_data_level_id="none",
    )
    unclassified = add_document(engine, owner.user_id, slot=1)
    retired = add_document(engine, owner.user_id, slot=2)
    set_classification(
        engine,
        retired,
        source_confidentiality_level_id="retired",
        source_personal_data_level_id="none",
        confidentiality_level_id="retired",
        personal_data_level_id="none",
    )
    removed = add_document(engine, owner.user_id, slot=3)
    set_classification(
        engine,
        removed,
        source_confidentiality_level_id="gone",
        source_personal_data_level_id="none",
        confidentiality_level_id="gone",
        personal_data_level_id="none",
    )
    retired_personal_data = add_document(engine, owner.user_id, slot=4)
    set_classification(
        engine,
        retired_personal_data,
        source_confidentiality_level_id="internal",
        source_personal_data_level_id="sensitive",
        confidentiality_level_id="internal",
        personal_data_level_id="sensitive",
    )
    processing = add_document(engine, owner.user_id, status="processing", slot=5)

    entries = {entry["id"]: entry for entry in client.get("/api/v1/documents").json()}
    assert entries[classified]["attachable"] is True
    assert entries[classified]["classification_issue"] is None
    assert entries[unclassified]["attachable"] is False
    assert entries[unclassified]["classification_issue"] == "unclassified"
    assert entries[retired]["classification_issue"] == "retired"
    assert entries[removed]["classification_issue"] == "removed"
    assert entries[retired_personal_data]["classification_issue"] == "retired"
    # Status, not classification, decides this one.
    assert entries[processing]["attachable"] is None
    assert entries[processing]["classification_issue"] is None


def test_listing_reports_a_reordered_final_personal_data_level(
    library_api, monkeypatch
):
    client, _, _, engine, _, owner, _ = library_api
    active = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "personal", "value": 1, "title": "Personal"},
                ]
            },
        }
    )
    monkeypatch.setattr(services, "get_settings", lambda: active)
    document_id = add_document(engine, owner.user_id)
    set_classification(
        engine,
        document_id,
        source_confidentiality_level_id="internal",
        source_personal_data_level_id="personal",
        confidentiality_level_id="internal",
        personal_data_level_id="personal",
        final_policy_version_id=7,
    )
    recorded = active.classifications.model_copy(deep=True)
    recorded.personal_data.levels[1].value = 2

    async def snapshots(_session, version_ids):
        return {7: recorded} if 7 in set(version_ids) else {}

    monkeypatch.setattr(services, "get_policy_version_configs", snapshots)

    entry = client.get("/api/v1/documents").json()[0]
    assert entry["attachable"] is False
    assert entry["classification_issue"] == "reranked"


def test_empty_library_returns_empty_list_without_body_access(library_api):
    client, _, _, _, store, _, _ = library_api
    response = client.get("/api/v1/documents")
    assert response.status_code == 200
    assert response.json() == []
    assert store.mock_calls == []


def test_listing_is_owner_scoped_ordered_and_includes_quota_states(library_api):
    client, _, _, engine, store, owner, _ = library_api
    ids = [
        add_document(engine, owner.user_id, status=status, slot=slot)
        for slot, status in enumerate(
            ["ready", "processing", "pending_review", "deleting"]
        )
    ]
    foreign_id = add_document(engine, "foreign-owner")
    response = client.get("/api/v1/documents?user_id=foreign-owner&namespace=foreign")
    assert response.status_code == 200
    entries = response.json()
    assert [entry["id"] for entry in entries] == sorted(ids)
    assert foreign_id not in response.text
    assert len(entries) == len(
        [row for row in rows(engine) if row.user_id == owner.user_id]
    )
    ready = next(entry for entry in entries if entry["status"] == "ready")
    assert ready["text_length"] == 5000 and ready["preview"] == "initial excerpt"
    for entry in entries:
        assert entry["path"] == get_document_path(entry["id"])
        assert set(entry) == {
            "id",
            "filename",
            "mime_type",
            "original_size",
            "text_length",
            "preview",
            "preview_kind",
            "path",
            "status",
            "created_at",
            "guardrails",
            "source_confidentiality_level_id",
            "source_personal_data_level_id",
            "source_policy_version_id",
            "confidentiality_level_id",
            "personal_data_level_id",
            "final_policy_version_id",
            "attachable",
            "classification_issue",
        }
        if entry["status"] != "ready":
            assert entry["text_length"] is None and entry["preview"] is None
    assert store.mock_calls == []


def test_listing_requires_authentication_before_service_access(library_api):
    client, api, _, _, store, _, factory = library_api
    del api.dependency_overrides[authenticate_user]
    response = client.get("/api/v1/documents")
    assert response.status_code == 422
    factory.assert_not_called()
    assert store.mock_calls == []


def test_listing_failure_closes_session_and_hides_internal_details(library_api):
    client, _, service, _, store, _, _ = library_api
    session = MagicMock(
        execute=AsyncMock(side_effect=RuntimeError("secret SQL failure"))
    )
    closed = []

    @asynccontextmanager
    async def failing_session():
        try:
            yield session
        finally:
            closed.append(True)

    service.session_factory.side_effect = failing_session
    response = client.get("/api/v1/documents")
    assert response.status_code == 500
    assert response.json() == {"detail": "Document library could not be loaded."}
    assert closed == [True]
    assert store.mock_calls == []


def _saturated_session_factory(service, error):
    @asynccontextmanager
    async def saturated_session():
        raise error
        yield

    service.session_factory.side_effect = saturated_session


class _FakeAsyncpgCanceled(Exception):
    """Stands in for asyncpg's QueryCanceledError, which carries the sqlstate."""

    sqlstate = "57014"


def _statement_timeout_error() -> DBAPIError:
    """Mirrors the asyncpg chain: asyncpg error -> adapted DBAPI error -> DBAPIError."""
    try:
        try:
            raise _FakeAsyncpgCanceled("canceling statement due to statement timeout")
        except _FakeAsyncpgCanceled as orig:
            raise DBAPIError("SELECT 1", {}, orig) from orig
    except DBAPIError as exc:
        return exc


def test_listing_reports_pool_saturation_as_busy_429(library_api):
    client, api, service, _, _, _, _ = library_api
    api.add_exception_handler(PoolTimeout, database_busy_exception_handler)
    api.add_exception_handler(
        SQLAlchemyPoolTimeoutError, database_busy_exception_handler
    )
    _saturated_session_factory(service, SQLAlchemyPoolTimeoutError())

    response = client.get("/api/v1/documents")

    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


def test_listing_reports_statement_timeout_as_busy_429(library_api):
    client, api, service, _, _, _, _ = library_api
    api.add_exception_handler(DBAPIError, database_busy_exception_handler)
    _saturated_session_factory(service, _statement_timeout_error())

    response = client.get("/api/v1/documents")

    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


def test_listing_keeps_clean_500_for_other_database_errors(library_api):
    client, _, service, _, _, _, _ = library_api
    _saturated_session_factory(service, DBAPIError("SELECT 1", {}, Exception("boom")))

    response = client.get("/api/v1/documents")

    assert response.status_code == 500
    assert response.json() == {"detail": "Document library could not be loaded."}


def test_library_openapi_exposes_only_public_metadata(library_api):
    _, api, *_ = library_api
    schema = api.openapi()
    operation = schema["paths"]["/v1/documents"]["get"]
    response_schema = operation["responses"]["200"]["content"]["application/json"][
        "schema"
    ]
    assert response_schema["type"] == "array"
    assert response_schema["items"] == {
        "$ref": "#/components/schemas/DocumentLibraryEntry"
    }
    properties = schema["components"]["schemas"]["DocumentLibraryEntry"]["properties"]
    assert properties["status"]["enum"] == [
        "processing",
        "pending_review",
        "ready",
        "deleting",
    ]
    assert (
        not {"content", "user_id", "storage_key", "slot", "namespace"}
        & properties.keys()
    )


IBAN_FINDING = {"category": "iban", "kind": "pii", "confidence": "certain", "count": 2}


def test_listing_exposes_sensitive_content_findings_without_values(library_api):
    client, _, _, engine, _, owner, _ = library_api
    flagged = add_document(
        engine,
        owner.user_id,
        slot=0,
        guardrails={
            "sensitive_content": {
                "legacy_findings": [IBAN_FINDING],
                "occurrences": None,
                "confirmed_at": None,
                "coverage": "complete",
            }
        },
    )
    clean = add_document(
        engine,
        owner.user_id,
        slot=1,
        guardrails={
            "sensitive_content": {
                "occurrences": [],
                "confirmed_at": None,
                "coverage": "complete",
            }
        },
    )
    incomplete = add_document(
        engine,
        owner.user_id,
        slot=2,
        guardrails={
            "sensitive_content": {
                "legacy_findings": [],
                "occurrences": None,
                "confirmed_at": None,
                "coverage": "incomplete",
            }
        },
    )
    unscanned = add_document(engine, owner.user_id, slot=3)

    entries = {entry["id"]: entry for entry in client.get("/api/v1/documents").json()}

    assert entries[flagged]["guardrails"] == {
        "sensitive_content": {
            "findings": [IBAN_FINDING],
            "occurrences": None,
            "confirmed_at": None,
            "redacted": False,
            "edited": False,
            "edited_by": None,
            "edited_at": None,
        }
    }
    assert entries[clean]["guardrails"] == {
        "sensitive_content": {
            "findings": [],
            "occurrences": [],
            "confirmed_at": None,
            "redacted": False,
            "edited": False,
            "edited_by": None,
            "edited_at": None,
        }
    }
    assert entries[incomplete]["guardrails"]["sensitive_content"]["findings"] is None
    assert entries[incomplete]["guardrails"]["sensitive_content"]["occurrences"] is None
    assert entries[unscanned]["guardrails"]["sensitive_content"]["findings"] is None
    assert entries[unscanned]["guardrails"]["sensitive_content"]["occurrences"] is None


@pytest.mark.parametrize(
    ("status", "body_present"),
    [("ready", True), ("deleting", True), ("deleting", False)],
)
def test_deletion_cleans_only_owned_body_and_frees_slot(
    library_api, status, body_present
):
    client, _, _, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id, status=status)
    key = get_document_storage_key(document_id)
    namespace = get_document_namespace(owner.user_id)
    memory_store = store._mock_wraps
    if body_present:
        memory_store.put(namespace, key, create_file_data("owned text"))
    foreign_namespace = get_document_namespace("foreign-owner")
    memory_store.put(foreign_namespace, key, create_file_data("foreign text"))
    foreign_id = add_document(engine, "foreign-owner")

    response = client.delete(f"/api/v1/documents/{document_id.upper()}")
    assert response.status_code == 204
    assert response.content == b""
    store.adelete.assert_awaited_once_with(namespace, key)
    assert memory_store.get(namespace, key) is None
    assert memory_store.get(foreign_namespace, key).value["content"] == "foreign text"
    assert [row.id for row in rows(engine)] == [foreign_id]
    assert client.get("/api/v1/documents").json() == []
    # A completed deletion has no remaining owned catalog row; repeat requests
    # report the same unavailable result as any other absent UUID.
    assert client.delete(f"/api/v1/documents/{document_id}").status_code == 404
    assert store.adelete.await_count == 1


@pytest.mark.parametrize("foreign_status", ["ready", "processing", "deleting"])
def test_foreign_and_missing_deletions_are_uniform_and_never_touch_store(
    library_api, foreign_status
):
    client, _, _, engine, store, owner, _ = library_api
    foreign_id = add_document(engine, "foreign-owner", status=foreign_status)
    missing_id = str(uuid4())
    responses = [
        client.delete(f"/api/v1/documents/{document_id}?user_id=foreign-owner")
        for document_id in [foreign_id, missing_id]
    ]
    assert [response.status_code for response in responses] == [404, 404]
    assert all(
        response.json() == {"detail": "Document is unavailable."}
        for response in responses
    )
    assert store.mock_calls == []
    assert rows(engine)[0].user_id != owner.user_id


def test_delete_honors_deletion_timeout(library_api, monkeypatch):
    _, _, service, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id)
    original_get_document = DocumentRepository.get_document

    async def delayed_get_document(repository, *args):
        await sleep(0.01)
        return await original_get_document(repository, *args)

    monkeypatch.setattr(DocumentRepository, "get_document", delayed_get_document)
    monkeypatch.setattr(
        services,
        "get_settings",
        lambda: SimpleNamespace(
            documents=services.DocumentConfig(deletion_timeout=0.001)
        ),
    )

    with pytest.raises(services.DocumentOperationTimeoutError, match="deletion"):
        run(service.delete_document, owner, document_id)

    assert service.session_factory.locked_ids == set()
    assert rows(engine)[0].status == "ready"
    assert store.mock_calls == []


def test_stale_processing_document_without_worker_lock_is_deleted(library_api):
    # A crashed ingestion leaves a processing row but releases its work lock.
    client, _, _, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id, status="processing")
    response = client.delete(f"/api/v1/documents/{document_id}")
    assert response.status_code == 204
    assert rows(engine) == []
    store.adelete.assert_awaited_once_with(
        get_document_namespace(owner.user_id), get_document_storage_key(document_id)
    )


@pytest.mark.parametrize("failure", ["body", "catalog_remove", "catalog_commit"])
def test_failed_cleanup_retains_slot_and_unavailable_state_until_retry(
    library_api, monkeypatch, failure
):
    client, _, service, engine, store, owner, _ = library_api
    ids = [add_document(engine, owner.user_id, slot=slot) for slot in range(10)]
    document_id = ids[0]
    key = get_document_storage_key(document_id)
    namespace = get_document_namespace(owner.user_id)
    store._mock_wraps.put(namespace, key, create_file_data("owned text"))

    with monkeypatch.context() as patch:
        if failure == "body":

            async def fail_body_delete(user_id, requested_id):
                assert user_id == owner.user_id and requested_id == document_id
                assert (
                    next(row for row in rows(engine) if row.id == document_id).status
                    == "deleting"
                )
                async with service.session_factory() as session:
                    with pytest.raises(services.DocumentUnavailableError):
                        await services.DocumentService(
                            DocumentRepository(session)
                        ).resolve_selected_documents(owner, [document_id])
                raise RuntimeError("secret store failure")

            patch.setattr(
                virtual_file_system_helper, "delete_document_body", fail_body_delete
            )
        elif failure == "catalog_remove":
            patch.setattr(
                DocumentRepository,
                "remove_after_cleanup",
                AsyncMock(side_effect=RuntimeError("secret catalog failure")),
            )
        else:
            original_begin = service.session_factory.begin
            transaction_count = 0

            @asynccontextmanager
            async def failing_commit():
                nonlocal transaction_count
                transaction_count += 1
                async with original_begin() as session:
                    yield session
                    if transaction_count == 2:
                        raise RuntimeError("secret commit failure")

            patch.setattr(service.session_factory, "begin", failing_commit)

        response = client.delete(f"/api/v1/documents/{document_id}")

    assert response.status_code == 500
    assert response.json() == {
        "detail": "Document could not be deleted. Retry deletion."
    }
    assert service.session_factory.locked_ids == set()
    assert len(rows(engine)) == 10
    assert (
        next(row for row in rows(engine) if row.id == document_id).status == "deleting"
    )
    assert (store._mock_wraps.get(namespace, key) is not None) == (failure == "body")
    entries = client.get("/api/v1/documents").json()
    assert (
        next(entry for entry in entries if entry["id"] == document_id)["status"]
        == "deleting"
    )

    async def reserve():
        async with service.session_factory.begin() as session:
            document = await DocumentRepository(session).reserve_document(
                owner.user_id,
                filename="replacement.pdf",
                mime_type="application/pdf",
                original_size=1,
            )
            return document.id

    with pytest.raises(DocumentQuotaExceededError):
        run(reserve)
    assert client.delete(f"/api/v1/documents/{document_id}").status_code == 204
    assert service.session_factory.locked_ids == set()
    assert store._mock_wraps.get(namespace, key) is None
    assert len(rows(engine)) == 9
    replacement_id = run(reserve)
    assert len(rows(engine)) == 10
    assert next(row for row in rows(engine) if row.id == replacement_id).slot == 0


def test_deletion_rejects_inconsistent_storage_key_without_body_access(library_api):
    client, _, _, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id)
    with Session(engine) as session:
        document = session.get(Document, document_id)
        assert document is not None
        document.storage_key = "/foreign-key.txt"
        session.commit()
    response = client.delete(f"/api/v1/documents/{document_id}")
    assert response.status_code == 500
    assert "foreign-key" not in response.text
    assert rows(engine)[0].status == "ready"
    assert store.mock_calls == []


def test_invalid_delete_id_and_missing_auth_do_not_open_library(library_api):
    client, api, _, _, store, _, factory = library_api
    response = client.delete("/api/v1/documents/not-a-uuid")
    assert response.status_code == 422
    del api.dependency_overrides[authenticate_user]
    response = client.delete(f"/api/v1/documents/{uuid4()}")
    assert response.status_code == 422
    factory.assert_not_called()
    assert store.mock_calls == []


def test_authorized_deletion_finishes_cleanup_when_caller_is_cancelled(
    library_api, monkeypatch
):
    _, _, service, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id)
    namespace = get_document_namespace(owner.user_id)
    key = get_document_storage_key(document_id)
    store._mock_wraps.put(namespace, key, create_file_data("owned text"))
    original_delete = virtual_file_system_helper.delete_document_body

    async def delete_with_cancelled_caller():
        with CancelScope() as caller:

            async def cancel_after_body(user_id, requested_id):
                await original_delete(user_id, requested_id)
                caller.cancel()
                await sleep(0)

            monkeypatch.setattr(
                virtual_file_system_helper, "delete_document_body", cancel_after_body
            )
            await service.delete_document(owner, document_id)

    run(delete_with_cancelled_caller)
    assert rows(engine) == []
    assert store._mock_wraps.get(namespace, key) is None


def test_delete_openapi_has_uuid_path_and_bodyless_success(library_api):
    _, api, *_ = library_api
    operation = api.openapi()["paths"]["/v1/documents/{document_id}"]["delete"]
    assert operation["parameters"][0]["schema"]["format"] == "uuid"
    assert "content" not in operation["responses"]["204"]
    assert {"404", "409", "422", "500"} <= operation["responses"].keys()


def test_delete_holds_lock_through_cleanup_and_rejects_concurrent_worker(
    library_api, monkeypatch
):
    _, _, service, engine, store, owner, _ = library_api
    document_id = add_document(engine, owner.user_id)
    key = get_document_storage_key(document_id)
    namespace = get_document_namespace(owner.user_id)
    store._mock_wraps.put(namespace, key, create_file_data("owned text"))
    original_delete = virtual_file_system_helper.delete_document_body
    original_mark = DocumentRepository.mark_deleting
    original_remove = DocumentRepository.remove_after_cleanup

    async def mark(repository, user_id, requested_id, **kwargs):
        assert requested_id in service.session_factory.locked_ids
        return await original_mark(repository, user_id, requested_id, **kwargs)

    async def delete(user_id, requested_id):
        assert requested_id in service.session_factory.locked_ids
        assert rows(engine)[0].status == "deleting"
        other_worker = services.DocumentLibraryService(service.session_factory)
        with pytest.raises(services.DocumentProcessingError, match="busy"):
            await other_worker.delete_document(owner, document_id)
        await original_delete(user_id, requested_id)

    async def remove(repository, user_id, requested_id):
        assert requested_id in service.session_factory.locked_ids
        return await original_remove(repository, user_id, requested_id)

    monkeypatch.setattr(DocumentRepository, "mark_deleting", mark)
    monkeypatch.setattr(virtual_file_system_helper, "delete_document_body", delete)
    monkeypatch.setattr(DocumentRepository, "remove_after_cleanup", remove)
    run(service.delete_document, owner, document_id)
    assert service.session_factory.locked_ids == set()
    assert rows(engine) == []
    store.adelete.assert_awaited_once_with(namespace, key)


@pytest.mark.parametrize("status", ["ready", "deleting", "processing", "foreign"])
def test_busy_lock_preserves_metadata_body_and_ownership_responses(library_api, status):
    client, _, service, engine, store, owner, _ = library_api
    document_id = add_document(
        engine,
        "foreign-owner" if status == "foreign" else owner.user_id,
        status="ready" if status == "foreign" else status,
    )
    service.session_factory.locked_ids.add(document_id)
    response = client.delete(f"/api/v1/documents/{document_id}")
    assert response.status_code == (404 if status == "foreign" else 409)
    if status in ("ready", "deleting"):
        assert response.json() == {"detail": "Document is busy. Retry deletion."}
    assert len(rows(engine)) == 1
    assert service.session_factory.locked_ids == {document_id}
    assert store.mock_calls == []
