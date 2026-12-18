from abc import ABC, abstractmethod

from fastapi import UploadFile


class ParserResponseError(RuntimeError):
    """The parser returned a response the backend cannot use.

    Separate from upload and extraction-size errors so routes can report an
    upstream parsing failure instead of a storage failure.
    """


class ParserBackend(ABC):
    """Abstract base class for file parsing backends."""

    # Unknown is distinct from plain: legacy documents may contain markup.
    output_format: str | None = None

    @abstractmethod
    async def parse(self, file: UploadFile) -> str:
        """Parse the uploaded file and return the extracted content as a string.

        Args:
            file: The uploaded file to parse.

        Returns:
            The extracted text content as a string.
        """
