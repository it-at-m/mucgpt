import json
from dataclasses import replace
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from tests.unit.helpers import request_with_body

from api.api_models import ChatCompletionRequest
from api.exception import (
    ChatDocumentUnavailableError,
    chat_document_unavailable_handler,
)
from api.routers import chat_router
from core import document_service, virtual_file_system_helper
from core.auth_models import AuthenticationResult
from core.document_service import (
    DocumentSelection,
    DocumentUnavailableError,
    InvalidDocumentSelectionError,
    SelectedDocument,
)
from core.virtual_file_system_helper import get_document_storage_key
from database import document_catalog, document_repo


@pytest.fixture
def user_info():
    return AuthenticationResult(user_id="owner", token="test", department="shared")


def completion_request(**kwargs):
    return ChatCompletionRequest(
        messages=[{"role": "user", "content": "Read the attachment"}],
        conversation_id="conversation",
        **kwargs,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("fields", [{}, {"document_ids": []}])
async def test_empty_selection_skips_catalog(monkeypatch, user_info, fields):
    factory = MagicMock(side_effect=AssertionError("No catalog access expected"))
    monkeypatch.setattr(
        document_catalog.DocumentCatalogManager, "get_session_factory", factory
    )
    assert (
        await virtual_file_system_helper.get_documents_for_agent(
            completion_request(**fields), user_info
        )
        == []
    )
    factory.assert_not_called()


@pytest.mark.parametrize("document_ids", [None, "an-id", [123]])
def test_document_ids_require_a_list_of_strings(document_ids):
    with pytest.raises(ValidationError):
        completion_request(document_ids=document_ids)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error, expected, status_code, detail",
    [
        (None, None, None, None),
        (
            InvalidDocumentSelectionError("Invalid IDs"),
            HTTPException,
            400,
            "Invalid IDs",
        ),
        (
            DocumentUnavailableError("Documents unavailable"),
            ChatDocumentUnavailableError,
            404,
            "Documents unavailable",
        ),
    ],
)
async def test_selection_uses_authenticated_service_and_closes_session(
    monkeypatch, user_info, error, expected, status_code, detail
) -> None:
    session_context = MagicMock()
    session = session_context.__aenter__.return_value
    factory = MagicMock(return_value=session_context)
    monkeypatch.setattr(
        document_catalog.DocumentCatalogManager,
        "get_session_factory",
        MagicMock(return_value=factory),
    )
    repository = MagicMock()
    monkeypatch.setattr(document_repo, "DocumentRepository", repository)
    document_id = str(uuid4())
    monkeypatch.setattr(
        virtual_file_system_helper,
        "read_document_storage_text",
        AsyncMock(return_value="x"),
    )
    documents = (
        SelectedDocument(
            id=document_id,
            filename="authorized.txt",
            mime_type="text/plain",
            original_size=1,
            text_length=1,
            preview="x",
            preview_kind="text",
            path=f"/documents/{document_id}.txt",
            created_at=datetime.now(UTC),
            storage_key=get_document_storage_key(document_id),
        ),
    )
    resolver = AsyncMock(
        return_value=DocumentSelection(documents=documents, unavailable_ids=()),
        side_effect=error,
    )
    service = MagicMock(
        return_value=SimpleNamespace(resolve_selected_documents=resolver)
    )
    monkeypatch.setattr(document_service, "DocumentService", service)
    request = completion_request(document_ids=[document_id])

    if error:
        with pytest.raises(expected) as exc:
            await virtual_file_system_helper.get_documents_for_agent(request, user_info)
        if expected is HTTPException:
            assert exc.value.status_code == status_code
            assert exc.value.detail == detail
        else:
            assert str(exc.value) == detail
    else:
        assert await virtual_file_system_helper.get_documents_for_agent(
            request, user_info
        ) == [replace(documents[0], text_snapshot="x")]

    expected_calls = 1 if error else 2
    assert repository.call_count == expected_calls
    repository.assert_called_with(session)
    assert service.call_count == expected_calls
    service.assert_called_with(repository.return_value)
    assert resolver.await_count == (1 if error else 2)
    resolver.assert_any_await(user_info, request.document_ids)
    assert session_context.__aexit__.await_count == (1 if error else 2)


