import {
  APP_ROLE,
  ASSISTANTS_DB,
  CHECKPOINTS_DB,
  countPoolSessions,
  liftRoleConnections,
  terminateLockSessions
} from "./helpers";

/**
 * Safety net after the whole busy run: terminate any lock session a crashed
 * test or hard-killed runner left behind, and lift any connection limit a
 * crashed connection-limit test forgot to reset. Normal releases already
 * happened in the fixture teardown; this catches everything else.
 */
export default async function (): Promise<void> {
  const rolesByDatabase = new Map<string, string[]>([
    [ASSISTANTS_DB.database, [APP_ROLE.assistants]],
    [CHECKPOINTS_DB.database, [APP_ROLE.chats]]
  ]);
  for (const target of [ASSISTANTS_DB, CHECKPOINTS_DB]) {
    try {
      const terminated = await terminateLockSessions(target);
      if (terminated > 0) {
        console.warn(`[serial teardown] terminated ${terminated} leftover lock session(s) in ${target.database}`);
      }
      for (const role of rolesByDatabase.get(target.database) ?? []) {
        await liftRoleConnections(target, role);
      }
    } catch (error) {
      console.warn(
        `[serial teardown] could not clean ${target.database}: ${error instanceof Error ? error.message : error}`
      );
    }
  }

  // The deletion-busy test inflates the conversation pool to its cap, and
  // psycopg_pool shrinks it by one connection per max_idle second. Wait for
  // the drain so the next run's connection-limit specs find headroom again;
  // a timeout only warns - the next run's headroom guard re-checks anyway.
  try {
    const deadline = Date.now() + 15_000;
    let sessions = Number.POSITIVE_INFINITY;
    while (sessions > 4 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 500));
      sessions = await countPoolSessions(CHECKPOINTS_DB, "mucgpt-conversations");
    }
    if (sessions > 4) {
      console.warn(
        `[serial teardown] the mucgpt-conversations pool did not drain to 4 sessions (at ${sessions})`
      );
    }
  } catch (error) {
    console.warn(
      `[serial teardown] could not check the conversation pool drain: ${error instanceof Error ? error.message : error}`
    );
  }
}
