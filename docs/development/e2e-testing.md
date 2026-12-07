---
title: E2E testing
---

# End-to-end testing with Playwright

The `e2e/` directory at the repository root contains a [Playwright](https://playwright.dev/) suite that tests MUCGPT as a whole stack — gateway, Keycloak login, frontend, and the backend services — against the local Compose stack in `stack/` (see its own [README](https://github.com/it-at-m/mucgpt/tree/main/stack)).

## Prerequisites

One-time setup:

- Node >= 24.
- A `keycloak` entry in your hosts file (see the stack README) and the stack configuration in `stack/`: copies of `.env.example` → `.env` and the `*.config.yaml.example` files, plus the provider API key in `.env` (see [Getting started](../getting-started.md)).

Per run:

- Node dependencies and the Playwright browser (once per machine):

    ```bash
    cd e2e
    npm install
    npx playwright install chromium
    ```

- A running stack. From the `stack/` directory:

    ```bash
    podman compose up -d --wait
    ```

    The first start builds all images and can take several minutes; `--wait` blocks until all health checks pass (typically 1–3 minutes afterwards). The suite does not start the stack itself.

## Running the tests

From `e2e/`:

```bash
npm test             # headless
npm run test:headed  # watch the browser
npm run test:ui      # Playwright UI mode
npm run show-report  # open the HTML report of the last run
```

Configuration is in `e2e/playwright.config.ts` (base URL `http://localhost:8083/`, overridable via `E2E_BASE_URL`). Credentials default to the stack's demo admin and can be overridden with `E2E_USERNAME` / `E2E_PASSWORD`.

## Debugging

```bash
npx playwright test tests/smoke.spec.ts --headed
PWDEBUG=1 npm test
```

## Authentication

A setup test (`tests/auth.setup.ts`) creates an authenticated browser state that all other tests reuse; how it works is documented in the test itself.

## Artifacts

All generated artifacts are gitignored: `e2e/.auth/` (browser state), `e2e/test-results/` (traces and failure artifacts), and `e2e/playwright-report/` (HTML report).
