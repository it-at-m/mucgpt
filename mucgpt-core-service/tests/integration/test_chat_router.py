import asyncio
import json
from typing import cast
from unittest.mock import AsyncMock, Mock, patch

import pytest
from ag_ui.core.events import EventType, RunErrorEvent, RunFinishedEvent
from fastapi.testclient import TestClient
from langchain_core.language_models import BaseChatModel
from langchain_core.language_models.fake_chat_models import FakeListChatModel
from redis.asyncio.lock import Lock

from agent.agent_executor import MUCGPTAgentExecutor
from agent.deep_agent import PendingToolApproval
from api.api_models import ChatCompletionMessage, ChatCompletionRequest
from api.exception import RATE_LIMITED
from api.routers.chat_router import (
    CONVERSATION_RUN_LOCK_PREFIX,
    _renew_conversation_run_lock,
)
from config.model_provider import ModelRegistry, ModelsConfigurationException

DUMMY_CONVERSATION_ID = "conv-test-1"


def native_run_body(**overrides) -> dict:
    """A minimal valid native AG-UI run input for the v2 endpoint."""
    body = {
        "threadId": DUMMY_CONVERSATION_ID,
        "runId": "run-42",
        "protocolVersion": "1.0",
        "messages": [{"id": "m1", "role": "user", "content": "Hello"}],
        "forwardedProps": {"mucgpt": {"model": "gpt-4o-mini", "persist": False}},
        "state": {},
        "tools": [],
        "context": [],
        "resume": [],
    }
    body.update(overrides)
    return body


@pytest.fixture(autouse=True)
def stub_persistence(monkeypatch: pytest.MonkeyPatch) -> None:
    from core.persistance_helpers import PersistanceHelpers

    monkeypatch.setattr("api.routers.chat_router._save_document_selection", AsyncMock())

    monkeypatch.setattr(
        PersistanceHelpers, "verify_user_in_conversation", AsyncMock(return_value=True)
    )
    monkeypatch.setattr(
        PersistanceHelpers, "is_user_in_conversation", AsyncMock(return_value=True)
    )
    monkeypatch.setattr(
        PersistanceHelpers, "mark_retention_activity", AsyncMock(return_value=True)
    )
    monkeypatch.setattr(
        PersistanceHelpers, "has_checkpoint", AsyncMock(return_value=False)
    )


@pytest.fixture(autouse=True)
def initialized_model_registry(monkeypatch: pytest.MonkeyPatch) -> None:
    model = FakeListChatModel(responses=["test"])

    def get_model(model_name: str | None = None, **_: object) -> BaseChatModel:
        if model_name in {None, "gpt-4o-mini"}:
            return model
        raise ModelsConfigurationException(
            f"Model {model_name!r} not found in the registry"
        )

    monkeypatch.setattr(ModelRegistry, "get_model", get_model)


