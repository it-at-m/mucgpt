import { expect, type Page } from "@playwright/test";
import { Client } from "pg";

import { type FakeLLM, test as base, TURN_TIMEOUT, waitForTurnComplete } from "../fixtures";

/**
 * Table-lock mechanics for the DB-contention specs.
 *
 * A lock session is a plain pg client that opens a transaction, takes an
 * ACCESS EXCLUSIVE table lock and stays connected (idle in transaction) while
 * the test runs. App requests touching the locked table block at the database
 * and exhaust the pool limits of the E2E stack override
 * (e2e/stack/docker-compose.e2e.yml), which the services report as 429.
 *
 * Cleanup contract: closing the client releases the lock, but an interrupted
 * run can leave sessions behind. Every lock is therefore identified by a
 * unique application_name, released in the fixture teardown, swept again by
 * the global teardown, and the lock connection carries an
 * idle-in-transaction timeout so even a hard kill cannot hold a table forever.
 */

const LOCK_APPLICATION_NAME = "mucgpt-e2e-busy-lock";

interface PostgresTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export const ASSISTANTS_DB: PostgresTarget = {
  host: process.env.E2E_ASSISTANT_PG_HOST ?? "127.0.0.1",
  port: Number(process.env.E2E_ASSISTANT_PG_PORT ?? "5432"),
  database: "assistants",
  user: process.env.E2E_PG_USER ?? "admin",
  password: process.env.E2E_PG_PASSWORD ?? "admin",
};

export const CHECKPOINTS_DB: PostgresTarget = {
  host: process.env.E2E_CHECKPOINT_PG_HOST ?? "127.0.0.1",
  port: Number(process.env.E2E_CHECKPOINT_PG_PORT ?? "5433"),
  database: "checkpoints",
  user: process.env.E2E_PG_USER ?? "admin",
  password: process.env.E2E_PG_PASSWORD ?? "admin",
};

export type LockableTable = "assistants" | "chats" | "documents" | "store";

const TABLE_TARGET: Record<LockableTable, PostgresTarget> = {
  assistants: ASSISTANTS_DB,
  chats: CHECKPOINTS_DB,
  documents: CHECKPOINTS_DB,
  store: CHECKPOINTS_DB,
};

/** Backend API entry points the serial specs address. */
export const ASSISTANT_LIST_URL = "/api/assistant?limit=5";
export const CONVERSATIONS_URL = "/api/backend/v1/conversations";
export const DOCUMENTS_URL = "/api/backend/v1/documents";

/** The non-superuser role the app service runs as on each table's database (see e2e/stack/serial-initdb/). */
export const APP_ROLE: Record<LockableTable, string> = {
  assistants: "assistant_e2e",
  chats: "core_e2e",
  documents: "core_e2e",
  store: "core_e2e",
};

/** Terminates every leftover lock session in the target database. */
export async function terminateLockSessions(target: PostgresTarget): Promise<number> {
  const sweeper = new Client({ ...target, application_name: `${LOCK_APPLICATION_NAME}-sweeper` });
  try {
    await sweeper.connect();
    const result = await sweeper.query<{ count: string }>(
      `SELECT count(*) AS count FROM (
         SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid()
           AND application_name = $1
       ) AS terminated`,
      [LOCK_APPLICATION_NAME]
    );
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    await sweeper.end().catch(() => {});
  }
}

class TableLock {
  private constructor(private target: PostgresTarget) {}

  static async acquire(table: LockableTable): Promise<TableLock> {
    const target = TABLE_TARGET[table];
    // A leftover session from an interrupted earlier run would make the LOCK
    // wait forever; sweep before acquiring.
    await terminateLockSessions(target);
    const lock = new TableLock(target);
    const client = new Client({
      ...target,
      application_name: LOCK_APPLICATION_NAME,
      // Self-heal for a run killed without teardown: the lock dies with the
      // idle transaction after this timeout instead of blocking forever.
      idle_in_transaction_session_timeout: 120_000,
    });
    await client.connect();
    await client.query("BEGIN");
    await client.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    lock.client = client;
    return lock;
  }

