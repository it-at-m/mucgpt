"""Real PostgreSQL HTTP coverage for sensitive-document review workflows."""

import os
from uuid import UUID, uuid4

import pytest
from tests.fakes.scripted_chat_model import answer_from_tool, read_file
from tests.integration.postgres_http_harness import final_text, postgres_http_harness

from core.virtual_file_system_helper import (
    FileStoreManager,
    get_document_namespace,
    get_document_path,
    get_document_storage_key,
)
from database.document_catalog import DocumentCatalogManager
from database.document_repo import DocumentRepository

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
async def test_flagged_upload_is_redacted_and_published_only_after_review(
    monkeypatch,
) -> None:
    """A pending document stays private until its exact reviewed revision is published."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: first@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("contact.txt", b"source")

        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))
        assert upload.json() == {
            "id": document_id,
            "filename": "contact.txt",
            "status": "pending_review",
        }
        assert original_text not in upload.text

        listed = await harness.client.get("/v1/documents")
        assert listed.status_code == 200
        assert listed.json()[0]["status"] == "pending_review"
        assert listed.json()[0]["preview"] is None
        assert original_text not in listed.text

        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "pending_review"
        original_draft_key = row.review_state["draft_storage_key"]
        namespace = get_document_namespace(harness.owner.user_id)
        store = FileStoreManager.get_store()
        assert (
            await store.aget(namespace, get_document_storage_key(document_id)) is None
        )
        draft = await store.aget(namespace, original_draft_key)
        assert draft is not None and draft.value["content"] == original_text
        async with harness.client.stream(
            "POST",
            "/v1/chat/v2/completions",
            json=harness.persisted_chat_body(
                "Read this pending document.",
                conversation_id=f"pending-review-{uuid4()}",
            )
            | {"document_ids": [document_id]},
        ) as response:
            assert response.status_code == 404
        assert harness.model.recorded_inputs == []

        snapshot_response = await harness.client.post(
            f"/v1/documents/{document_id}/review"
        )
        assert snapshot_response.status_code == 200
        assert snapshot_response.headers["cache-control"] == "no-store"
        snapshot = snapshot_response.json()
        assert snapshot["text"] == original_text
        assert len(snapshot["occurrences"]) == 1
        assert "first@example.org" not in str(snapshot["occurrences"])

        # Every review route is owner-scoped and must not reveal the private text.
        with harness.as_user(harness.foreign_user) as foreign:
            foreign_responses = [
                await foreign.client.get(f"/v1/documents/{document_id}/review"),
                await foreign.client.post(
                    f"/v1/documents/{document_id}/review/decisions",
                    json={
                        "revision": snapshot["revision"],
                        "decisions": [{"occurrence_index": 0, "decision": "redact"}],
                    },
                ),
                await foreign.client.post(
                    f"/v1/documents/{document_id}/review/confirm",
                    json={"revision": snapshot["revision"]},
                ),
                await foreign.client.delete(f"/v1/documents/{document_id}/review"),
            ]
        assert [response.status_code for response in foreign_responses] == [
            404,
            404,
            404,
            404,
        ]
        assert all(original_text not in response.text for response in foreign_responses)

        # The pending draft and its revision survive a service-manager restart.
        await DocumentCatalogManager.close()
        await FileStoreManager.close()
        await FileStoreManager.init(harness.database.settings)
        await DocumentCatalogManager.init(harness.database.settings)
        store = FileStoreManager.get_store()
        resumed = await harness.client.get(f"/v1/documents/{document_id}/review")
        assert resumed.status_code == 200
        assert resumed.json() == snapshot

        unresolved = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": snapshot["revision"]},
        )
        assert unresolved.status_code == 422
        incomplete = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={"revision": snapshot["revision"], "decisions": []},
        )
        assert incomplete.status_code == 422
        stale = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": "stale-revision",
                "decisions": [{"occurrence_index": 0, "decision": "redact"}],
            },
        )
        assert stale.status_code == 409

        redacted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": snapshot["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "redact"}],
            },
        )
        assert redacted.status_code == 200
        redacted_snapshot = redacted.json()
        assert redacted_snapshot["text"] == "Contact: [REDACTED: EMAIL]"
        assert redacted_snapshot["redacted"] is True
        assert redacted_snapshot["occurrences"] == []
        assert redacted_snapshot["findings"] == []
        assert redacted_snapshot["revision"] != snapshot["revision"]
        assert await store.aget(namespace, original_draft_key) is None

        stale_confirmation = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": snapshot["revision"]},
        )
        assert stale_confirmation.status_code == 409
        published = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": redacted_snapshot["revision"]},
        )
        assert published.status_code == 200
        assert published.json()["text_length"] == len("Contact: [REDACTED: EMAIL]")
        guardrail = published.json()["guardrails"]["sensitive_content"]
        assert guardrail["confirmed_at"]
        assert guardrail["redacted"] is True
        assert guardrail["occurrences"] == []

        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "ready"
        assert row.review_state is None
        assert row.guardrails["sensitive_content"]["review_history"][-1]["redacted"]
        assert row.storage_key != original_draft_key
        stored = await store.aget(namespace, row.storage_key)
        assert stored is not None
        assert stored.value["content"] == "Contact: [REDACTED: EMAIL]"
        published_body = await store.aget(
            namespace, get_document_storage_key(document_id)
        )
        assert published_body is not None
        assert published_body.value["content"] == "Contact: [REDACTED: EMAIL]"

        # Publication makes the redacted body available through the normal chat path.
        document_path = get_document_path(document_id)
        harness.set_model_script(
            [
                read_file(document_path, id="read-reviewed-document"),
                answer_from_tool(tool_call_id="read-reviewed-document"),
            ]
        )
        events = await harness.chat_events(
            harness.persisted_chat_body(
                "Read the reviewed document.",
                conversation_id=f"published-review-{uuid4()}",
            )
            | {"document_ids": [document_id]}
        )
        assert "Contact: [REDACTED: EMAIL]" in final_text(events)
        assert "first@example.org" not in final_text(events)


@pytest.mark.asyncio
async def test_accepting_findings_publishes_original_text(monkeypatch) -> None:
    """Accepting findings confirms the original text and retains scan results."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: accepted@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("accepted.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))

        snapshot_response = await harness.client.post(
            f"/v1/documents/{document_id}/review"
        )
        assert snapshot_response.status_code == 200
        snapshot = snapshot_response.json()
        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": snapshot["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "accept"}],
            },
        )
        assert accepted.status_code == 200
        accepted_snapshot = accepted.json()
        assert accepted_snapshot["text"] == original_text
        assert accepted_snapshot["occurrences"] == snapshot["occurrences"]
        assert accepted_snapshot["redacted"] is False

        published = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": accepted_snapshot["revision"]},
        )
        assert published.status_code == 200
        guardrail = published.json()["guardrails"]["sensitive_content"]
        assert guardrail["redacted"] is False
        assert guardrail["confirmed_at"]
        assert len(guardrail["occurrences"]) == 1

        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "ready"
        stored = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id), row.storage_key
        )
        assert stored is not None
        assert stored.value["content"] == original_text


