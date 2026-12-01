import { and, asc, eq, inArray } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { orderItems, orders, returns, shipmentEvents, shipments } from "@/lib/db/schema";
import { releaseReservation, restockOrder } from "@/lib/inventory";
import { SHIPMENT_STATUS_LABEL } from "@/lib/shipping/status-map";
import { enqueueOrderEmail, trackingTokenHash } from "./notify";

export class OrderActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderActionError";
  }
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  pending_payment: "Awaiting payment",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  payment_failed: "Payment not completed",
  rto: "Returned to origin",
  returned: "Returned",
};

/** Admin cancellation before dispatch. Paid orders must then be refunded from the payments panel. */
export async function cancelOrder(orderId: string, reason: string, actorUserId: string) {
  return db().transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!o) throw new OrderActionError("Order not found");
    if (!["pending_payment", "confirmed", "packed"].includes(o.status)) throw new OrderActionError("Only orders that have not shipped can be cancelled");
    const sh = await tx.query.shipments.findFirst({ where: eq(shipments.orderId, orderId) });
    if (sh && !["pending", "failed", "cancelled"].includes(sh.status)) throw new OrderActionError("Cancel the shipment first");
    if (o.stockCommittedAt) await restockOrder(tx, orderId, "cancellation_restock", actorUserId);
    else await releaseReservation(tx, orderId, "order cancelled");
    await tx
      .update(orders)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        ...(o.paymentStatus === "paid" ? { needsAttention: true, attentionReason: "Cancelled after payment — issue refund." } : {}),
        ...(o.paymentStatus === "cod_pending" || o.paymentStatus === "pending" ? { paymentStatus: "failed" as const } : {}),
      })
      .where(eq(orders.id, orderId));
    if (sh) await tx.update(shipments).set({ status: "cancelled" }).where(eq(shipments.id, sh.id));
    await enqueueOrderEmail(tx, orderId, "order_cancelled", { reason });
    await audit({ action: "order.cancelled", entityType: "order", entityId: orderId, actorUserId, data: { reason } }, tx);
  });
}

/** RTO parcel received back at the warehouse: restock once and clear the attention flag. */
export async function receiveRto(orderId: string, actorUserId: string, restock: boolean) {
  await db().transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!o || o.status !== "rto") throw new OrderActionError("Order is not in RTO");
    if (restock && o.stockCommittedAt) await restockOrder(tx, orderId, "rto_restock", actorUserId);
    await tx.update(orders).set({ status: "returned", needsAttention: o.paymentStatus === "paid", attentionReason: o.paymentStatus === "paid" ? "RTO on prepaid order — refund if applicable." : null }).where(eq(orders.id, orderId));
    await audit({ action: "order.rto_received", entityType: "order", entityId: orderId, actorUserId, data: { restock } }, tx);
  });
}

export async function updateReturn(returnId: string, status: "approved" | "rejected" | "received" | "refunded" | "closed", actorUserId: string, note?: string, restock = false) {
  await db().transaction(async (tx) => {
    const [r] = await tx.select().from(returns).where(eq(returns.id, returnId)).for("update");
    if (!r) throw new OrderActionError("Return not found");
    const doRestock = status === "received" && restock && !r.restocked;
    if (doRestock) await restockOrder(tx, r.orderId, "return_restock", actorUserId);
    await tx.update(returns).set({ status, adminNote: note ?? r.adminNote, restocked: r.restocked || doRestock }).where(eq(returns.id, returnId));
    if (status === "received") await tx.update(orders).set({ status: "returned" }).where(eq(orders.id, r.orderId));
    await audit({ action: `return.${status}`, entityType: "order", entityId: r.orderId, actorUserId, data: { returnId, restock: doRestock } }, tx);
  });
}

/**
 * Privacy-safe tracking view for the opaque token link. Deliberately returns no name, email,
 * phone or street address — only order progress, item names and courier scan history.
 */
export async function getPublicTracking(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const order = await db().query.orders.findFirst({ where: eq(orders.trackingTokenHash, trackingTokenHash(token)) });
  if (!order) return null;
  const items = await db()
    .select({ productName: orderItems.productName, variantName: orderItems.variantName, quantity: orderItems.quantity })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const sh = await db().query.shipments.findFirst({ where: eq(shipments.orderId, order.id) });
  const events = sh
    ? await db()
        .select({ providerStatus: shipmentEvents.providerStatus, location: shipmentEvents.location, occurredAt: shipmentEvents.occurredAt })
        .from(shipmentEvents)
        .where(eq(shipmentEvents.shipmentId, sh.id))
        .orderBy(asc(shipmentEvents.occurredAt))
    : [];
  return {
    orderNumber: order.orderNumber,
    placedAt: order.placedAt.toISOString(),
    status: order.status,
    statusLabel: ORDER_STATUS_LABEL[order.status] ?? order.status,
    paymentMethod: order.paymentMethod,
    totalPaise: order.totalPaise,
    deliveryCity: order.shippingAddress.city,
    items,
    shipment: sh
      ? {
          status: sh.status,
          statusLabel: SHIPMENT_STATUS_LABEL[sh.status],
          courierName: sh.courierName,
          awb: sh.awb,
          etd: sh.etd,
          events: events.map((e) => ({ ...e, occurredAt: e.occurredAt.toISOString() })),
        }
      : null,
  };
}
export type PublicTracking = NonNullable<Awaited<ReturnType<typeof getPublicTracking>>>;

export async function requestReturn(orderId: string, userId: string, reason: string, details: string | undefined, windowDays: number) {
  const o = await db().query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.userId, userId)) });
  if (!o || o.status !== "delivered" || !o.deliveredAt) throw new OrderActionError("Only delivered orders can be returned");
  if (Date.now() - o.deliveredAt.getTime() > windowDays * 86_400_000) throw new OrderActionError("The return window for this order has closed");
  const open = await db().query.returns.findFirst({ where: and(eq(returns.orderId, orderId), inArray(returns.status, ["requested", "approved", "received"])) });
  if (open) throw new OrderActionError("A return request is already open for this order");
  await db().insert(returns).values({ orderId, userId, reason, details: details || null });
  await audit({ action: "return.requested", entityType: "order", entityId: orderId, actorUserId: userId });
}
