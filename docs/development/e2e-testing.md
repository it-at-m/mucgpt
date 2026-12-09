---
title: E2E testing
---

# End-to-end testing with Playwright

The `e2e/` directory at the repository root contains a [Playwright](https://playwright.dev/) suite that tests MUCGPT as a whole stack — gateway, Keycloak login, frontend, and the backend services — against the local Compose stack in `stack/` (see its own [README](https://github.com/it-at-m/mucgpt/tree/main/stack)).

## Prerequisites

One-time setup:

- Node >= 24.
- A `keycloak` entry in your hosts file (see the stack README) and two files in `stack/` that compose requires: `stack/.env` (a copy of `.env.example` is enough — several services declare `env_file: ./.env`) and `stack/assistant.config.yaml` (copy of, or symlink to, `assistant.config.yaml.example`). No provider API key is needed: the E2E override mounts an E2E core config whose model provider is the mock (see [LLM mocking](#llm-mocking)) with a non-secret dummy key baked in, and the real `stack/core.config.yaml` is not even referenced.

Per run:

- Node dependencies and the Playwright browser (once per machine):

    ```bash
    cd e2e
    npm install
    npx playwright install chromium
    ```

- A running stack. From the `stack/` directory:

    ```bash
    podman compose -f docker-compose.yml -f ../e2e/stack/docker-compose.e2e.yml \
      up -d --wait --build --force-recreate --renew-anon-volumes \
      --scale pg-admin=0 --scale mcpdoc-server=0
    ```

    The first start builds all images and can take several minutes; `--wait` blocks until all health checks pass (typically 1–3 minutes afterwards). The suite does not start the stack itself. The `--force-recreate --renew-anon-volumes` flags give every run disposable, empty databases (see [LLM mocking](#llm-mocking)); the stack's real data volumes are never mounted during E2E runs, so your own chats and assistants are untouched.

## Running the tests

From `e2e/`:

```bash
npm test             # headless
npm run test:headed  # watch the browser
npm run test:ui      # Playwright UI mode
npm run show-report  # open the HTML report of the last run
```

Configuration is in `e2e/playwright.config.ts` (base URL `http://localhost:8083/`, overridable via `E2E_BASE_URL`). Credentials default to the stack's demo admin and can be overridden with `E2E_USERNAME` / `E2E_PASSWORD`; defaults must stay in sync with `stack/keycloak/migration/04_add-users.yml`.

## LLM mocking

The suite runs against the same override that CI will use, and it never calls a real LLM: the compose override mounts an E2E core configuration whose model provider is the `fake-llm` service (`e2e/stack/mock-llm/`), an OpenAI-compatible mock inside the compose network. **Only this outbound LLM endpoint is mocked** — frontend, gateway, core, assistant service, databases and the Keycloak login flow all run for real, and the AG-UI stream the frontend renders is produced by the real core agent. The fake is also usable outside tests: `curl http://localhost:9000/admin/scenarios` lists the registered scenarios.

The databases are disposable the same way: the override mounts anonymous volumes over the database services and the run command recreates all containers on every start (`--force-recreate --renew-anon-volumes`), so each run begins with empty databases and freshly applied migrations — isolated from the real stack data and from previous test runs.

Tests do not talk to the mock directly. The `llm` fixture (`e2e/tests/fixtures.ts`) hides it behind a small interface:

```ts
import { test, expect } from "./fixtures";

test("chat from the start page", async ({ page, llm }) => {
    const title = await llm.expectChatTurn("Wie viele Einwohner hat München?", {
        answer: "München hat etwa 1,5 Millionen Einwohner.",
        title: "München Einwohner",
    });
    // … send the question from the page …
    await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible();
    await expect(page.getByText(title)).toBeVisible();
});
```

- `ask`/`send`/`expectReply` register an answer for a chat turn; the answer is keyed by a random UUID that the fixture embeds into the sent message, so parallel tests cannot influence each other even with identical wording. Tokens live in a per-question map, so register at most one chat turn per question.
- Background model calls (assistant drafts) are answered by request shape and need no registration. `expectStructured(schemaName, args)` registers the parsed JSON for schema-named structured-output calls (e.g. compliance checks) that would otherwise fall back to a canned chat-title decision. `expectChatTurn(question, { answer, title })` registers the turn's answer and the generated chat title atomically under one token and returns the title with a short unique-ID prefix, so the new chat stays identifiable in the chat list alongside older chats; with `title` omitted the turn is registered with an explicit "keep the current title" decision instead. Titles regenerate on completed turns 1, 2, 4, 8, … — register every turn (`title` set where the test navigates by title, omitted elsewhere) and the mock never renames a chat a test did not register: unregistered regeneration requests keep the current title, unregistered first-title requests still propose the canned "Mock-Titel". The lower-level `expectReply` + `expectChatTitle` pair does the same in two calls; mixing it with a second `expectReply`/`ask` for the same question overwrites the token and leaves the registered title orphaned (the chat silently falls back to the canned "Mock-Titel").

## Debugging

```bash
npx playwright test tests/smoke.spec.ts --headed
PWDEBUG=1 npm test
```

Defaults are tuned for fast failure feedback: actions and assertions time out after 10 seconds, while the overall test timeout of 60 seconds stays as the ceiling. A step that legitimately needs longer (for example waiting for a long streamed answer) overrides per call: `await expect(locator).toBeVisible({ timeout: 30_000 })`.

## Authentication

A setup test (`tests/auth.setup.ts`) creates an authenticated browser state that all other tests reuse; how it works is documented in the test itself.

## Stopping the stack

Tear the E2E stack down with the same override files it was started with; compose only manages the services its `-f` files declare, so a plain `down` from `stack/` would leave the `fake-llm` container running as an orphan.

```bash
podman compose -f docker-compose.yml -f ../e2e/stack/docker-compose.e2e.yml down   # No `-v`!
```

This removes the containers and networks. The disposable databases are anonymous volumes; leftovers are inert and `docker volume prune` cleans them. Never add `-v`/`--volumes`: the merged compose file still declares the real named volumes (`postgres-data`, `checkpoint-postgres-data`), so it would delete your real stack data. After the teardown, the next normal `podman compose up` from any checkout starts the regular stack again.

## Artifacts

All generated artifacts are gitignored: `e2e/.auth/` (browser state), `e2e/test-results/` (traces and failure artifacts), and `e2e/playwright-report/` (HTML report).
