import { expect, test, waitForTurnComplete, type FakeLLM } from "../fixtures";
import type { Page } from "@playwright/test";

import { messageLink, fulfillExternalLinkPopups, expectExternalLinkDialog, externalLinkDialog } from "../markdown-helpers";

import { canvasLink, captureConversationId, newPlainChat, openConversation } from "./helpers";

const RAW_URL = "https://extern.example.com/pfad?x=1#anker";
const SANITIZED_URL = "https://extern.example.com/pfad";

/** Completes one turn whose reply shows the link in the chat and whose canvas_write shows it in the canvas. */
async function askLinkTurn(llm: FakeLLM, page: Page, question: string): Promise<void> {
  await llm.expectChatTurn(question, {
    answer: {
      toolCall: { name: "canvas_write", args: { content: `Beide Ansichten\n\n[Quelle](${RAW_URL})` } },
      reply: `Die Quelle:\n\n[Quelle](${RAW_URL})`
    }
  });
  await llm.send(page, question);
  await expect(page.getByText("Die Quelle:")).toBeVisible({ timeout: 30_000 });
  await waitForTurnComplete(page);
}

test.beforeEach(async ({ page }) => {
  await fulfillExternalLinkPopups(page);
});

test.describe("shared link confirmations between chat and canvas", () => {
  test("a remembered canvas confirmation also applies to the chat answer until the next reload", async ({ page, llm }) => {
    const getChatId = await captureConversationId(page);
    await newPlainChat(page);
    await askLinkTurn(llm, page, "Schreibe den Beidansichten-Canvas mit Quellenlink");

    // the chat answer shows the same link and would confirm too
    await expect(messageLink(page, "assistant", SANITIZED_URL)).toHaveAttribute("href", SANITIZED_URL);

    await canvasLink(page, RAW_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
    await externalLinkDialog(page).getByText("Für diese URL nicht mehr fragen (diese Sitzung)").click();
    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(SANITIZED_URL);

    // the remembered URL opens directly from the chat answer as well
    const [second] = await Promise.all([page.context().waitForEvent("page"), messageLink(page, "assistant", SANITIZED_URL).click()]);
    await expect(second).toHaveURL(SANITIZED_URL);
    await expect(externalLinkDialog(page)).toBeHidden();

    // the allowance is session-only: loading the conversation fresh brings the dialog back
    await openConversation(page, getChatId());
    await messageLink(page, "assistant", SANITIZED_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
    await externalLinkDialog(page).getByRole("button", { name: "Abbrechen" }).click();
  });

  test("confirming a chat answer link also unlocks the canvas link directly", async ({ page, llm }) => {
    const getChatId = await captureConversationId(page);
    await newPlainChat(page);
    await askLinkTurn(llm, page, "Schreibe den Beidansichten-Canvas aus dem Chat freigegeben");

    await messageLink(page, "assistant", SANITIZED_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
    await externalLinkDialog(page).getByText("Für diese URL nicht mehr fragen (diese Sitzung)").click();
    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(SANITIZED_URL);

    const [second] = await Promise.all([page.context().waitForEvent("page"), canvasLink(page, RAW_URL).click()]);
    await expect(second).toHaveURL(SANITIZED_URL);
    await expect(externalLinkDialog(page)).toBeHidden();

    await openConversation(page, getChatId());
    await canvasLink(page, RAW_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
    await externalLinkDialog(page).getByRole("button", { name: "Abbrechen" }).click();
  });
});
