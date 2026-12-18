import { expect, test } from "../fixtures";

import {
  canvasEditor,
  composer,
  newPlainChat,
  openCanvas
} from "./helpers";

test("selecting canvas text offers quoting it into the chat", async ({ page }) => {
  await newPlainChat(page);
  await openCanvas(page);

  const editor = canvasEditor(page);
  await editor.fill("Diese Zeile wandert in den Chat");
  await editor.press("ControlOrMeta+a");

  await page.getByRole("button", { name: "Canvas-Aktionen" }).click();
  await page.getByRole("menuitem", { name: "In Chat übernehmen" }).click();

  await expect(composer(page)).toHaveValue(/^> Diese Zeile wandert in den Chat\n/);
});

test("selecting canvas text offers the agent-revise request", async ({ page }) => {
  await newPlainChat(page);
  await openCanvas(page);

  const editor = canvasEditor(page);
  await editor.fill("Bitte kürzen und klarer formulieren");
  await editor.press("ControlOrMeta+a");

  await page.getByRole("button", { name: "Canvas-Aktionen" }).click();
  await page.getByRole("menuitem", { name: "Agent soll das überarbeiten" }).click();

  const value = await composer(page).inputValue();
  expect(value).toContain("Bitte überarbeite den folgenden markierten Text aus dem Canvas");
  expect(value).toContain("Bitte kürzen und klarer formulieren");
});
