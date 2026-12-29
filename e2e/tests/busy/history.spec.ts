import { type Page } from "@playwright/test";

import { expect, type FakeLLM, test, TURN_TIMEOUT } from "../fixtures";

const QUESTION = "Wie viele Einwohner hat München?";
const ANSWER = "München hat etwa 1,5 Millionen Einwohner.";

/** Creates one chat; its sidebar title starts with the returned short id. */
async function createChat(llm: FakeLLM, page: Page): Promise<string> {
  const shortId = await llm.expectChatTurn(QUESTION, { answer: ANSWER, title: "Mock-Chat" });
  if (!shortId) throw new Error("the chat turn did not return a short id");
  await page.goto("/");
  await llm.send(page, QUESTION);
  await expect(page.getByText(ANSWER)).toBeVisible({ timeout: TURN_TIMEOUT });
  return shortId;
}

/**
 * Opens the history entry's options menu and confirms the deletion dialog.
 * The menu is scoped to the entry itself: concurrently running tests create
 * their own server conversations, which the sidebar's server sync pulls into
 * every test's history.
 */
async function deleteViaSidebar(page: Page, shortId: string): Promise<void> {
  const entryItem = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: shortId }) });
  // The options button overlays the entry button and is only revealed (and
  // pointer-enabled) on row hover.
  await entryItem.hover();
  await entryItem.getByRole("button", { name: "Chat-Optionen" }).click();
  await page.getByRole("menuitem", { name: "Chat löschen" }).click();
  // The danger confirmation renders as an alertdialog; its accessible name
  // interpolates the entry title.
  await page.getByRole("alertdialog", { name: shortId }).getByRole("button", { name: "Chat löschen" }).click();
}

test.describe("history sidebar busy handling", () => {
  test("a busy deletion shows the error toast and keeps the entry; retrying after unblocking deletes it", async ({
    page,
    llm
  }) => {
    const shortId = await createChat(llm, page);
    const entry = page.getByRole("button", { name: shortId });

    await page.route("**/api/backend/v1/conversations/**", route =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ detail: "The database is currently busy. Please try again shortly." })
      })
    );
    await deleteViaSidebar(page, shortId);

    // Deletions are deliberately not auto-retried: the error toast explains
    // the failure and the history entry stays.
    await expect(page.getByText("Chat konnte nicht gelöscht werden", { exact: true })).toBeVisible();
    await expect(entry).toBeVisible();

    // Removing the busy condition makes the retry succeed.
    await page.unrouteAll();
    await deleteViaSidebar(page, shortId);
    await expect(page.getByText("Chat gelöscht", { exact: true })).toBeVisible();
    await expect(entry).toBeHidden();
  });

  test("a busy listing on reload keeps the local history", async ({ page, llm }) => {
    const shortId = await createChat(llm, page);
    const entry = page.getByRole("button", { name: shortId });
    await expect(entry).toBeVisible();

    // The history sidebar serves its entries from the local IndexedDB cache
    // and reconciles them with the server listing in the background. With the
    // listing blocked, the sync failure is swallowed and the local history is
    // retained - a busy listing must never wipe it.
    await page.route("**/api/backend/v1/conversations", route =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ detail: "The database is currently busy. Please try again shortly." })
      })
    );
    await page.reload();
    await expect(entry).toBeVisible();

    // Once the listing works again, the sync reconciles the server state.
    await page.unrouteAll();
    await page.reload();
    await expect(entry).toBeVisible();
  });
});
