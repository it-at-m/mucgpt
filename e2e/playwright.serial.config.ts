import { defineConfig, devices } from "@playwright/test";

// Config for the DB-contention lock specs (`npm run test:serial`). They hold
// ACCESS EXCLUSIVE table locks and lowered connection limits inside the
// Compose databases, so they must run serially and never concurrently with
// any other test run against the E2E stack: a held lock would fail every test
// touching that table, and a lowered limit would fail every test whose pool
// needs a new connection.
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:8083/";

const browserNoProxy = [
  process.env.NO_PROXY ?? process.env.no_proxy,
  "localhost,127.0.0.1,::1,keycloak",
]
  .filter(Boolean)
  .join(",");

export default defineConfig({
  // The regular suite's files are excluded per project; the setup project
  // reuses tests/auth.setup.ts and its .auth/logged_in.json storage state.
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["html", { open: "never" }], ["list"]],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1920, height: 1080 },
    trace: "retain-on-failure",
    actionTimeout: 10_000,
    launchOptions: {
      args: ["--host-resolver-rules=MAP keycloak 127.0.0.1"],
      env: {
        ...process.env,
        NO_PROXY: browserNoProxy,
        no_proxy: browserNoProxy,
      },
    },
  },
  // Fail fast: the serial tests assert sub-second 429s; only explicitly marked
  // waits (e.g. recovery after releasing a lock) get larger per-call timeouts.
  expect: {
    timeout: 5_000,
  },
  globalTeardown: "./tests/serial/teardown.ts",
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "chromium",
      testMatch: /serial\/.+\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: ".auth/logged_in.json",
      },
      dependencies: ["setup"],
    },
  ],
});
