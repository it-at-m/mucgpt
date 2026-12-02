"""Real PostgreSQL HTTP coverage for the complete document-library lifecycle."""

import json
import os
from uuid import UUID

import pytest
from tests.document_disconnect import upload_disconnected_during_extraction
from tests.integration.postgres_http_harness import postgres_http_harness

from core.virtual_file_system_helper import (
    FileStoreManager,
    get_document_namespace,
    get_document_storage_key,
)
from database.document_catalog import DocumentCatalogManager
from database.document_repo import DOCUMENT_LIMIT, DocumentRepository

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"),
        reason="real PostgreSQL opt-in required",
    ),
]


async def _catalog_document(user_id: str, document_id: str):
    async with DocumentCatalogManager.get_session_factory()() as session:
        return await DocumentRepository(session).get_document(user_id, document_id)


@pytest.mark.asyncio
async def test_disconnected_upload_with_pii_releases_postgres_reservation(
    monkeypatch,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        processing_ids: list[str] = []
        processing_slots: list[int] = []
        original_parse = harness.parser.parse

        async def check_processing() -> None:
            documents = (await harness.client.get("/v1/documents")).json()
            assert len(documents) == 1
            assert documents[0]["status"] == "processing"
            processing_ids.append(documents[0]["id"])
            row = await _catalog_document(harness.owner.user_id, processing_ids[0])
            assert row is not None
            processing_slots.append(row.slot)

        attempts = await upload_disconnected_during_extraction(
            harness.app, "/v1/documents", harness.parser, monkeypatch, check_processing
        )

        assert (
            next(
                message
                for message in attempts
                if message["type"] == "http.response.start"
            )["status"]
            == 409
        )
        body = b"".join(message.get("body", b"") for message in attempts)
        detail = json.loads(body)["detail"]
        assert detail["code"] == "guardrail_confirmation_required"
        assert any(finding["category"] == "email" for finding in detail["findings"])
        assert b"user@example.org" not in body
        assert await _catalog_document(harness.owner.user_id, processing_ids[0]) is None
        assert (await harness.client.get("/v1/documents")).json() == []
        assert (
            await FileStoreManager.get_store().aget(
                get_document_namespace(harness.owner.user_id),
                get_document_storage_key(processing_ids[0]),
            )
            is None
        )
        # A new upload can use the released quota slot.
        harness.parser.text = "Ordinary text"
        monkeypatch.setattr(harness.parser, "parse", original_parse)
        replacement = await harness.upload_document("replacement.txt", b"source")
        assert replacement.status_code == 201
        row = await _catalog_document(harness.owner.user_id, replacement.json()["id"])
        assert row is not None
        assert row.slot == processing_slots[0]


@pytest.mark.asyncio
async def test_document_http_lifecycle_survives_restart_and_deletion(
    monkeypatch,
) -> None:
    """Upload, restart, authorize, delete, and reuse a real document slot."""
    async with postgres_http_harness(monkeypatch) as harness:
        extracted_text = "Council decision\ncontact@example.org"
        harness.parser.text = extracted_text

        warning = await harness.upload_document("council-decision.txt", b"source")
        assert warning.status_code == 409
        detail = warning.json()["detail"]
        assert detail["code"] == "guardrail_confirmation_required"
        assert (await harness.client.get("/v1/documents")).json() == []
        uploaded = await harness.client.post(
            "/v1/documents",
            files={"file": ("council-decision.txt", b"source", "text/plain")},
            data={"confirmation_fingerprint": detail["fingerprint"]},
        )

        assert uploaded.status_code == 201
        metadata = uploaded.json()
        document_id = str(UUID(metadata["id"]))
        assert metadata == {
            "id": document_id,
            "filename": "council-decision.txt",
            "mime_type": "text/plain",
            "original_size": len(b"source"),
            "text_length": len(extracted_text),
            "preview": extracted_text,
            "guardrails": {
                "sensitive_content": {
                    "findings": detail["findings"],
                    "occurrences": [
                        {
                            "category": "email",
                            "kind": "pii",
                            "confidence": "certain",
                            "start": extracted_text.index("contact@example.org"),
                            "end": extracted_text.index("contact@example.org")
                            + len("contact@example.org"),
                            "provenance": {
                                "guardrail": "sensitive_content",
                                "detector": "email",
                            },
                        }
                    ],
                    "confirmed_at": metadata["guardrails"]["sensitive_content"][
                        "confirmed_at"
                    ],
                },
            },
            "preview_kind": "initial_excerpt",
            "path": f"/documents/{document_id}.txt",
            "created_at": metadata["created_at"],
        }
        assert metadata["guardrails"]["sensitive_content"]["confirmed_at"]
        assert metadata["created_at"]

        catalog_document = await _catalog_document(harness.owner.user_id, document_id)
        assert catalog_document is not None
        assert catalog_document.status == "ready"
        assert catalog_document.storage_key == get_document_storage_key(document_id)
        stored_document = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id),
            get_document_storage_key(document_id),
        )
        assert stored_document is not None
        assert stored_document.value["content"] == extracted_text

        owner_documents = await harness.client.get("/v1/documents")
        assert owner_documents.status_code == 200
        assert [document["id"] for document in owner_documents.json()] == [document_id]

        with harness.as_user(harness.foreign_user) as foreign_harness:
            foreign_documents = await foreign_harness.client.get("/v1/documents")
            assert foreign_documents.status_code == 200
            assert foreign_documents.json() == []
            foreign_delete = await foreign_harness.client.delete(
                f"/v1/documents/{document_id}"
            )
            assert foreign_delete.status_code == 404
            assert foreign_delete.json() == {"detail": "Document is unavailable."}

        await DocumentCatalogManager.close()
        await FileStoreManager.close()
        await FileStoreManager.init(harness.database.settings)
        await DocumentCatalogManager.init(harness.database.settings)

        restarted_documents = await harness.client.get("/v1/documents")
        assert restarted_documents.status_code == 200
        assert restarted_documents.json() == [metadata | {"status": "ready"}]
        restarted_stored_document = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id),
            get_document_storage_key(document_id),
        )
        assert restarted_stored_document is not None
        assert restarted_stored_document.value["content"] == extracted_text

        harness.parser.text = "Ordinary text"
        for number in range(1, DOCUMENT_LIMIT):
            response = await harness.upload_document(
                f"additional-document-{number}.txt", b"source"
            )
            assert response.status_code == 201

        deleted = await harness.client.delete(f"/v1/documents/{document_id}")
        assert deleted.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert (
            await FileStoreManager.get_store().aget(
                get_document_namespace(harness.owner.user_id),
                get_document_storage_key(document_id),
            )
            is None
        )

        repeated_deletion = await harness.client.delete(f"/v1/documents/{document_id}")
        assert repeated_deletion.status_code == 404
        assert repeated_deletion.json() == {"detail": "Document is unavailable."}

        replacement = await harness.upload_document("replacement.txt", b"source")
        assert replacement.status_code == 201
        documents_after_replacement = await harness.client.get("/v1/documents")
        assert documents_after_replacement.status_code == 200
        assert len(documents_after_replacement.json()) == DOCUMENT_LIMIT


