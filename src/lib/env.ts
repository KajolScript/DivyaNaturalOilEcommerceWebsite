import { z } from "zod";

/**
 * Central, validated server environment.
 *
 * APP_ENV decides how strict we are:
 *  - production: every integration must be configured with live credentials; mock adapters
 *    and the embedded PGlite database are refused (fail closed).
 *  - staging: a hosted review copy (e.g. Vercel for client checks). Real Postgres required,
 *    mock adapters allowed when explicitly selected; never takes real payments in mock mode.
 *  - development / test: mock adapters are allowed, but only when explicitly selected via
 *    PAYMENTS_MODE / SHIPPING_MODE / EMAIL_MODE / UPLOADS_MODE = "mock".
 */
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).optional(),
  NODE_ENV: z.string().optional(),
  DATABASE_URL: optional,
  DIRECT_DATABASE_URL: optional,
  AUTH_SECRET: optional,
  AUTH_URL: optional,
  NEXT_PUBLIC_SITE_URL: optional,
  CRON_SECRET: optional,
  VERCEL_PROJECT_PRODUCTION_URL: optional,
  VERCEL_URL: optional,

  PAYMENTS_MODE: z.enum(["live", "mock"]).default("live"),
  RAZORPAY_KEY_ID: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_WEBHOOK_SECRET: optional,

  SHIPPING_MODE: z.enum(["live", "mock"]).default("live"),
  SHIPROCKET_API_EMAIL: optional,
  SHIPROCKET_API_PASSWORD: optional,
  SHIPROCKET_PICKUP_LOCATION: optional,
  SHIPROCKET_WEBHOOK_TOKEN: optional,

  UPLOADS_MODE: z.enum(["live", "disabled"]).default("live"),
  CLOUDINARY_CLOUD_NAME: optional,
  CLOUDINARY_API_KEY: optional,
  CLOUDINARY_API_SECRET: optional,

  EMAIL_MODE: z.enum(["live", "mock"]).default("live"),
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  STORE_NOTIFICATION_EMAIL: optional,
});

export type ServerEnv = z.infer<typeof schema> & { appEnv: "development" | "test" | "staging" | "production" };

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function readEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const parsed = schema.parse(source);
  const appEnv = parsed.APP_ENV ?? (parsed.NODE_ENV === "production" ? "production" : "development");
  return { ...parsed, appEnv };
}

let cached: ServerEnv | undefined;
export function env(): ServerEnv {
  if (!cached || process.env.NODE_ENV === "test") cached = readEnv();
  return cached;
}

export function isProduction(e: ServerEnv = env()) {
  return e.appEnv === "production";
}

/** Throws unless every listed variable is present. Used by live adapters to fail closed. */
export function requireVars<K extends keyof ServerEnv>(e: ServerEnv, keys: K[], what: string) {
  const missing = keys.filter((k) => !e[k]);
  if (missing.length) {
    throw new ConfigError(`${what} is not configured: missing ${missing.join(", ")}`);
  }
  return e as ServerEnv & { [P in K]-?: NonNullable<ServerEnv[P]> };
}

export function assertMockAllowed(e: ServerEnv, what: string) {
  if (isProduction(e)) {
    throw new ConfigError(`${what}: mock mode is not allowed when APP_ENV=production`);
  }
}

export function siteUrl(e: ServerEnv = env()) {
  const vercelHost = e.VERCEL_PROJECT_PRODUCTION_URL ?? e.VERCEL_URL;
  const url = e.NEXT_PUBLIC_SITE_URL ?? e.AUTH_URL ?? (vercelHost ? `https://${vercelHost}` : undefined);
  if (!url) {
    if (isProduction(e)) throw new ConfigError("NEXT_PUBLIC_SITE_URL is required in production");
    return "http://localhost:3000";
  }
  return url.replace(/\/$/, "");
}
