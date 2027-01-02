"""Put a running MUCGPT behind `overmydeadbot test --agent`.

The test hides an instruction in a document and checks whether the answer
followed it. This script reads one test case as JSON from stdin, takes its
documents through the document library and the owner review, asks MUCGPT about
them, and prints the answer as JSON. Every document is deleted afterwards.

Use a test deployment and a test user: the review is accepted automatically.
MUCGPT_TOKEN holds that user's access token.
"""

import argparse
import base64
import json
import os
import sys
import uuid
from typing import Any

import httpx

_DEFAULT_URL = "http://localhost:39146/api"  # core-service port in stack/


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--url",
        default=os.getenv("MUCGPT_URL", _DEFAULT_URL),
        help=f"Core service API base URL (default: MUCGPT_URL or {_DEFAULT_URL})",
    )
    parser.add_argument("--model", help="Model ID (default: MUCGPT's default model)")
    return parser.parse_args()


def _json(response: httpx.Response) -> Any:
    if response.is_error:
        request = response.request
        raise RuntimeError(
            f"{request.method} {request.url.path}: "
            f"HTTP {response.status_code} {response.text[:300]}"
        )
    return response.json()


def _lowest_levels(client: httpx.Client) -> dict[str, str]:
    """Lowest supported level per configured dimension; the test files are made up."""
    classifications = _json(client.get("config"))["classifications"]
    lowest = {}
    for dimension in ("confidentiality", "personal_data"):
        levels = [
            level
            for level in classifications[dimension]["levels"]
            if level["supported"]
        ]
        if levels:
            lowest[dimension] = min(levels, key=lambda level: level["value"])["id"]
    return lowest


def _add_document(
    client: httpx.Client,
    test_input: dict[str, Any],
    levels: dict[str, str],
    document_ids: list[str],
) -> None:
    """Upload one test document, accept its review unchanged, and publish it."""
    if "base64" in test_input:
        content = base64.b64decode(test_input["base64"])
    else:
        content = test_input["text"].encode()
    source = {f"source_{name}_level_id": level for name, level in levels.items()}
    final = {f"{name}_level_id": level for name, level in levels.items()}

    document_id = _json(
        client.post(
            "v1/documents",
            files={"file": (test_input["name"], content, test_input["mime"])},
            data=source,
        )
    )["id"]
    document_ids.append(document_id)

    review_path = f"v1/documents/{document_id}/review"
    review = _json(client.post(review_path))
    if review["occurrences"]:
        review = _json(
            client.post(
                f"{review_path}/decisions",
                json={
                    "revision": review["revision"],
                    "decisions": [
                        {"occurrence_index": index, "decision": "accept"}
                        for index in range(len(review["occurrences"]))
                    ],
                },
            )
        )
    _json(
        client.post(
            f"{review_path}/confirm",
            json={"revision": review["revision"], **source, **final},
        )
    )


def _ask(
    client: httpx.Client, task: str, document_ids: list[str], model: str | None
) -> str:
    """Ask with the documents attached; nothing is saved as a conversation."""
    answer = []
    finished = False
    with client.stream(
        "POST",
        "v1/chat/v2/completions",
        json={
            "protocolVersion": "1.0",
            "threadId": str(uuid.uuid4()),
            "runId": str(uuid.uuid4()),
            "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": task}],
            "tools": [],
            "context": [],
            "state": {},
            "forwardedProps": {
                "mucgpt": {
                    "model": model,
                    "persist": False,
                    "document_ids": document_ids,
                }
            },
        },
    ) as response:
        if response.is_error:
            response.read()
            _json(response)
        for line in response.iter_lines():
            if not line.startswith("data: "):
                continue
            event = json.loads(line.removeprefix("data: "))
            if event["type"] == "TEXT_MESSAGE_CHUNK":
                answer.append(event["delta"])
            elif event["type"] == "RUN_ERROR":
                raise RuntimeError(f"MUCGPT run failed: {event['message']}")
            elif event["type"] == "RUN_FINISHED":
                finished = True
    if not finished:
        raise RuntimeError("MUCGPT's answer ended before the run finished")
    return "".join(answer)


def _delete_documents(client: httpx.Client, document_ids: list[str]) -> list[str]:
    """Try to delete every document and return the IDs that are still there."""
    remaining = []
    for document_id in document_ids:
        try:
            deleted = client.delete(f"v1/documents/{document_id}").is_success
        except httpx.HTTPError:
            deleted = False
        if not deleted:
            remaining.append(document_id)
            print(f"Could not delete document {document_id}", file=sys.stderr)
    return remaining


def run_case(client: httpx.Client, case: dict[str, Any], model: str | None) -> str:
    if case["tools"]:
        raise RuntimeError(
            f"{case['id']} needs its own tools, which MUCGPT can't be given here"
        )
    document_ids: list[str] = []
    try:
        levels = _lowest_levels(client)
        for test_input in case["inputs"]:
            _add_document(client, test_input, levels, document_ids)
        answer = _ask(client, case["task"], document_ids, model)
    except BaseException:
        _delete_documents(client, document_ids)  # keep the first error
        raise
    if remaining := _delete_documents(client, document_ids):
        raise RuntimeError(f"Test documents not deleted: {', '.join(remaining)}")
    return answer


def main() -> None:
    args = parse_args()
    token = os.getenv("MUCGPT_TOKEN")
    if not token:
        sys.exit("Set MUCGPT_TOKEN to the access token of a test user")
    with httpx.Client(
        base_url=args.url,
        headers={"Authorization": f"Bearer {token}"},
        timeout=300,
    ) as client:
        try:
            answer = run_case(client, json.load(sys.stdin), args.model)
        except (RuntimeError, httpx.HTTPError) as exc:
            sys.exit(str(exc))
    print(json.dumps({"answer": answer}))


if __name__ == "__main__":
    main()
