"""HTTP upload contract, identity, and real ingestion compensation without infra."""

import json
from contextlib import asynccontextmanager
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID

import anyio
import httpx
import pytest
from fastapi.testclient import TestClient
from langgraph.store.memory import InMemoryStore
from sqlalchemy import Table, create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from tests.document_disconnect import upload_disconnected_during_extraction

from api.routers import document_router
from backend import api_app, backend
from config.settings import DocumentConfig, Settings, SSOSettings, get_sso_settings
from core import document_service as services
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.classification_policy import ClassificationCatalog
from core.virtual_file_system_helper import (
    FileStoreManager,
    create_document_backend,
    get_document_namespace,
)
from database.database_models import Base, Document
from database.document_repo import DOCUMENT_LIMIT, DocumentRepository
from parsing.base import ParserResponseError

pytestmark = pytest.mark.integration


@pytest.fixture
def upload_api(monkeypatch):
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine, tables=[cast("Table", Document.__table__)])

    @asynccontextmanager
    async def begin():
        with Session(engine) as session:
            try:
                yield MagicMock(execute=AsyncMock(side_effect=session.execute))
                session.commit()
            except BaseException:
                session.rollback()
                raise

    @asynccontextmanager
    async def session_scope():
        with Session(engine) as session:
            yield MagicMock(execute=AsyncMock(side_effect=session.execute))

    session_factory = MagicMock(side_effect=session_scope, begin=begin)

    store = InMemoryStore()
    monkeypatch.setattr(FileStoreManager, "_file_store", store)
    parser = MagicMock(parse=AsyncMock(return_value="First line\r\nSecond line\n"))
    monkeypatch.setattr(services, "get_parser", lambda: parser)

    @asynccontextmanager
    async def work_lock(_factory, _document_id):
        yield True

    monkeypatch.setattr(services, "document_work_lock", work_lock)
    service = services.DocumentIngestionService(
        session_factory, DocumentConfig(preview_max_chars=10)
    )

    async def fake_fenced_store_write(user_id, document_id, storage_key, text, **_):
        async with session_factory() as session:
            row = await DocumentRepository(session).get_document(user_id, document_id)
        if row is None or row.status != "processing":
            raise services.DocumentStorageError(
                "Document is no longer accepting an ingestion write"
            )
        return await create_document_backend(user_id).awrite(storage_key, text)

    monkeypatch.setattr(services, "document_store_write", fake_fenced_store_write)
    factory = MagicMock(return_value=service)
    monkeypatch.setattr(document_router, "DocumentIngestionService", factory)
    monkeypatch.setattr(
        document_router,
        "DocumentReviewService",
        lambda: services.DocumentReviewService(session_factory, service.settings),
    )
    owner = AuthenticationResult(
        user_id="demo-user-5", token="secret-test-token", department="shared-department"
    )
    previous_overrides = api_app.dependency_overrides.copy()
    api_app.dependency_overrides[authenticate_user] = lambda: owner
    # Exercise the mounted API without running infrastructure startup hooks.
    client = TestClient(backend)
    try:
        yield client, service, parser, engine, store, owner, factory
    finally:
        client.close()
        api_app.dependency_overrides.clear()
        api_app.dependency_overrides.update(previous_overrides)
        engine.dispose()


def post_document(client, *, body=b"original binary", filename="report.pdf", **kwargs):
    return client.post(
        "/api/v1/documents",
        files={"file": (filename, body, "application/pdf")},
        **kwargs,
    )


def rows(engine):
    with Session(engine) as session:
        return list(session.scalars(select(Document)).all())


def classified_settings():
    return Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                    {
                        "id": "secret",
                        "value": 3,
                        "title": "Secret",
                        "supported": False,
                    },
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "personal", "value": 1, "title": "Personal"},
                    {
                        "id": "sensitive",
                        "value": 2,
                        "title": "Sensitive",
                        "supported": False,
                    },
                ]
            },
        },
    )


def reclassifiable_settings():
    """Catalog with a supported replacement above the retired level."""
    return Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                    {
                        "id": "secret",
                        "value": 3,
                        "title": "Secret",
                        "supported": False,
                    },
                    {"id": "restricted", "value": 4, "title": "Restricted"},
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "personal", "value": 1, "title": "Personal"},
                ]
            },
        },
    )


