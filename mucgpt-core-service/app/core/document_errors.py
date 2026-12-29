"""Domain errors of the document feature, shared across layers.

Kept free of heavier imports so low-level modules (for example the API
exception mapping) can use them without import cycles.
"""

import re

_STATEMENT_TIMEOUT_SQLSTATE = "57014"  # query_canceled
_TOO_MANY_CONNECTIONS_SQLSTATE = "53300"  # too_many_connections
_CONNECTION_REFUSAL_PHRASES = (
    'too many connections for role "',
    'too many connections for database "',
    "sorry, too many clients already",
    "remaining connection slots are reserved for roles with the superuser attribute",
    'remaining connection slots are reserved for roles with privileges of the "pg_use_reserved_connections" role',
    "remaining connection slots are reserved for non-replication superuser connections",
)

# psycopg wraps the server's FATAL text in driver prose whose shape varies
# with the failure (for example 'connection failed: connection to server at
# "host", port 5432 failed: FATAL: ...'). Consume that wrapper from the
# message start and match the refusal at its FATAL boundary: quoted server
# prose inside an unrelated error (for example a refusal phrase within a
# quoted user name) never matches, because the driver wrapper never embeds
# user content.
_CONNECTION_REFUSAL_PATTERN = re.compile(
    r"(?:connection failed:\s*)?"
    r"(?:(?:or\s+)?connection to server at \"[^\"]*\", port \d+ failed:\s*)*"
    r"fatal:\s*("
    + "|".join(re.escape(phrase) for phrase in _CONNECTION_REFUSAL_PHRASES)
    + r")",
    re.IGNORECASE,
)


class DocumentOperationTimeoutError(RuntimeError):
    """A bounded document operation did not complete in time."""


def _is_connection_refusal_message(message: str) -> bool:
    """True when the message quotes a PostgreSQL connection refusal."""
    return _CONNECTION_REFUSAL_PATTERN.match(message) is not None


def _chain_matches(
    exc: BaseException | None, sqlstate: str, refusal: bool = False
) -> bool:
    """True when the DBAPI error chain carries the given SQLSTATE, or - for
    connection refusals - quotes the server's refusal text (raw psycopg
    connect errors embed the server's FATAL text without a sqlstate)."""
    seen = 0
    while exc is not None and seen < 5:
        if getattr(exc, "sqlstate", None) == sqlstate:
            return True
        original = getattr(exc, "orig", None)
        if getattr(original, "sqlstate", None) == sqlstate:
            return True
        if refusal:
            # SQLAlchemy formats its SQL and bound parameters into str(exc).
            # Inspect the wrapped driver error instead so user input cannot
            # turn an unrelated database failure into a busy response.
            message_error = original
            if message_error is None and not hasattr(exc, "statement"):
                message_error = exc
            if message_error is not None and _is_connection_refusal_message(
                str(message_error)
            ):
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
    embedded in the message), so the refusal is matched at its FATAL boundary
    in the driver message.
    """
    return _chain_matches(exc, _TOO_MANY_CONNECTIONS_SQLSTATE, refusal=True)
