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

    This is the same compose project as your regular stack (`mucgpt-stack`): the command replaces any running regular stack with the E2E configuration and empty databases. Stop regular work before starting, and restore the regular stack afterwards with the normal `podman compose up`.

## Running the tests

From `e2e/`:

```bash
npm test             # headless
npm run test:headed  # watch the browser
npm run test:ui      # Playwright UI mode
npm run show-report  # open the HTML report of the last run
```

Configuration is in `e2e/playwright.config.ts` (base URL `http://localhost:8083/`, overridable via `E2E_BASE_URL`). Credentials default to the stack's demo admin and can be overridden with `E2E_USERNAME` / `E2E_PASSWORD`; defaults must stay in sync with `stack/keycloak/migration/04_add-users.yml`. The main suite ignores `tests/serial/` — those specs run through the dedicated serial configuration below.

## DB-contention tests

The database-contention behavior (429 + `Retry-After` instead of gateway-rewritten 5xx, busy vs. generic error copy, auto-retry budgets, refused connections under an exhausted connection limit) is covered on two layers, split by what each layer can prove honestly:

**Layer A — frontend busy behavior, network-mocked (`tests/busy/`, part of `npm test`).** These specs intercept only the browser's API responses in the page (429 responses, aborted requests, held requests) and assert what the UI renders: the busy callout instead of the generic error, the retry button's disabled state during a refetch, the document library's auto-retry count and manual refresh recovery, uploads failing without auto-retry. The "a real backend actually produces 429" link is Layer B's job. The specs are parallel-safe (page-scoped routes, no shared state) and run with the normal suite; mocked `Retry-After` uses a tiny positive value plus a `Math.random` pin so the two auto-retries cost no wall-clock time. Note the frontend only honors `Retry-After` values > 0 — a `0` header silently falls back to the 2s default wait.

**Layer B — the real contention chain (`tests/serial/`, `npm run test:serial`).** These specs work with real database contention and must run **serially (`workers: 1`) and never concurrently with any other test run** against the same stack — held table locks and lowered connection limits would poison every parallel test:

- _Pool saturation specs:_ real `ACCESS EXCLUSIVE` table locks (via a `pg` client identified by the `mucgpt-e2e-busy-lock` application name) saturate a pool below its cap, so a request times out on the checkout and surfaces through the gateway as 429 with `Retry-After: 5` — for the assistant service, the core document catalog, and conversation deletion.
- _Connection-limit specs:_ the app services run as dedicated non-superuser roles (`serial-initdb/`; PostgreSQL ignores `CONNECTION LIMIT` for superusers, and the Compose bootstrap user is exactly that). A spec pins every idle connection of the pool under test on a table lock, lowers the role's `CONNECTION LIMIT` to just below the currently open sessions (a small margin absorbs connections the pools close when their lifetime expires), and asserts that the next connection attempt is refused and surfaces through the gateway as 429 with `Retry-After: 5` — for every pool. The document-store spec leaves one connection slot of headroom instead, because ingestion opens a dedicated advisory-lock connection outside the pools; the refusal there lands on that connect. Every spec also asserts that the _other_ services keep working from their idle connections while one role is limited, and that everything recovers after the limit is lifted.

The E2E stack override (`e2e/stack/docker-compose.e2e.yml`) gives the pools production-like base connections (so the main suite can run against this stack without saturating anything) with trimmed caps where the production default is larger (so the saturation specs reach them with small waves) and a 0.5s checkout timeout (so saturation 429s fast instead of the ~30s default). The trimmed caps and the 0.5s timeout govern the parallel main suite as well: under heavy parallel load a pool checkout that cannot be served within 0.5s becomes a 429, which the frontend's transparent auto-retry absorbs.

```bash
# From the stack/ directory:
podman compose -f docker-compose.yml -f ../e2e/stack/docker-compose.e2e.yml \
  up -d --wait --build --force-recreate --renew-anon-volumes \
  --scale pg-admin=0 --scale mcpdoc-server=0

# From e2e/ — the main suite and the serial suite run against the same stack,
# but should never run at the same time:
npm test
npm run test:serial
```

