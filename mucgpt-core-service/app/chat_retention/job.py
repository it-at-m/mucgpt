"""Bounded, lock-aware conversation retention processing."""

import asyncio
import logging
from calendar import monthrange
from dataclasses import dataclass
from datetime import UTC, datetime

from redis.asyncio import Redis
from redis.exceptions import LockError

from core.conversation_run_lock import create_conversation_run_lock

logger = logging.getLogger("mucgpt-core.retention")


@dataclass
class RetentionCounts:
    """Aggregate-only outcomes for one retention invocation."""

    candidates: int = 0
    would_delete: int = 0
    deleted: int = 0
    favorites_skipped: int = 0
    active_run_skips: int = 0
    stale_candidate_skips: int = 0
    failures: int = 0


def retention_cutoff(now: datetime, months: int) -> datetime:
    """Return the calendar-month cutoff, clamping month-end dates as needed."""
    if months < 1 or months > 1200:
        raise ValueError("retention months must be between 1 and 1200")
    if now.tzinfo is None:
        raise ValueError("retention reference time must be timezone-aware")
    now = now.astimezone(UTC)
    month_index = now.year * 12 + now.month - 1 - months
    year, month_zero_based = divmod(month_index, 12)
    month = month_zero_based + 1
    day = min(now.day, monthrange(year, month)[1])
    return now.replace(year=year, month=month, day=day)


async def run_retention_job(
    *,
    expired_before: datetime,
    batch_size: int,
    dry_run: bool,
    redis: Redis,
) -> RetentionCounts:
    """Process eligible conversations in bounded, stable keyset pages."""
    from core.persistance_helpers import PersistanceHelpers

    if batch_size < 1 or batch_size > 10_000:
        raise ValueError("batch size must be between 1 and 10000")
    counts = RetentionCounts()
    after: tuple[datetime, str] | None = None

    while True:
        candidates = await PersistanceHelpers.get_retention_candidates(
            expired_before, batch_size=batch_size, after=after
        )
        if not candidates:
            break
        counts.candidates += len(candidates)

        for candidate in candidates:
            if candidate["favorite"]:
                counts.favorites_skipped += 1
                continue

            lock = create_conversation_run_lock(redis, candidate["conversation_id"])
            acquired = False
            lock_attempted = False
            try:
                lock_attempted = True
                acquired = await lock.acquire(blocking=False)
                if not acquired:
                    counts.active_run_skips += 1
                    continue

                if dry_run:
                    counts.would_delete += 1
                    continue

                result = await PersistanceHelpers.erase_expired_conversation(
                    candidate["conversation_id"], expired_before
                )
                if result == "deleted":
                    counts.deleted += 1
                elif result == "favorite":
                    counts.favorites_skipped += 1
                else:
                    counts.stale_candidate_skips += 1
            except Exception as error:
                counts.failures += 1
                logger.error(
                    "Retention candidate failed (error=%s)", type(error).__name__
                )
            finally:
                if lock_attempted:
                    try:
                        await asyncio.shield(lock.release())
                    except LockError:
                        # A crashed or unusually long operation can outlive the
                        # lease; PostgreSQL's row lock remains the erasure fence.
                        pass
                    except Exception as error:
                        counts.failures += 1
                        logger.error(
                            "Retention run-lock release failed (error=%s)",
                            type(error).__name__,
                        )

        last = candidates[-1]
        after = (last["last_activity_at"], last["conversation_id"])

    logger.info(
        "Chat retention complete: candidates=%s would_delete=%s deleted=%s "
        "favorites_skipped=%s active_run_skips=%s stale_candidate_skips=%s "
        "failures=%s dry_run=%s",
        counts.candidates,
        counts.would_delete,
        counts.deleted,
        counts.favorites_skipped,
        counts.active_run_skips,
        counts.stale_candidate_skips,
        counts.failures,
        dry_run,
    )
    return counts


async def run_with_core_resources(
    *, months: int, batch_size: int, dry_run: bool
) -> RetentionCounts:
    """Initialize the core DB/Redis clients and always close them after the run."""
    from config.settings import get_settings
    from core.cache import RedisCache
    from core.persistance_helpers import PersistanceHelpers

    expired_before = retention_cutoff(datetime.now(UTC), months)
    settings = get_settings()
    try:
        await RedisCache.init_redis()
        await PersistanceHelpers.init(settings)
        redis = await RedisCache.get_redis()
        return await run_retention_job(
            expired_before=expired_before,
            batch_size=batch_size,
            dry_run=dry_run,
            redis=redis,
        )
    finally:
        try:
            await PersistanceHelpers.close()
        finally:
            await RedisCache.close_redis()