class TestChatRouter:
    @pytest.mark.asyncio
    async def test_conversation_run_lock_is_renewed_until_stopped(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stop = asyncio.Event()

        class RenewableLock:
            calls = 0

            async def extend(self, additional_time: int, replace_ttl: bool) -> bool:
                self.calls += 1
                assert additional_time == 0
                assert replace_ttl is True
                stop.set()
                return True

        monkeypatch.setattr(
            "api.routers.chat_router.CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS", 0
        )
        lock = RenewableLock()

        # The test double implements the lock operation exercised by the renewal loop.
        await _renew_conversation_run_lock(cast(Lock, lock), stop)

        assert lock.calls == 1

    def test_legacy_chat_endpoint_is_not_available(
        self, test_client: TestClient
    ) -> None:
        response = test_client.post(
            "/v1/chat/completions",
            json={
                "model": "gpt-4o-mini",
                "messages": [],
                "conversation_id": DUMMY_CONVERSATION_ID,
            },
        )
        assert response.status_code == 404

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_stream_run_error_carries_code_and_detail(
        self, mock_init_agent: AsyncMock, test_client: TestClient
    ) -> None:
        async def executor_run_error_stream():
            yield RunErrorEvent(
                type=EventType.RUN_ERROR,
                message="exception: openai.RateLimitError\nmessage: Too many",
                code=RATE_LIMITED,
                metadata={
                    "detail": "exception: openai.RateLimitError\nmessage: Too many"
                },
            )

        mock_agent = Mock()
        mock_agent.run_agui_with_streaming.return_value = executor_run_error_stream()
        mock_init_agent.return_value = mock_agent
        payload = ChatCompletionRequest(
            model="gpt-4o-mini",
            messages=[ChatCompletionMessage(role="user", content="hi")],
            conversation_id=DUMMY_CONVERSATION_ID,
            persist=False,
        ).model_dump()

        response = test_client.post("/v1/chat/v2/completions", json=payload)

        assert response.status_code == 200
        events = [
            json.loads(line[6:])
            for line in response.text.splitlines()
            if line.startswith("data: ")
        ]
        error = next(event for event in events if event.get("type") == "RUN_ERROR")
        assert error["code"] == RATE_LIMITED
        assert error["metadata"]["detail"] == error["message"]

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_run_finished_is_delivered_when_activity_refresh_fails(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        async def finished_stream():
            yield RunFinishedEvent(
                type=EventType.RUN_FINISHED,
                thread_id=DUMMY_CONVERSATION_ID,
                run_id="run-42",
            )

        mock_agent = Mock()
        mock_agent.run_agui_with_streaming.return_value = finished_stream()
        mock_init_agent.return_value = mock_agent
        touch_activity = AsyncMock(side_effect=RuntimeError("database unavailable"))
        monkeypatch.setattr(
            PersistanceHelpers, "touch_conversation_activity", touch_activity
        )
        payload = ChatCompletionRequest(
            model="gpt-4o-mini",
            messages=[ChatCompletionMessage(role="user", content="hi")],
            conversation_id=DUMMY_CONVERSATION_ID,
            persist=True,
        ).model_dump()

        response = test_client.post("/v1/chat/v2/completions", json=payload)

        assert response.status_code == 200
        events = [
            json.loads(line[6:])
            for line in response.text.splitlines()
            if line.startswith("data: ")
        ]
        assert any(event.get("type") == "RUN_FINISHED" for event in events)
        touch_activity.assert_awaited_once_with("test_user_123", DUMMY_CONVERSATION_ID)

    @pytest.mark.parametrize("stream", [False, True])
    def test_ag_ui_rejects_unknown_model(
        self, test_client: TestClient, stream: bool
    ) -> None:
        payload = ChatCompletionRequest(
            model="invalid-model",
            messages=[ChatCompletionMessage(role="user", content="Hello")],
            stream=stream,
            conversation_id=DUMMY_CONVERSATION_ID,
        ).model_dump()

        response = test_client.post("/v1/chat/v2/completions", json=payload)

        assert response.status_code == 400
        assert response.json() == {
            "detail": "Model 'invalid-model' not found in the registry"
        }

    def _paused_executor(self, mock_init_agent: AsyncMock) -> Mock:
        async def no_events():
            return
            yield

        mock_agent_executor = Mock(MUCGPTAgentExecutor)
        mock_agent_executor.run_agui_with_streaming.return_value = no_events()
        mock_agent_executor.get_pending_approvals = AsyncMock(
            return_value=[
                PendingToolApproval(
                    tool_call_id="call_web",
                    tool_name="web_search",
                    args={"query": "Kita"},
                    data_classification="public",
                )
            ]
        )
        mock_init_agent.return_value = mock_agent_executor
        return mock_agent_executor

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_resume_continues_the_paused_run(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        save_document_selection = AsyncMock()
        monkeypatch.setattr(
            "api.routers.chat_router._save_document_selection", save_document_selection
        )
        monkeypatch.setattr(
            PersistanceHelpers,
            "is_user_in_conversation",
            AsyncMock(return_value=True),
        )
        get_messages = AsyncMock()
        monkeypatch.setattr(
            "api.routers.chat_router.get_messages_for_agent", get_messages
        )
        mock_agent_executor = self._paused_executor(mock_init_agent)

        response = test_client.post(
            "/v1/chat/v2/completions",
            json={
                "model": "gpt-4o-mini",
                "messages": [
                    {"role": "system", "content": "role v2"},
                    {"role": "user", "content": "Wie teuer ist die Kita?"},
                ],
                "conversation_id": DUMMY_CONVERSATION_ID,
                "resume": [
                    {
                        "interruptId": "call_web",
                        "status": "resolved",
                        "payload": {"decision": "approve"},
                    }
                ],
            },
        )

        assert response.status_code == 200, response.text
        get_messages.assert_not_awaited()
        save_document_selection.assert_awaited_once()
        call_kwargs = mock_agent_executor.run_agui_with_streaming.call_args.kwargs
        assert call_kwargs["resume_decisions"] == [{"type": "approve"}]
        assert call_kwargs["messages"] == []
        # the prompt still reaches the resumed run
        assert call_kwargs["system_prompt"] == "role v2"

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_native_resume_forwards_generic_interrupt_payloads(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
    ) -> None:
        mock_agent_executor = self._paused_executor(mock_init_agent)
        mock_agent_executor.get_pending_approvals.return_value = []

        response = test_client.post(
            "/v1/chat/v2/completions",
            json=native_run_body(
                messages=[],
                forwardedProps={"mucgpt": {"model": "gpt-4o-mini", "persist": True}},
                resume=[
                    {
                        "interruptId": "question-1",
                        "status": "resolved",
                        "payload": "yes",
                    }
                ],
            ),
        )

        assert response.status_code == 200, response.text
        call_kwargs = mock_agent_executor.run_agui_with_streaming.call_args.kwargs
        assert call_kwargs["resume"] == {"question-1": "yes"}
        assert call_kwargs["resume_decisions"] is None
        # no messages at all: keep whatever is stored
        assert call_kwargs["system_prompt"] is None

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_native_resume_cannot_bypass_tool_approval_validation(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
    ) -> None:
        mock_agent_executor = self._paused_executor(mock_init_agent)

        response = test_client.post(
            "/v1/chat/v2/completions",
            json=native_run_body(
                messages=[],
                forwardedProps={"mucgpt": {"model": "gpt-4o-mini", "persist": True}},
                resume=[
                    {
                        "interruptId": "call_web",
                        "status": "resolved",
                        "payload": {"decision": "approve"},
                    }
                ],
            ),
        )

        assert response.status_code == 200, response.text
        call_kwargs = mock_agent_executor.run_agui_with_streaming.call_args.kwargs
        assert call_kwargs["resume"] is None
        assert call_kwargs["resume_decisions"] == [{"type": "approve"}]

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_native_resume_cannot_fall_back_when_approval_validation_fails(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
    ) -> None:
        mock_agent_executor = self._paused_executor(mock_init_agent)
        mock_agent_executor.get_pending_approvals.side_effect = ValueError(
            "The paused approval no longer identifies the original tool"
        )

        response = test_client.post(
            "/v1/chat/v2/completions",
            json=native_run_body(
                messages=[],
                forwardedProps={"mucgpt": {"model": "gpt-4o-mini", "persist": True}},
                resume=[
                    {
                        "interruptId": "call_web",
                        "status": "resolved",
                        "payload": "yes",
                    }
                ],
            ),
        )

        assert response.status_code == 400
        mock_agent_executor.run_agui_with_streaming.assert_not_called()

    @pytest.mark.parametrize(
        ("resume", "persist", "is_owner", "status_code"),
        [
            ([{"interruptId": "call_other", "status": "cancelled"}], True, True, 400),
            ([{"interruptId": "call_web", "status": "cancelled"}], False, True, 400),
            ([{"interruptId": "call_web", "status": "cancelled"}], True, False, 403),
        ],
    )
    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_refuses_invalid_resumes(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        monkeypatch: pytest.MonkeyPatch,
        resume: list[dict],
        persist: bool,
        is_owner: bool,
        status_code: int,
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        save_document_selection = AsyncMock()
        monkeypatch.setattr(
            "api.routers.chat_router._save_document_selection", save_document_selection
        )
        monkeypatch.setattr(
            PersistanceHelpers,
            "is_user_in_conversation",
            AsyncMock(return_value=is_owner),
        )
        mock_agent_executor = self._paused_executor(mock_init_agent)

        response = test_client.post(
            "/v1/chat/v2/completions",
            json={
                "model": "gpt-4o-mini",
                "messages": [],
                "conversation_id": DUMMY_CONVERSATION_ID,
                "persist": persist,
                "resume": resume,
            },
        )

        assert response.status_code == status_code, response.text
        mock_agent_executor.run_agui_with_streaming.assert_not_called()
        save_document_selection.assert_not_awaited()

    @staticmethod
    def _streaming_executor(mock_init_agent: AsyncMock) -> Mock:
        async def no_events():
            return
            yield

        mock_agent_executor = Mock(MUCGPTAgentExecutor)
        mock_agent_executor.run_agui_with_streaming.side_effect = lambda **_kwargs: (
            no_events()
        )
        mock_init_agent.return_value = mock_agent_executor
        return mock_agent_executor

    @staticmethod
    def _post_message(test_client: TestClient, persist: bool = True):
        return test_client.post(
            "/v1/chat/v2/completions",
            json={
                "model": "gpt-4o-mini",
                "messages": [{"role": "user", "content": "Hallo"}],
                "conversation_id": DUMMY_CONVERSATION_ID,
                "persist": persist,
            },
        )

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_refuses_a_second_run_of_the_same_conversation(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        held_run_locks: set[str],
    ) -> None:
        mock_agent_executor = self._streaming_executor(mock_init_agent)
        held_run_locks.add(f"{CONVERSATION_RUN_LOCK_PREFIX}:{DUMMY_CONVERSATION_ID}")

        response = self._post_message(test_client)

        assert response.status_code == 409, response.text
        mock_agent_executor.run_agui_with_streaming.assert_not_called()

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_frees_the_conversation_when_a_run_ends(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        held_run_locks: set[str],
    ) -> None:
        self._streaming_executor(mock_init_agent)

        assert self._post_message(test_client).status_code == 200
        assert self._post_message(test_client).status_code == 200
        assert held_run_locks == set()

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_frees_the_conversation_when_stream_cleanup_fails(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        held_run_locks: set[str],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        self._streaming_executor(mock_init_agent)
        monkeypatch.setattr(
            "api.routers.chat_router.close_stream",
            AsyncMock(side_effect=RuntimeError("Stream cleanup failed")),
        )

        with pytest.raises(RuntimeError, match="Stream cleanup failed"):
            self._post_message(test_client)

        assert held_run_locks == set()

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_frees_the_conversation_when_a_run_cannot_start(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        held_run_locks: set[str],
    ) -> None:
        self._paused_executor(mock_init_agent)

        response = test_client.post(
            "/v1/chat/v2/completions",
            json={
                "model": "gpt-4o-mini",
                "messages": [],
                "conversation_id": DUMMY_CONVERSATION_ID,
                "resume": [{"interruptId": "call_other", "status": "cancelled"}],
            },
        )

        assert response.status_code == 400, response.text
        assert held_run_locks == set()

    @patch("api.routers.chat_router.init_agent", new_callable=AsyncMock)
    def test_ag_ui_stateless_runs_are_not_locked(
        self,
        mock_init_agent: AsyncMock,
        test_client: TestClient,
        held_run_locks: set[str],
    ) -> None:
        self._streaming_executor(mock_init_agent)
        held_run_locks.add(f"{CONVERSATION_RUN_LOCK_PREFIX}:{DUMMY_CONVERSATION_ID}")

        assert self._post_message(test_client, persist=False).status_code == 200


class TestConversationApprovedImages:
    def _patch_persistence(self, monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
        from core.persistance_helpers import PersistanceHelpers

        monkeypatch.setattr(
            PersistanceHelpers, "conversation_exists", AsyncMock(return_value=True)
        )
        store = AsyncMock(return_value=True)
        monkeypatch.setattr(PersistanceHelpers, "set_approved_images", store)
        return store

    def test_put_approved_images_replaces_the_lists(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        store = self._patch_persistence(monkeypatch)

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/approved-images",
            json={
                "approved_images": ["https://example.com/a.png"],
                "rejected_images": ["https://example.com/r.png"],
            },
        )

        assert response.status_code == 204, response.text
        store.assert_awaited_once_with(
            "test_user_123",
            DUMMY_CONVERSATION_ID,
            ["https://example.com/a.png"],
            ["https://example.com/r.png"],
        )

    def test_put_approved_images_defaults_rejections_to_empty(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        store = self._patch_persistence(monkeypatch)

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/approved-images",
            json={"approved_images": ["https://example.com/a.png"]},
        )

        assert response.status_code == 204, response.text
        store.assert_awaited_once_with(
            "test_user_123", DUMMY_CONVERSATION_ID, ["https://example.com/a.png"], []
        )

    def test_put_approved_images_is_scoped_to_the_owner(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        self._patch_persistence(monkeypatch)
        monkeypatch.setattr(
            PersistanceHelpers, "is_user_in_conversation", AsyncMock(return_value=False)
        )

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/approved-images",
            json={"approved_images": []},
        )

        assert response.status_code == 403, response.text

    def test_put_approved_images_rejects_oversized_urls(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        self._patch_persistence(monkeypatch)

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/approved-images",
            json={"approved_images": ["https://example.com/" + "a" * 2048]},
        )

        assert response.status_code == 422, response.text


class TestConversationFavorite:
    def test_put_favorite_persists_the_owner_setting(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        monkeypatch.setattr(
            PersistanceHelpers, "conversation_exists", AsyncMock(return_value=True)
        )
        store = AsyncMock(return_value=True)
        monkeypatch.setattr(PersistanceHelpers, "set_favorite", store)

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/favorite",
            json={"favorite": True},
        )

        assert response.status_code == 204, response.text
        store.assert_awaited_once_with("test_user_123", DUMMY_CONVERSATION_ID, True)

    def test_put_favorite_rejects_foreign_conversations(
        self, monkeypatch: pytest.MonkeyPatch, test_client: TestClient
    ) -> None:
        from core.persistance_helpers import PersistanceHelpers

        monkeypatch.setattr(
            PersistanceHelpers, "conversation_exists", AsyncMock(return_value=True)
        )
        monkeypatch.setattr(
            PersistanceHelpers, "is_user_in_conversation", AsyncMock(return_value=False)
        )
        store = AsyncMock(return_value=True)
        monkeypatch.setattr(PersistanceHelpers, "set_favorite", store)

        response = test_client.put(
            f"/v1/conversations/{DUMMY_CONVERSATION_ID}/favorite",
            json={"favorite": False},
        )

        assert response.status_code == 403
        store.assert_not_awaited()