def catalogs(monkeypatch, configs, active):
    """Serve stored catalogs by version instead of the unregistered test settings."""
    catalog = ClassificationCatalog(
        version_id=active,
        fingerprint=f"test-{active}",
        config=configs[active].classifications,
    )
    monkeypatch.setattr(services, "current_catalog", lambda _settings: catalog)
    monkeypatch.setattr(services, "get_settings", lambda: configs[active])

    async def snapshot(_factory, version_id):
        return None if version_id is None else configs[version_id].classifications

    monkeypatch.setattr(services, "get_policy_version_config", snapshot)
    return catalog


def select_documents(owner, row):
    service = services.DocumentService(
        MagicMock(get_ready_documents=AsyncMock(return_value=[row]))
    )

    async def select():
        return await service.resolve_selected_documents(owner, [row.id])

    return select


def test_direct_upload_requires_known_levels_and_supported_confidentiality_before_parser(
    upload_api, monkeypatch
):
    client, _, parser, engine, _, _, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)

    missing = post_document(client)
    assert missing.status_code == 422
    unsupported_confidentiality = post_document(
        client,
        data={
            "source_confidentiality_level_id": "secret",
            "source_personal_data_level_id": "personal",
        },
    )
    assert unsupported_confidentiality.status_code == 422
    unknown_personal_data = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "unknown",
        },
    )
    assert unknown_personal_data.status_code == 422
    assert parser.parse.call_count == 0
    assert rows(engine) == []


def test_unsupported_personal_data_can_be_edited_and_reclassified(
    upload_api, monkeypatch
):
    client, _, parser, engine, store, owner, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "sensitive",
        },
    )
    assert uploaded.status_code == 202
    parser.parse.assert_awaited_once()
    document_id = uploaded.json()["id"]
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()

    rejected = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "sensitive",
        },
    )
    assert rejected.status_code == 422
    assert rows(engine)[0].status == "pending_review"

    edited = client.put(
        f"/api/v1/documents/{document_id}/review/text",
        json={"revision": snapshot["revision"], "text": "Reviewed text"},
    )
    assert edited.status_code == 200
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": edited.json()["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "none",
        },
    )
    assert published.status_code == 200
    row = rows(engine)[0]
    assert row.source_personal_data_level_id == "sensitive"
    assert row.personal_data_level_id == "none"
    assert (
        store.get(get_document_namespace(owner.user_id), row.storage_key).value[
            "content"
        ]
        == "Reviewed text"
    )
    selection_service = services.DocumentService(
        MagicMock(get_ready_documents=AsyncMock(return_value=[row]))
    )

    async def select():
        return await selection_service.resolve_selected_documents(owner, [document_id])

    assert len(anyio.run(select).documents) == 1
    changed = classified_settings()
    changed.classifications.personal_data.levels[0].supported = False
    monkeypatch.setattr(services, "get_settings", lambda: changed)
    with pytest.raises(services.DocumentUnavailableError):
        anyio.run(select)


def test_direct_publication_persists_confirmed_classifications(upload_api, monkeypatch):
    client, _, _, engine, _, _, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()

    downgraded = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "internal",
            "personal_data_level_id": "none",
        },
    )
    assert downgraded.status_code == 422
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "none",
        },
    )
    # Confidentiality cannot be lowered; the personal-data classification can
    # change after the owner reviews the exact revision.
    assert published.status_code == 200
    row = rows(engine)[0]
    assert row.source_confidentiality_level_id == "confidential"
    assert row.source_personal_data_level_id == "personal"
    assert row.confidentiality_level_id == "confidential"
    assert row.personal_data_level_id == "none"
    retry = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "none",
        },
    )
    changed_retry = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert retry.status_code == 200
    assert changed_retry.status_code == 409


def test_confirmation_replay_returns_the_committed_result_after_catalog_drift(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()
    payload = {
        "revision": snapshot["revision"],
        "confidentiality_level_id": "confidential",
        "personal_data_level_id": "personal",
    }
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm", json=payload
    )
    assert published.status_code == 200

    # This replica's catalog already retires the level publication committed.
    drifted = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {
                        "id": "personal",
                        "value": 1,
                        "title": "Personal",
                        "supported": False,
                    },
                ]
            },
        }
    )
    monkeypatch.setattr(services, "get_settings", lambda: drifted)
    replay = client.post(
        f"/api/v1/documents/{document_id}/review/confirm", json=payload
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == document_id
    conflicting = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json=payload | {"personal_data_level_id": "none"},
    )
    assert conflicting.status_code == 409


