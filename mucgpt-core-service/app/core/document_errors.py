"""Domain errors of the document feature, shared across layers.

Kept free of heavier imports so low-level modules (for example the API
exception mapping) can use them without import cycles.
"""

_STATEMENT_TIMEOUT_SQLSTATE = "57014"  # query_canceled


class DocumentOperationTimeoutError(RuntimeError):
    """A bounded document operation did not complete in time."""


def is_statement_timeout(exc: BaseException | None) -> bool:
    """True when the DBAPI error chain originates from SQLSTATE 57014.

    asyncpg reports a statement canceled by the server-side statement_timeout
    as QueryCanceledError; SQLAlchemy wraps it into a DBAPIError, so the
    sqlstate lives on the wrapped ``orig`` error or further down the
    exception chain.
    """
    seen = 0
    while exc is not None and seen < 5:
        if getattr(exc, "sqlstate", None) == _STATEMENT_TIMEOUT_SQLSTATE:
            return True
        if (
            getattr(getattr(exc, "orig", None), "sqlstate", None)
            == _STATEMENT_TIMEOUT_SQLSTATE
        ):
            return True
        exc = exc.__cause__ or exc.__context__
        seen += 1
    return False
