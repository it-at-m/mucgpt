import { expect, type Locator, type Page } from "@playwright/test";

import { COMPOSER_PLACEHOLDER, type FakeLLM } from "../fixtures";

export const CANVAS_OPEN = "Canvas öffnen";
export const CANVAS_CLOSE = "Canvas schließen";
export const PANEL_LABEL = "Canvas";
export const EMPTY_STATE = "Leeres Canvas";

const pendingText = (count: number): string =>
  count === 1 ? "1 Änderung zu prüfen" : `${count} Änderungen zu prüfen`;

/** a completed chat turn can take longer than the fast-fail 10s either under parallel stack load */
export const TURN_TIMEOUT = 30_000;

export const canvasPanel = (page: Page): Locator => page.getByRole("region", { name: PANEL_LABEL });
export const canvasEditor = (page: Page): Locator => canvasPanel(page).locator(".ProseMirror");
export const composer = (page: Page): Locator => page.getByPlaceholder(COMPOSER_PLACEHOLDER);

export async function expectCanvasOpen(page: Page): Promise<void> {
  await expect(canvasPanel(page)).toBeVisible();
  await expect(canvasEditor(page)).toBeVisible();
}

export async function openCanvas(page: Page): Promise<void> {
  await page.getByRole("button", { name: CANVAS_OPEN }).click();
  await expectCanvasOpen(page);
}

export async function closeCanvas(page: Page): Promise<void> {
  await page.getByRole("button", { name: CANVAS_CLOSE }).click();
  await expect(canvasPanel(page)).toBeHidden();
}

export async function expectPendingCount(page: Page, count: number): Promise<void> {
  await expect(page.getByText(pendingText(count), { exact: true })).toBeVisible();
}

export async function expectNoReviewBanner(page: Page): Promise<void> {
  await expect(page.getByText(/Änderungen? zu prüfen/)).toHaveCount(0);
}

/** App-wide entry to a fresh plain chat: sidebar button, then "Freien Chat starten". */
export async function newPlainChat(page: Page): Promise<void> {
  // The sidebar exists on every app page; navigating first keeps callers URL-agnostic.
  await page.goto("/");
  await page.getByRole("button", { name: "Neuen Chat starten" }).click();
  await page.getByRole("button", { name: "Freien Chat starten" }).click();
  // The dialog is modal: until it is really gone, it would intercept the next
  // steps (composer fill, send button, header actions) behind it.
  await expect(page.getByRole("dialog", { name: "Neuen Chat starten" })).toBeHidden({ timeout: TURN_TIMEOUT });
}

export interface CanvasTexts {
  baselineTexts: string[];
  newWords: string[];
  oldWords: string[];
}

export const REVIEW_BASELINE: CanvasTexts = {
  baselineTexts: [
    "Der erste Absatz spricht über Äpfel",
    "Der zweite Absatz zeigt auf Berge",
    "Der dritte Absatz verbindet Flüsse",
    "Der vierte Absatz zählt Sterne"
  ],
  newWords: ["Birnen", "Täler", "Seen", "Monde"],
  oldWords: ["Äpfel", "Berge", "Flüsse", "Sterne"]
};

export const reviewBaselineContent = (texts: CanvasTexts): string => texts.baselineTexts.join("\n\n");

export const EDIT_TURN_QUESTION = "Arbeite die vier Verbesserungen in den Canvas ein";
export const EDIT_TURN_REPLY = "Alle Änderungen sind eingetragen.";

export const WRITE_TURN_QUESTION = "Schreibe den Canvas-Grundtext";
export const WRITE_TURN_REPLY = "Der Grundtext steht im Canvas.";

export const reviewEdits = (texts: CanvasTexts): Array<{ oldText: string; newText: string }> =>
  texts.oldWords.map((oldWord, index) => ({ oldText: oldWord, newText: texts.newWords[index] }));

/** Registers and completes the baseline canvas write turn in the current chat; the chat ends up uniquely titled. */
export async function askCanvasWriteTurn(
  llm: FakeLLM,
  page: Page,
  texts: CanvasTexts = REVIEW_BASELINE
): Promise<void> {
  await llm.expectChatTurn(WRITE_TURN_QUESTION, {
    answer: { toolCall: { name: "canvas_write", args: { content: reviewBaselineContent(texts) } }, reply: WRITE_TURN_REPLY },
    title: "Canvas-Grundtext"
  });
  await llm.send(page, WRITE_TURN_QUESTION);
  await expect(page.getByText(WRITE_TURN_REPLY)).toBeVisible({ timeout: TURN_TIMEOUT });
}

export async function askCanvasEditTurn(llm: FakeLLM, page: Page, texts: CanvasTexts = REVIEW_BASELINE): Promise<void> {
  await llm.expectChatTurn(EDIT_TURN_QUESTION, {
    answer: {
      toolCalls: reviewEdits(texts).map(edit => ({ name: "canvas_edit", args: { old_text: edit.oldText, new_text: edit.newText } })),
      reply: EDIT_TURN_REPLY
    },
    title: "Canvas-Besserungen"
  });
  await llm.send(page, EDIT_TURN_QUESTION);
  await expect(page.getByText(EDIT_TURN_REPLY)).toBeVisible({ timeout: 30_000 });
}

export async function openVersionsDrawer(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Versionen" }).click();
  await expect(page.getByRole("button", { name: "Versionen schließen" })).toBeVisible();
}

export async function closeVersionsDrawer(page: Page): Promise<void> {
  // restoring but not closing leaves the drawer open; auto-closed drawers skip this
  const closeButton = page.getByRole("button", { name: "Versionen schließen" });
  await closeButton.click();
}

/** A versions-drawer article by its immutable source label ("Vor Agent-Änderung", ...). */
export const versionEntry = (page: Page, sourceLabel: string): Locator =>
  page.locator("article").filter({ hasText: sourceLabel }).first();
