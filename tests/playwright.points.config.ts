import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "point-query.spec.ts",
  timeout: 180_000,
  // These checks exercise the live public proxy and its rate-limited upstream.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.METEOLIVE_TEST_URL ?? "http://localhost:3000",
    headless: true,
    ignoreHTTPSErrors: true,
    serviceWorkers: process.env.METEOLIVE_TEST_LOCAL_ORIGIN ? "block" : "allow",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : undefined,
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium-mobile", use: { ...devices["Pixel 7"], browserName: "chromium" } },
    { name: "webkit-desktop", use: { ...devices["Desktop Safari"] } },
    { name: "webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
});
