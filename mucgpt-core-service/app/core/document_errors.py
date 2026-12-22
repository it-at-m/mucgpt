"""Domain errors of the document feature, shared across layers.

Kept free of heavier imports so low-level modules (for example the API
exception mapping) can use them without import cycles.
"""


class DocumentOperationTimeoutError(RuntimeError):
    """A bounded document operation did not complete in time."""
