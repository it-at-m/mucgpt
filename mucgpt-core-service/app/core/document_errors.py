"""Domain errors of the document feature, shared across layers.

Kept free of heavier imports so low-level modules (for example the API
exception mapping) can use them without import cycles.
"""

_STATEMENT_TIMEOUT_SQLSTATE = "57014"  # query_canceled
_TOO_MANY_CONNECTIONS_SQLSTATE = "53300"  # too_many_connections


class DocumentOperationTimeoutError(RuntimeError):
    """A bounded document operation did not complete in time."""


def _chain_matches(
    exc: BaseException | None, sqlstate: str, messages: tuple[str, ...] = ()
) -> bool:
    """True when the DBAPI error chain carries the given SQLSTATE or one of the
    message fragments (raw psycopg connect errors embed the server's FATAL
    text in the message without a sqlstate)."""
    seen = 0
    while exc is not None and seen < 5:
        if getattr(exc, "sqlstate", None) == sqlstate:
            return True
        if messages and any(fragment in str(exc).lower() for fragment in messages):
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
    return _chain_matches(exc, _STATEMENT_TIMEOUT_SQLSTATE)


def is_too_many_connections(exc: BaseException | None) -> bool:
    """True when the DBAPI error chain originates from SQLSTATE 53300.

    PostgreSQL refuses a connection when the role's or the server's connection
    limit is exhausted; like a statement timeout, that is database contention
    a client can retry, not an internal error. The refused-connect errors of
    raw psycopg connections carry no sqlstate (the server's FATAL text is
    embedded in the message), so the server's full distinguishing texts are
    matched - fragments like "too many connections" would also occur in
    unrelated failures for a database role named accordingly.
    """
    return _chain_matches(
        exc,
        _TOO_MANY_CONNECTIONS_SQLSTATE,
        (
            "too many connections for role",
            "sorry, too many clients already",
            "remaining connection slots are reserved for roles with the superuser attribute",
        ),
    )
