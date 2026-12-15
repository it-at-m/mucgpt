import { expect, test } from "../fixtures";

import { routeImage } from "../markdown-helpers";

import {
  askCanvasContentTurn,
  canvasPanel,
  newPlainChat,
  downloadBytes,
  editorImage,
  imagePlaceholder,
  EXPORT_EXCEL,
  EXPORT_MD,
  EXPORT_PDF,
  EXPORT_WORD,
  runExport,
  waitForChatRename
} from "./helpers";

test.describe("canvas export", () => {
  test("markdown export downloads the canvas content under the chat title", async ({ page, llm }) => {
    await newPlainChat(page);
    const shortId = await askCanvasContentTurn(
      llm,
      page,
      "Schreibe die Einkaufsliste in den Canvas",
      "# Einkaufsliste\n\n- Äpfel\n- Birnen\n\nDamit ist der Einkauf geplant.",
      "Die Einkaufsliste steht im Canvas.",
      "Einkaufsliste"
    );
    await waitForChatRename(page, shortId!);

    const download = await runExport(page, EXPORT_MD);
    expect(download.suggestedFilename()).toBe(`${shortId} Einkaufsliste.md`);
    const content = (await downloadBytes(download)).toString("utf8");
    expect(content).toContain("# Einkaufsliste");
    expect(content).toContain("- Äpfel");
    expect(content).toContain("Damit ist der Einkauf geplant.");

    await expect(page.getByText(`Export erstellt – '${shortId} Einkaufsliste.md' wurde in deine Downloads gespeichert.`).first()).toBeVisible();
  });

  test("Markdown export keeps approved image syntax and degrades rejected and pending images to text", async ({ page, llm }) => {
    const approvedUrl = "https://pics.example.com/approved.png";
    const rejectedUrl = "https://pics.example.com/rejected.png";
    const pendingUrl = "https://pics.example.com/pending.png";
    const approvedRequests = await routeImage(page, /approved\.png/);
    const rejectedRequests = await routeImage(page, /rejected\.png/);
    const pendingRequests = await routeImage(page, /pending\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Bildbericht in den Canvas",
      `# Bildbericht\n\n![Freigegeben](${approvedUrl})\n\n![Abgelehnt](${rejectedUrl})\n\n![Ausstehend](${pendingUrl})`,
      "Der Bildbericht steht im Canvas."
    );

    await imagePlaceholder(page).filter({ hasText: `Freigegeben (${approvedUrl})` }).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Freigegeben")).toBeVisible();
    await expect.poll(() => approvedRequests.urls).toEqual([approvedUrl]);
    await imagePlaceholder(page).filter({ hasText: `Abgelehnt (${rejectedUrl})` }).getByRole("button", { name: "Nicht anzeigen" }).click();
    await expect(canvasPanel(page).getByText(`Abgelehnt (${rejectedUrl})`, { exact: true })).toBeVisible();
    await expect(editorImage(page, "Abgelehnt")).toHaveCount(0);
    await expect(imagePlaceholder(page).filter({ hasText: `Ausstehend (${pendingUrl})` })).toBeVisible();
    expect(rejectedRequests.urls).toEqual([]);
    expect(pendingRequests.urls).toEqual([]);

    const download = await runExport(page, EXPORT_MD);
    const content = (await downloadBytes(download)).toString("utf8");
    expect(content).toContain(`![Freigegeben](${approvedUrl})`);
    expect(content).not.toContain(`![Abgelehnt](${rejectedUrl})`);
    expect(content).not.toContain(`![Ausstehend](${pendingUrl})`);
    expect(content).toContain(`Abgelehnt (${rejectedUrl})`);
    expect(content).toContain(`Ausstehend (${pendingUrl})`);
    expect(approvedRequests.urls).toEqual([approvedUrl]);
    expect(rejectedRequests.urls).toEqual([]);
    expect(pendingRequests.urls).toEqual([]);
  });

  test("PDF, Word and Excel exports download converted files with success feedback", async ({ page, llm }) => {
    await newPlainChat(page);
    const shortId = await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Tourplan in den Canvas",
      "# Tourplan\n\nTag eins beginnt mit einer Stadtführung.",
      "Der Tourplan steht im Canvas.",
      "Tourplan"
    );
    await waitForChatRename(page, shortId!);

    for (const [item, extension, magic] of [
      [EXPORT_PDF, "pdf", "%PDF"],
      [EXPORT_WORD, "docx", "PK"],
      [EXPORT_EXCEL, "xlsx", "PK"]
    ] as const) {
      const download = await runExport(page, item);
      expect(download.suggestedFilename()).toBe(`${shortId} Tourplan.${extension}`);
      const bytes = await downloadBytes(download);
      expect(bytes.subarray(0, magic.length).toString("latin1")).toBe(magic);
    }

    await expect(page.getByText(`Export erstellt – '${shortId} Tourplan.xlsx' wurde in deine Downloads gespeichert.`).first()).toBeVisible();
  });

  test("an approved image is embedded into the PDF export without failure warnings", async ({ page, llm }) => {
    await newPlainChat(page);
    const requests = await routeImage(page, /gebaeude\.png/);
    const shortId = await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Gebäudeführungs-Canvas",
      "Rundgang\n\n![Gebäude](https://pics.example.com/gebaeude.png)\n\nDer Rundgang startet am Haupteingang.",
      "Der Rundgang steht im Canvas.",
      "Gebäuderundgang"
    );
    await waitForChatRename(page, shortId!);

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Gebäude")).toBeVisible();
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/gebaeude.png"]);

    const download = await runExport(page, EXPORT_PDF);
    expect(download.suggestedFilename()).toBe(`${shortId} Gebäuderundgang.pdf`);
    const bytes = await downloadBytes(download);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");

    await expect(page.getByText("Einige Bilder fehlen im Export")).toHaveCount(0);
    await expect(page.getByText(`Export erstellt – '${shortId} Gebäuderundgang.pdf' wurde in deine Downloads gespeichert.`).first()).toBeVisible();
  });

  test("backend failure-count headers appear as the corresponding warning categories and counts", async ({ page, llm }) => {
    await page.route("**/api/backend/v1/export", async route => {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          "x-mucgpt-image-embed-failures": "forbidden=2,unsupported=3,too_large=4,error=5"
        }
      });
    });
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Exportbericht in den Canvas",
      "# Exportbericht\n\nDer Bericht enthält keine Bilder.",
      "Der Exportbericht steht im Canvas."
    );

    const download = await runExport(page, EXPORT_PDF);
    expect((await downloadBytes(download)).subarray(0, 4).toString("latin1")).toBe("%PDF");
    await expect(page.getByText(`Einige Bilder fehlen im Export '${download.suggestedFilename()}'`, { exact: true }).first()).toBeVisible();
    for (const message of [
      "2 Bilder durften nicht automatisch heruntergeladen werden",
      "3 Bilder haben einen in diesem Export nicht unterstützten Dateityp",
      "4 Bilder sind für den Export zu groß",
      "5 Bild-URLs konnten wegen eines Fehlers nicht heruntergeladen werden"
    ]) {
      await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
    }
  });

  test("an approved image the browser cannot fetch degrades with a failure warning", async ({ page, llm }) => {
    await newPlainChat(page);
    await routeImage(page, /wetterkarte\.png/, { abort: true });
    const shortId = await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Berichts-Canvas",
      "Bericht\n\n![Wetterkarte](https://pics.example.com/wetterkarte.png)\n\nDie Prognose bleibt stabil.",
      "Der Bericht steht im Canvas.",
      "Wetterbericht"
    );
    await waitForChatRename(page, shortId!);

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(canvasPanel(page).getByText("Wetterkarte (https://pics.example.com/wetterkarte.png)")).toBeVisible();

    const download = await runExport(page, EXPORT_PDF);
    expect(download.suggestedFilename()).toBe(`${shortId} Wetterbericht.pdf`);

    await expect(page.getByText(`Einige Bilder fehlen im Export '${shortId} Wetterbericht.pdf'`).first()).toBeVisible();
    await expect(page.getByText("1 Bild durfte nicht automatisch heruntergeladen werden").first()).toBeVisible();
  });
});
