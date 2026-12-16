"""Retention deletion and recheck behavior against isolated PostgreSQL."""

import os
import unittest
from datetime import UTC, datetime
from typing import Any, cast

import psycopg
from psycopg.conninfo import make_conninfo
from tests.postgres import isolated_postgres_database

from chat_retention.job import run_retention_job
from core.persistance_helpers import PersistanceHelpers


class _RunLock:
    def __init__(self, acquired: bool, on_acquire=None):
        self.acquired = acquired
        self.on_acquire = on_acquire
        self.released = False

    async def acquire(self, *, blocking: bool) -> bool:
        assert blocking is False
        if self.on_acquire is not None:
            await self.on_acquire()
        return self.acquired

    async def release(self) -> None:
        self.released = True


class _FakeRedis:
    def __init__(self, locks: dict[str, _RunLock]):
        self.locks = locks

    def lock(self, name: str, **_kwargs) -> _RunLock:
        return self.locks[name]


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class ChatRetentionPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.database_context = isolated_postgres_database(prefix="chat_retention_")
        database = await self.database_context.__aenter__()
        self.addAsyncCleanup(self.database_context.__aexit__, None, None, None)
        self.conninfo = make_conninfo(**database.connection_args, dbname=database.name)
        await PersistanceHelpers.init(database.settings)
        self.addAsyncCleanup(PersistanceHelpers.close)
        self.old = datetime(2020, 1, 1, tzinfo=UTC)
        self.cutoff = datetime(2026, 1, 1, tzinfo=UTC)

    async def create_chat(self, conversation_id: str, *, favorite: bool = False):
        self.assertTrue(
            await PersistanceHelpers.verify_user_in_conversation(
                "owner", conversation_id
            )
        )
        pool = PersistanceHelpers._pool
        assert pool is not None
        async with pool.connection() as connection:
            await connection.execute(
                "UPDATE chats SET last_activity_at = %s, favorite = %s "
                "WHERE conversation_id = %s",
                (self.old, favorite, conversation_id),
            )

    async def activity(self, conversation_id: str) -> tuple[bool, datetime | None]:
        async with await psycopg.AsyncConnection.connect(self.conninfo) as connection:
            result = await connection.execute(
                "SELECT deleted_at IS NOT NULL, last_activity_at FROM chats "
                "WHERE conversation_id = %s",
                (conversation_id,),
            )
            row = await result.fetchone()
            assert row is not None
            return row[0], row[1]

    async def test_job_rechecks_favorite_and_activity_and_preserves_tombstones(self):
        await self.create_chat("chat-delete")
        await self.create_chat("chat-favorite", favorite=True)
        await self.create_chat("chat-favorited-later")
        await self.create_chat("chat-refreshed")
        await self.create_chat("chat-cutoff-boundary")
        await self.create_chat("chat-tombstone")
        await PersistanceHelpers.upsert_canvas("chat-delete", "private draft", "owner")
        await PersistanceHelpers.erase_conversation("chat-tombstone", "owner")
        # Canvas activity is current; reset the target chat's retention timestamp.
        pool = PersistanceHelpers._pool
        assert pool is not None
        async with pool.connection() as connection:
            await connection.execute(
                "UPDATE chats SET last_activity_at = %s "
                "WHERE conversation_id = 'chat-delete'",
                (self.old,),
            )
            await connection.execute(
                "UPDATE chats SET last_activity_at = %s "
                "WHERE conversation_id = 'chat-cutoff-boundary'",
                (self.cutoff,),
            )

        async def favorite_before_recheck():
            self.assertTrue(
                await PersistanceHelpers.set_favorite(
                    "owner", "chat-favorited-later", True
                )
            )

        async def refresh_before_recheck():
            self.assertTrue(
                await PersistanceHelpers.mark_retention_activity(
                    "owner", "chat-refreshed"
                )
            )

        redis = _FakeRedis(
            {
                "conversation_run_lock:chat-delete": _RunLock(True),
                "conversation_run_lock:chat-favorited-later": _RunLock(
                    True, favorite_before_recheck
                ),
                "conversation_run_lock:chat-refreshed": _RunLock(
                    True, refresh_before_recheck
                ),
            }
        )
        counts = await run_retention_job(
            expired_before=self.cutoff,
            batch_size=2,
            dry_run=False,
            redis=cast("Any", redis),
        )

        self.assertEqual(counts.candidates, 4)
        self.assertEqual(counts.deleted, 1)
        self.assertEqual(counts.favorites_skipped, 2)
        self.assertEqual(counts.stale_candidate_skips, 1)
        self.assertEqual(counts.failures, 0)
        deleted, _ = await self.activity("chat-delete")
        tombstone, _ = await self.activity("chat-tombstone")
        refreshed, refreshed_at = await self.activity("chat-refreshed")
        boundary, _ = await self.activity("chat-cutoff-boundary")
        self.assertTrue(deleted)
        self.assertTrue(tombstone)
        self.assertFalse(refreshed)
        self.assertFalse(boundary)
        assert refreshed_at is not None
        self.assertGreater(refreshed_at, self.old)
        self.assertFalse(
            await PersistanceHelpers.is_user_in_conversation("owner", "chat-delete")
        )
        self.assertIsNone(await PersistanceHelpers.get_canvas("chat-delete"))

    async def test_active_run_is_skipped_and_failure_does_not_stop_batch(self):
        await self.create_chat("chat-active")
        await self.create_chat("chat-fail")
        await self.create_chat("chat-success")

        pool = PersistanceHelpers._pool
        assert pool is not None
        async with pool.connection() as connection:
            await connection.execute(
                "CREATE FUNCTION fail_retention_canvas_delete() RETURNS trigger "
                "LANGUAGE plpgsql AS $$ BEGIN "
                "IF OLD.conversation_id = 'chat-fail' THEN "
                "RAISE EXCEPTION 'controlled retention failure'; END IF; "
                "RETURN OLD; END $$"
            )
            await connection.execute(
                "CREATE TRIGGER fail_retention_canvas_delete "
                "BEFORE DELETE ON canvas_documents FOR EACH ROW "
                "EXECUTE FUNCTION fail_retention_canvas_delete()"
            )
        await PersistanceHelpers.upsert_canvas("chat-fail", "kept on rollback", "owner")
        async with pool.connection() as connection:
            await connection.execute(
                "UPDATE chats SET last_activity_at = %s",
                (self.old,),
            )

        redis = _FakeRedis(
            {
                "conversation_run_lock:chat-active": _RunLock(False),
                "conversation_run_lock:chat-fail": _RunLock(True),
                "conversation_run_lock:chat-success": _RunLock(True),
            }
        )
        counts = await run_retention_job(
            expired_before=self.cutoff,
            batch_size=10,
            dry_run=False,
            redis=cast("Any", redis),
        )

        self.assertEqual(counts.active_run_skips, 1)
        self.assertEqual(counts.deleted, 1)
        self.assertEqual(counts.failures, 1)
        self.assertFalse((await self.activity("chat-active"))[0])
        self.assertFalse((await self.activity("chat-fail"))[0])
        self.assertTrue((await self.activity("chat-success"))[0])
        self.assertIsNotNone(await PersistanceHelpers.get_canvas("chat-fail"))

        async with pool.connection() as connection:
            await connection.execute(
                "DROP TRIGGER fail_retention_canvas_delete ON canvas_documents"
            )
        retry = await run_retention_job(
            expired_before=self.cutoff,
            batch_size=10,
            dry_run=False,
            redis=cast(
                "Any",
                _FakeRedis(
                    {
                        "conversation_run_lock:chat-active": _RunLock(False),
                        "conversation_run_lock:chat-fail": _RunLock(True),
                    }
                ),
            ),
        )
        self.assertEqual(retry.deleted, 1)
        self.assertTrue((await self.activity("chat-fail"))[0])
        self.assertIsNone(await PersistanceHelpers.get_canvas("chat-fail"))


if __name__ == "__main__":
    unittest.main()
