import type { Locator, Page } from "@playwright/test";

import { expect, test, TURN_TIMEOUT, waitForTurnComplete, type RecordedRequest } from "../fixtures";
import { chatMessage } from "../markdown-helpers";

// Distinctive sentence from agent/prompt_pool/skills/brainstorming.md; the
// e2e stack runs without Langfuse, so the shipped local prompt is injected.
const SKILL_PROMPT_MARKER = "Avoid generic filler nodes";
const FENCE_TAG = "mucgptbrainstorming";

const QUESTION = "Erstelle eine Mindmap zur nachhaltigen Mobilität.";
const FOLLOW_UP = "Ergänze die Mindmap um den Nahverkehr.";

const MINDMAP_ANSWER = [
  "Hier ist die Mindmap:",
  "",
  "```" + FENCE_TAG,
  "# Nachhaltige Mobilität",
  "## Verkehrsmittel",
  "- Fahrrad",
  "- Bus und Bahn",
  "```",
].join("\n");

const MINDMAP_FOLLOW_UP = [
  "Hier ist die ergänzte Mindmap:",
  "",
  "```" + FENCE_TAG,
  "# Nachhaltige Mobilität",
  "## Verkehrsmittel",
  "### Nahverkehr",
  "- S-Bahn",
  "- Tram",
  "### Individualverkehr",
  "- Fahrrad",
  "- Bus und Bahn",
  "```",
].join("\n");

const systemContents = (call: RecordedRequest): string[] =>
  call.messages.flatMap(message => (message.role === "system" && typeof message.content === "string" ? [message.content] : []));

const toolNames = (call: RecordedRequest): string[] => call.tools.flatMap(tool => (tool.function?.name ? [tool.function.name] : []));

const toolMenuTrigger = (page: Page): Locator => page.getByRole("button", { name: "Werkzeuge auswählen" });
const brainstormCheckbox = (page: Page): Locator => page.getByRole("menuitemcheckbox", { name: "Brainstorming" });

async function openToolMenu(page: Page): Promise<void> {
  await toolMenuTrigger(page).click();
  await expect(brainstormCheckbox(page)).toBeVisible();
}

/** Asserts the assistant message renders the mindmap fragment instead of a code block. */
async function expectMindmapFragment(page: Page, index: number, probe: string): Promise<void> {
  const message = chatMessage(page, "assistant", index);
  const map = message.locator("svg#markmap");
  await expect(map).toBeVisible({ timeout: TURN_TIMEOUT });
  await expect(map).toContainText(probe);
  await expect(message).not.toContainText(FENCE_TAG);
}

test("enabled Brainstorming skill injects its prompt on every call and renders the mindmap", async ({ page, llm }) => {
  await llm.expectChatTurn(QUESTION, { answer: MINDMAP_ANSWER });
  await llm.expectChatTurn(FOLLOW_UP, { answer: MINDMAP_FOLLOW_UP });

  await page.goto("/");
  await openToolMenu(page);
  await expect(brainstormCheckbox(page)).toHaveAttribute("aria-checked", "false");
  await brainstormCheckbox(page).click();
  await expect(brainstormCheckbox(page)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  const enabledTrigger = page.getByRole("button", { name: "Aktive Werkzeuge: Brainstorming" });
  await expect(enabledTrigger).toBeVisible();
  await expect(enabledTrigger).toHaveText("1");

  await llm.send(page, QUESTION);
  await expectMindmapFragment(page, 1, "Verkehrsmittel");
  await waitForTurnComplete(page);

  // a second turn in the persisted chat keeps the injection to exactly one
  // system message per call (it must not leak into the stored conversation)
  await llm.send(page, FOLLOW_UP);
  await expectMindmapFragment(page, 2, "Nahverkehr");
  await waitForTurnComplete(page);

  for (const question of [QUESTION, FOLLOW_UP]) {
    const calls = await llm.requestFor(question);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      const injected = systemContents(call).filter(content => content.includes(SKILL_PROMPT_MARKER));
      expect(injected).toHaveLength(1);
      expect(toolNames(call)).not.toContain("Brainstorming");
    }
  }
});

test("disabled Brainstorming skill renders the mindmap without injecting its prompt", async ({ page, llm }) => {
  await llm.expectChatTurn(QUESTION, { answer: MINDMAP_ANSWER });

  await page.goto("/");
  await openToolMenu(page);
  await expect(brainstormCheckbox(page)).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(toolMenuTrigger(page)).toHaveText("Werkzeuge");

  await llm.send(page, QUESTION);
  await expectMindmapFragment(page, 1, "Verkehrsmittel");
  await waitForTurnComplete(page);

  for (const call of await llm.requestFor(QUESTION)) {
    for (const content of systemContents(call)) {
      expect(content).not.toContain(SKILL_PROMPT_MARKER);
    }
    expect(toolNames(call)).not.toContain("Brainstorming");
  }
});