def test_confirmation_replay_ignores_the_level_publication_ignored(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    confidentiality_only = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                ]
            }
        }
    )
    monkeypatch.setattr(services, "get_settings", lambda: confidentiality_only)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()
    payload = {
        "revision": snapshot["revision"],
        "confidentiality_level_id": "confidential",
        "personal_data_level_id": "personal",
    }
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm", json=payload
    )
    assert published.status_code == 200
    # The disabled personal-data dimension ignored the submitted level.
    assert rows(engine)[0].personal_data_level_id is None

    # A lost response is retried with the identical request.
    replay = client.post(
        f"/api/v1/documents/{document_id}/review/confirm", json=payload
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == document_id


def test_review_does_not_commit_before_resolving_source_usability(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": snapshot["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert published.status_code == 200

    async def failing_lookup(*args, **kwargs):
        raise RuntimeError("policy snapshot lookup failed")

    monkeypatch.setattr(services, "get_policy_version_config", failing_lookup)
    failed = client.post(f"/api/v1/documents/{document_id}/review")
    assert failed.status_code == 500
    # The failed response must not leave a document the owner cannot resume
    # without the snapshot the failed response never returned.
    row = rows(engine)[0]
    assert row.status == "ready"
    assert row.review_state is None


def test_edit_while_dimension_is_disabled_invalidates_final_classification(
    upload_api, monkeypatch
):
    client, _, parser, engine, _, owner, _ = upload_api
    configured = classified_settings()
    monkeypatch.setattr(services, "get_settings", lambda: configured)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "none",
        },
    )
    assert published.status_code == 200

    rereview = client.post(f"/api/v1/documents/{document_id}/review").json()
    edited = client.put(
        f"/api/v1/documents/{document_id}/review/text",
        json={"revision": rereview["revision"], "text": "New names in text"},
    ).json()
    monkeypatch.setattr(services, "get_settings", lambda: Settings(classifications={}))
    confirmed_without_catalog = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": edited["revision"]},
    )
    assert confirmed_without_catalog.status_code == 200
    row = rows(engine)[0]
    assert row.personal_data_level_id is None
    assert row.confidentiality_level_id is None

    monkeypatch.setattr(services, "get_settings", lambda: configured)
    selection_service = services.DocumentService(
        MagicMock(get_ready_documents=AsyncMock(return_value=[row]))
    )

    async def select():
        return await selection_service.resolve_selected_documents(owner, [document_id])

    with pytest.raises(services.DocumentUnavailableError):
        anyio.run(select)


def test_reranked_final_personal_data_level_blocks_attachment(upload_api, monkeypatch):
    client, _, _, engine, _, owner, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert published.status_code == 200

    # The final personal-data level was recorded under a snapshot that ranked it
    # one step higher than the active catalog does.
    recorded = classified_settings()
    recorded.classifications.personal_data.levels[1].value = 2
    with Session(engine) as session:
        row = session.scalars(select(Document)).one()
        row.final_policy_version_id = 7
        session.commit()

    async def snapshots(_session, version_ids):
        return {7: recorded.classifications} if 7 in set(version_ids) else {}

    monkeypatch.setattr(services, "get_policy_version_configs", snapshots)

    with pytest.raises(services.DocumentUnavailableError):
        anyio.run(select_documents(owner, rows(engine)[0]))


def test_personal_data_assessed_after_upload_keeps_its_own_snapshot(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    confidentiality_only = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                ]
            }
        }
    )
    catalogs(monkeypatch, {1: confidentiality_only}, active=1)
    uploaded = post_document(
        client, data={"source_confidentiality_level_id": "confidential"}
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]

    with_personal_data = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "confidential", "value": 2, "title": "Confidential"},
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "personal", "value": 1, "title": "Personal"},
                ]
            },
        }
    )
    catalogs(monkeypatch, {1: confidentiality_only, 2: with_personal_data}, active=2)
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    confirmed = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "source_personal_data_level_id": "personal",
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert confirmed.status_code == 200
    row = rows(engine)[0]
    # The first personal-data assessment belongs to the catalog that made it,
    # not to the snapshot that recorded the confidentiality assessment.
    assert row.source_confidentiality_policy_version_id == 1
    assert row.source_personal_data_policy_version_id == 2
    assert row.source_policy_version_id is None


