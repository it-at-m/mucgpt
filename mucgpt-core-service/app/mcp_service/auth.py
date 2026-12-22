from httpx2 import Auth, Request

from core.logtools import getLogger

_logger = getLogger(name="mucgpt-core-mcp-auth")


class McpBearerAuthProvider(Auth):
    """Authentication scheme with a refreshable token per user."""

    _tokens: dict[str, str] = {}

    def __init__(
        self,
        uid: str,
        token: str,
        auth_override: str | None = None,
        isolated_token: str | None = None,
    ) -> None:
        self._uid = uid
        self._auth_override = auth_override
        self._isolated_token = isolated_token
        if isolated_token is None:
            refresh_user_token(uid, token)

    def auth_flow(self, request: Request):
        if self._auth_override:
            request.headers["Authorization"] = self._auth_override
            yield request
            return

        token = (
            self._isolated_token
            if self._isolated_token is not None
            else self._tokens.get(self._uid)
        )
        if token is None:
            raise ValueError("Token is None but needed")

        normalized = token.strip()
        if token != normalized:
            _logger.warning("Given authentication token was not normalized.")
        scheme, sep, _ = normalized.partition(" ")
        if sep and scheme.lower() in {"bearer", "basic"}:
            request.headers["Authorization"] = normalized
        else:
            request.headers["Authorization"] = f"Bearer {normalized}"

        yield request


def refresh_user_token(user_id: str, token: str) -> None:
    """Refresh the in-memory token used by MCP connections for this user."""
    McpBearerAuthProvider._tokens[user_id] = token
