// End-to-end browser tests (refactor milestone M0). Run with `npm run e2e`.
// E2E_BASE_URL picks the site: a Vercel preview in CI, http://localhost:3000 by default.
// See e2e/README.md for what each test covers and how to run them on a laptop.
import { defineConfig, devices } from "@playwright/test";
import { ANON_FILE, AUTH_FILE, BASE_URL } from "./e2e/support/env";

const CI = !!process.env.CI;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/support/global-setup.ts",
  globalTeardown: "./e2e/support/global-teardown.ts",
  // The database is a small shared one: a few browsers at a time, not dozens.
  workers: CI ? 3 : 2,
  fullyParallel: true,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "public",
      testMatch: /public\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, storageState: ANON_FILE },
    },
    {
      name: "signed-in",
      testMatch: /app\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_FILE,
        permissions: ["camera", "clipboard-read", "clipboard-write"],
        // A fake camera, so the scanner screen can start without a real one.
        launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
      },
    },
    {
      name: "phone",
      testMatch: /phone\/.*\.spec\.ts/,
      use: { ...devices["Pixel 7"], storageState: AUTH_FILE },
    },
  ],
});
