import type { Page } from "@playwright/test";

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

    await openVersionsDrawer(page);
    await expect(versionEntry(page, "Vor Agent-Änderung")).toBeVisible();
    await expect(versionEntry(page, "Nach Agent-Änderung")).toBeVisible();
    await expect(page.getByText("Unterschied zum aktuellen Text", { exact: true })).toBeVisible();
    await expect(page.locator("[data-canvas-diff-word='insert']").first()).toBeVisible();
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
    await expect(versionEntry(page, "Vor Agent-Änderung")).toBeVisible();
    await expect(versionEntry(page, "Nach Agent-Änderung")).toBeVisible();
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
    await expect(canvasEditor(page)).not.toContainText("Monde");

    await openVersionsDrawer(page);
    await expect(versionEntry(page, "Vor Agent-Änderung")).toBeVisible();
    await expect(versionEntry(page, "Nach Agent-Änderung")).toBeVisible();
    await expect(page.locator("[data-canvas-diff-word]").first()).toBeVisible();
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
  });
});
