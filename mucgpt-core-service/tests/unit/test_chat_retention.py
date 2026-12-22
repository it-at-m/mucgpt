"""Unit coverage for retention cutoffs, batching, and safe command defaults."""

import logging
import unittest
from datetime import UTC, datetime
from io import StringIO
from unittest.mock import AsyncMock, call, patch

from chat_retention.cli import build_parser, configure_retention_logging, main
from chat_retention.job import (
    RetentionCounts,
    retention_cutoff,
    run_retention_job,
    run_with_core_resources,
)
from core.cache import RedisCache
from core.persistance_helpers import PersistanceHelpers


class RetentionCutoffTests(unittest.TestCase):
    def test_calendar_month_cutoff_clamps_month_end_and_leap_day(self):
        self.assertEqual(
            retention_cutoff(datetime(2026, 8, 31, 12, tzinfo=UTC), 6),
            datetime(2026, 2, 28, 12, tzinfo=UTC),
        )
        self.assertEqual(
            retention_cutoff(datetime(2024, 8, 29, 12, tzinfo=UTC), 6),
            datetime(2024, 2, 29, 12, tzinfo=UTC),
        )

    def test_cutoff_requires_positive_months_and_aware_time(self):
        with self.assertRaises(ValueError):
            retention_cutoff(datetime.now(UTC), 0)
        with self.assertRaises(ValueError):
            retention_cutoff(datetime(2026, 1, 1), 6)


class RetentionCommandTests(unittest.TestCase):
    def test_command_defaults_to_dry_run_and_accepts_apply(self):
        with patch.dict("os.environ", {}, clear=False) as environment:
            environment.pop("CHAT_RETENTION_MONTHS", None)
            environment.pop("CHAT_RETENTION_BATCH_SIZE", None)
            parser = build_parser()
            defaults = parser.parse_args([])
        self.assertEqual(defaults.months, 6)
        self.assertEqual(defaults.batch_size, 100)
        self.assertTrue(defaults.dry_run)
        self.assertFalse(parser.parse_args(["--apply"]).dry_run)
        self.assertTrue(parser.parse_args(["--dry-run"]).dry_run)

    def test_command_rejects_invalid_months_and_batch_size(self):
        parser = build_parser()
        for args in (["--months", "0"], ["--months", "1201"], ["--batch-size", "0"]):
            with self.subTest(args=args), self.assertRaises(SystemExit):
                parser.parse_args(args)

    def test_command_reads_environment_defaults_and_rejects_invalid_values(self):
        with patch.dict(
            "os.environ",
            {
                "CHAT_RETENTION_MONTHS": "9",
                "CHAT_RETENTION_BATCH_SIZE": "250",
            },
        ):
            args = build_parser().parse_args([])
        self.assertEqual((args.months, args.batch_size), (9, 250))

        with patch.dict("os.environ", {"CHAT_RETENTION_MONTHS": "0"}):
            with self.assertRaises(SystemExit):
                build_parser()

    def test_logging_configures_shared_logger_and_preserves_its_handler(self):
        logger = logging.getLogger("mucgpt-core.retention")
        original_handlers = logger.handlers[:]
        original_level = logger.level
        original_propagate = logger.propagate
        stream = StringIO()
        handler = logging.StreamHandler(stream)
        logger.handlers = [handler]
        logger.setLevel(logging.ERROR)
        logger.propagate = False
        try:
            with (
                patch.dict("os.environ", {"CHAT_RETENTION_LOG_LEVEL": "INFO"}),
                patch("core.logtools.getLogger", return_value=logger) as get_logger,
                patch("chat_retention.cli.logging.basicConfig") as basic_config,
            ):
                configured = configure_retention_logging()
                configured.info("Chat retention complete: candidates=1 would_delete=1")

            get_logger.assert_called_once_with("mucgpt-core.retention")
            basic_config.assert_not_called()
            self.assertIs(configured, logger)
            self.assertEqual(logger.level, logging.INFO)
            self.assertEqual(logger.handlers, [handler])
            self.assertIn("candidates=1 would_delete=1", stream.getvalue())
        finally:
            logger.handlers = original_handlers
            logger.setLevel(original_level)
            logger.propagate = original_propagate
            handler.close()

    def test_main_maps_job_failures_to_nonzero_status(self):
        counts = RetentionCounts()

        def finish(awaitable):
            awaitable.close()
            return counts

        with (
            patch("chat_retention.cli.run_with_core_resources", new=AsyncMock()),
            patch("chat_retention.cli.asyncio.run", side_effect=finish),
        ):
            self.assertEqual(main(["--apply", "--months", "8"]), 0)

        counts.failures = 1
        with (
            patch("chat_retention.cli.run_with_core_resources", new=AsyncMock()),
            patch("chat_retention.cli.asyncio.run", side_effect=finish),
        ):
            self.assertEqual(main([]), 1)

        def fail(awaitable):
            awaitable.close()
            raise OSError("unavailable")

        with (
            patch("chat_retention.cli.run_with_core_resources", new=AsyncMock()),
            patch("chat_retention.cli.asyncio.run", side_effect=fail),
        ):
            self.assertEqual(main([]), 1)


class _FakeLock:
    def __init__(self, acquired: bool):
        self.acquired = acquired
        self.acquire = AsyncMock(return_value=acquired)
        self.release = AsyncMock()


