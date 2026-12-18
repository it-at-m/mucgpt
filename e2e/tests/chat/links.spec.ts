import { expect, test } from "../fixtures";

import { expectExternalLinkDialog, externalLinkDialog, fulfillExternalLinkPopups, chatMessage, messageLink } from "../markdown-helpers";

import { askMarkdownReply, sendMarkdownMessage } from "./helpers";

const RAW_URL = "https://extern.example.com/verzeichnis?token=abc&user=1#inhalt";
const SANITIZED_URL = "https://extern.example.com/verzeichnis";
const FULL_ALLOWED_URL = "https://intern.freigegeben.de/wiki?seite=1#top";
const BLOCKED_URL = "javascript:alert(1)";

test.beforeEach(async ({ page }) => {
  await fulfillExternalLinkPopups(page);
});

test.describe("chat link policy", () => {
  for (const scope of ["assistant", "user"] as const) {
    test(`${scope === "assistant" ? "assistant answer" : "user message"} links render as description (url) text and sanitize the click target`, async ({
      page,
      llm
    }) => {
      const markdown = `[Amtliche Seite](${RAW_URL})`;
      if (scope === "assistant") {
        await askMarkdownReply(llm, page, "Nenne mir die Quelle", `Quelle:\n\n${markdown}`, "Quelle:");
      } else {
        await sendMarkdownMessage(llm, page, `Nenne mir die Quelle: ${markdown}`);
      }

      // chat displays the sanitized URL (unlike the canvas, which keeps the
      // written URL and only sanitizes the click target)
      const displayedUrl = "https://extern.example.com/verzeichnis";
      await expect(chatMessage(page, scope)).toContainText(`Amtliche Seite (${displayedUrl})`);
      await expect(messageLink(page, scope, displayedUrl)).toHaveAttribute("href", SANITIZED_URL);

      await messageLink(page, scope, displayedUrl).click();
      await expectExternalLinkDialog(page, SANITIZED_URL);
      const [popup] = await Promise.all([
        page.context().waitForEvent("page"),
        externalLinkDialog(page).getByRole("button", { name: "Öffnen" }).click()
      ]);
      await expect(popup).toHaveURL(SANITIZED_URL);
    });

    test(`${scope === "assistant" ? "assistant answer" : "user message"} links to allowlisted hosts keep their full URL and open directly`, async ({
      page,
      llm
    }) => {
      const markdown = `[Internes Wiki](${FULL_ALLOWED_URL})`;
      if (scope === "assistant") {
        await askMarkdownReply(llm, page, "Nenne mir das Wiki", `Wiki:\n\n${markdown}`, "Wiki:");
      } else {
        await sendMarkdownMessage(llm, page, `Nenne mir das Wiki: ${markdown}`);
      }

      await expect(messageLink(page, scope, FULL_ALLOWED_URL)).toHaveAttribute("href", FULL_ALLOWED_URL);
      const [popup] = await Promise.all([page.context().waitForEvent("page"), messageLink(page, scope, FULL_ALLOWED_URL).click()]);
      await expect(popup).toHaveURL(FULL_ALLOWED_URL);
      await expect(externalLinkDialog(page)).toBeHidden();
    });

    test(`${scope === "assistant" ? "assistant answer" : "user message"} javascript destinations render as inert text without any link`, async ({
      page,
      llm
    }) => {
      const markdown = `[Klick mich](${BLOCKED_URL})`;
      if (scope === "assistant") {
        await askMarkdownReply(llm, page, "Nenne mir die Falle", `Falle:\n\n${markdown}`, "Falle:");
      } else {
        await sendMarkdownMessage(llm, page, `Nenne mir die Falle: ${markdown}`);
      }

      // react-markdown strips the javascript: href before the link policy:
      // the label remains as plain text and no anchor is rendered
      await expect(chatMessage(page, scope)).toContainText("Klick mich");
      await expect(chatMessage(page, scope).locator("a")).toHaveCount(0);
    });
  }
});
