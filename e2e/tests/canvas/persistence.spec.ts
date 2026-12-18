import { expect, test } from "../fixtures";

import {
  TURN_TIMEOUT,
  canvasEditor,
  canvasPanel,
  expectCanvasOpen,
  newPlainChat,
  reviewBaselineContent,
  REVIEW_BASELINE
} from "./helpers";

test("agent-written canvas reopens automatically after a reload", async ({ page, llm }) => {
  const question = "Schreibe mir eine kleine Wanderempfehlung in den Canvas";
  const content = reviewBaselineContent(REVIEW_BASELINE);

  const shortId = await llm.expectChatTurn(question, {
    answer: { toolCall: { name: "canvas_write", args: { content } }, reply: "Die Wanderempfehlung liegt im Canvas." },
    title: "Wanderempfehlung"
  });

  await page.goto("/");
  await llm.send(page, question);
  await expect(page.getByText("Die Wanderempfehlung liegt im Canvas.")).toBeVisible({ timeout: TURN_TIMEOUT });
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[0]);

  // first send from home keeps a non-conversation URL; enter the chat via its
  // list entry so the reload targets the conversation
  // generated during the turn; arrives after the answer under parallel load
  await page.getByRole("button", { name: shortId }).click({ timeout: TURN_TIMEOUT });
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[0]);

  await page.reload();

  // stored non-empty canvas auto-opens on conversation load
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[2]);
});

test("agent-written canvas survives switching to another chat and back", async ({ page, llm }) => {
  const canvasQuestion = "Schreibe bitte eine Bürozimmer-Checkliste in den Canvas";
  const content = reviewBaselineContent(REVIEW_BASELINE);

  const plainShortId = await llm.expectChatTurn("Wie viele Einwohner hat München etwa?", {
    answer: "München hat etwa 1,5 Millionen Einwohner.",
    title: "München Einwohnerzahl"
  });
  await page.goto("/");
  await llm.send(page, "Wie viele Einwohner hat München etwa?");
  await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible({ timeout: TURN_TIMEOUT });
  // wait for the rename before any full page navigation: the later goto in
  // newPlainChat would abort the in-flight fire-and-forget title request
  await expect(page.getByRole("button", { name: plainShortId })).toBeVisible({ timeout: TURN_TIMEOUT });

  const canvasShortId = await llm.expectChatTurn(canvasQuestion, {
    answer: { toolCall: { name: "canvas_write", args: { content } }, reply: "Die Checkliste liegt im Canvas." },
    title: "Bürozimmer Checkliste"
  });

  await newPlainChat(page);
  await llm.send(page, canvasQuestion);
  await expect(page.getByText("Die Checkliste liegt im Canvas.")).toBeVisible({ timeout: TURN_TIMEOUT });
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[3]);

  await page.getByRole("button", { name: plainShortId }).click({ timeout: TURN_TIMEOUT });
  await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible();
  // chat A never had a canvas: the panel must be gone so the previous chat's
  // canvas document cannot bleed over into this chat
  await expect(canvasPanel(page)).toHaveCount(0);

  await page.getByRole("button", { name: canvasShortId }).click({ timeout: TURN_TIMEOUT });
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[3]);
});
