import { expect, test } from "../fixtures";

import {
  canvasEditor,
  canvasPanel,
  closeCanvas,
  EMPTY_STATE,
  expectCanvasOpen,
  expectNoReviewBanner,
  newPlainChat,
  openCanvas,
  TURN_TIMEOUT
} from "./helpers";

test("pre-chat draft survives a reload and is replaced by existing chats, restored on a new chat", async ({ page, llm }) => {
  const draft = "Meine private Notiz für den nächsten Urlaub";
  const plainReply = "München hat etwa 1,5 Millionen Einwohner.";

  const plainShortId = await llm.expectChatTurn("Wie viele Einwohner hat München etwa?", {
    answer: plainReply,
    title: "München Einwohnerzahl"
  });
  await page.goto("/");
  await llm.send(page, "Wie viele Einwohner hat München etwa?");
  await expect(page.getByText(plainReply)).toBeVisible({ timeout: TURN_TIMEOUT });
  // wait for the rename before any full page navigation: the later goto
  // would abort the in-flight fire-and-forget title request
  await expect(page.getByRole("button", { name: plainShortId })).toBeVisible({ timeout: TURN_TIMEOUT });

  await newPlainChat(page);
  await openCanvas(page);
  await canvasEditor(page).fill(draft);
  // the debounced draft slot holds the text across a reload
  await page.reload();
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(draft);

  // generated during the turn; arrives after the answer under parallel load
  await page.getByRole("button", { name: plainShortId }).click({ timeout: TURN_TIMEOUT });
  await expect(page.getByText(plainReply)).toBeVisible();
  await openCanvas(page);
  // an existing chat with a canvas-less history shows its own (empty) canvas
  await expect(canvasPanel(page).getByText(EMPTY_STATE)).toBeVisible();
  await expect(canvasEditor(page)).not.toContainText(draft);

  // opening a new chat again brings the draft back
  await newPlainChat(page);
  await expectCanvasOpen(page);
  await expect(canvasEditor(page)).toContainText(draft);

  await closeCanvas(page);
  await openCanvas(page);
  await expect(canvasEditor(page)).toContainText(draft);
});

test("sending the first message adopts the draft and clears the draft slot", async ({ page, llm }) => {
  const draft = "Skizze für die nuevas Dienstanweisung";
  const question = "Formuliere diese Skizze bitte als Ansage";
  const reply = "Die Ansage steht im Canvas.";

  await llm.expectReply(question, reply);

  await page.goto("/");
  await newPlainChat(page);
  await openCanvas(page);
  await canvasEditor(page).fill(draft);

  await llm.send(page, question);
  await expect(page.getByText(reply)).toBeVisible({ timeout: TURN_TIMEOUT });
  await expectNoReviewBanner(page);
  await expect(canvasEditor(page)).toContainText(draft, { timeout: TURN_TIMEOUT });

  await newPlainChat(page);
  await openCanvas(page);
  await expect(canvasPanel(page).getByText(EMPTY_STATE)).toBeVisible();
  await expect(canvasEditor(page)).not.toContainText(draft);
});
