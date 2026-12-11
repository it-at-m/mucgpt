"""Lifecycle verification for the chat-retention index migration."""

import os
import unittest

import psycopg
from psycopg.conninfo import make_conninfo
from tests.postgres import isolated_postgres_database, migrate_database


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class ChatRetentionIndexPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def test_migration_creates_valid_partial_index(self):
        async with isolated_postgres_database(
            prefix="chat_retention_index_", migrate=False
        ) as database:
            await migrate_database(
                database.server,
                database.name,
                "0010_chat_retention_activity",
            )
            conninfo = make_conninfo(**database.connection_args, dbname=database.name)

            async with await psycopg.AsyncConnection.connect(conninfo) as connection:
                result = await connection.execute(
                    "SELECT indisvalid, indisready, pg_get_indexdef(indexrelid), "
                    "pg_get_expr(indpred, indrelid) FROM pg_index "
                    "WHERE indexrelid = to_regclass('ix_chats_retention_activity_live')"
                )
                self.assertIsNone(await result.fetchone())

            await migrate_database(database.server, database.name)
            async with await psycopg.AsyncConnection.connect(conninfo) as connection:
                result = await connection.execute(
                    "SELECT indisvalid, indisready, pg_get_indexdef(indexrelid), "
                    "pg_get_expr(indpred, indrelid) FROM pg_index "
                    "WHERE indexrelid = to_regclass('ix_chats_retention_activity_live')"
                )
                row = await result.fetchone()
                assert row is not None
                self.assertTrue(row[0])
                self.assertTrue(row[1])
                self.assertIn("last_activity_at, conversation_id", row[2])
                self.assertIn("deleted_at IS NULL", row[3])


if __name__ == "__main__":
    unittest.main()
