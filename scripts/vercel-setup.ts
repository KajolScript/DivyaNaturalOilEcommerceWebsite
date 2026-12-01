/**
 * Runs before `next build` on Vercel (package.json "vercel-build"):
 *  1. applies migrations using the direct/unpooled Neon URL,
 *  2. on staging only, seeds the demo catalogue when SEED_DEMO=true (idempotent),
 *  3. creates the admin from ADMIN_EMAIL + ADMIN_PASSWORD if that account does not exist yet.
 *     Existing accounts are left alone (so a password changed in the admin survives deploys);
 *     set ADMIN_PASSWORD_RESET=true for one deploy to force a reset.
 * Secrets come only from Vercel environment variables; nothing is printed.
 */
import "./_env";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { hashPassword } from "@/lib/auth-password";
import { db } from "@/lib/db";
import { runMigrations } from "@/lib/db/migrate";
import * as schema from "@/lib/db/schema";
import { settings, users } from "@/lib/db/schema";
import { seedDemo } from "@/lib/seed";
import { defaultSettings, saveSettings } from "@/lib/settings";

async function main() {
  const appEnv = process.env.APP_ENV ?? "production";
  const direct = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!direct || direct.startsWith("pglite:")) throw new Error("A Postgres DATABASE_URL (e.g. Neon) is required on Vercel");

  const pool = new Pool({ connectionString: direct, max: 1 });
  await runMigrations(drizzle(pool, { schema }), direct);
  await pool.end();
  console.log("[setup] migrations applied");

  if (process.env.SEED_DEMO === "true") {
    if (appEnv === "production") throw new Error("SEED_DEMO is not allowed when APP_ENV=production");
    const hadSettings = await db().query.settings.findFirst({ where: sql`${settings.key} = 'store'` });
    await seedDemo(db());
    // First seed only: turn on COD so reviewers can see both payment paths (test mode).
    if (!hadSettings) await saveSettings({ ...defaultSettings(), codEnabled: true }, null);
    console.log("[setup] demo catalogue ensured");
  }

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (email && password) {
    if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters");
    const existing = await db().query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
    if (!existing) {
      await db().insert(users).values({ email, name: "Store Admin", role: "admin", passwordHash: await hashPassword(password) });
      console.log("[setup] admin account created");
    } else if (process.env.ADMIN_PASSWORD_RESET === "true") {
      await db()
        .update(users)
        .set({ role: "admin", passwordHash: await hashPassword(password), isActive: true, sessionVersion: existing.sessionVersion + 1 })
        .where(sql`${users.id} = ${existing.id}`);
      console.log("[setup] admin password reset");
    } else {
      console.log("[setup] admin account exists; left unchanged");
    }
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("[setup] failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
