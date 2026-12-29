import json

import pytest
from psycopg import OperationalError as PsycopgOperationalError
from psycopg_pool import PoolTimeout, TooManyRequests
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as SQLAlchemyPoolTimeoutError
from starlette.requests import Request

from api.exception import document_operation_timeout_handler
from backend import api_app, database_busy_exception_handler
from core.document_service import DocumentOperationTimeoutError


def _request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/conversations",
            "headers": [],
            "query_string": b"",
        }
    )


class _FakeAsyncpgCanceled(Exception):
    """Stands in for asyncpg's QueryCanceledError, which carries the sqlstate."""

    sqlstate = "57014"


class _FakeAsyncpgTooManyConnections(Exception):
    """Stands in for asyncpg's TooManyConnectionsError, which carries the sqlstate."""

    sqlstate = "53300"


def _statement_timeout_dbapi_error() -> DBAPIError:
    """Mirrors the asyncpg chain: asyncpg error -> adapted DBAPI error -> DBAPIError."""
    try:
        try:
            raise _FakeAsyncpgCanceled("canceling statement due to statement timeout")
        except _FakeAsyncpgCanceled as orig:
            raise DBAPIError("SELECT 1", {}, orig) from orig
    except DBAPIError as exc:
        return exc


def _too_many_connections_dbapi_error() -> DBAPIError:
    """Mirrors the asyncpg chain of a refused connection (role/server limit)."""
    try:
        try:
            raise _FakeAsyncpgTooManyConnections(
                'too many connections for role "mucgpt"'
            )
        except _FakeAsyncpgTooManyConnections as orig:
            raise DBAPIError("CONNECT", {}, orig) from orig
    except DBAPIError as exc:
        return exc


@pytest.mark.asyncio
async def test_pool_timeout_is_reported_as_429_with_retry_after():
    response = await database_busy_exception_handler(_request(), PoolTimeout())
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_statement_timeout_is_reported_as_busy():
    response = await database_busy_exception_handler(
        _request(), _statement_timeout_dbapi_error()
    )
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_too_many_connections_is_reported_as_busy():
    response = await database_busy_exception_handler(
        _request(), _too_many_connections_dbapi_error()
    )
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_other_dbapi_errors_are_not_reported_as_busy():
    error = DBAPIError("INSERT INTO t VALUES (1)", {}, Exception("unique violation"))
    with pytest.raises(DBAPIError):
        await database_busy_exception_handler(_request(), error)


@pytest.mark.asyncio
async def test_database_error_parameters_cannot_trigger_busy_classification():
    error = DBAPIError(
        "SELECT * FROM assistants WHERE name = %(name)s",
        {"name": 'too many connections for role "someone"'},
        Exception("permission denied for table assistants"),
    )
    with pytest.raises(DBAPIError):
        await database_busy_exception_handler(_request(), error)


def test_is_database_busy_covers_only_contention_signals():
    from api.exception import is_database_busy

    assert is_database_busy(PoolTimeout())
    assert is_database_busy(_statement_timeout_dbapi_error())
    assert is_database_busy(_too_many_connections_dbapi_error())
    assert not is_database_busy(
        DBAPIError("INSERT INTO t VALUES (1)", {}, Exception("unique violation"))
    )
    assert not is_database_busy(Exception("unrelated failure"))


