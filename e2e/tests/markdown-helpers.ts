import { expect, type Locator, type Page } from "@playwright/test";

/** An 8x8 PNG (viewable, above the 2x2 anti-hotlink threshold). */
export const TEST_IMAGE_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000001049444154789c636098f01f3b1a5a1200ba4263c10968a2f40000000049454e44ae426082",
  "hex"
);

export interface ImageRequests {
  urls: string[];
}

/**
 * Fulfills image requests matching the pattern with the test PNG and records
 * every requested URL. `abort` fulfills nothing, so image loads fail - used
 * for the failure-toast and export-degradation paths. The CORS header lets
 * the export inlining read the image via fetch.
 */
export async function routeImage(page: Page, pattern: RegExp, options?: { abort?: boolean }): Promise<ImageRequests> {
  const requests: ImageRequests = { urls: [] };
  await page.route(pattern, async route => {
    requests.urls.push(route.request().url());
    if (options?.abort) {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: TEST_IMAGE_PNG
    });
  });
  return requests;
}

export const EXTERNAL_LINK_DIALOG = "Externe Verbindung öffnen?";
export const externalLinkDialog = (page: Page): Locator => page.getByRole("dialog", { name: EXTERNAL_LINK_DIALOG });

export async function expectExternalLinkDialog(page: Page, sanitizedUrl: string, paramsStripped = true): Promise<void> {
  const dialog = externalLinkDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sanitizedUrl)).toBeVisible();
  await expect(dialog.getByText(sanitizedUrl)).not.toContainText("?");
  if (paramsStripped) {
    await expect(dialog.getByText("Hinweis: Die Parameter der Verlinkung wurden aus Sicherheitsgründen entfernt.")).toBeVisible();
  } else {
    await expect(dialog.getByText("Hinweis: Die Parameter der Verlinkung wurden aus Sicherheitsgründen entfernt.")).toHaveCount(0);
  }
}

/** Fulfill activations of the fictional external hosts so popups load at the asserted URL; nothing leaves the test. */
export async function fulfillExternalLinkPopups(page: Page): Promise<void> {
  await page.context().route(/^https:\/\/(extern\.example\.com|intern\.freigegeben\.de)(?::8443)?\//, route =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body></body></html>" })
  );
}

// ---------------------------------------------------------------------------
// Chat message DOM
// ---------------------------------------------------------------------------

// The message list labels its user and assistant entries "Deine Nachricht n"
// and "MUCGPT Nachricht n" (n is the 1-based message number of the list).
const MESSAGE_LABELS = { assistant: "MUCGPT Nachricht", user: "Deine Nachricht" } as const;
export type MessageScope = keyof typeof MESSAGE_LABELS;

export const chatMessage = (page: Page, scope: MessageScope, index = 1): Locator =>
  page.locator(`li[aria-description="${MESSAGE_LABELS[scope]} ${index}"]`);
export const messageImagePlaceholder = (page: Page, scope: MessageScope, index = 1): Locator =>
  chatMessage(page, scope, index).locator('[role="group"]');
export const messageImage = (page: Page, scope: MessageScope, name: string, index = 1): Locator =>
  chatMessage(page, scope, index).getByRole("img", { name });
export const messageLink = (page: Page, scope: MessageScope, url: string, index = 1): Locator =>
  chatMessage(page, scope, index).locator("a").filter({ hasText: url });
