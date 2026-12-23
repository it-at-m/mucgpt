import { type Page, type Route } from "@playwright/test";

/**
 * Network-mocked busy scenarios for the frontend's busy handling (the "Layer
 * A" tests). They intercept only the responses the behavior under test
 * consumes; the real-backend 429 chain is covered separately by the lock-based
 * specs in tests/serial (npm run test:serial).
 *
 * These specs are parallel-safe: routes are page-scoped and no shared state is
 * touched, so they run in the regular fullyParallel suite.
 */

// The three read endpoints useDiscoveryAssistantLists and
// useAssistantPickerData fetch on mount/open. The query string is optional:
// the picker calls them without params, discovery with limit/offset.
const ASSISTANT_LIST_PATTERNS = [
  /\/api\/assistant(\?.*)?$/,
  /\/api\/user\/assistants(\?.*)?$/,
  /\/api\/user\/subscriptions(\?.*)?$/
];

export const BUSY_TEXT_SUBSTRING = "aufgrund hoher Anfragezahlen";
export const GENERIC_LOAD_ERROR = "Assistenten konnten nicht geladen werden.";

/**
 * The frontend parses Retry-After as a number and only honors values > 0
 * (a missing or zero header falls back to a 2s default wait) and adds up to
 * 2s of Math.random() jitter per retry. Pinning Math.random to 0 on the page
 * plus a tiny positive Retry-After makes the mocked retry cycle instant. The
 * wait math itself is pinned by fetch-utils unit tests; these specs assert the
 * rendered behavior only. Caveat: the pin applies to the whole page, which is
 * acceptable here because these tests only read and render - if it ever
 * distorts app behavior, drop it and accept the 0-2s jitter.
 */
export async function instantBusyRetries(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
}

export function busyResponse(): {
  status: number;
  headers: Record<string, string>;
  contentType: string;
  body: string;
} {
  return {
    status: 429,
    headers: { "retry-after": "0.001" },
    contentType: "application/json",
    body: JSON.stringify({ detail: "The database is currently busy. Please try again shortly." })
  };
}

/** Fulfills every assistant-list request with the busy response. */
export async function mockAssistantListBusy(page: Page): Promise<void> {
  await Promise.all(
    ASSISTANT_LIST_PATTERNS.map(pattern =>
      page.route(pattern, route => route.fulfill(busyResponse()))
    )
  );
}

/** Aborts every assistant-list request (a non-429 failure the UI must not call "busy"). */
export async function abortAssistantLists(page: Page): Promise<void> {
  await Promise.all(ASSISTANT_LIST_PATTERNS.map(pattern => page.route(pattern, route => route.abort())));
}

/** Holds every assistant-list request in flight until the test resolves the captured routes. */
export async function holdAssistantLists(page: Page, pending: Route[]): Promise<void> {
  await Promise.all(
    ASSISTANT_LIST_PATTERNS.map(pattern =>
      page.route(pattern, route => {
        pending.push(route);
      })
    )
  );
}
