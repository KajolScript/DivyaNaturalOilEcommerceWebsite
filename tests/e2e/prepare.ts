/**
 * Prepares an isolated E2E database (embedded PGlite, mock adapters) before `next start`.
 * Only used by Playwright; refuses to run unless APP_ENV=test.
 */
import { rmSync } from "node:fs";
import { db } from "@/lib/db";
import { runMigrations } from "@/lib/db/migrate";
import { users } from "@/lib/db/schema";
import { hashPassword } from "@/lib/auth-password";
import { seedDemo } from "@/lib/seed";
import { defaultSettings, saveSettings } from "@/lib/settings";

async function main() {
  if (process.env.APP_ENV !== "test") throw new Error("prepare.ts requires APP_ENV=test");
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("pglite:./.data/e2e")) throw new Error("E2E must use pglite:./.data/e2e");
  rmSync(url.slice("pglite:".length), { recursive: true, force: true });
  await runMigrations(db(), url);
  await seedDemo(db());
  await saveSettings({ ...defaultSettings(), codEnabled: true, pickupPincode: "110001", supportEmail: "support@example.test" }, null);
  const pw = process.env.E2E_PASSWORD!;
  await db()
    .insert(users)
    .values([
      { email: "e2e-admin@example.test", name: "E2E Admin", role: "admin", passwordHash: await hashPassword(pw) },
      { email: "e2e-customer@example.test", name: "E2E Customer", role: "customer", passwordHash: await hashPassword(pw) },
    ]);
  console.log("E2E database ready");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
