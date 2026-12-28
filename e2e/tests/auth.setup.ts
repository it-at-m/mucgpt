import { mkdirSync } from "node:fs";
import { expect, Page, test } from "@playwright/test";

// Defaults must stay in sync with stack/keycloak/migration/04_add-users.yml.
const USERNAME = process.env.E2E_USERNAME ?? "demo-admin";
const PASSWORD = process.env.E2E_PASSWORD ?? "mucgpt";
const STORAGE_STATE_PATH = ".auth/logged_in.json";

test("authenticate and store browser state", async ({ page }: { page: Page }) => {
  mkdirSync(".auth", { recursive: true });

  // 1) Open the application; it redirects to the Keycloak sign-in page
  await page.goto("/");
  await expect(page).toHaveTitle("Sign in to local_realm");
  await expect(page).toHaveURL(/\/auth\/realms\/local_realm\/protocol\/openid-connect\/auth/);

  // 2) Fill in the credentials on the Keycloak sign-in form
  const usernameField = page.getByRole("textbox", { name: "Username or email", exact: true });
  await expect(usernameField).toBeVisible();
  await usernameField.fill(USERNAME);

  const passwordField = page.getByRole("textbox", { name: "Password", exact: true });
  await expect(passwordField).toBeVisible();
  await passwordField.fill(PASSWORD);

  // 3) Submit the login form
  const signInButton = page.getByRole("button", { name: "Sign In", exact: true });
  await expect(signInButton).toBeVisible();
  await signInButton.click();

  // 4) After successful login the app start page loads; accept the
  //    'Nutzungsbedingungen' consent banner via the 'Zustimmen' button
  const acceptButton = page.getByRole("button", { name: "Zustimmen", exact: true });
  await acceptButton.click();

  // 5) Verify the consent banner is gone
  await expect(acceptButton).toBeHidden();

  // 6) The first consent of the day opens the 'Was gibt's Neues?' release
  //    notes page; close it via its dismiss button when it appeared.
  const whatsNewHeading = page.getByRole("heading", { name: "Was gibt's Neues?" });
  // The greeting is picked from seasonal/time-of-day categories, so match it
  // structurally: the start page's level-2 headings inside main are the
  // greeting and the recommended-assistants section, independent of date,
  // variant and account name.
  const greeting = page.getByRole("main").getByRole("heading", { level: 2 }).first();
  // The one-time assistant-switcher hint may open over the start page; it is
  // dismissed for good here so no test ever sees it (the dismissal persists
  // in the saved browser state's localStorage).
  const switcherHint = page.getByRole("dialog", { name: "Neu: Assistent direkt hier wählen" });
  await expect(whatsNewHeading.or(greeting).or(switcherHint).first()).toBeVisible();
  if (await whatsNewHeading.isVisible()) {
    const closeButton = page.getByRole("button", { name: "Schließen", exact: true });
    await closeButton.click();
    await expect(whatsNewHeading).toBeHidden();
  }
  // The hint appears once the assistant picker finished loading; the greeting
  // does not wait for it, so an immediate visibility snapshot can miss it. A
  // fresh browser profile always shows the hint exactly once.
  await expect(switcherHint).toBeVisible();
  await switcherHint.getByRole("button", { name: "Verstanden" }).click();
  await expect(switcherHint).toBeHidden();

  // 7) Verify the logged-in MUCGPT start page is shown
  await expect(greeting).toBeVisible();
  await expect(page.getByRole("button", { name: "Neuen Chat starten" })).toBeVisible();

  await page.context().storageState({ path: STORAGE_STATE_PATH });
});
