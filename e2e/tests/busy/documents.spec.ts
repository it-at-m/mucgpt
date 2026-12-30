import { expect, test } from "@playwright/test";

import { busyResponse, instantBusyRetries } from "./helpers";

// The document library's busy handling - the listing auto-retries (initial +
// 2 attempts) and fails into a MessageBar with a manual refresh, while
// uploads are deliberately not auto-retried.

const DOCUMENTS_URL = "**/api/backend/v1/documents";

test.describe("document library busy handling", () => {
  test("the listing retries twice, shows the error MessageBar and recovers via refresh", async ({ page }) => {
    await instantBusyRetries(page);
    let listingRequests = 0;
    await page.route(DOCUMENTS_URL, route => {
      if (route.request().method() !== "GET") return route.fallback();
      listingRequests++;
      return route.fulfill(busyResponse());
    });

    await page.goto("/#/documents");

    await expect(page.getByText("Deine Dokumente konnten nicht aktualisiert werden.")).toBeVisible();
    // Initial load + the two transparent auto-retries (fetch-utils).
    expect(listingRequests).toBe(3);

    await page.unrouteAll();
    await page.getByRole("button", { name: "Neu laden" }).click();
    await expect(page.getByText("Deine Dokumente konnten nicht aktualisiert werden.")).toBeHidden();
  });

  test("an upload under a busy backend fails once and asks the user to try again in a moment", async ({ page }) => {
    let uploadRequests = 0;
    await page.route(DOCUMENTS_URL, route => {
      if (route.request().method() !== "POST") return route.fallback();
      uploadRequests++;
      return route.fulfill(busyResponse());
    });

    await page.goto("/#/documents");
    await page
      .getByLabel("Hochladen")
      .setInputFiles({ name: "busy-upload.txt", mimeType: "text/plain", buffer: Buffer.from("MUCGPT busy upload test") });

    await expect(page.getByText("Gerade werden viele Dokumente verarbeitet. Versuche es in einem Moment erneut.")).toBeVisible();
    expect(uploadRequests).toBe(1);
  });
});
