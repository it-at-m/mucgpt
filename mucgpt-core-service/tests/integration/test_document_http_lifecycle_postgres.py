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
async def test_disconnected_flagged_upload_remains_pending_for_review(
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
            == 202
        )
        body = b"".join(message.get("body", b"") for message in attempts)
        pending = json.loads(body)
        assert pending["status"] == "pending_review"
        assert b"user@example.org" not in body
        row = await _catalog_document(harness.owner.user_id, processing_ids[0])
        assert row is not None and row.status == "pending_review"
        assert row.slot == processing_slots[0]
        library = await harness.client.get("/v1/documents")
        assert library.status_code == 200
        assert library.json()[0]["status"] == "pending_review"
        assert b"user@example.org" not in library.content
        store = FileStoreManager.get_store()
        namespace = get_document_namespace(harness.owner.user_id)
        assert (
            await store.aget(namespace, get_document_storage_key(processing_ids[0]))
            is None
        )
        draft = await store.aget(namespace, row.review_state["draft_storage_key"])
        assert (
            draft is not None and draft.value["content"] == "Contact: user@example.org"
        )
        monkeypatch.setattr(harness.parser, "parse", original_parse)


@pytest.mark.asyncio
async def test_document_http_lifecycle_survives_restart_and_deletion(
    monkeypatch,
) -> None:
    """Upload, restart, authorize, delete, and reuse a real document slot."""
    async with postgres_http_harness(monkeypatch) as harness:
        extracted_text = "Council decision\ncontact@example.org"
        harness.parser.text = extracted_text

        uploaded = await harness.upload_document("council-decision.txt", b"source")
        assert uploaded.status_code == 202
        document_id = str(UUID(uploaded.json()["id"]))
        review_response = await harness.client.post(
            f"/v1/documents/{document_id}/review"
        )
        assert review_response.status_code == 200
        review = review_response.json()
        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": review["revision"],
                "decisions": [
                    {"occurrence_index": index, "decision": "accept"}
                    for index in range(len(review["occurrences"]))
                ],
            },
        )
        assert accepted.status_code == 200
        confirmed = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": accepted.json()["revision"]},
        )
        assert confirmed.status_code == 200
        metadata = confirmed.json()
        document_id = str(UUID(metadata["id"]))
        assert metadata == {
            "id": document_id,
            "filename": "council-decision.txt",
            "mime_type": "text/plain",
            "original_size": len(b"source"),
            "text_length": len(extracted_text),
            "preview": "Council decision\n[REDACTED: EMAIL]",
            "guardrails": {
                "sensitive_content": {
                    "findings": review["findings"],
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
                    "redacted": False,
                    "edited": False,
                    "edited_by": None,
                    "edited_at": None,
                },
            },
            "preview_kind": "initial_excerpt",
            "path": f"/documents/{document_id}.txt",
            "created_at": metadata["created_at"],
            "source_confidentiality_level_id": None,
            "source_personal_data_level_id": None,
            "source_policy_version_id": 1,
            "confidentiality_level_id": None,
            "personal_data_level_id": None,
            "final_policy_version_id": 1,
        }
        assert metadata["guardrails"]["sensitive_content"]["confirmed_at"]
        assert metadata["created_at"]

        catalog_document = await _catalog_document(harness.owner.user_id, document_id)
        assert catalog_document is not None
        assert catalog_document.status == "ready"
        storage_key = catalog_document.storage_key
        assert storage_key is not None
        stored_document = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id),
            storage_key,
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
        assert restarted_documents.json() == [
            metadata
            | {
                "status": "ready",
                "attachable": True,
                "classification_issue": None,
            }
        ]
        restarted_stored_document = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id),
            storage_key,
        )
        assert restarted_stored_document is not None
        assert restarted_stored_document.value["content"] == extracted_text

        harness.parser.text = "Ordinary text"
        for number in range(1, DOCUMENT_LIMIT):
            response = await harness.upload_confirmed_document(
                f"additional-document-{number}.txt", b"source"
            )
            assert response.status_code == 200

        deleted = await harness.client.delete(f"/v1/documents/{document_id}")
        assert deleted.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert (
            await FileStoreManager.get_store().aget(
                get_document_namespace(harness.owner.user_id),
                storage_key,
            )
            is None
        )

        repeated_deletion = await harness.client.delete(f"/v1/documents/{document_id}")
        assert repeated_deletion.status_code == 404
        assert repeated_deletion.json() == {"detail": "Document is unavailable."}

        replacement = await harness.upload_confirmed_document(
            "replacement.txt", b"source"
        )
        assert replacement.status_code == 200
        documents_after_replacement = await harness.client.get("/v1/documents")
        assert documents_after_replacement.status_code == 200
        assert len(documents_after_replacement.json()) == DOCUMENT_LIMIT


@pytest.mark.asyncio
async def test_review_revision_binds_reviewed_occurrences(monkeypatch) -> None:
    """Review decisions must use the revision returned for the stored draft."""
    async with postgres_http_harness(monkeypatch) as harness:
        filename = "reviewed.txt"
        original_text = "😀 Contact: first@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document(filename, b"source")

        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))
        review = await harness.client.post(f"/v1/documents/{document_id}/review")
        assert review.status_code == 200
        snapshot = review.json()
        assert snapshot["text"] == original_text

        stale_decisions = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": "stale-revision",
                "decisions": [{"occurrence_index": 0, "decision": "accept"}],
            },
        )
        assert stale_decisions.status_code == 409

        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": snapshot["revision"],
                "decisions": [
                    {"occurrence_index": index, "decision": "accept"}
                    for index in range(len(snapshot["occurrences"]))
                ],
            },
        )
        assert accepted.status_code == 200
        saved = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": accepted.json()["revision"]},
        )

        assert saved.status_code == 200
        guardrail = saved.json()["guardrails"]["sensitive_content"]
        assert guardrail["occurrences"] == snapshot["occurrences"]
        assert "first@example.org" not in json.dumps(guardrail)