@pytest.mark.asyncio
async def test_confirm_derives_redacted_from_final_text(monkeypatch) -> None:
    """Finalization reports redacted when the released text contains redaction markers.

    Markers that reached the draft through a text save (manually typed or composed
    from review decisions) previously left the flag false; the published metadata
    is derived from the finalized content instead.
    """
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: typed@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("typed.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))

        snapshot = await harness.client.post(f"/v1/documents/{document_id}/review")
        assert snapshot.status_code == 200
        manual = await harness.client.put(
            f"/v1/documents/{document_id}/review/text",
            json={
                "revision": snapshot.json()["revision"],
                "text": "Contact: [REDACTED: EMAIL]",
            },
        )
        assert manual.status_code == 200
        assert manual.json()["redacted"] is False

        published = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": manual.json()["revision"]},
        )
        assert published.status_code == 200
        guardrail = published.json()["guardrails"]["sensitive_content"]
        assert guardrail["redacted"] is True
        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "ready"
        assert (
            row.guardrails["sensitive_content"]["review_history"][-1]["redacted"]
            is True
        )


@pytest.mark.asyncio
async def test_confirm_recomputes_redacted_after_markers_are_removed(
    monkeypatch,
) -> None:
    """Removing every redaction marker from the finalized text clears the flag.

    The decision path can no longer leave a stale redacted=true behind once the
    placeholders were deleted from the text before finalization.
    """
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: removed@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("removed.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))

        snapshot = await harness.client.post(f"/v1/documents/{document_id}/review")
        assert snapshot.status_code == 200
        redacted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": snapshot.json()["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "redact"}],
            },
        )
        assert redacted.status_code == 200
        assert redacted.json()["redacted"] is True

        unredacted = await harness.client.put(
            f"/v1/documents/{document_id}/review/text",
            json={
                "revision": redacted.json()["revision"],
                "text": original_text,
            },
        )
        assert unredacted.status_code == 200
        assert len(unredacted.json()["occurrences"]) == 1
        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": unredacted.json()["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "accept"}],
            },
        )
        assert accepted.status_code == 200

        published = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": accepted.json()["revision"]},
        )
        assert published.status_code == 200
        guardrail = published.json()["guardrails"]["sensitive_content"]
        assert guardrail["redacted"] is False
        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "ready"
        assert (
            row.guardrails["sensitive_content"]["review_history"][-1]["redacted"]
            is False
        )


