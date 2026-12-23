"""Verify the live-chat owner index is built, including after a failed build."""

import os
import unittest

import psycopg
from psycopg.conninfo import make_conninfo
from tests.postgres import (
    IsolatedPostgresDatabase,
    isolated_postgres_database,
    migrate_database,
)

INDEX_NAME = "ix_chats_user_id_live"


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class ChatUserIndexMigrationPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def test_upgrade_replaces_index_left_by_interrupted_build(self) -> None:
        async with isolated_postgres_database(
            prefix="chat_user_index_", migrate=False
        ) as database:
            await migrate_database(
                database.server, database.name, revision="0014_mcp_tool_policy"
            )
            async with await self._connect(database) as connection:
                await connection.execute(
                    "INSERT INTO chats (conversation_id, user_id) "
                    "VALUES ('first', 'owner'), ('second', 'owner')"
                )
                # A failing unique build leaves a real invalid index behind.
                with self.assertRaises(psycopg.errors.UniqueViolation):
                    await connection.execute(
                        f"CREATE UNIQUE INDEX CONCURRENTLY {INDEX_NAME} "
                        "ON chats (user_id)"
                    )
            leftover = await self._read_index(database)
            assert leftover is not None
            self.assertFalse(leftover[0])

            await migrate_database(database.server, database.name)

            index = await self._read_index(database)
            assert index is not None
            valid, definition = index
            self.assertTrue(valid)
            self.assertEqual(
                f"CREATE INDEX {INDEX_NAME} ON public.chats "
                "USING btree (user_id) WHERE (deleted_at IS NULL)",
                definition,
            )

    @staticmethod
    async def _connect(
        database: IsolatedPostgresDatabase,
    ) -> psycopg.AsyncConnection:
        return await psycopg.AsyncConnection.connect(
            make_conninfo(**database.connection_args, dbname=database.name),
            autocommit=True,
        )

    async def _read_index(
        self, database: IsolatedPostgresDatabase
    ) -> tuple[bool, str] | None:
        async with await self._connect(database) as connection:
            cursor = await connection.execute(
                "SELECT indisvalid, pg_get_indexdef(indexrelid) FROM pg_index "
                "WHERE indexrelid = to_regclass(%s)",
                (INDEX_NAME,),
            )
            return await cursor.fetchone()