@pytest.mark.asyncio
async def test_raw_too_many_connections_error_is_reported_as_busy():
    """Raw psycopg connect errors carry no sqlstate (the FATAL text is embedded
    in the message): the document work-lock connects outside the pools."""
    raw = PsycopgOperationalError(
        'connection failed: FATAL: too many connections for role "core_e2e"'
    )
    assert getattr(raw, "sqlstate", None) is None
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_reserved_slots_message_is_reported_as_busy():
    """The superuser-reserved refusal has its own message and no sqlstate on
    raw psycopg connect errors."""
    raw = PsycopgOperationalError(
        "connection failed: FATAL: remaining connection slots are reserved "
        "for roles with the SUPERUSER attribute"
    )
    assert getattr(raw, "sqlstate", None) is None
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_legacy_reserved_slots_message_is_reported_as_busy():
    raw = PsycopgOperationalError(
        "connection failed: FATAL: remaining connection slots are reserved "
        "for non-replication superuser connections"
    )
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_pg_use_reserved_connections_message_is_reported_as_busy():
    raw = PsycopgOperationalError(
        "connection failed: FATAL: remaining connection slots are reserved for "
        'roles with privileges of the "pg_use_reserved_connections" role'
    )
    assert getattr(raw, "sqlstate", None) is None
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_database_connection_limit_message_is_reported_as_busy():
    raw = PsycopgOperationalError(
        'connection failed: FATAL: too many connections for database "checkpoints"'
    )
    assert getattr(raw, "sqlstate", None) is None
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_psycopg_address_wrapped_refusal_is_reported_as_busy():
    """psycopg embeds the server address between its wrapper and the FATAL
    text (observed on the document work-lock's refused connect)."""
    raw = PsycopgOperationalError(
        'connection failed: connection to server at "172.18.0.5", port 5432 '
        'failed: FATAL:  too many connections for role "core_e2e"'
    )
    assert getattr(raw, "sqlstate", None) is None
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_multi_host_refusal_is_reported_as_busy():
    raw = PsycopgOperationalError(
        'connection failed: connection to server at "10.0.0.1", port 5432 '
        'failed: connection to server at "10.0.0.2", port 5432 failed: '
        'FATAL:  too many connections for role "core_e2e"'
    )
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_raw_bare_server_fatal_is_reported_as_busy():
    raw = PsycopgOperationalError('FATAL:  too many connections for role "core_e2e"')
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_authentication_error_with_connection_like_role_name_is_not_busy():
    raw = PsycopgOperationalError(
        "connection failed: FATAL: password authentication failed for user "
        '"FATAL: too many connections for database \\"checkpoints\\""'
    )
    with pytest.raises(PsycopgOperationalError):
        await database_busy_exception_handler(_request(), raw)


@pytest.mark.asyncio
async def test_authentication_error_with_wrapped_refusal_in_user_name_is_not_busy():
    raw = PsycopgOperationalError(
        "connection failed: FATAL: password authentication failed for user "
        '"failed: FATAL: sorry, too many clients already"'
    )
    with pytest.raises(PsycopgOperationalError):
        await database_busy_exception_handler(_request(), raw)


@pytest.mark.asyncio
async def test_raw_too_many_clients_message_is_reported_as_busy():
    """The server-wide limit's message differs from the role-limit one."""
    raw = Exception("connection failed: FATAL: sorry, too many clients already")
    response = await database_busy_exception_handler(_request(), raw)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_all_database_busy_errors_are_registered():
    from psycopg import OperationalError as PsycopgOperationalError

    assert api_app.exception_handlers[PoolTimeout] is database_busy_exception_handler
    assert (
        api_app.exception_handlers[TooManyRequests] is database_busy_exception_handler
    )
    assert (
        api_app.exception_handlers[SQLAlchemyPoolTimeoutError]
        is database_busy_exception_handler
    )
    assert api_app.exception_handlers[DBAPIError] is database_busy_exception_handler
    # Raw psycopg errors surface on paths outside SQLAlchemy (for example the
    # document work-lock's dedicated connect).
    assert (
        api_app.exception_handlers[PsycopgOperationalError]
        is database_busy_exception_handler
    )


@pytest.mark.asyncio
async def test_document_operation_timeout_is_reported_as_429_with_retry_after():
    response = await document_operation_timeout_handler(
        _request(), DocumentOperationTimeoutError("Document ingestion timed out.")
    )
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "5"
    assert json.loads(bytes(response.body)) == {
        "detail": "Document ingestion timed out."
    }


def test_document_operation_timeout_handler_is_registered():
    assert (
        api_app.exception_handlers[DocumentOperationTimeoutError]
        is document_operation_timeout_handler
    )
