"""Unit tests for XbergBackend response handling."""

from unittest.mock import AsyncMock, MagicMock

import anyio
import httpx
import pytest

from config.settings import ParserBackendType, Settings
from parsing import xberg


def _backend(monkeypatch: pytest.MonkeyPatch, transport) -> xberg.XbergBackend:
    settings = xberg.get_settings().model_copy(
        update={
            "parser_backend": ParserBackendType.XBERG,
            "xberg_url": "http://xberg.test",
        }
    )
    monkeypatch.setattr(xberg, "get_settings", lambda: settings)
    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        xberg.httpx, "AsyncClient", lambda: real_client(transport=transport)
    )
    return xberg.XbergBackend()


def _upload() -> MagicMock:
    file = MagicMock()
    file.filename = "doc.pdf"
    file.content_type = "application/pdf"
    file.read = AsyncMock(return_value=b"PDF")
    return file


def _transport(handler) -> httpx.MockTransport:
    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_parse_sends_markdown_by_default(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("MUCGPT_CORE_XBERG_OUTPUT_FORMAT", raising=False)
    settings = Settings(_env_file=None, xberg_url="http://xberg.test")
    monkeypatch.setattr(xberg, "get_settings", lambda: settings)

    def handler(request):
        assert b'name="output_format"\r\n\r\nmarkdown\r\n' in request.read()
        return httpx.Response(200, json={"results": [{"content": "# Heading"}]})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        xberg.httpx, "AsyncClient", lambda: real_client(transport=_transport(handler))
    )
    assert await xberg.XbergBackend().parse(_upload()) == "# Heading"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "output_format", ["plain", "markdown", "djot", "html", "json", "doctags"]
)
async def test_parse_sends_configured_output_format(monkeypatch, output_format):
    settings = xberg.get_settings().model_copy(
        update={"xberg_url": "http://xberg.test", "xberg_output_format": output_format}
    )
    monkeypatch.setattr(xberg, "get_settings", lambda: settings)

    def handler(request):
        body = request.read()
        assert b'name="files"' in body
        assert b'name="output_format"' in body
        assert f"\r\n\r\n{output_format}\r\n".encode() in body
        return httpx.Response(200, json={"results": [{"content": "text"}]})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        xberg.httpx, "AsyncClient", lambda: real_client(transport=_transport(handler))
    )
    assert await xberg.XbergBackend().parse(_upload()) == "text"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        ({"results": [{"content": "alpha"}, {"content": "beta"}]}, "alpha\n\nbeta"),
        (
            {"results": [{"content": "a"}, {"other": 1}, {}]},
            "a",
        ),  # empty contents dropped
        ([{"content": "legacy"}, {"content": "list"}], "legacy\n\nlist"),  # old shape
        ({}, ""),  # no results at all
        (
            {"results": [{"content": "ok"}], "errors": ["partial failure"]},
            "ok",
        ),  # errors logged, results kept
    ],
)
async def test_parse_payload_shapes(monkeypatch, payload, expected):
    backend = _backend(
        monkeypatch, _transport(lambda request: httpx.Response(200, json=payload))
    )
    file = _upload()

    result = await backend.parse(file)

    assert result == expected


@pytest.mark.asyncio
async def test_parse_unexpected_payload_shape_returns_empty(monkeypatch):
    backend = _backend(
        monkeypatch,
        _transport(lambda request: httpx.Response(200, json=42)),
    )

    assert await backend.parse(_upload()) == ""


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        {"results": [None]},
        {"results": ["text"]},
        {"results": {"content": "not a list"}},
        {"results": [{"content": 42}]},
    ],
)
async def test_parse_rejects_malformed_results(monkeypatch, payload):
    """A malformed 200 response must reach the upstream-error handler, not a 500."""
    backend = _backend(
        monkeypatch, _transport(lambda request: httpx.Response(200, json=payload))
    )

    with pytest.raises(xberg.ParserResponseError, match="invalid response"):
        await backend.parse(_upload())


@pytest.mark.asyncio
async def test_parse_error_response_raises(monkeypatch):
    backend = _backend(
        monkeypatch,
        _transport(lambda request: httpx.Response(500, text="boom")),
    )

    with pytest.raises(httpx.HTTPStatusError):
        await backend.parse(_upload())


@pytest.mark.asyncio
async def test_parse_rejects_an_encoded_response(monkeypatch):
    """A compressed body would be decoded past the response cap before the check."""
    backend = _backend(
        monkeypatch,
        _transport(
            lambda request: httpx.Response(
                200,
                headers={"content-encoding": "gzip"},
                content=b"\x1f\x8b\x08\x00",
            )
        ),
    )

    with pytest.raises(xberg.ParserResponseError, match="content encoding"):
        await backend.parse(_upload())


@pytest.mark.asyncio
async def test_parse_stops_a_trickling_response_at_the_total_deadline(monkeypatch):
    """Traffic below the HTTP inactivity timeout must still honour the deadline."""

    class TricklingStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            for _ in range(100):
                await anyio.sleep(0.02)
                yield b" "

    backend = _backend(
        monkeypatch,
        _transport(lambda request: httpx.Response(200, stream=TricklingStream())),
    )

    with pytest.raises(TimeoutError):
        with anyio.fail_after(0.2):
            await backend.parse(_upload())


@pytest.mark.asyncio
async def test_parse_fails_when_decoding_outlived_the_caller_deadline(monkeypatch):
    """A decode worker cannot be interrupted, so its late result must not succeed."""
    backend = _backend(
        monkeypatch,
        _transport(
            lambda request: httpx.Response(200, json={"results": [{"content": "late"}]})
        ),
    )
    monkeypatch.setattr(xberg, "monotonic", lambda: 10.0)
    monkeypatch.setattr(xberg, "current_effective_deadline", lambda: 5.0)

    with pytest.raises(TimeoutError):
        await backend.parse(_upload())
