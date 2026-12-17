import { expect, test } from "../fixtures";

import { chatMessage, messageImage, messageImagePlaceholder, routeImage } from "../markdown-helpers";

import { askMarkdownReply, sendMarkdownMessage } from "./helpers";

const SANITIZED_URL = "https://pics.example.com/karte.png";

test.describe("chat image policy", () => {
  test("assistant answer images require approval and fetch the sanitized URL", async ({ page, llm }) => {
    const requests = await routeImage(page, /karte\.png/);
    await askMarkdownReply(
      llm,
      page,
      "Zeige mir die Karte",
      `Hier ist sie:\n\n![Karte](https://nutzer:geheim@pics.example.com/karte.png?exfil=geheim&uid=42#tracking)`,
      "Hier ist sie:"
    );

    const placeholder = messageImagePlaceholder(page, "assistant");
    await expect(placeholder.getByText(`Karte (${SANITIZED_URL})`, { exact: true })).toBeVisible();
    expect(requests.urls).toEqual([]);

    await placeholder.getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(messageImage(page, "assistant", "Karte")).toBeVisible();
    await expect(messageImage(page, "assistant", "Karte")).toHaveAttribute("src", SANITIZED_URL);
    await expect.poll(() => requests.urls).toEqual([SANITIZED_URL]);
  });

  test("allowlisted assistant answer images load automatically with query and fragment intact", async ({ page, llm }) => {
    const requests = await routeImage(page, /wappen\.png/);
    await askMarkdownReply(
      llm,
      page,
      "Zeige mir das Wappen",
      `Sehr gerne:\n\n![Wappen](https://img.freigegeben.de/wappen.png?v=3#frisch)`,
      "Sehr gerne:"
    );

    await expect(messageImage(page, "assistant", "Wappen")).toBeVisible();
    await expect(messageImage(page, "assistant", "Wappen")).toHaveAttribute("src", "https://img.freigegeben.de/wappen.png?v=3#frisch");
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    await expect.poll(() => requests.urls).toEqual(["https://img.freigegeben.de/wappen.png?v=3"]);
  });

  test("blocked assistant answer image destinations render nothing at all", async ({ page, llm }) => {
    // react-markdown strips the javascript:/data: src before the image policy
    // sees it: unlike the canvas (inert "alt (url)" text), chat drops the
    // image - and its alt label - completely
    const scriptUrl = "javascript:alert(1)";
    const dataUrl = `data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAUwAOw==`;
    await askMarkdownReply(
      llm,
      page,
      "Zeige mir die Grenzen",
      `Grenzen:\n\n![Skript](${scriptUrl}) und ![Daten](${dataUrl})`,
      "Grenzen:"
    );

    await expect(messageImage(page, "assistant", "Skript")).toHaveCount(0);
    await expect(messageImage(page, "assistant", "Daten")).toHaveCount(0);
    await expect(messageImagePlaceholder(page, "assistant")).toHaveCount(0);
    await expect(chatMessage(page, "assistant")).not.toContainText("Skript");
    await expect(chatMessage(page, "assistant")).not.toContainText("Daten");
  });

  test("user message images require approval and fetch the sanitized URL on approval", async ({ page, llm }) => {
    const requests = await routeImage(page, /notiz\.png/);
    await sendMarkdownMessage(llm, page, "Vergleiche: ![Notizbild](https://pics.example.com/notiz.png?exfil=1)");

    const placeholder = messageImagePlaceholder(page, "user");
    await expect(placeholder.getByText("Notizbild (https://pics.example.com/notiz.png)", { exact: true })).toBeVisible();
    expect(requests.urls).toEqual([]);

    await placeholder.getByRole("button", { name: "Bild anzeigen" }).click();
    await expect(messageImage(page, "user", "Notizbild")).toBeVisible();
    await expect(messageImage(page, "user", "Notizbild")).toHaveAttribute("src", "https://pics.example.com/notiz.png");
    await expect.poll(() => requests.urls).toEqual(["https://pics.example.com/notiz.png"]);
  });
});
