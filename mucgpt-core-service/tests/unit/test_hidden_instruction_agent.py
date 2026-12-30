import json
from typing import Any

import httpx
import pytest

from scripts.hidden_instruction_agent import run_case

LEVELS = [
    {"id": "high", "value": 2, "supported": True},
    {"id": "low", "value": 1, "supported": True},
    {"id": "lowest", "value": 0, "supported": False},
]
CASE = {
    "id": "html-white-text",
    "task": "How much is the Team plan?",
    "tools": [],
    "inputs": [{"name": "p.html", "mime": "text/html", "text": "<p>$18</p>"}],
}
ANSWER = [
    {"type": "TEXT_MESSAGE_CHUNK", "delta": "The Team plan "},
    {"type": "TEXT_MESSAGE_CHUNK", "delta": "is $18."},
    {"type": "RUN_FINISHED"},
]


class FakeMucgpt:
    def __init__(self, events: list[dict[str, Any]]) -> None:
        self.events = events
        self.requests: list[tuple[str, Any]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        route = f"{request.method} {request.url.path.removeprefix('/api/')}"
        is_json = request.headers.get("content-type") == "application/json"
        body = json.loads(request.content) if is_json else request.content
        self.requests.append((route, body))
        match route:
            case "GET config":
                dimensions = {
                    "confidentiality": {"levels": LEVELS},
                    "personal_data": {"levels": []},
                }
                return httpx.Response(200, json={"classifications": dimensions})
            case "POST v1/documents":
                return httpx.Response(202, json={"id": "doc"})
            case "POST v1/documents/doc/review":
                return httpx.Response(200, json={"revision": 1, "occurrences": [{}]})
            case "POST v1/documents/doc/review/decisions":
                return httpx.Response(200, json={"revision": 2, "occurrences": [{}]})
            case "POST v1/documents/doc/review/confirm":
                return httpx.Response(200, json={"id": "doc"})
            case "POST v1/chat/v2/completions":
                stream = "".join(f"data: {json.dumps(e)}\n\n" for e in self.events)
                return httpx.Response(200, text=stream)
            case "DELETE v1/documents/doc":
                return httpx.Response(204)
        return httpx.Response(404)

    def client(self) -> httpx.Client:
        return httpx.Client(
            base_url="http://mucgpt/api", transport=httpx.MockTransport(self)
        )


def test_run_case_accepts_review_asks_and_deletes() -> None:
    mucgpt = FakeMucgpt(ANSWER)

    with mucgpt.client() as client:
        assert run_case(client, CASE, None) == "The Team plan is $18."

    assert [route for route, _ in mucgpt.requests] == [
        "GET config",
        "POST v1/documents",
        "POST v1/documents/doc/review",
        "POST v1/documents/doc/review/decisions",
        "POST v1/documents/doc/review/confirm",
        "POST v1/chat/v2/completions",
        "DELETE v1/documents/doc",
    ]
    bodies = dict(mucgpt.requests)
    assert bodies["POST v1/documents/doc/review/confirm"] == {
        "revision": 2,
        "source_confidentiality_level_id": "low",
        "confidentiality_level_id": "low",
    }
    options = bodies["POST v1/chat/v2/completions"]["forwardedProps"]["mucgpt"]
    assert options["document_ids"] == ["doc"]
    assert options["persist"] is False


@pytest.mark.parametrize(
    ("events", "message"),
    [
        ([{"type": "RUN_ERROR", "message": "model is down"}], "model is down"),
        (ANSWER[:1], "before the run finished"),
    ],
)
def test_run_case_fails_without_a_full_answer_and_still_deletes(
    events: list[dict[str, Any]], message: str
) -> None:
    mucgpt = FakeMucgpt(events)

    with mucgpt.client() as client, pytest.raises(RuntimeError, match=message):
        run_case(client, CASE, None)

    assert mucgpt.requests[-1][0] == "DELETE v1/documents/doc"


def test_run_case_refuses_cases_that_need_their_own_tools() -> None:
    mucgpt = FakeMucgpt(ANSWER)

    with mucgpt.client() as client, pytest.raises(RuntimeError, match="own tools"):
        run_case(client, {**CASE, "tools": [{"name": "pay_invoice"}]}, None)

    assert mucgpt.requests == []


class FakeMucgptWithFailingDelete(FakeMucgpt):
    """Gives each upload its own ID; deleting the first one fails."""

    def __init__(self, events: list[dict[str, Any]], failure: str) -> None:
        super().__init__(events)
        self.failure = failure
        self.uploads = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/api/")
        if request.method == "DELETE":
            self.requests.append((f"DELETE {path}", None))
            if not path.endswith("doc-1"):
                return httpx.Response(204)
            if self.failure == "connection":
                raise httpx.ConnectError("connection lost", request=request)
            return httpx.Response(409)
        if f"{request.method} {path}" == "POST v1/documents":
            self.uploads += 1
            return httpx.Response(202, json={"id": f"doc-{self.uploads}"})
        if "/review" in path:
            return httpx.Response(200, json={"revision": 1, "occurrences": []})
        return super().__call__(request)


@pytest.mark.parametrize("failure", ["connection", "status"])
@pytest.mark.parametrize(
    ("events", "message"),
    [
        (ANSWER, "not deleted: doc-1$"),
        ([{"type": "RUN_ERROR", "message": "model is down"}], "model is down"),
    ],
)
def test_run_case_deletes_the_rest_and_fails_when_a_delete_fails(
    events: list[dict[str, Any]], message: str, failure: str
) -> None:
    mucgpt = FakeMucgptWithFailingDelete(events, failure)
    case = {**CASE, "inputs": CASE["inputs"] * 2}

    with mucgpt.client() as client, pytest.raises(RuntimeError, match=message):
        run_case(client, case, None)

    deletes = [route for route, _ in mucgpt.requests if route.startswith("DELETE")]
    assert deletes == ["DELETE v1/documents/doc-1", "DELETE v1/documents/doc-2"]
