import { expect, type Page } from "@playwright/test";

export const DOCUMENTS_URL = "/api/backend/v1/documents";
export const CHAT_URL = "/api/backend/v1/chat/v2/completions";

export async function loginAs(page: Page, username: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Username or email", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill("mucgpt");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();

  const consent = page.getByRole("button", { name: "Zustimmen", exact: true });
  await consent.click();

  const whatsNew = page.getByRole("heading", { name: "Was gibt's Neues?" });
  const greeting = page.getByRole("main").getByRole("heading", { level: 2 }).first();
  const switcherHint = page.getByRole("dialog", { name: "Neu: Assistent direkt hier wählen" });
  await expect(whatsNew.or(greeting).or(switcherHint).first()).toBeVisible();
  if (await whatsNew.isVisible()) {
    await page.getByRole("button", { name: "Schließen", exact: true }).click();
  }
  await expect(switcherHint).toBeVisible();
  await switcherHint.getByRole("button", { name: "Verstanden" }).click();
  await expect(switcherHint).toBeHidden();
  await expect(greeting).toBeVisible();
  await expect(page.getByRole("button", { name: "Neuen Chat starten" })).toBeVisible();
}

export async function uploadAndConfirmDocument(page: Page, filename: string, text: string): Promise<string> {
  const xsrfToken = await csrfToken(page);
  const upload = await page.request.post(DOCUMENTS_URL, {
    multipart: {
      file: { name: filename, mimeType: "text/plain", buffer: Buffer.from(text) }
    },
    headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
  });
  await expectApiStatus(upload, 202);
  const pending = (await upload.json()) as { id: string };

  try {
    const review = await page.request.post(`${DOCUMENTS_URL}/${pending.id}/review`, {
      headers: jsonHeaders(xsrfToken)
    });
    await expectApiStatus(review, 200);
    const snapshot = (await review.json()) as { revision: string };

    const confirmed = await page.request.post(`${DOCUMENTS_URL}/${pending.id}/review/confirm`, {
      data: JSON.stringify({ revision: snapshot.revision }),
      headers: jsonHeaders(xsrfToken)
    });
    await expectApiStatus(confirmed, 200);
    return pending.id;
  } catch (error) {
    try {
      await deleteDocument(page, pending.id);
    } catch (cleanupError) {
      const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      console.warn(`[document-cleanup] failed to delete pending document ${pending.id}: ${detail}`);
    }
    throw error;
  }
}

export async function sendDocumentChat(
  page: Page,
  llmMessage: string,
  conversationId: string,
  documentIds: string[]
) {
  const xsrfToken = await csrfToken(page);
  return page.request.post(CHAT_URL, {
    data: JSON.stringify({
      model: "mock-model",
      messages: [{ role: "user", content: llmMessage }],
      conversation_id: conversationId,
      document_ids: documentIds,
      persist: true,
      creativity: "low"
    }),
    headers: jsonHeaders(xsrfToken),
    timeout: 45_000
  });
}

export async function deleteDocument(page: Page, documentId: string): Promise<void> {
  const xsrfToken = await csrfToken(page);
  const response = await page.request.delete(`${DOCUMENTS_URL}/${documentId}`, {
    headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
  });
  expect([204, 404]).toContain(response.status());
}

export async function deleteConversation(page: Page, conversationId: string): Promise<void> {
  const xsrfToken = await csrfToken(page);
  const response = await page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
    headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
  });
  expect([204, 404]).toContain(response.status());
}

export async function csrfToken(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
}

function jsonHeaders(xsrfToken: string | undefined): Record<string, string> {
  return {
    "content-type": "application/json",
    ...(xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : {})
  };
}

async function expectApiStatus(response: import("@playwright/test").APIResponse, status: number): Promise<void> {
  if (response.status() !== status) {
    throw new Error(`Expected API status ${status}, got ${response.status()}: ${await response.text()}`);
  }
}