@pytest.mark.asyncio
@pytest.mark.parametrize("body_removed", [False, True])
@pytest.mark.parametrize("change", ["republished", "republished_twice", "deleted"])
async def test_old_text_of_a_document_changed_while_reading_is_never_returned(
    monkeypatch, user_info, body_removed, change
):
    monkeypatch.setattr(
        document_catalog.DocumentCatalogManager, "get_session_factory", MagicMock()
    )
    old_body = ValueError("Document body is unavailable") if body_removed else "old"
    monkeypatch.setattr(
        virtual_file_system_helper,
        "read_document_storage_text",
        AsyncMock(side_effect=[old_body, "new"]),
    )
    document_id = str(uuid4())
    document = SelectedDocument(
        id=document_id,
        filename="a.txt",
        mime_type="text/plain",
        original_size=1,
        text_length=1,
        preview="x",
        preview_kind="text",
        path="/documents/a.txt",
        created_at=datetime.now(UTC),
        storage_key="/old.txt",
    )
    first = DocumentSelection(documents=(document,), unavailable_ids=())
    new_document = replace(document, storage_key="/new.txt")
    second = DocumentSelection(documents=(new_document,), unavailable_ids=())
    third = DocumentSelection(
        documents=(replace(document, storage_key="/newer.txt"),), unavailable_ids=()
    )
    selections = {
        "republished": [first, second, second],
        "republished_twice": [first, second, third],
        "deleted": [first, DocumentUnavailableError("Documents unavailable")],
    }[change]
    monkeypatch.setattr(
        document_service.DocumentService,
        "resolve_selected_documents",
        AsyncMock(side_effect=selections),
    )

    request = completion_request(document_ids=[document_id])
    if change == "republished":
        assert await virtual_file_system_helper.get_documents_for_agent(
            request, user_info
        ) == [replace(new_document, text_snapshot="new")]
        return

    expected = ChatDocumentUnavailableError if change == "deleted" else HTTPException
    with pytest.raises(expected) as exc:
        await virtual_file_system_helper.get_documents_for_agent(request, user_info)
    if isinstance(exc.value, HTTPException):
        assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_document_unavailable_handler_returns_structured_404() -> None:
    from fastapi.responses import JSONResponse

    response = await chat_document_unavailable_handler(
        MagicMock(),
        ChatDocumentUnavailableError("One or more selected documents are unavailable"),
    )
    assert isinstance(response, JSONResponse)
    assert response.status_code == 404
    assert json.loads(bytes(response.body)) == {
        "code": "document_unavailable",
        "detail": "One or more selected documents are unavailable",
        "status_code": 404,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("persist", [False, True])
@pytest.mark.parametrize("rejected", [False, True])
async def test_agui_resolves_before_persistence_and_passes_authorized_selection(
    monkeypatch, user_info, persist, rejected
):
    request = completion_request(document_ids=["requested-id"], persist=persist)
    documents = [SimpleNamespace(id="authorized-id", filename="attachment.pdf")]
    calls = []

    async def resolve(*args):
        calls.append("selection")
        assert args == (request, user_info)
        if rejected:
            raise HTTPException(status_code=404, detail="Documents unavailable")
        return documents

    async def prepare(*args):
        calls.append("persistence")
        return request.messages

    monkeypatch.setattr(chat_router.ModelRegistry, "get_model", MagicMock())
    monkeypatch.setattr(chat_router, "get_documents_for_agent", resolve)
    monkeypatch.setattr(chat_router, "get_messages_for_agent", prepare)
    save = AsyncMock()
    monkeypatch.setattr(chat_router, "_save_document_selection", save)
    agent = MagicMock()
    init = AsyncMock(return_value=agent)
    monkeypatch.setattr(chat_router, "init_agent", init)
    result = chat_router.ag_ui_chat_endpoint(
        user_info, request_with_body(request.model_dump(mode="json", exclude_none=True))
    )

    if rejected:
        with pytest.raises(HTTPException) as exc:
            await result
        assert exc.value.status_code == 404
        assert calls == ["selection"]
        init.assert_not_awaited()
        save.assert_not_awaited()
    else:
        await result
        assert calls == ["selection", "persistence"]
        save.assert_awaited_once_with(
            request,
            user_info.user_id,
            ["authorized-id"],
            {"authorized-id": "attachment.pdf"},
        )
        init.assert_awaited_once_with(
            user_info=user_info,
            model_name=request.model,
            persist=persist,
            document_selection=documents,
        )
