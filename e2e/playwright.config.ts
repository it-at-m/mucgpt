import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:8083/";

// Browser proxy bypass for the fully local stack under test; keeps any
// preexisting NO_PROXY entries and adds the sign-in host (not in a default
// NO_PROXY list).
const browserNoProxy = [
  process.env.NO_PROXY ?? process.env.no_proxy,
  "localhost,127.0.0.1,::1,keycloak",
]
  .filter(Boolean)
  .join(",");

export default defineConfig({
  testDir: "./tests",
  // The DB-contention specs in tests/serial/ run in their own serial project
  // (playwright.serial.config.ts, `npm run test:serial`); a held table lock or
  // a lowered connection limit would poison parallel tests of the regular
  // suite.
  testIgnore: "**/serial/**",
  fullyParallel: true,
  retries: 0,
  timeout: 60_000,
  reporter: [["html", { open: "never" }], ["list"]],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1920, height: 1080 },
    trace: "retain-on-failure",
    actionTimeout: 10_000,
    launchOptions: {
      args: [
        // The login redirect targets http://keycloak:8100 (the documented
        // hosts-file prerequisite); resolve it even where the hosts file
        // cannot be edited (e.g. sandboxed test processes).
        "--host-resolver-rules=MAP keycloak 127.0.0.1",
      ],
      // Playwright replaces the browser environment wholesale when env is
      // passed, so spread the parent process env beneath the overrides —
      // otherwise the browser loses DISPLAY/DBUS and headed runs break.
      env: {
        ...process.env,
        NO_PROXY: browserNoProxy,
        no_proxy: browserNoProxy,
      },
    },
  },
  expect: {
    timeout: 10_000,
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: ".auth/logged_in.json",
      },
      dependencies: ["setup"],
    },
  ],
});
