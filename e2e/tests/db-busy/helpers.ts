import { expect } from "@playwright/test";
import { Client } from "pg";

import { test as base } from "../fixtures";

/**
 * Table-lock mechanics for the DB-busy specs.
 *
 * A lock session is a plain pg client that opens a transaction, takes an
 * ACCESS EXCLUSIVE table lock and stays connected (idle in transaction) while
 * the test runs. App requests touching the locked table block at the database
 * and exhaust the tiny pools of the busy stack override
 * (e2e/stack/docker-compose.busy.yml), which the services report as 429.
 *
 * Cleanup contract (learned from .worktrees/scripts/busy-test.sh): closing
 * the client releases the lock, but an interrupted run can leave sessions
 * behind. Every lock is therefore identified by a unique application_name,
 * released in the fixture teardown, swept again by the global teardown, and
 * the lock connection carries an idle-in-transaction timeout so even a hard
 * kill cannot hold a table forever.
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

export type LockableTable = "assistants" | "chats" | "documents";

const TABLE_TARGET: Record<LockableTable, PostgresTarget> = {
  assistants: ASSISTANTS_DB,
  chats: CHECKPOINTS_DB,
  documents: CHECKPOINTS_DB,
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

export class TableLock {
  private constructor(
    readonly table: LockableTable,
    readonly target: PostgresTarget
  ) {}

  static async acquire(table: LockableTable): Promise<TableLock> {
    const target = TABLE_TARGET[table];
    // A leftover session from an interrupted earlier run would make the LOCK
    // wait forever; sweep before acquiring.
    await terminateLockSessions(target);
    const lock = new TableLock(table, target);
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
  },
});

export { expect };
