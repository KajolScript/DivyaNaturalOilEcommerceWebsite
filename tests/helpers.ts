import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { setDbForTests, type Database } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { inventory, productVariants } from "@/lib/db/schema";
import { seedDemo } from "@/lib/seed";
import { saveSettings, defaultSettings } from "@/lib/settings";
import type { CheckoutInput } from "@/lib/validation";

/** Fresh in-memory Postgres (PGlite) with migrations + demo seed, installed as the app DB. */
export async function freshDb() {
  const client = new PGlite();
  const database = drizzle(client, { schema }) as unknown as Database;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(database as any, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  setDbForTests(database);
  await seedDemo(database);
  await saveSettings({ ...defaultSettings(), codEnabled: true, pickupPincode: "110001" }, null, database);
  return database;
}

export async function variantBySku(database: Database, sku: string) {
  const v = await database.query.productVariants.findFirst({ where: eq(productVariants.sku, sku) });
  if (!v) throw new Error(`no variant ${sku}`);
  return v;
}

export async function setStock(database: Database, variantId: string, onHand: number) {
  await database.update(inventory).set({ onHand, reserved: 0 }).where(eq(inventory.variantId, variantId));
}

export async function stockOf(database: Database, variantId: string) {
  const r = await database.query.inventory.findFirst({ where: eq(inventory.variantId, variantId) });
  return { onHand: r!.onHand, reserved: r!.reserved };
}

export function checkoutInput(items: { variantId: string; quantity: number }[], over: Partial<CheckoutInput> = {}): CheckoutInput {
  return {
    idempotencyKey: randomUUID(),
    items,
    email: "buyer@example.com",
    address: { name: "Asha Verma", phone: "9876543210", line1: "12 Test Lane, Sector 4", line2: "", landmark: "", city: "Jaipur", state: "Rajasthan", pincode: "302001" },
    paymentMethod: "online",
    ...over,
  } as CheckoutInput;
}
