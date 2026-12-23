"""Domain errors of the document feature, shared across layers.

Kept free of heavier imports so low-level modules (for example the API
exception mapping) can use them without import cycles.
"""

_STATEMENT_TIMEOUT_SQLSTATE = "57014"  # query_canceled
_TOO_MANY_CONNECTIONS_SQLSTATE = "53300"  # too_many_connections


class DocumentOperationTimeoutError(RuntimeError):
    """A bounded document operation did not complete in time."""


def _has_sqlstate(exc: BaseException | None, sqlstate: str) -> bool:
    """True when the DBAPI error chain carries the given SQLSTATE.

    asyncpg reports server-side errors with a sqlstate on the wrapped error;
    SQLAlchemy wraps it into a DBAPIError, so the sqlstate lives on the
    wrapped ``orig`` error or further down the exception chain.
    """
    seen = 0
    while exc is not None and seen < 5:
        if getattr(exc, "sqlstate", None) == sqlstate:
            return True
        if getattr(getattr(exc, "orig", None), "sqlstate", None) == sqlstate:
            return True
        exc = exc.__cause__ or exc.__context__
        seen += 1
    return False


def is_statement_timeout(exc: BaseException | None) -> bool:
    """True when the DBAPI error chain originates from SQLSTATE 57014.

    asyncpg reports a statement canceled by the server-side statement_timeout
    as QueryCanceledError; SQLAlchemy wraps it into a DBAPIError, so the
    sqlstate lives on the wrapped ``orig`` error or further down the
    exception chain.
    """
    return _has_sqlstate(exc, _STATEMENT_TIMEOUT_SQLSTATE)


def is_too_many_connections(exc: BaseException | None) -> bool:
    """True when the DBAPI error chain originates from SQLSTATE 53300.

    PostgreSQL refuses a connection when the role's or the server's connection
    limit is exhausted; like a statement timeout, that is database contention
    a client can retry, not an internal error.
    """
    return _has_sqlstate(exc, _TOO_MANY_CONNECTIONS_SQLSTATE)
