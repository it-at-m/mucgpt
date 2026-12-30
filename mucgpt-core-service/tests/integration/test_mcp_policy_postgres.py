"""PostgreSQL persistence tests for deployment-wide MCP tool policies."""

import os
import unittest

from tests.postgres import isolated_postgres_database

from database.session import create_engine_and_session_factory
from mcp_service.policy_repository import MCPPolicyRepository


@unittest.skipUnless(
    os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"), "real PostgreSQL opt-in required"
)
class MCPPolicyPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.database_context = isolated_postgres_database(prefix="mcp_policy_")
        database = await self.database_context.__aenter__()
        self.addAsyncCleanup(self.database_context.__aexit__, None, None, None)
        self.settings = database.settings
        self.engine, self.sessions = create_engine_and_session_factory(
            self.settings, application_name="mucgpt-mcp-policy-test"
        )
        self.addAsyncCleanup(self.engine.dispose)

    async def test_policy_survives_engine_restart_and_empty_selection_is_persisted(
        self,
    ):
        async with self.sessions.begin() as session:
            changed = await MCPPolicyRepository(session).set_policy(
                "knowledge", ["search", "read"], "admin-a"
            )
            self.assertTrue(changed)

        # A separate session models another service instance observing a commit.
        async with self.sessions() as session:
            policy = await MCPPolicyRepository(session).get_policy("knowledge")
            self.assertIsNotNone(policy)
            if policy is None:
                raise AssertionError("Committed MCP policy was not visible")
            self.assertEqual(["read", "search"], policy.allowed_tools)
            self.assertEqual("admin-a", policy.updated_by)
            self.assertIsNotNone(policy.updated_at)
            original_updated_at = policy.updated_at
            self.assertIsNone(await MCPPolicyRepository(session).get_policy("missing"))

        async with self.sessions.begin() as session:
            changed = await MCPPolicyRepository(session).set_policy(
                "knowledge", ["read", "search"], "admin-b"
            )
            self.assertFalse(changed)

        async with self.sessions.begin() as session:
            changed = await MCPPolicyRepository(session).set_policy(
                "knowledge", ["search", "read", "search"], "admin-c"
            )
            self.assertFalse(changed)

        async with self.sessions() as session:
            unchanged_policy = await MCPPolicyRepository(session).get_policy(
                "knowledge"
            )
            self.assertIsNotNone(unchanged_policy)
            if unchanged_policy is None:
                raise AssertionError("Identical MCP policy disappeared")
            self.assertEqual("admin-a", unchanged_policy.updated_by)
            self.assertEqual(original_updated_at, unchanged_policy.updated_at)

        async with self.sessions.begin() as session:
            changed = await MCPPolicyRepository(session).set_policy(
                "knowledge", [], "admin-b"
            )
            self.assertTrue(changed)

        await self.engine.dispose()
        self.engine, self.sessions = create_engine_and_session_factory(
            self.settings, application_name="mucgpt-mcp-policy-restart-test"
        )
        self.addAsyncCleanup(self.engine.dispose)

        async with self.sessions() as session:
            policy = await MCPPolicyRepository(session).get_policy("knowledge")
            self.assertIsNotNone(policy)
            if policy is None:
                raise AssertionError("Policy disappeared after reconnecting")
            self.assertEqual([], policy.allowed_tools)
            self.assertEqual("admin-b", policy.updated_by)

    async def test_upsert_refreshes_policy_loaded_in_the_same_session(self) -> None:
        async with self.sessions.begin() as session:
            repository = MCPPolicyRepository(session)
            await repository.set_policy("knowledge", ["search"], "admin-a")

        async with self.sessions() as session:
            repository = MCPPolicyRepository(session)
            loaded_policy = await repository.get_policy("knowledge")
            self.assertIsNotNone(loaded_policy)
            if loaded_policy is None:
                raise AssertionError("Committed MCP policy was not visible")

            await repository.set_policy("knowledge", [], "admin-b")
            await session.commit()

            updated_policy = await repository.get_policy("knowledge")
            self.assertIsNotNone(updated_policy)
            if updated_policy is None:
                raise AssertionError("Updated MCP policy was not visible")
            self.assertIs(updated_policy, loaded_policy)
            self.assertEqual([], updated_policy.allowed_tools)
            self.assertEqual("admin-b", updated_policy.updated_by)
