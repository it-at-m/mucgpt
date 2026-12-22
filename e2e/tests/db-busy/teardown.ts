import { ASSISTANTS_DB, CHECKPOINTS_DB, terminateLockSessions } from "./helpers";

/**
 * Safety net after the whole busy run: terminate any lock session a crashed
 * test or hard-killed runner left behind. Normal releases already happened in
 * the fixture teardown; this catches everything else.
 */
export default async function (): Promise<void> {
  for (const target of [ASSISTANTS_DB, CHECKPOINTS_DB]) {
    try {
      const terminated = await terminateLockSessions(target);
      if (terminated > 0) {
        console.warn(`[db-busy teardown] terminated ${terminated} leftover lock session(s) in ${target.database}`);
      }
    } catch (error) {
      console.warn(
        `[db-busy teardown] could not sweep ${target.database}: ${error instanceof Error ? error.message : error}`
      );
    }
  }
}
