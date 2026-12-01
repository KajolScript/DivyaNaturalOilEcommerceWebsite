import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthzError } from "@/lib/authz";
import { ConfigError } from "@/lib/env";
import { CheckoutError } from "@/lib/orders/checkout";
import { PaymentError } from "@/lib/orders/payments";
import { RateLimitError } from "@/lib/rate-limit";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * CSRF defence for cookie-authenticated JSON endpoints: browsers always send Origin on
 * cross-site POSTs, so we require it to match this host. (Server Actions get the same check
 * from Next.js automatically.)
 */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new AuthzError(403, "Missing origin");
  try {
    if (new URL(origin).host !== host) throw new AuthzError(403, "Cross-origin request blocked");
  } catch (e) {
    if (e instanceof AuthzError) throw e;
    throw new AuthzError(403, "Bad origin");
  }
}

export async function readJson(req: Request, maxBytes = 32_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new CheckoutError("Request too large", "too_large", 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new CheckoutError("Invalid JSON", "bad_json", 400);
  }
}

/** Maps known errors to safe responses; unknown errors are logged without payloads. */
export function errorResponse(err: unknown, context: string) {
  if (err instanceof ZodError) return json({ error: err.issues[0]?.message ?? "Invalid input", code: "validation" }, 422);
  if (err instanceof RateLimitError) return json({ error: err.message, code: "rate_limited" }, 429, { "Retry-After": String(err.retryAfterSeconds) });
  if (err instanceof AuthzError) return json({ error: err.message, code: "forbidden" }, err.status);
  if (err instanceof CheckoutError) return json({ error: err.message, code: err.code }, err.status);
  if (err instanceof PaymentError) return json({ error: err.message, code: "payment" }, err.status);
  if (err instanceof ConfigError) {
    console.error(`[${context}] configuration error: ${err.message}`);
    return json({ error: "This service is not configured yet. Please contact the store.", code: "config" }, 503);
  }
  console.error(`[${context}] unexpected error: ${err instanceof Error ? `${err.name}: ${err.message}` : "unknown"}`);
  return json({ error: "Something went wrong. Please try again.", code: "server" }, 500);
}