  private client: Client | null = null;

  /** Rolls back and closes the lock session, then sweeps as a safety net. */
  async release(): Promise<void> {
    const client = this.client;
    this.client = null;
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
      await client.end().catch(() => {});
    }
    await terminateLockSessions(this.target).catch(() => {});
  }
}

async function queryDatabase(target: PostgresTarget, sql: string, params: unknown[] = []): Promise<number> {
  const client = new Client({ ...target, application_name: `${LOCK_APPLICATION_NAME}-counter` });
  try {
    await client.connect();
    const result = await client.query<{ count: string }>(sql, params);
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    await client.end().catch(() => {});
  }
}

/** Sessions of `role` currently open in the target database (helper sessions run as admin, so they never count). */
export function countRoleSessions(target: PostgresTarget, role: string): Promise<number> {
  return queryDatabase(
    target,
    `SELECT count(*) AS count FROM pg_stat_activity
     WHERE datname = current_database() AND usename = $1 AND pid <> pg_backend_pid()`,
    [role]
  );
}

/** Open sessions of one pool, identified by its application_name (the core pools name themselves). */
export function countPoolSessions(target: PostgresTarget, applicationName: string): Promise<number> {
  return queryDatabase(
    target,
    `SELECT count(*) AS count FROM pg_stat_activity
     WHERE datname = current_database() AND application_name = $1 AND pid <> pg_backend_pid()`,
    [applicationName]
  );
}

/** Idle sessions of one pool, identified by its application_name (the core pools name themselves). */
function countIdlePoolSessions(target: PostgresTarget, applicationName: string): Promise<number> {
  return queryDatabase(
    target,
    `SELECT count(*) AS count FROM pg_stat_activity
     WHERE datname = current_database() AND application_name = $1 AND state = 'idle'
       AND pid <> pg_backend_pid()`,
    [applicationName]
  );
}

/** Idle sessions of the assistant service (its pool sets no application_name). */
function countIdleRoleSessions(target: PostgresTarget, role: string): Promise<number> {
  return queryDatabase(
    target,
    `SELECT count(*) AS count FROM pg_stat_activity
     WHERE datname = current_database() AND usename = $1 AND state = 'idle'
       AND pid <> pg_backend_pid()`,
    [role]
  );
}

/**
 * The CONNECTION LIMIT to set while `sessions` are open: it refuses every new
 * connect of the role, and the margin absorbs connections the pools close
 * when their lifetime expires. The floor keeps the limit valid (and refusing)
 * even when a pool holds fewer sessions than the margin.
 */
export function refusalConnectionLimit(sessions: number): number {
  return Math.max(sessions - CONNECTION_LIMIT_MARGIN, 1);
}

/**
 * How many sessions may close between counting them and the refused request.
 * The pools close connections when their lifetime expires (SQLAlchemy
 * `pool_recycle` and psycopg_pool `max_lifetime` are one hour); a closure in
 * the armed window would otherwise let the refused request's connection
 * through. The margin must stay far below the number of open connections the
 * healthy pools hold.
 */
export const CONNECTION_LIMIT_MARGIN = 3;

/**
 * Lowers `role`'s CONNECTION LIMIT so PostgreSQL refuses any new connection
 * of that role with FATAL 53300 (too many connections) while sessions that
 * are already open keep working. Existing connections are never killed; a
 * pool serving from its idle connections is therefore unaffected, which is
 * exactly the behavior the connection-limit specs assert for the healthy
 * services. The helper connects as the superuser, who is never limited.
 */
export async function restrictRoleConnections(target: PostgresTarget, role: string, limit: number): Promise<void> {
  if (!Object.values(APP_ROLE).includes(role)) {
    throw new Error(`unexpected role for connection limit: ${role}`);
  }
  const setter = new Client({ ...target, application_name: `${LOCK_APPLICATION_NAME}-limit` });
  try {
    await setter.connect();
    // Utility statements take no bind parameters; the limit is a validated
    // integer.
    if (!Number.isInteger(limit) || limit < -1) {
      throw new Error(`invalid connection limit: ${limit}`);
    }
    await setter.query(`ALTER ROLE ${role} CONNECTION LIMIT ${limit}`);
  } finally {
    await setter.end().catch(() => {});
  }
}

