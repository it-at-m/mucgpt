import pytest
from psycopg_pool import PoolTimeout, TooManyRequests
from sqlalchemy.exc import TimeoutError as SQLAlchemyPoolTimeoutError
from starlette.requests import Request

from backend import api_app, database_busy_exception_handler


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


@pytest.mark.asyncio
async def test_pool_timeout_is_reported_as_503_with_retry_after():
    response = await database_busy_exception_handler(_request(), PoolTimeout())
    assert response.status_code == 503
    assert response.headers["Retry-After"] == "5"


@pytest.mark.asyncio
async def test_all_database_busy_errors_are_registered():
    assert api_app.exception_handlers[PoolTimeout] is database_busy_exception_handler
    assert (
        api_app.exception_handlers[TooManyRequests] is database_busy_exception_handler
    )
    assert (
        api_app.exception_handlers[SQLAlchemyPoolTimeoutError]
        is database_busy_exception_handler
    )
