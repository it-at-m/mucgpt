"""Verify upgrades to the merged migration head from either branch."""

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
class MigrationMergePostgresTests(unittest.IsolatedAsyncioTestCase):
    async def test_each_branch_upgrades_to_the_single_merged_head(self) -> None:
        for branch_head in ("0010_mcp_tool_policy", "0013_doc_source_dim_refs"):
            with self.subTest(branch_head=branch_head):
                async with isolated_postgres_database(
                    prefix="migration_merge_", migrate=False
                ) as database:
                    await migrate_database(
                        database.server, database.name, revision=branch_head
                    )
                    await self._assert_revision(database, branch_head)

                    await migrate_database(database.server, database.name)
                    await self._assert_revision(database, "b01984057e9a")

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
