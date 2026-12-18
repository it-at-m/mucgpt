import { expect, test } from "../fixtures";

test("asking from the start page creates a titled chat", async ({ page, llm }) => {
  const question = "Wie viele Einwohner hat München?";
  const answer = "München hat etwa 1,5 Millionen Einwohner.";

  const shortId = await llm.expectChatTurn(question, { answer, title: "München Einwohner" });

  await page.goto("/");
  await llm.send(page, question);

  await expect(page.getByText(answer)).toBeVisible();
  // Every generated title starts with the turn's short ID; assert on that
  // identifier instead of exact title text (the core may truncate/edit it).
  await expect(page.getByRole("button", { name: shortId })).toBeVisible();
});