def test_confidentiality_replacement_keeps_personal_data_provenance(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    original = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "secret", "value": 2, "title": "Secret"},
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "customer", "value": 4, "title": "Customer data"},
                ]
            },
        }
    )
    catalogs(monkeypatch, {1: original}, active=1)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "secret",
            "source_personal_data_level_id": "customer",
        },
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]

    drifted = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "customer", "value": 2, "title": "Customer data"},
                ]
            },
        }
    )
    catalogs(monkeypatch, {1: original, 2: drifted}, active=2)
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    confirmed = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "source_confidentiality_level_id": "internal",
            "confidentiality_level_id": "internal",
            "personal_data_level_id": "customer",
        },
    )
    assert confirmed.status_code == 200
    row = rows(engine)[0]
    # Only confidentiality was reclassified. The unchanged personal-data
    # assessment keeps the snapshot in which it meant rank 4, not the active
    # catalog that now ranks the same id 2.
    assert row.source_confidentiality_level_id == "internal"
    assert row.source_confidentiality_policy_version_id == 2
    assert row.source_personal_data_level_id == "customer"
    assert row.source_personal_data_policy_version_id == 1


def test_confidentiality_replacement_survives_a_deleted_other_source_level(
    upload_api, monkeypatch
):
    client, _, _, engine, _, _, _ = upload_api
    original = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {"id": "internal", "value": 1, "title": "Internal"},
                    {"id": "secret", "value": 2, "title": "Secret"},
                ]
            },
            "personal_data": {
                "levels": [
                    {"id": "none", "value": 0, "title": "None"},
                    {"id": "customer", "value": 1, "title": "Customer data"},
                ]
            },
        }
    )
    catalogs(monkeypatch, {1: original}, active=1)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "secret",
            "source_personal_data_level_id": "customer",
        },
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]

    drifted = Settings(
        classifications={
            "confidentiality": {
                "levels": [{"id": "internal", "value": 1, "title": "Internal"}]
            },
            "personal_data": {"levels": [{"id": "none", "value": 0, "title": "None"}]},
        }
    )
    catalogs(monkeypatch, {1: original, 2: drifted}, active=2)
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    confirmed = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "source_confidentiality_level_id": "internal",
            "confidentiality_level_id": "internal",
            "personal_data_level_id": "none",
        },
    )
    # The deleted personal-data source level keeps its recorded snapshot, so it
    # does not block the confidentiality replacement.
    assert confirmed.status_code == 200
    row = rows(engine)[0]
    assert row.source_personal_data_level_id == "customer"
    assert row.source_personal_data_policy_version_id == 1
    assert row.source_confidentiality_policy_version_id == 2


def test_unusable_source_confidentiality_requires_an_owner_replacement(
    upload_api, monkeypatch
):
    client, _, _, engine, _, owner, _ = upload_api
    monkeypatch.setattr(services, "get_settings", reclassifiable_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    revision = review["revision"]
    assert review["source_confidentiality_usable"] is True

    changed_source = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": revision,
            "source_confidentiality_level_id": "internal",
            "confidentiality_level_id": "internal",
            "personal_data_level_id": "personal",
        },
    )
    assert changed_source.status_code == 422
    assert "cannot be changed" in changed_source.json()["detail"]

    retired = reclassifiable_settings()
    retired.classifications.confidentiality.levels[1].supported = False
    monkeypatch.setattr(services, "get_settings", lambda: retired)
    stale = client.get(f"/api/v1/documents/{document_id}/review")
    assert stale.json()["source_confidentiality_usable"] is False
    decided = client.post(
        f"/api/v1/documents/{document_id}/review/decisions",
        json={"revision": revision, "decisions": []},
    )
    assert decided.status_code == 200
    # Applying decisions rebuilds the snapshot; it must not drop the flag that
    # keeps the client asking for a replacement.
    assert decided.json()["source_confidentiality_usable"] is False

    def confirm(**classifications):
        return client.post(
            f"/api/v1/documents/{document_id}/review/confirm",
            json={
                "revision": revision,
                "personal_data_level_id": "personal",
                **classifications,
            },
        )

    missing = confirm()
    assert missing.status_code == 422
    assert "no longer available" in missing.json()["detail"]
    lower = confirm(source_confidentiality_level_id="internal")
    assert lower.status_code == 422
    assert "cannot be lower" in lower.json()["detail"]
    unsupported = confirm(source_confidentiality_level_id="secret")
    assert unsupported.status_code == 422
    assert "not supported" in unsupported.json()["detail"]
    unknown = confirm(source_confidentiality_level_id="unknown")
    assert unknown.status_code == 422
    assert "unknown" in unknown.json()["detail"]
    assert rows(engine)[0].status == "pending_review"

    reclassified = confirm(source_confidentiality_level_id="restricted")
    assert reclassified.status_code == 200
    row = rows(engine)[0]
    assert row.source_confidentiality_level_id == "restricted"
    # The final level must equal the source, so omitting it is not ambiguous.
    assert row.confidentiality_level_id == "restricted"
    assert row.personal_data_level_id == "personal"
    assert len(anyio.run(select_documents(owner, row)).documents) == 1


