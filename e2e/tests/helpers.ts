import type { Page } from "@playwright/test";

const COMPOSER_PLACEHOLDER = "Stelle eine Frage oder lade ein Dokument hoch";

export async function sendChatMessage(page: Page, message: string): Promise<void> {
  const composer = page.getByPlaceholder(COMPOSER_PLACEHOLDER);
  await composer.fill(message);
  await composer.press("Enter");
}
