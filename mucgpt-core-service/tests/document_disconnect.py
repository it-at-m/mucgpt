"""Exercise an upload whose client disconnects while extraction is pending."""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import FastAPI, UploadFile
from pytest import MonkeyPatch


async def upload_disconnected_during_extraction(
    app: FastAPI,
    path: str,
    parser: Any,
    monkeypatch: MonkeyPatch,
    on_processing: Callable[[], Awaitable[None]],
) -> list[dict[str, Any]]:
    """Return server response attempts, not messages received by the disconnected client."""
    extracting = asyncio.Event()
    finish_extraction = asyncio.Event()

    async def parse(_file: UploadFile) -> str:
        extracting.set()
        await finish_extraction.wait()
        return "Contact: user@example.org"

    monkeypatch.setattr(parser, "parse", parse)
    boundary = "document-test-boundary"
    body = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="report.txt"\r\n'
        "Content-Type: text/plain\r\n\r\n"
        f"source\r\n--{boundary}--\r\n"
    ).encode()
    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": [
            (b"content-type", f"multipart/form-data; boundary={boundary}".encode())
        ],
        "client": ("test", 1),
        "server": ("test", 80),
    }
    incoming: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    await incoming.put({"type": "http.request", "body": body, "more_body": False})
    response_attempts: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return await incoming.get()

    async def send(message: dict[str, Any]) -> None:
        # The client is gone; keep server output only for assertions, not delivery.
        response_attempts.append(message)

    task = asyncio.create_task(app(scope, receive, send))  # ty: ignore[invalid-argument-type] -- ASGI scope is constructed in the test.
    try:
        await asyncio.wait_for(extracting.wait(), 10)
        await on_processing()
        await incoming.put({"type": "http.disconnect"})
        finish_extraction.set()
        await asyncio.wait_for(task, 10)
    finally:
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    return response_attempts