def test_removed_confidentiality_level_blocks_attachment_until_reclassified(
    upload_api, monkeypatch
):
    client, _, _, engine, _, owner, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert published.status_code == 200

    removed = reclassifiable_settings()
    removed.classifications.confidentiality.levels = [
        level
        for level in removed.classifications.confidentiality.levels
        if level.id not in {"confidential", "secret"}
    ]
    monkeypatch.setattr(services, "get_settings", lambda: removed)
    assert [level.id for level in removed.classifications.confidentiality.levels] == [
        "internal",
        "restricted",
    ]
    with pytest.raises(services.DocumentUnavailableError):
        anyio.run(select_documents(owner, rows(engine)[0]))

    rereview = client.post(f"/api/v1/documents/{document_id}/review").json()
    reclassified = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": rereview["revision"],
            "source_confidentiality_level_id": "restricted",
            "personal_data_level_id": "personal",
        },
    )
    assert reclassified.status_code == 200
    row = rows(engine)[0]
    assert row.source_confidentiality_level_id == "restricted"
    assert row.confidentiality_level_id == "restricted"
    assert len(anyio.run(select_documents(owner, row)).documents) == 1


def test_legacy_document_can_be_classified_through_a_new_review(
    upload_api, monkeypatch
):
    client, _, _, engine, _, owner, _ = upload_api
    uploaded = post_document(client)
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": review["revision"]},
    )
    assert published.status_code == 200
    assert rows(engine)[0].confidentiality_level_id is None

    monkeypatch.setattr(services, "get_settings", classified_settings)
    with pytest.raises(services.DocumentUnavailableError):
        anyio.run(select_documents(owner, rows(engine)[0]))

    rereview = client.post(f"/api/v1/documents/{document_id}/review").json()
    classified = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": rereview["revision"],
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "none",
        },
    )
    assert classified.status_code == 200
    row = rows(engine)[0]
    assert row.source_confidentiality_level_id == "confidential"
    assert row.confidentiality_level_id == "confidential"
    assert row.personal_data_level_id == "none"
    assert len(anyio.run(select_documents(owner, row)).documents) == 1


@pytest.mark.parametrize(
    "stale_snapshot, expected",
    [(False, "confidential"), (True, None)],
)
def test_preserved_final_classification_is_only_kept_with_its_snapshot(
    upload_api, monkeypatch, stale_snapshot, expected
):
    client, _, _, engine, _, _, _ = upload_api
    monkeypatch.setattr(services, "get_settings", classified_settings)
    uploaded = post_document(
        client,
        data={
            "source_confidentiality_level_id": "confidential",
            "source_personal_data_level_id": "personal",
        },
    )
    document_id = uploaded.json()["id"]
    review = client.post(f"/api/v1/documents/{document_id}/review").json()
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={
            "revision": review["revision"],
            "confidentiality_level_id": "confidential",
            "personal_data_level_id": "personal",
        },
    )
    assert published.status_code == 200
    if stale_snapshot:
        with Session(engine) as session:
            row = session.scalars(select(Document)).one()
            row.final_policy_version_id = 99
            session.commit()

    rereview = client.post(f"/api/v1/documents/{document_id}/review").json()
    monkeypatch.setattr(services, "get_settings", lambda: Settings(classifications={}))
    confirmed = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": rereview["revision"]},
    )
    assert confirmed.status_code == 200
    row = rows(engine)[0]
    # A final level is only interpretable under the snapshot that recorded it.
    assert row.confidentiality_level_id == expected
    assert row.personal_data_level_id == ("personal" if expected else None)


