import { expect, test } from "../fixtures";

import {
  askCanvasContentTurn,
  canvasEditor,
  canvasPanel,
  conversationIdFrom,
  editorImage,
  imagePlaceholder,
  newPlainChat,
  openConversation,
  routeImage
} from "./helpers";

test.describe("canvas image policy", () => {
  test("agent-written image shows the approval placeholder; approving renders it and the decision persists", async ({ page, llm }) => {
    await newPlainChat(page);
    const requests = await routeImage(page, /siegel\.png/);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Camping-Siegel-Canvas",
      "Camping\n\n![Campingsiegel](https://pics.example.com/siegel.png)",
      "Das Siegel liegt im Canvas."
    );

    const placeholder = imagePlaceholder(page);
    await expect(placeholder).toBeVisible();
    await expect(placeholder).toContainText("Campingsiegel (https://pics.example.com/siegel.png)");
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toBeVisible();
    await expect(canvasPanel(page).getByRole("button", { name: "Nicht anzeigen" })).toBeVisible();
    // nothing is fetched before an explicit approval
    expect(requests.urls).toEqual([]);

    const decisionPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Campingsiegel")).toBeVisible();
    expect(requests.urls).toEqual(["https://pics.example.com/siegel.png"]);

    // the decision is stored with the conversation; load it fresh like its sidebar entry does
    const chatId = conversationIdFrom((await decisionPut).url());
    await openConversation(page, chatId);

    // the fresh load re-fetched the approved image: the reload really happened
    expect(requests.urls).toEqual(["https://pics.example.com/siegel.png", "https://pics.example.com/siegel.png"]);
    await expect(editorImage(page, "Campingsiegel")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
  });

  test("rejecting an image collapses the placeholder to its muted text and the rejection persists", async ({ page, llm }) => {
    await newPlainChat(page);
    await routeImage(page, /badge\.png/);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Badge-Canvas",
      "Info\n\n![Qualitätsbadge](https://pics.example.com/badge.png)",
      "Das Badge liegt im Canvas."
    );

    const rejectionPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await canvasPanel(page).getByRole("button", { name: "Nicht anzeigen" }).click();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText("Qualitätsbadge (https://pics.example.com/badge.png)");
    await expect(editorImage(page, "Qualitätsbadge")).toHaveCount(0);

    // the decision is stored with the conversation; load it fresh like its sidebar entry does
    const chatId = conversationIdFrom((await rejectionPut).url());
    await openConversation(page, chatId);

    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText("Qualitätsbadge (https://pics.example.com/badge.png)");
    await expect(editorImage(page, "Qualitätsbadge")).toHaveCount(0);
  });

  test("exfiltration parameters are stripped from the displayed and the fetched image URL", async ({ page, llm }) => {
    const requests = await routeImage(page, /pixel\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Mess-Canvas",
      "Messung\n\n![Tracking-Pixel](https://pics.example.com/pixel.png?exfil=geheim&uid=42)",
      "Der MessText steht im Canvas."
    );

    const placeholder = imagePlaceholder(page);
    await expect(placeholder).toContainText("Tracking-Pixel (https://pics.example.com/pixel.png)");
    await expect(placeholder).not.toContainText("exfil");
    await expect(placeholder).not.toContainText("geheim");

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Tracking-Pixel")).toBeVisible();
    // the fetched address is the sanitized one: the covert channel never leaves the page
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/pixel.png"]);
  });

  test("userinfo in an image URL is stripped from the displayed and the fetched address", async ({ page, llm }) => {
    const requests = await routeImage(page, /konfiguration\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Zugangs-Canvas",
      "Zugang\n\n![Konfigurationsbild](https://nutzer:geheim@pics.example.com/konfiguration.png)",
      "Die Konfiguration liegt im Canvas."
    );

    const placeholder = imagePlaceholder(page);
    await expect(placeholder).toContainText("Konfigurationsbild (https://pics.example.com/konfiguration.png)");
    await expect(placeholder).not.toContainText("nutzer:geheim");

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Konfigurationsbild")).toBeVisible();
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/konfiguration.png"]);
  });

  test("blocked image destinations degrade to inert plain text", async ({ page, llm }) => {
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Warn-Canvas",
      "Warnung\n\n![Skript](javascript:alert(1)) und ![Daten](data:image/png;base64,AAAA)",
      "Die Warnung steht im Canvas."
    );

    await expect(canvasEditor(page)).toContainText("Skript (javascript:alert(1))");
    await expect(canvasEditor(page)).toContainText("Daten (data:image/png;base64,AAAA)");
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(editorImage(page, "Skript")).toHaveCount(0);
    await expect(editorImage(page, "Daten")).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
  });

  test("allowlisted images load automatically with their query string intact", async ({ page, llm }) => {
    const requests = await routeImage(page, /logo\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Auftakt-Canvas",
      "Auftakt\n\n![Stadtwappen](https://img.freigegeben.de/logo.png?v=2&stamp=7)",
      "Der Auftakt steht im Canvas."
    );

    await expect(editorImage(page, "Stadtwappen")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual(["https://img.freigegeben.de/logo.png?v=2&stamp=7"]);
  });

  test("an approved image whose fetch fails degrades to its address text and reports once", async ({ page, llm }) => {
    await routeImage(page, /kaputt\.png/, { abort: true });
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Berichts-Canvas",
      "Bericht\n\n![Wetterkarte](https://pics.example.com/kaputt.png)",
      "Die Karte liegt im Canvas."
    );

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(canvasEditor(page)).toContainText("Wetterkarte (https://pics.example.com/kaputt.png)");
    await expect(editorImage(page, "Wetterkarte")).toHaveCount(0);
    await expect(page.getByText("Das Bild konnte nicht angezeigt werden").first()).toBeVisible();
  });
});
