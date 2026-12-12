import type { Page } from "@playwright/test";

import type { Locator } from "@playwright/test";

import { expect, test, type FakeLLM } from "../fixtures";

import {
  askCanvasEditTurn,
  askCanvasWriteTurn,
  canvasEditor,
  closeVersionsDrawer,
  expectNoReviewBanner,
  expectPendingCount,
  newPlainChat,
  openVersionsDrawer,
  versionEntry
} from "./helpers";

const DIFF_CAPTION = "Unterschied zum aktuellen Text";
const NO_DIFF_CAPTION = "Kein Unterschied zum aktuellen Text";

// The drawer diffs the current document towards the stored revision: insert
// marks carry the revision's words, delete marks the current document's words.
const wordMark = (entry: Locator, kind: "insert" | "delete", index = 0): Locator =>
  entry.locator(`[data-canvas-diff-word='${kind}']`).nth(index);

test.describe("canvas review rounds", () => {
  /** Baseline canvas_write turn plus a 4-edit canvas_edit turn, leaving 4 pending changes. */
  async function openReviewedCanvasChat(page: Page, llm: FakeLLM): Promise<void> {
    await newPlainChat(page);
    await askCanvasWriteTurn(llm, page);
    await expect(canvasEditor(page)).toContainText("Der erste Absatz");
    await askCanvasEditTurn(llm, page);
    await expectPendingCount(page, 4);
  }

  test("accepting all agent changes via the banner keeps the new words", async ({ page, llm }) => {
    await openReviewedCanvasChat(page, llm);

    await page.getByRole("button", { name: "Alle übernehmen" }).click();
    await expectNoReviewBanner(page);
    for (const word of ["Birnen", "Täler", "Seen", "Monde"]) {
      await expect(canvasEditor(page)).toContainText(word);
    }
    for (const word of ["Äpfel", "Berge", "Flüsse", "Sterne"]) {
      await expect(canvasEditor(page)).not.toContainText(word);
    }

    await openVersionsDrawer(page);
    const before = versionEntry(page, "Vor Agent-Änderung");
    await expect(before).toContainText(DIFF_CAPTION);
    await expect(wordMark(before, "insert")).toContainText("Äpfel");
    await expect(wordMark(before, "delete")).toContainText("Birnen");
    const after = versionEntry(page, "Nach Agent-Änderung");
    await expect(after).toContainText(NO_DIFF_CAPTION);
  });

  test("rejecting all agent changes via the banner restores the old words", async ({ page, llm }) => {
    await openReviewedCanvasChat(page, llm);

    await page.getByRole("button", { name: "Alle ablehnen" }).click();
    await expectNoReviewBanner(page);
    for (const word of ["Äpfel", "Berge", "Flüsse", "Sterne"]) {
      await expect(canvasEditor(page)).toContainText(word);
    }
    for (const word of ["Birnen", "Täler", "Seen", "Monde"]) {
      await expect(canvasEditor(page)).not.toContainText(word);
    }

    await openVersionsDrawer(page);
    const before = versionEntry(page, "Vor Agent-Änderung");
    await expect(before).toContainText(NO_DIFF_CAPTION);
    const after = versionEntry(page, "Nach Agent-Änderung");
    await expect(after).toContainText(DIFF_CAPTION);
    await expect(wordMark(after, "insert")).toContainText("Birnen");
    await expect(wordMark(after, "delete")).toContainText("Äpfel");
  });

  test("per-change controls accept and reject independently", async ({ page, llm }) => {
    await openReviewedCanvasChat(page, llm);

    const acceptMarks = page.locator("[data-canvas-review-action='accept']");
    const rejectMarks = page.locator("[data-canvas-review-action='reject']");

    await acceptMarks.first().click();
    await expectPendingCount(page, 3);
    await page.getByRole("button", { name: /^Neuen Text übernehmen/ }).first().click();
    await expectPendingCount(page, 2);
    await rejectMarks.first().click();
    await expectPendingCount(page, 1);
    await page.getByRole("button", { name: /^Alten Text behalten/ }).first().click();
    await expectNoReviewBanner(page);

    // changes resolve in document order: first two accepted, last two rejected
    await expect(canvasEditor(page)).toContainText("Der erste Absatz spricht über Birnen");
    await expect(canvasEditor(page)).toContainText("Der zweite Absatz zeigt auf Täler");
    await expect(canvasEditor(page)).toContainText("Der dritte Absatz verbindet Flüsse");
    await expect(canvasEditor(page)).toContainText("Der vierte Absatz zählt Sterne");
    await expect(canvasEditor(page)).not.toContainText("Äpfel");
    await expect(canvasEditor(page)).not.toContainText("Berge");
    await expect(canvasEditor(page)).not.toContainText("Seen");
    await expect(canvasEditor(page)).not.toContainText("Monde");

    await openVersionsDrawer(page);
    const before = versionEntry(page, "Vor Agent-Änderung");
    await expect(before).toContainText(DIFF_CAPTION);
    await expect(wordMark(before, "insert", 0)).toContainText("Äpfel");
    await expect(wordMark(before, "delete", 0)).toContainText("Birnen");
    await expect(wordMark(before, "insert", 1)).toContainText("Berge");
    await expect(wordMark(before, "delete", 1)).toContainText("Täler");
    const after = versionEntry(page, "Nach Agent-Änderung");
    await expect(after).toContainText(DIFF_CAPTION);
    await expect(wordMark(after, "insert", 0)).toContainText("Seen");
    await expect(wordMark(after, "delete", 0)).toContainText("Flüsse");
    await expect(wordMark(after, "insert", 1)).toContainText("Monde");
    await expect(wordMark(after, "delete", 1)).toContainText("Sterne");
  });

  test("restoring the pre-edit version reopens the review against the previous text", async ({ page, llm }) => {
    await openReviewedCanvasChat(page, llm);

    await page.getByRole("button", { name: "Alle übernehmen" }).click();
    await expectNoReviewBanner(page);

    await openVersionsDrawer(page);
    await versionEntry(page, "Vor Agent-Änderung").getByRole("button", { name: "Wiederherstellen" }).click();
    await closeVersionsDrawer(page);

    await expectPendingCount(page, 4);
    await page.getByRole("button", { name: "Alle übernehmen" }).click();
    await expectNoReviewBanner(page);
    for (const word of ["Äpfel", "Berge", "Flüsse", "Sterne"]) {
      await expect(canvasEditor(page)).toContainText(word);
    }
    for (const word of ["Birnen", "Täler", "Seen", "Monde"]) {
      await expect(canvasEditor(page)).not.toContainText(word);
    }

    await openVersionsDrawer(page);
    await expect(versionEntry(page, "Wiederhergestellt")).toContainText(NO_DIFF_CAPTION);
    const restoredAgainst = versionEntry(page, "Vor Wiederherstellung");
    await expect(restoredAgainst).toContainText(DIFF_CAPTION);
    await expect(wordMark(restoredAgainst, "insert")).toContainText("Birnen");
    await expect(versionEntry(page, "Nach Agent-Änderung")).toHaveCount(0);
    await expect(versionEntry(page, "Vor Agent-Änderung")).toContainText(NO_DIFF_CAPTION);
    await closeVersionsDrawer(page);
  });
});
