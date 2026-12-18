import { expect, test } from "../fixtures";

import {
  canvasEditor,
  closeCanvas,
  expectCanvasOpen,
  expectNoReviewBanner,
  newPlainChat,
  openCanvas,
  reviewBaselineContent,
  REVIEW_BASELINE,
  TURN_TIMEOUT
} from "./helpers";

test("agent write from the home composer opens the canvas", async ({ page, llm }) => {
  const question = "Erstelle mir bitte einen kurzen Campingplan";
  const content = reviewBaselineContent(REVIEW_BASELINE);

  await llm.expectReply(question, { toolCall: { name: "canvas_write", args: { content } }, reply: "Der Campingplan steht im Canvas." });

  await page.goto("/");
  await llm.send(page, question);

  await expect(page.getByText("Der Campingplan steht im Canvas.")).toBeVisible({ timeout: TURN_TIMEOUT });
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[0]);
  // first write into a blank canvas is applied without a review round
  await expectNoReviewBanner(page);
});

test("agent write in a pre-opened new-chat canvas and close/reopen keeps the content", async ({ page, llm }) => {
  const question = "Erstelle mir bitte eine kurze Ausflugsliste";
  const content = reviewBaselineContent(REVIEW_BASELINE);

  await newPlainChat(page);
  await openCanvas(page);

  await llm.ask(page, question, {
    toolCall: { name: "canvas_write", args: { content } },
    reply: "Die Ausflugsliste liegt im Canvas."
  });

  await expect(page.getByText("Die Ausflugsliste liegt im Canvas.")).toBeVisible({ timeout: TURN_TIMEOUT });
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[1]);
  await expectNoReviewBanner(page);

  await closeCanvas(page);
  await openCanvas(page);
  await expect(canvasEditor(page)).toContainText(REVIEW_BASELINE.baselineTexts[1]);
});
