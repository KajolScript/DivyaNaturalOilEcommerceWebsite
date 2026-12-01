/**
 * Explicit admin bootstrap (there is no public admin signup).
 *   ADMIN_EMAIL=owner@example.com ADMIN_PASSWORD='long-unique-pass' npm run admin:create
 * Optional: ADMIN_NAME, ADMIN_ROLE=admin|staff. Re-running promotes/resets an existing user.
 */
import "./_env";
import { sql } from "drizzle-orm";
import { hashPassword } from "@/lib/auth-password";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const role = (process.env.ADMIN_ROLE ?? "admin") as "admin" | "staff";
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Set ADMIN_EMAIL");
  if (!password || password.length < 12) throw new Error("Set ADMIN_PASSWORD (min 12 characters)");
  if (!["admin", "staff"].includes(role)) throw new Error("ADMIN_ROLE must be admin or staff");
  const passwordHash = await hashPassword(password);
  const existing = await db().query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
  if (existing) {
    await db().update(users).set({ role, passwordHash, isActive: true, sessionVersion: existing.sessionVersion + 1 }).where(sql`${users.id} = ${existing.id}`);
    console.log(`Updated ${email} → role ${role}`);
  } else {
    await db().insert(users).values({ email, name: process.env.ADMIN_NAME ?? "Store Admin", role, passwordHash });
    console.log(`Created ${role} ${email}`);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