def test_clean_upload_can_be_edited_before_becoming_attachable(upload_api):
    client, _, parser, engine, store, owner, _ = upload_api
    received_files = []

    async def parse(file):
        received_files.append(file)
        assert await file.read() == b"original binary"
        assert rows(engine)[0].status == "processing"
        return "First line\r\nSecond line\n"

    parser.parse.side_effect = parse
    response = post_document(
        client,
        data={
            "user_id": "foreign-user",
            "namespace": "foreign-namespace",
            "path": "/documents/forged.txt",
            "preview": "forged preview",
            "id": "forged-id",
        },
    )
    assert response.status_code == 202
    pending = response.json()
    document_id = str(UUID(pending["id"]))
    assert pending == {
        "id": document_id,
        "filename": "report.pdf",
        "status": "pending_review",
    }
    assert "First line" not in response.text
    row = rows(engine)[0]
    assert row.status == "pending_review" and row.user_id == owner.user_id
    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()
    assert snapshot["original_text"] == "First line\r\nSecond line\n"
    corrected_text = "First line\r\nCorrected 🙂\n"
    edited = client.put(
        f"/api/v1/documents/{document_id}/review/text",
        json={"revision": snapshot["revision"], "text": corrected_text},
    )
    assert edited.status_code == 200
    assert edited.json()["original_text"] == snapshot["original_text"]
    assert edited.json()["text"] == corrected_text
    assert edited.json()["edited"] is True
    assert edited.json()["edited_by"] == owner.user_id
    assert edited.json()["edited_at"]
    published = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": edited.json()["revision"]},
    )
    assert published.status_code == 200
    metadata = published.json()
    assert metadata["text_length"] == len(corrected_text)
    assert metadata["preview"].startswith("First line")
    assert metadata["guardrails"]["sensitive_content"]["edited"] is True
    assert metadata["guardrails"]["sensitive_content"]["edited_by"] == owner.user_id
    assert metadata["guardrails"]["sensitive_content"]["edited_at"]
    row = rows(engine)[0]
    assert row.status == "ready"
    stored = store.get(get_document_namespace(owner.user_id), row.storage_key)
    assert stored.value["content"] == corrected_text
    assert store.search(get_document_namespace("foreign-user")) == []
    assert store.search(get_document_namespace(owner.department)) == []
    assert received_files[0].file.closed


@pytest.mark.parametrize("authorization", [None, "Bearer not.a.valid.jwt"])
def test_authentication_failure_does_not_start_ingestion(upload_api, authorization):
    client, _, parser, engine, _, _, factory = upload_api
    del api_app.dependency_overrides[authenticate_user]
    api_app.dependency_overrides[get_sso_settings] = lambda: SSOSettings()
    headers = {} if authorization is None else {"Authorization": authorization}
    response = post_document(client, headers=headers)
    # Missing required auth header follows the existing auth dependency's 422.
    assert response.status_code == (422 if authorization is None else 401)
    factory.assert_not_called()
    parser.parse.assert_not_awaited()
    assert rows(engine) == []


def test_missing_file_uses_request_validation(upload_api):
    client, _, parser, engine, _, _, factory = upload_api
    response = client.post("/api/v1/documents", data={"filename": "fake.pdf"})
    assert response.status_code == 422
    factory.assert_not_called()
    parser.parse.assert_not_awaited()
    assert rows(engine) == []


@pytest.mark.parametrize("failure", ["empty_upload", "filename", "size", "disabled"])
def test_invalid_uploads_never_reserve_or_parse(upload_api, monkeypatch, failure):
    client, service, parser, engine, _, _, _ = upload_api
    kwargs = {}
    expected = 400
    if failure == "empty_upload":
        kwargs["body"] = b""
    elif failure == "filename":
        kwargs["filename"] = "x" * 256
    elif failure == "size":
        service.settings = DocumentConfig(max_upload_bytes=3)
        expected = 413
    else:
        monkeypatch.setattr(services, "get_parser", lambda: None)
        expected = 503
    response = post_document(client, **kwargs)
    assert response.status_code == expected
    parser.parse.assert_not_awaited()
    assert rows(engine) == []


@pytest.mark.parametrize(
    "text, expected, detail",
    [
        (" \t\r\n", 422, "Document extraction returned no usable text."),
        ("text\x00", 422, "Document extraction returned invalid text."),
        ("é" * 9, 413, "Extracted text exceeds the byte limit"),
    ],
)
def test_extraction_rejection_releases_reservation(upload_api, text, expected, detail):
    client, service, parser, engine, store, owner, _ = upload_api
    service.settings = DocumentConfig(max_text_bytes=16)
    parser.parse.return_value = text
    response = post_document(client)
    assert response.status_code == expected
    assert response.json() == {"detail": detail}
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []


