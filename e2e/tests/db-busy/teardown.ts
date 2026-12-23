import { APP_ROLE, ASSISTANTS_DB, CHECKPOINTS_DB, liftRoleConnections, terminateLockSessions } from "./helpers";

/**
 * Safety net after the whole busy run: terminate any lock session a crashed
 * test or hard-killed runner left behind, and lift any connection limit a
 * crashed connection-limit test forgot to reset. Normal releases already
 * happened in the fixture teardown; this catches everything else.
 */
export default async function (): Promise<void> {
  const rolesByDatabase = new Map<string, string[]>([
    [ASSISTANTS_DB.database, [APP_ROLE.assistants]],
    [CHECKPOINTS_DB.database, [APP_ROLE.chats, APP_ROLE.documents]]
  ]);
  for (const target of [ASSISTANTS_DB, CHECKPOINTS_DB]) {
    try {
      const terminated = await terminateLockSessions(target);
      if (terminated > 0) {
        console.warn(`[db-busy teardown] terminated ${terminated} leftover lock session(s) in ${target.database}`);
      }
      for (const role of rolesByDatabase.get(target.database) ?? []) {
        await liftRoleConnections(target, role);
      }
    } catch (error) {
      console.warn(
        `[db-busy teardown] could not clean ${target.database}: ${error instanceof Error ? error.message : error}`
      );
    }
  }
}