`playwright.serial.config.ts` runs with `workers: 1` and performs its own login (`tests/auth.setup.ts`), writing the same `.auth/logged_in.json` browser state the main suite uses. Locks are released and connection limits lifted in the fixture teardown; a global teardown sweeps leftover lock sessions and lifts any forgotten limit on both databases, and each lock connection carries an idle-in-transaction timeout as a last-resort self-heal for table locks. A hard-killed run can still leave a lowered role connection limit behind: bring the stack up fresh (recreated databases) or reset it manually with `ALTER ROLE ... CONNECTION LIMIT -1` before reusing it.

## LLM mocking

The suite runs against the same override that CI will use, and it never calls a real LLM: the compose override mounts an E2E core configuration whose model provider is the `fake-llm` service (`e2e/stack/mock-llm/`), an OpenAI-compatible mock inside the compose network. **Only this outbound LLM endpoint is mocked** — frontend, gateway, core, assistant service, databases and the Keycloak login flow all run for real, and the AG-UI stream the frontend renders is produced by the real core agent. The fake is also usable outside tests: `curl http://localhost:9000/admin/scenarios` lists the registered scenarios.

The mock's Python code is type-checked with `ty` and tested with `pytest`. From `e2e/stack/mock-llm/`, run `uv sync --all-groups`, `uv run ty check`, and `uv run pytest`. The tests exercise the mock API and verify its chat-title prompt contract with the core service.

The databases are disposable the same way: the override mounts anonymous volumes over the database services and the run command recreates all containers on every start (`--force-recreate --renew-anon-volumes`), so each run begins with empty databases and freshly applied migrations — isolated from the real stack data and from previous test runs. Only the database volumes are isolated this way; the Xberg document cache (`cache-data`) remains shared with the regular stack.

Tests do not talk to the mock directly. The `llm` fixture (`e2e/tests/fixtures.ts`) hides it behind a small interface:

```ts
import { test, expect } from "../fixtures";

test("chat from the start page", async ({ page, llm }) => {
    const shortId = await llm.expectChatTurn("Wie viele Einwohner hat München?", {
        answer: "München hat etwa 1,5 Millionen Einwohner.",
        title: "München Einwohner"
    });
    await page.goto("/");
    await llm.send(page, "Wie viele Einwohner hat München?");
    await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible();
    // Every generated title starts with the turn's short ID, so identifiers
    // distinguish parallel tests and stay assertion-safe across title edits.
    await expect(page.getByRole("button", { name: shortId })).toBeVisible();
});
```

- `expectReply`/`expectChatTurn` register an answer for a chat turn; `send` dispatches a registered question (it sends nothing and throws without a prior registration); `ask` does both. Answers are keyed by a random UUID that the fixture embeds into the sent message, so parallel tests cannot influence each other even with identical wording. Tokens live in a per-question map, so register at most one chat turn per question.
- Generated titles start with the turn's short ID and are capped to at most 4 words (short ID plus the first 2 words of `title`) so they pass core's title validation; assert on the returned short ID, not on exact title text.
- Background model calls (assistant drafts) are answered by request shape and need no registration. `expectStructured(schemaName, args)` registers the parsed JSON for schema-named structured-output calls that would otherwise fall back to the phase default. These registrations are global to the mock server: register and use them within a single test, without concurrent siblings expecting a different answer for the same schema. For compliance, use `expectCompliance(description, decision)` instead: it embeds a turn token into the returned description and answers every compliance call whose prompt contains that token with the given verdict — parallel-safe like chat turns, and the test places the returned string into the UI field itself. `expectChatTurn(question, { answer, title })` registers the turn's answer and the generated chat title atomically under one token; with `title` omitted the turn is registered with an explicit "keep the current title" decision instead. Titles regenerate on completed turns 1, 2, 4, 8, … — register every turn (`title` set where the test navigates by title, omitted elsewhere) and the mock never renames a chat a test did not register: unregistered regeneration requests keep the current title, unregistered first-title requests still propose the canned "Mock-Titel". The lower-level `expectReply` + `expectChatTitle` pair does the same in two calls; mixing it with a second `expectReply`/`ask` for the same question overwrites the token and leaves the registered title orphaned (the chat silently falls back to the canned "Mock-Titel").

