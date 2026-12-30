import { expect, test } from "@playwright/test";

test("start page is shown after login", async ({ page }) => {
  await page.goto("/");

  // The greeting is picked from seasonal/time-of-day categories, so match it
  // structurally: the start page's level-2 headings inside main are the
  // greeting and the recommended-assistants section, independent of date,
  // variant and account name.
  await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Neuen Chat starten" })).toBeVisible();
});
