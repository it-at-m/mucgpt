import { readFile } from "node:fs/promises";

import { expect, type Download, type Locator, type Page } from "@playwright/test";

import { COMPOSER_PLACEHOLDER, type FakeLLM, TURN_TIMEOUT } from "../fixtures";

export { TURN_TIMEOUT };

export const CANVAS_OPEN = "Canvas öffnen";
export const CANVAS_CLOSE = "Canvas schließen";
export const PANEL_LABEL = "Canvas";
export const EMPTY_STATE = "Leeres Canvas";

const pendingText = (count: number): string =>
  count === 1 ? "1 Änderung zu prüfen" : `${count} Änderungen zu prüfen`;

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
  await expect(page.getByText(/Änderung(?:en)? zu prüfen/)).toHaveCount(0);
}

/** App-wide entry to a fresh plain chat: the sidebar button starts one directly. */
export async function newPlainChat(page: Page): Promise<void> {
  // The sidebar exists on every app page; navigating first keeps callers URL-agnostic.
  await page.goto("/");
  await page.getByRole("button", { name: "Neuen Chat starten" }).click();
  // The click starts the fresh chat in place; wait for the chat route and its
  // composer before callers interact with the new chat.
  await expect(page).toHaveURL(/#\/chat(\?|$)/, { timeout: TURN_TIMEOUT });
  await expect(composer(page)).toBeVisible({ timeout: TURN_TIMEOUT });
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

// ---------------------------------------------------------------------------
// Link/image policy and export
// ---------------------------------------------------------------------------

/** An 8x8 PNG (viewable, above the 2x2 anti-hotlink threshold). */
export const TEST_IMAGE_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000001049444154789c636098f01f3b1a5a1200ba4263c10968a2f40000000049454e44ae426082",
  "hex"
);

export interface ImageRequests {
  urls: string[];
}

/**
 * Fulfills image requests matching the pattern with the test PNG and records
 * every requested URL. `abort` fulfills nothing, so image loads fail - used
 * for the failure-toast and export-degradation paths. The CORS header lets
 * the export inlining read the image via fetch.
 */
export async function routeImage(page: Page, pattern: RegExp, options?: { abort?: boolean }): Promise<ImageRequests> {
  const requests: ImageRequests = { urls: [] };
  await page.route(pattern, async route => {
    requests.urls.push(route.request().url());
    if (options?.abort) {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: TEST_IMAGE_PNG
    });
  });
  return requests;
}

export const imagePlaceholder = (page: Page): Locator => canvasPanel(page).locator('[role="group"]');
/** The policy image (by its alt text); ProseMirror's invisible separator imgs are excluded. */
export const editorImage = (page: Page, name: string): Locator => canvasPanel(page).getByRole("img", { name });
export const canvasLink = (page: Page, url: string): Locator => canvasEditor(page).locator("a").filter({ hasText: url });

export const EXTERNAL_LINK_DIALOG = "Externe Verbindung öffnen?";
export const externalLinkDialog = (page: Page): Locator => page.getByRole("dialog", { name: EXTERNAL_LINK_DIALOG });

export async function expectExternalLinkDialog(page: Page, sanitizedUrl: string, paramsStripped = true): Promise<void> {
  const dialog = externalLinkDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sanitizedUrl)).toBeVisible();
  await expect(dialog.getByText(sanitizedUrl)).not.toContainText("?");
  if (paramsStripped) {
    await expect(dialog.getByText("Hinweis: Die Parameter der Verlinkung wurden aus Sicherheitsgründen entfernt.")).toBeVisible();
  } else {
    await expect(dialog.getByText("Hinweis: Die Parameter der Verlinkung wurden aus Sicherheitsgründen entfernt.")).toHaveCount(0);
  }
}

/** Generic agent write: registers one canvas_write turn and waits for the reply; returns the turn's short ID when titled. */
export async function askCanvasContentTurn(
  llm: FakeLLM,
  page: Page,
  question: string,
  content: string,
  reply: string,
  title?: string
): Promise<string | undefined> {
  const shortId = await llm.expectChatTurn(question, {
    answer: { toolCall: { name: "canvas_write", args: { content } }, reply },
    title
  });
  await llm.send(page, question);
  await expect(page.getByText(reply)).toBeVisible({ timeout: TURN_TIMEOUT });
  return shortId;
}

export const EXPORT_MD = "Markdown (.md)";
export const EXPORT_PDF = "PDF (.pdf)";
export const EXPORT_WORD = "Word (.docx)";
export const EXPORT_EXCEL = "Excel (.xlsx)";

/** Opens the toolbar export menu, clicks the item and returns the download. */
export async function runExport(page: Page, menuItem: string): Promise<Download> {
  await canvasPanel(page).getByRole("button", { name: "Export" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: menuItem }).click()
  ]);
  return download;
}

export const downloadBytes = async (download: Download): Promise<Buffer> => readFile(await download.path());

/** Waits for the generated chat title (short ID prefix) to reach the sidebar; exports need it for the file name. */
export async function waitForChatRename(page: Page, shortId: string): Promise<void> {
  await expect(page.getByRole("button", { name: shortId })).toBeVisible({ timeout: TURN_TIMEOUT });
}

const CONVERSATION_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/** Extracts the conversation id from an API response URL. */
export function conversationIdFrom(url: string): string {
  const match = url.match(CONVERSATION_ID);
  if (!match) throw new Error(`no conversation id in: ${url}`);
  return match[0];
}

/** Records conversation ids seen in API requests ( URLs, chat `threadId`, title `conversation_id`); keyed without depending on the background title generation. */
export async function captureConversationId(page: Page): Promise<() => string> {
  const ids = new Set<string>();
  const capture = (url: string, body: string | null) => {
    const match = url.match(CONVERSATION_ID);
    if (match) {
      ids.add(match[1]);
      return;
    }
    if (!body || !(url.includes("/v1/chat/") || url.includes("/generations/chat-title"))) return;
    try {
      const parsed = JSON.parse(body) as { conversation_id?: string; threadId?: string };
      if (parsed.conversation_id) ids.add(parsed.conversation_id);
      if (parsed.threadId) ids.add(parsed.threadId);
    } catch {
      // a capture miss is covered by the other requests
    }
  };
  const listener = (request: { url(): string; postData(): string | null }) => capture(request.url(), request.postData());
  page.on("request", listener);
  return () => {
    page.off("request", listener);
    const id = [...ids][0];
    if (!id) throw new Error("no conversation request observed");
    return id;
  };
}

/** Loads a conversation fresh, like its sidebar entry does; the reload is forced because a hash-only navigation would keep the SPA running. */
export async function openConversation(page: Page, chatId: string): Promise<void> {
  await page.goto(`/#/chat?chatId=${chatId}`);
  await page.reload();
  await expectCanvasOpen(page);
}
