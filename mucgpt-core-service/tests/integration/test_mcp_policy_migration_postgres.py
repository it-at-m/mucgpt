"""Verify the MCP policy migration upgrades from the main migration head."""

import os
import unittest

import psycopg
from psycopg.conninfo import make_conninfo
from tests.postgres import (
    IsolatedPostgresDatabase,
    isolated_postgres_database,
    migrate_database,
)


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class MCPPolicyMigrationPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def test_mcp_policy_migration_runs_after_main_head(self) -> None:
        async with isolated_postgres_database(
            prefix="mcp_policy_migration_", migrate=False
        ) as database:
            await migrate_database(
                database.server, database.name, revision="0013_doc_source_dim_refs"
            )
            await self._assert_revision(database, "0013_doc_source_dim_refs")

            await migrate_database(
                database.server, database.name, revision="0014_mcp_tool_policy"
            )
            await self._assert_revision(database, "0014_mcp_tool_policy")

            connection_string = make_conninfo(
                **database.connection_args, dbname=database.name
            )
            async with await psycopg.AsyncConnection.connect(
                connection_string
            ) as connection:
                cursor = await connection.execute(
                    "SELECT to_regclass('mcp_tool_policies')"
                )
                row = await cursor.fetchone()
                assert row is not None, "expected the migration table to exist"
                self.assertEqual("mcp_tool_policies", row[0])

    async def _assert_revision(
        self, database: IsolatedPostgresDatabase, expected_revision: str
    ) -> None:
        connection_string = make_conninfo(
            **database.connection_args, dbname=database.name
        )
        async with await psycopg.AsyncConnection.connect(
            connection_string
        ) as connection:
            cursor = await connection.execute("SELECT version_num FROM alembic_version")
            self.assertEqual(
                {expected_revision}, {row[0] for row in await cursor.fetchall()}
            )
