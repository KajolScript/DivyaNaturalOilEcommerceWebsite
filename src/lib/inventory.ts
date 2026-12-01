import { and, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { inventory, inventoryMovements, orderItems, orders } from "@/lib/db/schema";

export class OutOfStockError extends Error {
  constructor(public variantId: string, public sku?: string) {
    super(`Insufficient stock${sku ? ` for ${sku}` : ""}`);
    this.name = "OutOfStockError";
  }
}

type Line = { variantId: string; quantity: number; sku?: string };

/**
 * Reserve stock atomically. The conditional UPDATE only succeeds when enough unreserved stock
 * exists, so concurrent checkouts can never oversell (row-level locking is done by Postgres).
 * Must be called inside a transaction so a partial failure rolls everything back.
 */
export async function reserveStock(tx: DbOrTx, orderId: string, lines: Line[]) {
  // Lock rows in a stable order to avoid deadlocks between concurrent multi-line orders.
  const sorted = [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const l of sorted) {
    const updated = await tx
      .update(inventory)
      .set({ reserved: sql`${inventory.reserved} + ${l.quantity}` })
      .where(and(eq(inventory.variantId, l.variantId), sql`${inventory.onHand} - ${inventory.reserved} >= ${l.quantity}`))
      .returning({ variantId: inventory.variantId });
    if (updated.length === 0) throw new OutOfStockError(l.variantId, l.sku);
    await tx.insert(inventoryMovements).values({
      variantId: l.variantId,
      reason: "reservation",
      reservedDelta: l.quantity,
      orderId,
    });
  }
}

async function orderLines(tx: DbOrTx, orderId: string) {
  const rows = await tx
    .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  return rows.filter((r): r is { variantId: string; quantity: number } => r.variantId !== null);
}

/**
 * Release a reservation exactly once (guarded by reservation_released_at / stock_committed_at).
 * Returns false when there was nothing to release.
 */
export async function releaseReservation(tx: DbOrTx, orderId: string, note: string) {
  const claimed = await tx
    .update(orders)
    .set({ reservationReleasedAt: new Date() })
    .where(
      and(eq(orders.id, orderId), sql`${orders.reservationReleasedAt} IS NULL`, sql`${orders.stockCommittedAt} IS NULL`),
    )
    .returning({ id: orders.id });
  if (claimed.length === 0) return false;
  for (const l of await orderLines(tx, orderId)) {
    await tx
      .update(inventory)
      .set({ reserved: sql`GREATEST(${inventory.reserved} - ${l.quantity}, 0)` })
      .where(eq(inventory.variantId, l.variantId));
    await tx.insert(inventoryMovements).values({
      variantId: l.variantId,
      reason: "reservation_release",
      reservedDelta: -l.quantity,
      orderId,
      note,
    });
  }
  return true;
}

/** Convert a live reservation into a sale (on_hand and reserved both drop). Idempotent. */
export async function commitReservation(tx: DbOrTx, orderId: string) {
  const claimed = await tx
    .update(orders)
    .set({ stockCommittedAt: new Date() })
    .where(
      and(eq(orders.id, orderId), sql`${orders.stockCommittedAt} IS NULL`, sql`${orders.reservationReleasedAt} IS NULL`),
    )
    .returning({ id: orders.id });
  if (claimed.length === 0) return false;
  for (const l of await orderLines(tx, orderId)) {
    await tx
      .update(inventory)
      .set({ onHand: sql`${inventory.onHand} - ${l.quantity}`, reserved: sql`${inventory.reserved} - ${l.quantity}` })
      .where(eq(inventory.variantId, l.variantId));
    await tx.insert(inventoryMovements).values({
      variantId: l.variantId,
      reason: "sale",
      onHandDelta: -l.quantity,
      reservedDelta: -l.quantity,
      orderId,
    });
  }
  return true;
}

/**
 * For a payment that arrives after its reservation already expired: try to take the stock
 * directly. Returns false if stock is no longer available (order then needs attention).
 */
export async function reacquireAndCommit(tx: DbOrTx, orderId: string) {
  const lines = await orderLines(tx, orderId);
  const sorted = [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const l of sorted) {
    const ok = await tx
      .update(inventory)
      .set({ onHand: sql`${inventory.onHand} - ${l.quantity}` })
      .where(and(eq(inventory.variantId, l.variantId), sql`${inventory.onHand} - ${inventory.reserved} >= ${l.quantity}`))
      .returning({ v: inventory.variantId });
    if (ok.length === 0) throw new OutOfStockError(l.variantId);
    await tx.insert(inventoryMovements).values({
      variantId: l.variantId,
      reason: "sale",
      onHandDelta: -l.quantity,
      orderId,
      note: "late payment after reservation expiry",
    });
  }
  await tx.update(orders).set({ stockCommittedAt: new Date() }).where(eq(orders.id, orderId));
}

/** Put committed stock back (cancellation after commit, RTO received, return received). */
export async function restockOrder(
  tx: DbOrTx,
  orderId: string,
  reason: "cancellation_restock" | "return_restock" | "rto_restock",
  actorUserId: string | null,
) {
  for (const l of await orderLines(tx, orderId)) {
    await tx
      .update(inventory)
      .set({ onHand: sql`${inventory.onHand} + ${l.quantity}` })
      .where(eq(inventory.variantId, l.variantId));
    await tx.insert(inventoryMovements).values({
      variantId: l.variantId,
      reason,
      onHandDelta: l.quantity,
      orderId,
      actorUserId,
    });
  }
}

export async function adjustStock(
  tx: DbOrTx,
  variantId: string,
  delta: number,
  reason: "restock" | "adjustment",
  actorUserId: string,
  note?: string,
) {
  if (!Number.isInteger(delta) || delta === 0) throw new Error("Delta must be a non-zero integer");
  const updated = await tx
    .update(inventory)
    .set({ onHand: sql`${inventory.onHand} + ${delta}` })
    .where(and(eq(inventory.variantId, variantId), sql`${inventory.onHand} + ${delta} >= ${inventory.reserved}`))
    .returning({ onHand: inventory.onHand });
  if (updated.length === 0) throw new Error("Adjustment would drop stock below reserved quantity");
  await tx.insert(inventoryMovements).values({ variantId, reason, onHandDelta: delta, actorUserId, note });
  return updated[0]!.onHand;
}
