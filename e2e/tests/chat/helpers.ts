import { expect, type Page } from "@playwright/test";

import type { FakeLLM } from "../fixtures";
import { TURN_TIMEOUT, waitForTurnComplete } from "../fixtures";

/** a completed chat turn can take longer than the fast-fail 10s either under parallel stack load (re-exported for callers) */
export { TURN_TIMEOUT };

/**
 * Completes a turn on the start page whose assistant answer carries markdown:
 * `probe` is a plain-text fragment of the answer asserted on completion
 * (markdown bodies split across rendered elements, so the full answer string
 * is not a reliable text probe). No title is requested, so no rename arrives.
 */
export async function askMarkdownReply(llm: FakeLLM, page: Page, question: string, answer: string, probe?: string): Promise<void> {
  await page.goto("/");
  await llm.expectChatTurn(question, { answer });
  await llm.send(page, question);
  await expect(page.getByText(probe ?? answer)).toBeVisible({ timeout: TURN_TIMEOUT });
  await waitForTurnComplete(page);
}

/**
 * Sends a markdown user message on the start page; the mocked keep-title
 * answer completes the turn so tests can await it deterministically.
 */
export async function sendMarkdownMessage(llm: FakeLLM, page: Page, markdown: string, reply = "Verstanden."): Promise<void> {
  await page.goto("/");
  await llm.expectChatTurn(markdown, { answer: reply });
  await llm.send(page, markdown);
  await expect(page.getByText(reply)).toBeVisible({ timeout: TURN_TIMEOUT });
  await waitForTurnComplete(page);
}
