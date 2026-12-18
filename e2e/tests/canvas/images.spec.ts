import { expect, test } from "../fixtures";

import { routeImage, TEST_IMAGE_PNG } from "../markdown-helpers";

import {
  askCanvasContentTurn,
  canvasEditor,
  canvasPanel,
  captureConversationId,
  conversationIdFrom,
  editorImage,
  imagePlaceholder,
  newPlainChat,
  openConversation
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
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/siegel.png"]);

    // the decision is stored with the conversation; load it fresh like its sidebar entry does
    const decisionResponse = await decisionPut;
    expect(decisionResponse.ok()).toBe(true);
    const chatId = conversationIdFrom(decisionResponse.url());
    await openConversation(page, chatId);

    // the fresh load re-fetched the approved image: the reload really happened
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/siegel.png", "https://pics.example.com/siegel.png"]);
    await expect(editorImage(page, "Campingsiegel")).toBeVisible();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
  });

  test("rejecting an image collapses the placeholder to its muted text and the rejection persists", async ({ page, llm }) => {
    await newPlainChat(page);
    const requests = await routeImage(page, /badge\.png/);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Badge-Canvas",
      "Info\n\n![Qualitätsbadge](https://pics.example.com/badge.png)",
      "Das Badge liegt im Canvas."
    );

    await expect(imagePlaceholder(page)).toBeVisible();
    expect(requests.urls).toEqual([]);

    const rejectionPut = page.waitForResponse(response => response.url().includes("/approved-images") && response.request().method() === "PUT");
    await canvasPanel(page).getByRole("button", { name: "Nicht anzeigen" }).click();
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText("Qualitätsbadge (https://pics.example.com/badge.png)");
    await expect(editorImage(page, "Qualitätsbadge")).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    expect(requests.urls).toEqual([]);

    // the decision is stored with the conversation; load it fresh like its sidebar entry does
    const rejectionResponse = await rejectionPut;
    expect(rejectionResponse.ok()).toBe(true);
    const chatId = conversationIdFrom(rejectionResponse.url());
    await openConversation(page, chatId);

    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasEditor(page)).toContainText("Qualitätsbadge (https://pics.example.com/badge.png)");
    await expect(editorImage(page, "Qualitätsbadge")).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    expect(requests.urls).toEqual([]);
  });

  test("userinfo, exfiltration parameters and fragments are stripped from the displayed and fetched image URL", async ({ page, llm }) => {
    const requests = await routeImage(page, /pixel\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Mess-Canvas",
      "Messung\n\n![Tracking-Pixel](https://nutzer:geheim@pics.example.com/pixel.png?exfil=geheim&uid=42#tracking)",
      "Der MessText steht im Canvas."
    );

    const placeholder = imagePlaceholder(page);
    await expect(placeholder.getByText("Tracking-Pixel (https://pics.example.com/pixel.png)", { exact: true })).toBeVisible();
    expect(requests.urls).toEqual([]);

    await canvasPanel(page).getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Tracking-Pixel")).toBeVisible();
    await expect(editorImage(page, "Tracking-Pixel")).toHaveAttribute("src", "https://pics.example.com/pixel.png");
    // the fetched address is the sanitized one: the covert channel never leaves the page
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/pixel.png"]);
  });

  test("blocked image destinations degrade to inert plain text", async ({ page, llm }) => {
    const scriptUrl = "javascript:alert(1)";
    const dataUrl = `data:image/png;base64,${TEST_IMAGE_PNG.toString("base64")}`;
    const dialogs: string[] = [];
    page.on("dialog", async dialog => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    await page.addInitScript(blockedSources => {
      const state = window as Window & { blockedImageSources?: string[] };
      const sources: string[] = [];
      state.blockedImageSources = sources;
      const recordSource = (source: string | null) => {
        if (source && blockedSources.includes(source)) sources.push(source);
      };
      const inspect = (node: Node) => {
        if (!(node instanceof Element)) return;
        if (node instanceof HTMLImageElement) recordSource(node.getAttribute("src"));
        node.querySelectorAll("img").forEach(image => recordSource(image.getAttribute("src")));
      };
      new MutationObserver(records => {
        for (const record of records) {
          if (record.type === "attributes" && record.target instanceof HTMLImageElement) {
            recordSource(record.oldValue);
            recordSource(record.target.getAttribute("src"));
          }
          record.addedNodes.forEach(inspect);
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"], attributeOldValue: true });
    }, [scriptUrl, dataUrl]);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Warn-Canvas",
      `Warnung\n\n![Skript](${scriptUrl}) und ![Daten](${dataUrl})`,
      "Die Warnung steht im Canvas."
    );

    await expect(canvasEditor(page)).toContainText(`Skript (${scriptUrl})`);
    await expect(canvasEditor(page)).toContainText(`Daten (${dataUrl})`);
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(editorImage(page, "Skript")).toHaveCount(0);
    await expect(editorImage(page, "Daten")).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    expect(dialogs).toEqual([]);
    const blockedImageSources = await page.evaluate(() => (window as Window & { blockedImageSources?: string[] }).blockedImageSources);
    expect(blockedImageSources).toEqual([]);
  });

  test("allowlisted images load automatically with their query string and fragment intact", async ({ page, llm }) => {
    const requests = await routeImage(page, /logo\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Auftakt-Canvas",
      "Auftakt\n\n![Stadtwappen](https://img.freigegeben.de/logo.png?v=2&stamp=7#tracking)",
      "Der Auftakt steht im Canvas."
    );

    await expect(editorImage(page, "Stadtwappen")).toBeVisible();
    await expect(editorImage(page, "Stadtwappen")).toHaveAttribute("src", "https://img.freigegeben.de/logo.png?v=2&stamp=7#tracking");
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual(["https://img.freigegeben.de/logo.png?v=2&stamp=7"]);
  });

  test("an allowlisted image with userinfo loads automatically after sanitization, including after reload", async ({ page, llm }) => {
    const originalUrl = "https://nutzer:geheim@img.freigegeben.de/restricted.png?exfil=geheim&uid=42#tracking";
    const sanitizedUrl = "https://img.freigegeben.de/restricted.png";
    const getChatId = await captureConversationId(page);
    const requests = await routeImage(page, /restricted\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Bildquellen-Canvas",
      `Bildquelle\n\n![Geschützte Quelle](${originalUrl})`,
      "Die Bildquelle steht im Canvas."
    );

    await expect(editorImage(page, "Geschützte Quelle")).toBeVisible();
    await expect(editorImage(page, "Geschützte Quelle")).toHaveAttribute("src", sanitizedUrl);
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual([sanitizedUrl]);

    await openConversation(page, getChatId());
    await expect(editorImage(page, "Geschützte Quelle")).toBeVisible();
    await expect(editorImage(page, "Geschützte Quelle")).toHaveAttribute("src", sanitizedUrl);
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect(canvasPanel(page).getByRole("button", { name: "Bild anzeigen" })).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual([sanitizedUrl, sanitizedUrl]);
  });

  test("an allowlisted host with a non-default port requires approval before and after reload", async ({ page, llm }) => {
    const originalUrl = "https://img.freigegeben.de:8443/restricted.png?exfil=geheim&uid=42#tracking";
    const sanitizedUrl = "https://img.freigegeben.de:8443/restricted.png";
    const getChatId = await captureConversationId(page);
    const requests = await routeImage(page, /restricted\.png/);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Bildquellen-Canvas",
      `Bildquelle\n\n![Geschützte Quelle](${originalUrl})`,
      "Die Bildquelle steht im Canvas."
    );

    const placeholder = imagePlaceholder(page);
    await expect(placeholder.getByText(`Geschützte Quelle (${sanitizedUrl})`, { exact: true })).toBeVisible();
    await expect(placeholder.getByRole("button", { name: "Bild anzeigen" })).toBeVisible();
    await expect(placeholder.getByRole("button", { name: "Nicht anzeigen" })).toBeVisible();
    await expect(editorImage(page, "Geschützte Quelle")).toHaveCount(0);
    expect(requests.urls).toEqual([]);

    await openConversation(page, getChatId());
    await expect(placeholder.getByText(`Geschützte Quelle (${sanitizedUrl})`, { exact: true })).toBeVisible();
    await expect(placeholder.getByRole("button", { name: "Bild anzeigen" })).toBeVisible();
    await expect(placeholder.getByRole("button", { name: "Nicht anzeigen" })).toBeVisible();
    await expect(editorImage(page, "Geschützte Quelle")).toHaveCount(0);
    expect(requests.urls).toEqual([]);

    await placeholder.getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(editorImage(page, "Geschützte Quelle")).toBeVisible();
    await expect(editorImage(page, "Geschützte Quelle")).toHaveAttribute("src", sanitizedUrl);
    await expect(imagePlaceholder(page)).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual([sanitizedUrl]);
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
