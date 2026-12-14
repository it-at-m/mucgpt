import { expect, test } from "@playwright/test";

test("start page is shown after login", async ({ page }) => {
  await page.goto("/");

  // The greeting follows the account's first name, so match it
  // account-independently.
  await expect(page.getByText(/^Hallo /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Neuen Chat starten" })).toBeVisible();
});
