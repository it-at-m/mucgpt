import { expect, test } from "../fixtures";

import {
  askCanvasContentTurn,
  canvasPanel,
  newPlainChat,
  downloadBytes,
  editorImage,
  EXPORT_EXCEL,
  EXPORT_MD,
  EXPORT_PDF,
  EXPORT_WORD,
  routeImage,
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
