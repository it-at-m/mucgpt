import { expect, test } from "./fixtures";

test("assistant answers a chat message", async ({ page, llm }) => {
  await page.goto("/chat");

  await llm.expectTitle("München Einwohner");
  await llm.ask(page, "Wie viele Einwohner hat München?", "München hat etwa 1,5 Millionen Einwohner.");

  await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible();
});
