import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;
// Test-only password for throwaway accounts in the embedded E2E database.
const E2E_PASSWORD = "e2e-only-Password-123";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1, // single embedded DB
  retries: 0,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // Requires a prior `npm run build`.
    command: `npx tsx tests/e2e/prepare.ts && npx next start -p ${PORT}`,
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      APP_ENV: "test",
      DATABASE_URL: "pglite:./.data/e2e",
      AUTH_SECRET: "e2e-auth-secret-not-for-production-0123456789",
      AUTH_URL: baseURL,
      NEXT_PUBLIC_SITE_URL: baseURL,
      CRON_SECRET: "e2e_cron",
      PAYMENTS_MODE: "mock",
      RAZORPAY_WEBHOOK_SECRET: "e2e_webhook",
      SHIPPING_MODE: "mock",
      SHIPROCKET_WEBHOOK_TOKEN: "e2e_ship",
      EMAIL_MODE: "mock",
      UPLOADS_MODE: "disabled",
      E2E_PASSWORD,
    },
  },
});