@pytest.mark.asyncio
async def test_review_confirmation_is_idempotent(monkeypatch) -> None:
    """Retrying a successful confirmation does not duplicate review history."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: retry@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("retry.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))
        snapshot = (
            await harness.client.post(f"/v1/documents/{document_id}/review")
        ).json()
        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": snapshot["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "accept"}],
            },
        )
        assert accepted.status_code == 200
        revision = accepted.json()["revision"]
        confirm_url = f"/v1/documents/{document_id}/review/confirm"

        first = await harness.client.post(confirm_url, json={"revision": revision})
        assert first.status_code == 200
        after_first = await _catalog_document(harness.owner.user_id, document_id)
        assert after_first is not None
        first_history = after_first.guardrails["sensitive_content"]["review_history"]
        assert len(first_history) == 1

        retried = await harness.client.post(confirm_url, json={"revision": revision})
        assert retried.status_code == 200
        assert retried.json() == first.json()
        after_retry = await _catalog_document(harness.owner.user_id, document_id)
        assert after_retry is not None and after_retry.status == "ready"
        assert (
            after_retry.guardrails["sensitive_content"]["review_history"]
            == first_history
        )
        stored = await FileStoreManager.get_store().aget(
            get_document_namespace(harness.owner.user_id), after_retry.storage_key
        )
        assert stored is not None
        assert stored.value["content"] == original_text


@pytest.mark.asyncio
async def test_cancelling_redacted_re_review_restores_previously_published_version(
    monkeypatch,
) -> None:
    """Cancelling a redacted re-review restores the prior published version."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Contact: retained@example.org"
        harness.parser.text = original_text
        upload = await harness.upload_document("retained.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))

        initial = (
            await harness.client.post(f"/v1/documents/{document_id}/review")
        ).json()
        accepted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": initial["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "accept"}],
            },
        )
        assert accepted.status_code == 200
        published = await harness.client.post(
            f"/v1/documents/{document_id}/review/confirm",
            json={"revision": accepted.json()["revision"]},
        )
        assert published.status_code == 200

        before = await _catalog_document(harness.owner.user_id, document_id)
        assert before is not None and before.status == "ready"
        previous_key = before.storage_key
        previous_guardrails = before.guardrails
        namespace = get_document_namespace(harness.owner.user_id)
        store = FileStoreManager.get_store()
        previous_body = await store.aget(namespace, previous_key)
        assert previous_body is not None
        assert previous_body.value["content"] == original_text

        started = await harness.client.post(f"/v1/documents/{document_id}/review")
        assert started.status_code == 200
        redacted = await harness.client.post(
            f"/v1/documents/{document_id}/review/decisions",
            json={
                "revision": started.json()["revision"],
                "decisions": [{"occurrence_index": 0, "decision": "redact"}],
            },
        )
        assert redacted.status_code == 200
        assert redacted.json()["text"] == "Contact: [REDACTED: EMAIL]"
        during = await _catalog_document(harness.owner.user_id, document_id)
        assert during is not None and during.status == "pending_review"
        redacted_draft_key = during.review_state["draft_storage_key"]
        assert redacted_draft_key != previous_key
        redacted_draft = await store.aget(namespace, redacted_draft_key)
        assert redacted_draft is not None
        assert redacted_draft.value["content"] == "Contact: [REDACTED: EMAIL]"

        cancelled = await harness.client.delete(f"/v1/documents/{document_id}/review")
        assert cancelled.status_code == 204
        restored = await _catalog_document(harness.owner.user_id, document_id)
        assert restored is not None and restored.status == "ready"
        assert restored.review_state is None
        assert restored.storage_key == previous_key
        assert restored.guardrails == previous_guardrails
        restored_body = await store.aget(namespace, restored.storage_key)
        assert restored_body is not None
        assert restored_body.value["content"] == original_text
        assert await store.aget(namespace, redacted_draft_key) is None