## Chat and canvas coverage

`tests/chat/` covers the plain chat entry: asking from the start page creates a titled chat (`start.spec.ts`), and the link/image policy applies to assistant answers and user messages (`images.spec.ts`, `links.spec.ts`).

`tests/canvas/` tests the canvas feature end-to-end through the real agent: scripted `canvas_write`/`canvas_edit` tool calls produce the live AG-UI canvas stream the frontend consumes. Covered are agent writes (auto-open from the home composer and the new-chat flow), persistence (reload, switching chats, pre-chat drafts and their adoption), the change review (banner accept/reject, per-change green/red controls, versions drawer incl. restore), the selection context menu (quote into chat, agent-revise request), the link/image policy (`images.spec.ts`, `links.spec.ts`: approval placeholders and persisted decisions, URL sanitization of query/fragment/userinfo for display, fetch and dialog, the session-remember option, allowlisted hosts, blocked destinations), and the export (`export.spec.ts`: Markdown/Word/Excel/PDF downloads under the chat-title file name, image inlining, and the degradation warning for images the browser cannot fetch). `shared-image-decisions.spec.ts` and `shared-link-session.spec.ts` cover the cross-surface state: image approvals flow between the canvas and the chat answer (both directions, rejection, per-conversation scoping) and remembered link confirmations apply across both surfaces.

The export tests also check Markdown image syntax for approved, rejected and pending images. A header-plumbing test injects known failure counts into a real export response to verify warning categories and numbers; backend count calculation remains covered by core-service tests.

`tests/documents/` exercises document attachment through the real core service and
disposable PostgreSQL stores. It starts chats for three seeded users concurrently
and verifies that each model receives its own attached text, not another user's.
Document-version and deletion races remain covered by the core service's focused
unit tests; the E2E stack does not add test-only synchronization hooks to request
handling.

Chat answers and user messages render the same link/image policy through a different markdown pipeline, so their display contracts differ (chat shows the sanitized URL instead of the written one, and react-markdown strips `javascript:`/`data:` destinations before the policy: blocked images vanish, blocked links keep only the label). `tests/chat/` covers those contracts for both message kinds. External image and link targets are never contacted: `routeImage` in `tests/markdown-helpers.ts` fulfills or aborts matching requests in the browser, and the e2e core config allowlists a fictional host (`*.freigegeben.de`) for the allowlist branches. Shared image routing, dialog and chat-message helpers live in `tests/markdown-helpers.ts`; canvas-scoped selectors in `tests/canvas/helpers.ts`, chat turn/message helpers in `tests/chat/helpers.ts`. The backend server-side image fetch for allowlisted https URLs stays covered by core-service unit tests (it cannot be reached hermetically from the e2e stack).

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

This removes the containers and networks. The disposable databases are anonymous volumes; leftovers are inert. To remove them, inspect `podman volume ls` and delete individual volumes only — never run an unscoped `volume prune`: it would also remove unused _named_ volumes, such as your real stack's database volumes. Never add `-v`/`--volumes` to the `down` command either: the merged compose file still declares the real named volumes (`postgres-data`, `checkpoint-postgres-data`), so it would delete your real stack data. After the teardown, the next normal `podman compose up` from any checkout starts the regular stack again.

## Continuous integration

The `E2E tests` workflow (`.github/workflows/test-e2e.yaml`) runs both suites
against the same stack on GitHub-hosted runners. It is triggered manually
(`workflow_dispatch`), with an input to skip the serial suite. Because the
runners use Docker instead of Podman, the bring-up adds
`e2e/stack/docker-compose.ci.yml` as a third override file: it redefines the
stack's Postgres volumes without their Podman-only `driver_opts`. Everything
else matches the local commands above; the stack
configuration files are created from the examples and no API key is needed.

## Artifacts

All generated artifacts are gitignored: `e2e/.auth/` (browser state), `e2e/test-results/` (traces and failure artifacts), and `e2e/playwright-report/` (HTML report).