class RetentionJobTests(unittest.IsolatedAsyncioTestCase):
    def candidate(self, conversation_id: str, *, favorite: bool = False) -> dict:
        return {
            "conversation_id": conversation_id,
            "last_activity_at": datetime(2020, 1, 1, tzinfo=UTC),
            "favorite": favorite,
        }

    async def test_retention_job_rejects_invalid_batch_sizes(self):
        for batch_size in (0, 10_001):
            with self.subTest(batch_size=batch_size), self.assertRaises(ValueError):
                await run_retention_job(
                    expired_before=datetime(2026, 1, 1, tzinfo=UTC),
                    batch_size=batch_size,
                    dry_run=True,
                    redis=AsyncMock(),
                )

    async def test_batches_candidates_and_continues_after_per_chat_failures(self):
        pages = [
            [
                self.candidate("favorite", favorite=True),
                self.candidate("active"),
                self.candidate("deleted"),
            ],
            [self.candidate("stale"), self.candidate("failure")],
            [],
        ]
        locks = [_FakeLock(False), _FakeLock(True), _FakeLock(True), _FakeLock(True)]
        with (
            patch.object(
                PersistanceHelpers,
                "get_retention_candidates",
                new=AsyncMock(side_effect=pages),
            ) as get_candidates,
            patch(
                "chat_retention.job.create_conversation_run_lock",
                side_effect=locks,
            ),
            patch.object(
                PersistanceHelpers,
                "erase_expired_conversation",
                new=AsyncMock(side_effect=["deleted", "stale", RuntimeError()]),
            ) as erase,
        ):
            counts = await run_retention_job(
                expired_before=datetime(2026, 1, 1, tzinfo=UTC),
                batch_size=3,
                dry_run=False,
                redis=AsyncMock(),
            )

        self.assertEqual(counts.candidates, 5)
        self.assertEqual(counts.deleted, 1)
        self.assertEqual(counts.favorites_skipped, 1)
        self.assertEqual(counts.active_run_skips, 1)
        self.assertEqual(counts.stale_candidate_skips, 1)
        self.assertEqual(counts.failures, 1)
        self.assertEqual(erase.await_count, 3)
        self.assertEqual(
            [call.kwargs["after"] for call in get_candidates.await_args_list],
            [
                None,
                (pages[0][-1]["last_activity_at"], "deleted"),
                (pages[1][-1]["last_activity_at"], "failure"),
            ],
        )
        self.assertEqual([lock.release.await_count for lock in locks], [1, 1, 1, 1])

    async def test_dry_run_counts_possible_deletions_without_erasing(self):
        with (
            patch.object(
                PersistanceHelpers,
                "get_retention_candidates",
                new=AsyncMock(
                    side_effect=[
                        [self.candidate("would-delete"), self.candidate("active")],
                        [],
                    ]
                ),
            ),
            patch(
                "chat_retention.job.create_conversation_run_lock",
                side_effect=[_FakeLock(True), _FakeLock(False)],
            ),
            patch.object(
                PersistanceHelpers, "erase_expired_conversation", new=AsyncMock()
            ) as erase,
        ):
            counts = await run_retention_job(
                expired_before=datetime(2026, 1, 1, tzinfo=UTC),
                batch_size=10,
                dry_run=True,
                redis=AsyncMock(),
            )

        self.assertEqual(counts.would_delete, 1)
        self.assertEqual(counts.deleted, 0)
        self.assertEqual(counts.active_run_skips, 1)
        erase.assert_not_awaited()

    async def test_manual_and_retention_paths_share_erasure_primitive(self):
        with patch.object(
            PersistanceHelpers,
            "_erase_conversation",
            new=AsyncMock(return_value="deleted"),
        ) as erase:
            self.assertEqual(
                await PersistanceHelpers.erase_conversation("chat", "owner"),
                "deleted",
            )
            cutoff = datetime(2026, 1, 1, tzinfo=UTC)
            self.assertEqual(
                await PersistanceHelpers.erase_expired_conversation("chat", cutoff),
                "deleted",
            )

        self.assertEqual(
            erase.await_args_list,
            [
                call("chat", user_id="owner"),
                call("chat", expired_before=cutoff),
            ],
        )

    async def test_core_resources_close_after_success_and_initialization_failure(self):
        counts = RetentionCounts()
        with (
            patch("config.settings.get_settings", return_value=object()),
            patch("core.cache.RedisCache.init_redis", new=AsyncMock()),
            patch(
                "core.cache.RedisCache.get_redis", new=AsyncMock(return_value=object())
            ),
            patch("core.cache.RedisCache.close_redis", new=AsyncMock()) as close_redis,
            patch.object(PersistanceHelpers, "init", new=AsyncMock()) as init_db,
            patch.object(PersistanceHelpers, "close", new=AsyncMock()) as close_db,
            patch(
                "chat_retention.job.run_retention_job",
                new=AsyncMock(return_value=counts),
            ),
        ):
            self.assertIs(
                await run_with_core_resources(months=6, batch_size=5, dry_run=True),
                counts,
            )
        init_db.assert_awaited_once()
        close_db.assert_awaited_once()
        close_redis.assert_awaited_once()

    async def test_close_redis_closes_and_clears_client(self):
        client = AsyncMock()
        with patch.object(RedisCache, "_redis_client", client):
            await RedisCache.close_redis()
            self.assertIsNone(RedisCache._redis_client)
        client.aclose.assert_awaited_once()

        with (
            patch("config.settings.get_settings", return_value=object()),
            patch(
                "core.cache.RedisCache.init_redis",
                new=AsyncMock(side_effect=ConnectionError()),
            ),
            patch("core.cache.RedisCache.close_redis", new=AsyncMock()) as close_redis,
            patch.object(PersistanceHelpers, "close", new=AsyncMock()) as close_db,
        ):
            with self.assertRaises(ConnectionError):
                await run_with_core_resources(months=6, batch_size=5, dry_run=True)
        close_db.assert_awaited_once()
        close_redis.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
