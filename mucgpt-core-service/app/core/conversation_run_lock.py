"""Shared Redis lease settings for persisted conversation runs."""

from redis.asyncio import Redis
from redis.asyncio.lock import Lock

CONVERSATION_RUN_LOCK_PREFIX = "conversation_run_lock"
CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS = 15 * 60
CONVERSATION_RUN_LOCK_WAIT_SECONDS = 2


def create_conversation_run_lock(
    redis: Redis,
    conversation_id: str,
    *,
    timeout: int = CONVERSATION_RUN_LOCK_TIMEOUT_SECONDS,
    blocking_timeout: int = CONVERSATION_RUN_LOCK_WAIT_SECONDS,
) -> Lock:
    """Create the shared per-conversation run lease."""
    return redis.lock(
        f"{CONVERSATION_RUN_LOCK_PREFIX}:{conversation_id}",
        timeout=timeout,
        blocking_timeout=blocking_timeout,
    )
