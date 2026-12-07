import { expect, test } from "@playwright/test";

test("start page is shown after login", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("Hallo Demo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Neuen Chat starten" })).toBeVisible();
});
