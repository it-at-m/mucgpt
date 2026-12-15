import { expect, test } from "../fixtures";

import {
  askCanvasContentTurn,
  canvasEditor,
  canvasLink,
  captureConversationId,
  expectExternalLinkDialog,
  externalLinkDialog,
  newPlainChat,
  openConversation
} from "./helpers";

const RAW_URL = "https://extern.example.com/verzeichnis?token=abc&user=1#inhalt";
const SANITIZED_URL = "https://extern.example.com/verzeichnis";

test.beforeEach(async ({ page }) => {
  // The popup targets are fictional hosts; fulfill their navigation locally so
  // the opened tab really loads at the asserted URL (and the sandboxed stack
  // never resolves them).
  await page.context().route(/^https:\/\/(extern\.example\.com|intern\.freigegeben\.de)(?::8443)?\//, route =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body></body></html>" })
  );
});

test.describe("canvas link policy", () => {
  test("foreign links render as description (url) text; only the click target is sanitized", async ({ page, llm }) => {
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Quellen-Canvas",
      `Quellen\n\n[Amtliche Seite](${RAW_URL})`,
      "Die Quelle liegt im Canvas."
    );

    await expect(canvasEditor(page)).toContainText(`Amtliche Seite (${RAW_URL})`);
    await expect(canvasLink(page, RAW_URL)).toHaveAttribute("href", SANITIZED_URL);
  });

  test("activating a foreign link asks for confirmation and cancel opens nothing", async ({ page, llm }) => {
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Quellen-Canvas",
      `Quellen\n\n[Amtliche Seite](${RAW_URL})`,
      "Die Quelle liegt im Canvas."
    );

    await canvasLink(page, RAW_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);

    await externalLinkDialog(page).getByRole("button", { name: "Abbrechen" }).click();
    await expect(externalLinkDialog(page)).toBeHidden();
    const popup = await page.context().waitForEvent("page", { timeout: 2_000 }).catch(() => null);
    expect(popup).toBeNull();
  });

  test("a foreign link without parameters asks for confirmation without a stripping note", async ({ page, llm }) => {
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Quellen-Canvas ohne Parameter",
      `Quellen\n\n[Amtliche Seite](${SANITIZED_URL})`,
      "Die Quelle ohne Parameter liegt im Canvas."
    );

    await expect(canvasLink(page, SANITIZED_URL)).toHaveAttribute("href", SANITIZED_URL);
    await canvasLink(page, SANITIZED_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL, false);

    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(SANITIZED_URL);
  });

  test("confirming opens the sanitized target without userinfo, query or fragment", async ({ page, llm }) => {
    const rawUrl = "https://nutzer:geheim@extern.example.com/verzeichnis?token=abc&user=1#inhalt";
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Quellen-Canvas",
      `Quellen\n\n[Amtliche Seite](${rawUrl})`,
      "Die Quelle liegt im Canvas."
    );

    await expect(canvasEditor(page)).toContainText(`Amtliche Seite (${rawUrl})`);
    await expect(canvasLink(page, rawUrl)).toHaveAttribute("href", SANITIZED_URL);
    await canvasLink(page, rawUrl).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
    await expect(externalLinkDialog(page)).not.toContainText("nutzer:geheim");
    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(SANITIZED_URL);
  });

  test("the session remember option skips further confirmations until the next reload", async ({ page, llm }) => {
    const getChatId = await captureConversationId(page);
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Quellen-Canvas",
      `Quellen\n\n[Amtliche Seite](${RAW_URL})`,
      "Die Quelle liegt im Canvas."
    );

    await canvasLink(page, RAW_URL).click();
    await externalLinkDialog(page).getByText("Für diese URL nicht mehr fragen (diese Sitzung)").click();
    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(SANITIZED_URL);

    // the same URL opens directly now, without the dialog
    const [second] = await Promise.all([page.context().waitForEvent("page"), canvasLink(page, RAW_URL).click()]);
    await expect(second).toHaveURL(SANITIZED_URL);
    await expect(externalLinkDialog(page)).toBeHidden();

    // the allowance is session-only: loading the conversation fresh brings the dialog back
    await openConversation(page, getChatId());
    await expect(canvasLink(page, RAW_URL)).toBeVisible();
    await canvasLink(page, RAW_URL).click();
    await expectExternalLinkDialog(page, SANITIZED_URL);
  });

  test("allowlisted links keep their full URL and open without confirmation", async ({ page, llm }) => {
    const fullUrl = "https://intern.freigegeben.de/wiki?seite=1#top";
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Wiki-Canvas",
      `Intern\n\n[Internes Wiki](${fullUrl})`,
      "Das Wiki liegt im Canvas."
    );

    await expect(canvasLink(page, fullUrl)).toHaveAttribute("href", fullUrl);
    const [popup] = await Promise.all([page.context().waitForEvent("page"), canvasLink(page, fullUrl).click()]);
    await expect(popup).toHaveURL(fullUrl);
    await expect(externalLinkDialog(page)).toBeHidden();
  });

  test("an allowlisted link with userinfo opens directly after sanitization", async ({ page, llm }) => {
    const rawUrl = "https://nutzer:geheim@intern.freigegeben.de/wiki?seite=1#tracking";
    const sanitizedUrl = "https://intern.freigegeben.de/wiki";
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Wiki-Canvas mit Zugangsdaten",
      `Intern\n\n[Internes Wiki](${rawUrl})`,
      "Das Wiki mit Zugangsdaten liegt im Canvas."
    );

    await expect(canvasEditor(page)).toContainText(`Internes Wiki (${rawUrl})`);
    await expect(canvasLink(page, rawUrl)).toHaveAttribute("href", sanitizedUrl);
    const [popup] = await Promise.all([page.context().waitForEvent("page"), canvasLink(page, rawUrl).click()]);
    await expect(popup).toHaveURL(sanitizedUrl);
    await expect(externalLinkDialog(page)).toBeHidden();
  });

  test("an allowlisted link with a non-default port requires confirmation and retains its port", async ({ page, llm }) => {
    const rawUrl = "https://intern.freigegeben.de:8443/wiki?seite=1#tracking";
    const sanitizedUrl = "https://intern.freigegeben.de:8443/wiki";
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Wiki-Canvas mit anderem Port",
      `Intern\n\n[Internes Wiki](${rawUrl})`,
      "Das Wiki mit anderem Port liegt im Canvas."
    );

    await expect(canvasEditor(page)).toContainText(`Internes Wiki (${rawUrl})`);
    await expect(canvasLink(page, rawUrl)).toHaveAttribute("href", sanitizedUrl);
    await canvasLink(page, rawUrl).click();
    await expectExternalLinkDialog(page, sanitizedUrl);
    const [popup] = await Promise.all([
      page.context().waitForEvent("page"),
      externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
    ]);
    await expect(popup).toHaveURL(sanitizedUrl);
  });

  test("a javascript destination renders as inert text without any link", async ({ page, llm }) => {
    await newPlainChat(page);
    await askCanvasContentTurn(
      llm,
      page,
      "Schreibe den Fallen-Canvas",
      "Falle\n\n[Klick mich](javascript:alert(1))",
      "Die Falle steht im Canvas."
    );

    await expect(canvasEditor(page)).toContainText("Klick mich (javascript:alert(1))");
    await expect(canvasEditor(page).locator("a")).toHaveCount(0);
  });
});
