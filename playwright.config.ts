import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";
const directoryFixture = process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:3101"
  && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY === "audit-public-test-key";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : [
    ...(directoryFixture ? [{
      command: "node tests/fixtures/directory.mjs",
      url: "http://127.0.0.1:3101/ready",
      reuseExistingServer: false,
    }] : []),
    {
      command: "npm run start -- --hostname 127.0.0.1 --port 3100",
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
