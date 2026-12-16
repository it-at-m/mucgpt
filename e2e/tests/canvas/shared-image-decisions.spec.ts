import { expect, test, waitForTurnComplete, type FakeLLM } from "../fixtures";
import type { Page } from "@playwright/test";

import { chatMessage, messageImage, messageImagePlaceholder, routeImage } from "../markdown-helpers";

import {
  canvasEditor,
  captureConversationId,
  editorImage,
  imagePlaceholder,
  newPlainChat,
  openConversation
} from "./helpers";

const IMAGE_URL = "https://pics.example.com/gemeinsam.png";

/** Completes one turn whose reply shows the image in the chat and whose canvas_write shows it in the canvas. */
async function askImageTurn(llm: FakeLLM, page: Page, question: string): Promise<void> {
  await llm.expectChatTurn(question, {
    answer: {
      toolCall: { name: "canvas_write", args: { content: `Beide Ansichten\n\n![Beide](${IMAGE_URL})` } },
      reply: `So sieht es aus:\n\n![Beide](${IMAGE_URL})`
    }
  });
  await llm.send(page, question);
  await expect(page.getByText("So sieht es aus:")).toBeVisible({ timeout: 30_000 });
  await waitForTurnComplete(page);
}

test.describe("shared image decisions between chat and canvas", () => {
  test("approving in the canvas approves the chat answer too, including after reload", async ({ page, llm }) => {
    const getChatId = await captureConversationId(page);
    const requests = await routeImage(page, /gemeinsam\.png/);
    await newPlainChat(page);
    await askImageTurn(llm, page, "Schreibe den Beidansichten-Canvas");

    await expect(imagePlaceholder(page)).toContainText(`Beide (${IMAGE_URL})`);
    await expect(messageImagePlaceholder(page, "assistant")).toContainText(`Beide (${IMAGE_URL})`);
    expect(requests.urls).toEqual([]);

    const decisionPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await imagePlaceholder(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Beide")).toBeVisible();
    await expect(messageImage(page, "assistant", "Beide")).toBeVisible();
    await expect.poll(() => requests.urls).toContain(IMAGE_URL);

    expect((await decisionPut).ok()).toBe(true);
    await openConversation(page, getChatId());
    await expect(editorImage(page, "Beide")).toBeVisible();
    await expect(messageImage(page, "assistant", "Beide")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
  });

  test("approving in the chat answer approves the canvas too", async ({ page, llm }) => {
    const requests = await routeImage(page, /gemeinsam\.png/);
    await newPlainChat(page);
    await askImageTurn(llm, page, "Schreibe den Beidansichten-Canvas im Chat");

    const chatPlaceholder = messageImagePlaceholder(page, "assistant");
    await expect(chatPlaceholder).toContainText(`Beide (${IMAGE_URL})`);
    await expect(imagePlaceholder(page)).toContainText(`Beide (${IMAGE_URL})`);
    expect(requests.urls).toEqual([]);

    await chatPlaceholder.getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(messageImage(page, "assistant", "Beide")).toBeVisible();
    await expect(editorImage(page, "Beide")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    await expect.poll(() => requests.urls).toContain(IMAGE_URL);
  });

  test("rejecting in the chat answer rejects both surfaces without fetching, including after reload", async ({ page, llm }) => {
    const getChatId = await captureConversationId(page);
    const requests = await routeImage(page, /gemeinsam\.png/);
    await newPlainChat(page);
    await askImageTurn(llm, page, "Schreibe den Beidansichten-Canvas mit Ablehnung");

    const chatPlaceholder = messageImagePlaceholder(page, "assistant");
    await expect(chatPlaceholder).toContainText(`Beide (${IMAGE_URL})`);
    await expect(imagePlaceholder(page)).toContainText(`Beide (${IMAGE_URL})`);

    const rejectionPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await chatPlaceholder.getByRole("button", { name: "Nicht anzeigen" }).click();
    await expect(messageImage(page, "assistant", "Beide")).toHaveCount(0);
    await expect(chatMessage(page, "assistant").getByText(`Beide (${IMAGE_URL})`, { exact: true })).toBeVisible();
    await expect(editorImage(page, "Beide")).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText(`Beide (${IMAGE_URL})`);
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    expect(requests.urls).toEqual([]);

    expect((await rejectionPut).ok()).toBe(true);
    await openConversation(page, getChatId());
    await expect(editorImage(page, "Beide")).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText(`Beide (${IMAGE_URL})`);
    await expect(messageImage(page, "assistant", "Beide")).toHaveCount(0);
    await expect(chatMessage(page, "assistant").getByText(`Beide (${IMAGE_URL})`, { exact: true })).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    expect(requests.urls).toEqual([]);
  });

  test("image decisions stay scoped to their conversation", async ({ page, llm }) => {
    const getChatIdA = await captureConversationId(page);
    const requests = await routeImage(page, /gemeinsam\.png/);
    await newPlainChat(page);
    await askImageTurn(llm, page, "Schreibe den Beidansichten-Canvas mit Freigabe");

    const approvalPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await imagePlaceholder(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Beide")).toBeVisible();
    await expect.poll(() => requests.urls).toEqual([IMAGE_URL]);
    expect((await approvalPut).ok()).toBe(true);

    const getChatIdB = await captureConversationId(page);
    await newPlainChat(page);
    await askImageTurn(llm, page, "Schreibe den Beidansichten-Canvas ohne Freigabe");

    // load the second conversation fresh from the server: its approval lists are empty
    const chatIdB = getChatIdB();
    await openConversation(page, chatIdB);
    await expect(imagePlaceholder(page)).toContainText(`Beide (${IMAGE_URL})`);
    await expect(messageImagePlaceholder(page, "assistant")).toBeVisible();
    expect(requests.urls).toEqual([IMAGE_URL]);

    await openConversation(page, getChatIdA());
    await expect(editorImage(page, "Beide")).toBeVisible();
    await expect(messageImage(page, "assistant", "Beide")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual([IMAGE_URL, IMAGE_URL]);
  });
});