@pytest.mark.asyncio
async def test_confirmation_fingerprint_binds_reviewed_occurrences(monkeypatch) -> None:
    """A changed extraction must be reviewed again before its offsets are stored."""
    async with postgres_http_harness(monkeypatch) as harness:
        filename = "reviewed.txt"
        harness.parser.text = "😀 Contact: first@example.org"
        first_review = await harness.upload_document(filename, b"source")

        assert first_review.status_code == 409
        first_detail = first_review.json()["detail"]
        assert first_detail["code"] == "guardrail_confirmation_required"

        harness.parser.text = "😀 Contact: second@example.org"
        changed_review = await harness.client.post(
            "/v1/documents",
            files={"file": (filename, b"source", "text/plain")},
            data={"confirmation_fingerprint": first_detail["fingerprint"]},
        )

        assert changed_review.status_code == 409
        changed_detail = changed_review.json()["detail"]
        assert changed_detail["fingerprint"] != first_detail["fingerprint"]
        assert (await harness.client.get("/v1/documents")).json() == []

        saved = await harness.client.post(
            "/v1/documents",
            files={"file": (filename, b"source", "text/plain")},
            data={"confirmation_fingerprint": changed_detail["fingerprint"]},
        )

        assert saved.status_code == 201
        guardrail = saved.json()["guardrails"]["sensitive_content"]
        assert guardrail["findings"] == changed_detail["findings"]
        assert guardrail["occurrences"] == [
            {
                "category": "email",
                "kind": "pii",
                "confidence": "certain",
                "start": 11,
                "end": 29,
                "provenance": {
                    "guardrail": "sensitive_content",
                    "detector": "email",
                },
            }
        ]
        assert "second@example.org" not in json.dumps(guardrail)