def test_upload_beyond_library_limit_returns_conflict_without_eviction(upload_api):
    client, _, parser, engine, _, _, _ = upload_api
    ids = [post_document(client).json()["id"] for _ in range(DOCUMENT_LIMIT)]
    response = post_document(client)
    assert response.status_code == 409
    assert response.json() == {
        "detail": f"Document library limit of {DOCUMENT_LIMIT} reached"
    }
    assert parser.parse.await_count == DOCUMENT_LIMIT
    assert {row.id for row in rows(engine)} == set(ids)
    assert all(row.status == "pending_review" for row in rows(engine))


@pytest.mark.parametrize("status", [400, 413, 415, 422, 401, 403, 404, 429, 500, 503])
def test_parser_http_error_mapping_compensates_and_hides_payload(upload_api, status):
    client, _, parser, engine, store, owner, _ = upload_api
    request = httpx.Request("POST", "http://private-parser/extract")
    upstream = httpx.Response(status, request=request, text="secret upstream body")
    parser.parse.side_effect = httpx.HTTPStatusError(
        "secret parser exception", request=request, response=upstream
    )
    response = post_document(client)
    assert response.status_code == (status if status in {400, 413, 415, 422} else 502)
    assert "secret" not in response.text and "private-parser" not in response.text
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []


@pytest.mark.parametrize(
    "error, expected",
    [
        (httpx.ReadTimeout("secret timeout"), 504),
        (httpx.ConnectError("secret connection"), 502),
        (httpx.RemoteProtocolError("secret protocol"), 502),
        (ParserResponseError("Xberg response exceeds the byte limit"), 502),
        (RuntimeError("secret internal failure"), 500),
    ],
)
def test_parser_failures_compensate_and_hide_internals(upload_api, error, expected):
    client, _, parser, engine, store, owner, _ = upload_api
    parser.parse.side_effect = error
    response = post_document(client)
    assert response.status_code == expected
    assert "secret" not in response.text
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []


def test_document_operation_timeout_returns_a_sanitized_gateway_timeout(upload_api):
    client, service, parser, engine, store, owner, _ = upload_api
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)

    reached_parser = anyio.Event()

    async def parse(_):
        reached_parser.set()
        await anyio.sleep_forever()

    parser.parse.side_effect = parse
    response = post_document(client)
    # Without this the deadline could expire before parsing and the test would
    # still see the expected 504.
    assert reached_parser.is_set()
    assert response.status_code == 504
    assert response.json() == {"detail": "Document processing timed out."}
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []


def test_failed_storage_returns_safe_error_and_releases_slot(upload_api, monkeypatch):
    client, _, _, engine, store, owner, _ = upload_api
    monkeypatch.setattr(
        services,
        "document_store_write",
        AsyncMock(return_value=MagicMock(error="secret")),
    )
    response = post_document(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Document could not be stored."}
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []


def test_upload_openapi_documents_multipart_metadata_and_errors(upload_api):
    schema = api_app.openapi()
    operation = schema["paths"]["/v1/documents"]["post"]
    assert "multipart/form-data" in operation["requestBody"]["content"]
    assert operation["responses"]["202"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/PendingDocumentReviewReference"
    }
    assert set(operation["responses"]) == {
        "202",
        "400",
        "409",
        "413",
        "415",
        "422",
        "500",
        "502",
        "503",
        "504",
    }
    assert "private review draft" in operation["description"]
    assert "ready metadata" not in operation["description"]
    properties = schema["components"]["schemas"]["DocumentMetadata"]["properties"]
    assert "preview" in properties and "path" in properties
    assert not {"content", "user_id", "storage_key", "namespace"} & properties.keys()


def test_flagged_upload_is_pending_until_owner_reviews_and_confirms(upload_api):
    client, _, parser, engine, store, owner, _ = upload_api
    parser.parse.return_value = "Email: user@example.org"
    pending = post_document(client)
    assert pending.status_code == 202
    assert pending.json()["status"] == "pending_review"
    document_id = pending.json()["id"]
    assert "user@example.org" not in pending.text
    assert rows(engine)[0].status == "pending_review"
    row = rows(engine)[0]
    namespace = get_document_namespace(owner.user_id)
    assert store.get(namespace, row.storage_key) is None
    assert (
        store.get(namespace, row.review_state["draft_storage_key"]).value["content"]
        == "Email: user@example.org"
    )

    snapshot = client.post(f"/api/v1/documents/{document_id}/review")
    assert snapshot.status_code == 200
    assert snapshot.headers["cache-control"] == "no-store"
    assert snapshot.json()["text"] == "Email: user@example.org"
    assert snapshot.json()["content_format"] is None
    assert "user@example.org" not in str(snapshot.json()["occurrences"])
    decisions = [
        {"occurrence_index": index, "decision": "accept"}
        for index, _ in enumerate(snapshot.json()["occurrences"])
    ]
    decided = client.post(
        f"/api/v1/documents/{document_id}/review/decisions",
        json={"revision": snapshot.json()["revision"], "decisions": decisions},
    )
    assert decided.status_code == 200
    saved = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": decided.json()["revision"]},
    )
    assert saved.status_code == 200
    guardrail = saved.json()["guardrails"]["sensitive_content"]
    assert guardrail["confirmed_at"]
    assert guardrail["findings"][0]["category"] == "email"
    assert rows(engine)[0].status == "ready"


