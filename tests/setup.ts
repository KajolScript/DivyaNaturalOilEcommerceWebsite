// Deterministic test environment: explicit mock adapters, never production.
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_ENV: "test",
  DATABASE_URL: "pglite:memory",
  AUTH_SECRET: "test-auth-secret-0123456789abcdef0123456789",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  PAYMENTS_MODE: "mock",
  RAZORPAY_WEBHOOK_SECRET: "test_webhook_secret",
  SHIPPING_MODE: "mock",
  SHIPROCKET_WEBHOOK_TOKEN: "test_shipping_token",
  EMAIL_MODE: "mock",
  UPLOADS_MODE: "disabled",
  CRON_SECRET: "test_cron_secret",
});
