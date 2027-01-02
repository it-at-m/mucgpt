"""Retention activity behavior against an isolated PostgreSQL database."""

import asyncio
import os
import unittest
from datetime import UTC, datetime
from uuid import uuid4

import psycopg
from psycopg.conninfo import make_conninfo
from tests.postgres import isolated_postgres_database, migrate_database

from api.api_models import ChatCompletionMessage, ChatCompletionRequest
from api.routers.chat_router import get_messages_for_agent
from chat_migration.models import ConversationImportRequest, ImportedTurn
from chat_migration.service import import_chat
from core.persistance_helpers import PersistanceHelpers
from database.conversation_repo import ConversationRepository


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class RetentionActivityPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.database_context = isolated_postgres_database(prefix="retention_activity_")
        database = await self.database_context.__aenter__()
        self.addAsyncCleanup(self.database_context.__aexit__, None, None, None)
        self.database = database
        self.conninfo = make_conninfo(**database.connection_args, dbname=database.name)
        self.chat_id = uuid4().hex
        await PersistanceHelpers.init(database.settings)
        self.addAsyncCleanup(PersistanceHelpers.close)
        await PersistanceHelpers.verify_user_in_conversation("owner", self.chat_id)
        self.old = datetime(2020, 1, 1, tzinfo=UTC)
        await self.reset_activity()

    async def reset_activity(self):
        async with await psycopg.AsyncConnection.connect(self.conninfo) as conn:
            await conn.execute(
                "UPDATE chats SET last_activity_at = %s WHERE conversation_id = %s",
                (self.old, self.chat_id),
            )

    async def activity(self):
        async with await psycopg.AsyncConnection.connect(self.conninfo) as conn:
            result = await conn.execute(
                "SELECT last_activity_at FROM chats WHERE conversation_id = %s",
                (self.chat_id,),
            )
            row = await result.fetchone()
            assert row is not None
            return row[0]

    async def test_run_start_refreshes_retention_not_history_order(self):
        before = (await PersistanceHelpers.get_conversations_for_user("owner"))[0][
            "updated_at"
        ]
        request = ChatCompletionRequest(
            conversation_id=self.chat_id,
            messages=[ChatCompletionMessage(role="user", content="hello")],
        )
        await get_messages_for_agent(request, "owner")
        self.assertGreater(await self.activity(), self.old)
        after = (await PersistanceHelpers.get_conversations_for_user("owner"))[0][
            "updated_at"
        ]
        self.assertEqual(before, after)

    async def test_only_removing_an_existing_favorite_refreshes_activity(self):
        self.assertTrue(
            await PersistanceHelpers.set_favorite("owner", self.chat_id, True)
        )
        self.assertEqual(await self.activity(), self.old)
        self.assertTrue(
            await PersistanceHelpers.set_favorite("owner", self.chat_id, False)
        )
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        self.assertTrue(
            await PersistanceHelpers.set_favorite("owner", self.chat_id, False)
        )
        self.assertEqual(await self.activity(), self.old)
        self.assertFalse(
            await PersistanceHelpers.set_favorite("other", self.chat_id, False)
        )
        self.assertEqual(await self.activity(), self.old)

    async def test_canvas_changes_but_not_repeated_autosaves_refresh_activity(self):
        await PersistanceHelpers.upsert_canvas(self.chat_id, "first", "owner")
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        async with await psycopg.AsyncConnection.connect(self.conninfo) as conn:
            await conn.execute(
                "UPDATE canvas_documents SET updated_at = %s WHERE conversation_id = %s",
                (self.old, self.chat_id),
            )
        await PersistanceHelpers.upsert_canvas(self.chat_id, "first", "owner")
        self.assertEqual(await self.activity(), self.old)
        canvas = await PersistanceHelpers.get_canvas(self.chat_id)
        assert canvas is not None
        self.assertGreater(canvas.updated_at, self.old)
        await PersistanceHelpers.upsert_canvas(self.chat_id, "second", "other")
        self.assertEqual(await self.activity(), self.old)
        await PersistanceHelpers.upsert_canvas(self.chat_id, "second", "owner")
        self.assertGreater(await self.activity(), self.old)

    async def test_metadata_changes_but_not_repeated_values_refresh_activity(self):
        await PersistanceHelpers.rename_conversation(self.chat_id, "owner", "Title")
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        await PersistanceHelpers.rename_conversation(self.chat_id, "owner", "Title")
        self.assertEqual(await self.activity(), self.old)
        await PersistanceHelpers.set_conversation_assistant(
            self.chat_id, "owner", "assistant"
        )
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        await PersistanceHelpers.set_conversation_assistant(
            self.chat_id, "owner", "assistant"
        )
        self.assertEqual(await self.activity(), self.old)

    async def test_document_selection_changes_only_refresh_when_changed(self):
        factory = PersistanceHelpers._get_session_factory()
        async with factory.begin() as session:
            await ConversationRepository(session).set_document_ids(
                "owner", self.chat_id, ["doc"], {"doc": "name"}
            )
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        async with factory.begin() as session:
            await ConversationRepository(session).set_document_ids(
                "owner", self.chat_id, ["doc"], {"doc": "name"}
            )
        self.assertEqual(await self.activity(), self.old)

    async def test_image_decisions_refresh_only_when_changed(self):
        await PersistanceHelpers.set_approved_images(
            "owner", self.chat_id, ["image"], []
        )
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        await PersistanceHelpers.set_approved_images(
            "owner", self.chat_id, ["image"], []
        )
        self.assertEqual(await self.activity(), self.old)

    async def test_canvas_revisions_only_refresh_when_changed(self):
        await PersistanceHelpers.upsert_canvas_revisions(
            self.chat_id, {"manual": [1]}, "owner"
        )
        self.assertGreater(await self.activity(), self.old)
        await self.reset_activity()
        await PersistanceHelpers.upsert_canvas_revisions(
            self.chat_id, {"manual": [1]}, "owner"
        )
        self.assertEqual(await self.activity(), self.old)

    async def test_reading_does_not_refresh_activity(self):
        await PersistanceHelpers.get_conversations_for_user("owner")
        await PersistanceHelpers.get_canvas(self.chat_id)
        self.assertEqual(await self.activity(), self.old)

    async def test_import_of_existing_incomplete_chat_refreshes_retention(self):
        request = ConversationImportRequest(
            conversation_id=self.chat_id,
            title="imported",
            last_edited=self.old,
            turns=[ImportedTurn(user="question", assistant="answer")],
        )
        self.assertEqual(await import_chat(request, "owner"), "imported")
        self.assertGreater(await self.activity(), self.old)
        row = (await PersistanceHelpers.get_conversations_for_user("owner"))[0]
        self.assertEqual(row["updated_at"], self.old)

    async def test_concurrent_canvas_saves_do_not_deadlock(self):
        await asyncio.wait_for(
            asyncio.gather(
                PersistanceHelpers.upsert_canvas(self.chat_id, "one", "owner"),
                PersistanceHelpers.upsert_canvas(self.chat_id, "two", "owner"),
            ),
            timeout=5,
        )
        self.assertGreater(await self.activity(), self.old)


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class RetentionActivityMigrationPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def test_backfill_uses_latest_chat_or_canvas_activity(self):
        async with isolated_postgres_database(
            prefix="retention_migration_", migrate=False
        ) as db:
            await migrate_database(db.server, db.name, "0009_chat_favorites")
            conninfo = make_conninfo(**db.connection_args, dbname=db.name)
            async with await psycopg.AsyncConnection.connect(conninfo) as conn:
                await conn.execute(
                    "INSERT INTO chats (conversation_id, user_id, updated_at) "
                    "VALUES ('chat', 'owner', '2020-01-01T00:00:00Z')"
                )
                await conn.execute(
                    "INSERT INTO canvas_documents (conversation_id, content, updated_at) "
                    "VALUES ('chat', 'draft', '2021-01-01T00:00:00Z')"
                )
            await migrate_database(db.server, db.name)
            async with await psycopg.AsyncConnection.connect(conninfo) as conn:
                result = await conn.execute(
                    "SELECT last_activity_at FROM chats WHERE conversation_id = 'chat'"
                )
                row = await result.fetchone()
                assert row is not None
                self.assertEqual(row[0], datetime(2021, 1, 1, tzinfo=UTC))
