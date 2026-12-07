import { expect, test } from "./fixtures";

test("asking from the start page creates a titled chat", async ({ page, llm }) => {
  const question = "Wie viele Einwohner hat München?";
  const answer = "München hat etwa 1,5 Millionen Einwohner.";

  await llm.expectReply(question, answer);
  const uniqueTitle = await llm.expectChatTitle(question, "München Einwohner");

  await page.goto("/");
  await llm.send(page, question);

  await expect(page.getByText(answer)).toBeVisible();
  // The generated title also appears as the chat page heading and tooltip;
  // the chat-list button is the assertion for the created entry.
  await expect(page.getByRole("button", { name: uniqueTitle })).toBeVisible();
});