/** Lifts the role's connection limit again (unlimited). */
export async function liftRoleConnections(target: PostgresTarget, role: string): Promise<void> {
  await restrictRoleConnections(target, role, -1);
}

const QUESTION = "Wie viele Einwohner hat München?";
const ANSWER = "München hat etwa 1,5 Millionen Einwohner.";

/**
 * Completes one persisted chat turn and returns its server-side conversation
 * id, read off the AG-UI request. The turn must complete before the caller
 * locks anything the conversation pools need.
 */
export async function createConversation(llm: FakeLLM, page: Page): Promise<string> {
  const conversationIds: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/v1/chat/v2/completions")) {
      try {
        const threadId = (JSON.parse(request.postData() ?? "{}") as { threadId?: string }).threadId;
        if (threadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(threadId)) {
          conversationIds.push(threadId);
        }
      } catch {
        // the request listener must never break the turn
      }
    }
  });
  await llm.expectChatTurn(QUESTION, { answer: ANSWER });
  await page.goto("/");
  await llm.send(page, QUESTION);
  await expect(page.getByText(ANSWER)).toBeVisible({ timeout: TURN_TIMEOUT });
  await waitForTurnComplete(page);
  const conversationId = conversationIds[0];
  expect(conversationId, "the chat turn must expose the server-side conversation id").toBeDefined();
  return conversationId;
}

/**
 * Fires `fire()` once for every idle connection of the pool, re-measuring
 * until none are left.
 *
 * One measurement is not enough: background work (for example the chat-title
 * generation after a test's chat turn) releases connections into idle after
 * the fact, and the refused-overflow request must not find an idle one to
 * check out. The pool's connections are never terminated - a terminated
 * session lingers in the pool's internal state and stops it from serving or
 * refusing cleanly.
 */
export async function pinIdleConnections(
  target: PostgresTarget,
  pool: { applicationName: string } | { role: string },
  fire: () => Promise<unknown>
): Promise<void> {
  const countIdle = () =>
    "applicationName" in pool
      ? countIdlePoolSessions(target, pool.applicationName)
      : countIdleRoleSessions(target, pool.role);
  for (let round = 0; round < 10; round++) {
    const idle = await countIdle();
    if (idle === 0) return;
    for (let i = 0; i < idle; i++) void fire();
    // The fired requests travel through the gateway before they check their
    // connections out; re-firing while they are still traveling would
    // overshoot the pool. Fail when they do not deplete the idle connections
    // in time - a delayed environment must fail loudly instead of silently
    // testing a checkout timeout instead of the role-limit refusal.
    const deadline = Date.now() + 3000;
    let remaining = idle;
    while (remaining > 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
      remaining = await countIdle();
    }
    if (remaining > 0) {
      throw new Error(
        `the ${idle} fired requests did not acquire the pool's idle connections within 3s (${remaining} left)`
      );
    }
  }
}

export const test = base.extend<{
  /** Acquires an ACCESS EXCLUSIVE lock for the rest of the test; released in teardown. */
  tableLock: (table: LockableTable) => Promise<TableLock>;
}>({
  tableLock: async ({}, use) => {
    const acquired: TableLock[] = [];
    await use(async table => {
      const lock = await TableLock.acquire(table);
      acquired.push(lock);
      return lock;
    });
    while (acquired.length > 0) {
      await acquired.pop()!.release();
    }
    // A test that fails between restricting a role and lifting the limit
    // must not poison the following tests (the limit refuses every new
    // connection of the app roles). Lifting is idempotent.
    await liftRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants).catch(() => {});
    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats).catch(() => {});
  },
});

export { expect };