@pytest.mark.asyncio
async def test_cancelling_manual_review_restores_ready_document(monkeypatch) -> None:
    """Cancelling a re-review restores the previous body and guardrail metadata."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_text = "Ordinary document text"
        harness.parser.text = original_text
        upload = await harness.upload_confirmed_document("ordinary.txt", b"source")
        assert upload.status_code == 200
        document_id = str(UUID(upload.json()["id"]))
        before = await _catalog_document(harness.owner.user_id, document_id)
        assert before is not None and before.status == "ready"
        previous_guardrails = before.guardrails
        previous_key = before.storage_key
        namespace = get_document_namespace(harness.owner.user_id)
        store = FileStoreManager.get_store()

        started = await harness.client.post(f"/v1/documents/{document_id}/review")
        assert started.status_code == 200
        assert started.json()["text"] == original_text
        during = await _catalog_document(harness.owner.user_id, document_id)
        assert during is not None and during.status == "pending_review"
        draft_key = during.review_state["draft_storage_key"]
        assert draft_key != previous_key
        assert await store.aget(namespace, draft_key) is not None

        cancelled = await harness.client.delete(f"/v1/documents/{document_id}/review")
        assert cancelled.status_code == 204
        restored = await _catalog_document(harness.owner.user_id, document_id)
        assert restored is not None and restored.status == "ready"
        assert restored.review_state is None
        assert restored.storage_key == previous_key
        assert restored.guardrails == previous_guardrails
        restored_body = await store.aget(namespace, previous_key)
        assert restored_body is not None
        assert restored_body.value["content"] == original_text
        assert await store.aget(namespace, draft_key) is None
        listed = await harness.client.get("/v1/documents")
        assert listed.status_code == 200
        assert listed.json()[0]["status"] == "ready"


@pytest.mark.asyncio
async def test_cancelling_new_pending_upload_removes_document_and_draft(
    monkeypatch,
) -> None:
    """Cancelling a flagged upload discards its body and releases its catalog slot."""
    async with postgres_http_harness(monkeypatch) as harness:
        harness.parser.text = "Contact: pending@example.org"
        upload = await harness.upload_document("pending.txt", b"source")
        assert upload.status_code == 202
        document_id = str(UUID(upload.json()["id"]))
        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "pending_review"
        draft_key = row.review_state["draft_storage_key"]
        namespace = get_document_namespace(harness.owner.user_id)
        store = FileStoreManager.get_store()
        assert await store.aget(namespace, draft_key) is not None

        with harness.as_user(harness.foreign_user) as foreign:
            forbidden = await foreign.client.delete(
                f"/v1/documents/{document_id}/review"
            )
        assert forbidden.status_code == 404
        assert await _catalog_document(harness.owner.user_id, document_id) is not None

        cancelled = await harness.client.delete(f"/v1/documents/{document_id}/review")
        assert cancelled.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert await store.aget(namespace, draft_key) is None
        assert (await harness.client.get("/v1/documents")).json() == []
