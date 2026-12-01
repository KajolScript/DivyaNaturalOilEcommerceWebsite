"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { inventory, products, productVariants } from "@/lib/db/schema";

const ids = z.array(z.string().uuid()).max(30);

export type CartAvailability = Record<string, { pricePaise: number; mrpPaise: number; available: number; active: boolean }>;

/** Current price and stock for cart lines (display only; checkout re-prices server-side). */
export async function refreshCart(variantIds: string[]): Promise<CartAvailability> {
  const parsed = ids.safeParse(variantIds);
  if (!parsed.success || parsed.data.length === 0) return {};
  const rows = await db()
    .select({ id: productVariants.id, price: productVariants.pricePaise, mrp: productVariants.mrpPaise, vActive: productVariants.isActive, pActive: products.isActive, onHand: inventory.onHand, reserved: inventory.reserved })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
    .where(and(inArray(productVariants.id, parsed.data)));
  const out: CartAvailability = {};
  for (const r of rows) {
    out[r.id] = { pricePaise: r.price, mrpPaise: r.mrp, available: Math.max(0, (r.onHand ?? 0) - (r.reserved ?? 0)), active: r.vActive && r.pActive };
  }
  return out;
}
