import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3102);
const baseURL = `http://127.0.0.1:${port}`;
/** The farm's time zone. Server and browser share it, so "today" means the same day on both sides. */
const timeZone = "Europe/Warsaw";

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/.results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never", outputFolder: "e2e/.report" }]] : [["list"]],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL,
    locale: "en-GB",
    timezoneId: timeZone,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Set E2E_CHROMIUM to use an installed Chromium instead of the one from `npx playwright install chromium`.
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {},
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "node e2e/server.mjs",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    // With E2E_COVERAGE set, the server records which of its code ran, into the same folder as the browser does.
    env: { PORT: String(port), TZ: timeZone, ...(process.env.E2E_COVERAGE ? { NODE_V8_COVERAGE: process.env.E2E_COVERAGE } : {}) },
    stdout: "pipe",
  },
});
