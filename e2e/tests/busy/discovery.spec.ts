import { expect, test, type Route } from "@playwright/test";

import {
  BUSY_TEXT_SUBSTRING,
  GENERIC_LOAD_ERROR,
  abortAssistantLists,
  holdAssistantLists,
  instantBusyRetries,
  mockAssistantListBusy
} from "./helpers";

// The discovery page's and the assistant picker's busy handling - busy
// (429/503) vs generic failure titles, the auto-retry budget, and the error
// callout's retry button. All failure conditions are network mocks.

test.describe("discovery busy handling", () => {
  test("shows the busy callout after the auto-retries are exhausted", async ({ page }) => {
    await instantBusyRetries(page);
    let communityListRequests = 0;
    await mockAssistantListBusy(page);
    page.on("request", request => {
      if (/\/api\/assistant(\?|$)/.test(request.url())) communityListRequests++;
    });

    await page.goto("/#/discovery");

    // The busy title (common.errors.assistants_busy), not the generic one.
    await expect(page.getByText(BUSY_TEXT_SUBSTRING)).toBeVisible();
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeHidden();
    // Initial load + the two transparent auto-retries (fetch-utils). The
    // lists settle via Promise.all: the callout can appear while one endpoint
    // is still retrying, so poll for the completed budget.
    await expect.poll(() => communityListRequests).toBe(3);
  });

  test("shows the generic load error when the backend is not busy", async ({ page }) => {
    await abortAssistantLists(page);

    await page.goto("/#/discovery");

    // Aborted requests are plain network failures: no retry, no busy title.
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeVisible();
    await expect(page.getByText(BUSY_TEXT_SUBSTRING)).toBeHidden();
  });

  test("retry button blocks double clicks while the refetch runs and recovers on success", async ({ page }) => {
    await instantBusyRetries(page);
    await abortAssistantLists(page);
    await page.goto("/#/discovery");
    const retryButton = page.getByRole("button", { name: "Wiederholen" });
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeVisible();

    // While the failure condition persists, the refetch runs behind pending
    // routes: the button must be disabled for the whole refetch.
    await page.unrouteAll();
    const pending: Route[] = [];
    await holdAssistantLists(page, pending);
    await retryButton.click();
    await expect(retryButton).toBeDisabled();

    // Failing the refetch re-enables the button and keeps the callout. The
    // disabled state can appear before all three list routes are captured.
    await expect.poll(() => pending.length).toBeGreaterThanOrEqual(3);
    for (const route of pending.splice(0)) await route.abort();
    await expect(retryButton).toBeEnabled();
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeVisible();

    // Removing the failure condition makes the next retry recover.
    await page.unrouteAll();
    await retryButton.click();
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeHidden();
    await expect(page.getByText("Meine Assistenten")).toBeVisible();
  });

  test("the assistant picker shows the busy note instead of the generic load error", async ({ page }) => {
    await instantBusyRetries(page);
    await mockAssistantListBusy(page);

    await page.goto("/");
    await page.getByRole("button", { name: "Freier Chat" }).click();

    await expect(page.getByText(BUSY_TEXT_SUBSTRING)).toBeVisible();
    await expect(page.getByText(GENERIC_LOAD_ERROR)).toBeHidden();
  });
});
