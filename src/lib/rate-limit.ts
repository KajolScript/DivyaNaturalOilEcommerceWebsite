import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super("Too many requests. Please wait and try again.");
    this.name = "RateLimitError";
  }
}

/**
 * Fixed-window limiter persisted in Postgres so it holds across serverless instances.
 * Returns remaining requests or throws RateLimitError.
 */
export async function rateLimit(name: string, id: string, limit: number, windowSeconds: number) {
  const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
  const key = `${name}:${id}:${bucket}`;
  const expiresAt = new Date((bucket + 1) * windowSeconds * 1000);
  const [row] = await db()
    .insert(rateLimits)
    .values({ key, count: 1, expiresAt })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  const count = row?.count ?? 1;
  if (count > limit) throw new RateLimitError(Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)));
  // Opportunistic cleanup of expired windows (cheap, bounded).
  if (Math.random() < 0.02) {
    await db().delete(rateLimits).where(sql`${rateLimits.expiresAt} < now() - interval '1 hour'`);
  }
  return limit - count;
}

export function clientIp(headers: Headers) {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return headers.get("x-real-ip") ?? "unknown";
}