def test_document_format_survives_review_publication_and_rereview(upload_api):
    client, _, parser, engine, _, _, _ = upload_api
    parser.output_format = "markdown"
    parser.parse.return_value = "# Heading\n\nA document."
    document_id = post_document(client).json()["id"]
    assert rows(engine)[0].content_format == "markdown"

    snapshot = client.post(f"/api/v1/documents/{document_id}/review").json()
    assert snapshot["content_format"] == "markdown"
    updated = client.put(
        f"/api/v1/documents/{document_id}/review/text",
        json={"revision": snapshot["revision"], "text": "# Edited\n\nA document."},
    )
    assert updated.status_code == 200
    assert updated.json()["content_format"] == "markdown"
    confirmed = client.post(
        f"/api/v1/documents/{document_id}/review/confirm",
        json={"revision": updated.json()["revision"]},
    )
    assert confirmed.status_code == 200
    assert rows(engine)[0].content_format == "markdown"
    rereview = client.post(f"/api/v1/documents/{document_id}/review")
    assert rereview.status_code == 200
    assert rereview.json()["content_format"] == "markdown"


@pytest.mark.asyncio
async def test_disconnected_flagged_upload_remains_pending_for_review(
    upload_api, monkeypatch
):
    client, _, parser, engine, store, owner, _ = upload_api

    async def check_processing():
        assert len(rows(engine)) == 1
        assert rows(engine)[0].status == "processing"
        assert store.search(get_document_namespace(owner.user_id)) == []

    attempts = await upload_disconnected_during_extraction(
        client.app, "/api/v1/documents", parser, monkeypatch, check_processing
    )

    assert (
        next(
            message for message in attempts if message["type"] == "http.response.start"
        )["status"]
        == 202
    )
    body = b"".join(message.get("body", b"") for message in attempts)
    pending = json.loads(body)
    assert pending["status"] == "pending_review"
    assert b"user@example.org" not in body
    row = rows(engine)[0]
    assert row.status == "pending_review"
    namespace = get_document_namespace(owner.user_id)
    assert (
        store.get(namespace, row.review_state["draft_storage_key"]).value["content"]
        == "Contact: user@example.org"
    )
    assert store.get(namespace, row.storage_key) is None


def test_pending_review_cleanup_failure_returns_safe_server_error(
    upload_api, monkeypatch
):
    client, _, parser, engine, store, owner, _ = upload_api
    parser.parse.return_value = "Email: user@example.org"
    pending = post_document(client)
    monkeypatch.setattr(
        DocumentRepository,
        "remove_after_cleanup",
        AsyncMock(side_effect=RuntimeError("private catalog failure")),
    )

    response = client.delete(f"/api/v1/documents/{pending.json()['id']}/review")

    assert response.status_code == 500
    assert response.json() == {"detail": "Document review could not be cancelled."}
    assert len(rows(engine)) == 1
    assert rows(engine)[0].status == "deleting"
    assert store.search(get_document_namespace(owner.user_id)) == []


def test_scan_error_returns_retryable_response_and_stores_nothing(
    upload_api, monkeypatch
):
    client, _, _, engine, store, owner, _ = upload_api
    monkeypatch.setattr(
        services, "scan_text", MagicMock(side_effect=RuntimeError("private value"))
    )
    response = post_document(client)
    assert response.status_code == 503
    assert "private value" not in response.text
    assert rows(engine) == []
    assert store.search(get_document_namespace(owner.user_id)) == []
