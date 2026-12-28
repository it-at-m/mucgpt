import { expect, test, TURN_TIMEOUT } from "../fixtures";

const QUESTION = "Wie viele Einwohner hat München?";
const ANSWER = "München hat etwa 1,5 Millionen Einwohner.";
const FOLLOW_UP = "Und wie viele Touristen?";
const FOLLOW_UP_ANSWER = "Etwa 8 Millionen Touristen jährlich.";

test.describe("chat turn busy handling", () => {
  test("a busy turn renders the rate-limited error answer and a follow-up question succeeds", async ({ page, llm }) => {
    await llm.expectChatTurn(QUESTION, { answer: ANSWER });
    await llm.expectChatTurn(FOLLOW_UP, { answer: FOLLOW_UP_ANSWER });

    // A busy database during the turn makes the AG-UI POST fail with 429; the
    // turn POST is deliberately not auto-retried by the frontend.
    let turnPosts = 0;
    await page.route("**/api/backend/v1/chat/v2/completions", route => {
      turnPosts++;
      return route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ detail: "The database is currently busy. Please try again shortly." })
      });
    });
    await page.goto("/");
    await llm.send(page, QUESTION);

    // The failed turn surfaces as the localized rate-limited error answer.
    // Replacement actions (regenerate/retry) are unavailable in persisted
    // chats, so the recovery path is a follow-up question.
    await expect(
      page.getByText("Der KI-Dienst ist derzeit stark ausgelastet. Bitte versuchen Sie es in Kürze erneut.")
    ).toBeVisible();
    await expect(
      page.getByText("Regenerieren und Wiederholen sind in gespeicherten Chats nicht verfügbar. Sie können eine neue Frage stellen.")
    ).toBeVisible();
    // The turn POST is deliberately not auto-retried by the frontend.
    expect(turnPosts).toBe(1);

    // Removing the busy condition lets the follow-up question run normally.
    await page.unrouteAll();
    await llm.send(page, FOLLOW_UP);
    await expect(page.getByText(FOLLOW_UP_ANSWER)).toBeVisible({ timeout: TURN_TIMEOUT });
  });
});
