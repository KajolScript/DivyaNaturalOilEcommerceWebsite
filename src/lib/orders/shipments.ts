import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { sha256Hex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { orderItems, orders, productVariants, shipmentEvents, shipments, type Shipment } from "@/lib/db/schema";
import { enqueueJob } from "@/lib/jobs";
import { parcelDimensions } from "@/lib/pricing";
import { pickupLocation, ShippingError, shippingProvider, type TrackingEventInput } from "@/lib/shipping/shiprocket";
import { mapProviderStatus, shouldAdvance, type ShipmentStatus } from "@/lib/shipping/status-map";
import { enqueueOrderEmail } from "./notify";

export class ShipmentFlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShipmentFlowError";
  }
}

/**
 * Admin marks an order packed. Only paid online orders or confirmed COD orders qualify. Creates
 * the shipment record and queues provider creation in the same transaction (durable outbox).
 */
export async function markPacked(orderId: string, actorUserId: string, dims?: { lengthCm: number; breadthCm: number; heightCm: number; weightGrams: number }) {
  await db().transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!o) throw new ShipmentFlowError("Order not found");
    const payable = (o.paymentMethod === "online" && o.paymentStatus === "paid") || (o.paymentMethod === "cod" && o.paymentStatus === "cod_pending");
    if (o.status !== "confirmed" || !payable) throw new ShipmentFlowError("Only confirmed orders with verified payment (or confirmed COD) can be packed.");
    await tx.update(orders).set({ status: "packed" }).where(eq(orders.id, orderId));
    await tx
      .insert(shipments)
      .values({ orderId, provider: shippingProvider().name, externalReference: o.orderNumber, status: "pending" })
      .onConflictDoNothing({ target: shipments.orderId });
    await enqueueJob(tx, "create_shipment", { orderId, dims: dims ?? null }, { dedupeKey: `ship:create:${orderId}` });
    await audit({ action: "order.packed", entityType: "order", entityId: orderId, actorUserId, data: dims ? { dims } : undefined }, tx);
  });
}

const pickDims = (v: { lengthCm: number; breadthCm: number; heightCm: number }) => ({ lengthCm: v.lengthCm, breadthCm: v.breadthCm, heightCm: v.heightCm });

async function setShipment(id: string, patch: Partial<Shipment>) {
  await db().update(shipments).set(patch).where(eq(shipments.id, id));
}

/**
 * Idempotent shipment state machine: create provider order → assign AWB → label → pickup.
 * Every step persists its result before the next, so a retry resumes where it stopped. An
 * ambiguous create (timeout/5xx) is reconciled by looking the order up by our stable
 * reference before trying again, preventing duplicate shipments.
 */
export async function processCreateShipment(payload: { orderId: string; dims?: { lengthCm: number; breadthCm: number; heightCm: number; weightGrams: number } | null }) {
  const provider = shippingProvider();
  const order = await db().query.orders.findFirst({ where: eq(orders.id, payload.orderId) });
  if (!order) return;
  let sh = await db().query.shipments.findFirst({ where: eq(shipments.orderId, order.id) });
  if (!sh || ["cancelled", "delivered", "rto_delivered", "lost"].includes(sh.status)) return;
  if (order.status === "cancelled") return;

  if (!sh.providerOrderId) {
    if (sh.status === "creating") {
      const found = await provider.findOrderByReference(sh.externalReference);
      if (found) {
        await setShipment(sh.id, { providerOrderId: found.providerOrderId, providerShipmentId: found.providerShipmentId, awb: found.awb, courierName: found.courierName, status: found.awb ? "awb_assigned" : "created", lastError: null });
        sh = (await db().query.shipments.findFirst({ where: eq(shipments.id, sh.id) }))!;
      }
    }
    if (!sh.providerOrderId) {
      await setShipment(sh.id, { status: "creating" });
      const lines = await db().select().from(orderItems).where(eq(orderItems.orderId, order.id));
      let box = payload.dims ?? null;
      if (!box) {
        const ids = lines.map((l) => l.variantId).filter((v): v is string => !!v);
        const vs = ids.length ? await db().select().from(productVariants).where(inArray(productVariants.id, ids)) : [];
        const dimsFor = (variantId: string | null) => vs.find((v) => v.id === variantId) ?? { lengthCm: 20, breadthCm: 15, heightCm: 10 };
        box = {
          ...parcelDimensions(lines.map((l) => ({ ...pickDims(dimsFor(l.variantId)), quantity: l.quantity }))),
          weightGrams: order.shippingQuote.weightGrams,
        };
      }
      const a = order.shippingAddress;
      try {
        const created = await provider.createOrder({
          reference: sh.externalReference,
          orderDate: order.placedAt,
          pickupLocation: pickupLocation(),
          customer: { name: a.name, email: order.email, phone: a.phone },
          address: { line1: [a.line1, a.landmark].filter(Boolean).join(", "), line2: a.line2, city: a.city, state: a.state, pincode: a.pincode },
          items: lines.map((l) => ({ name: `${l.productName} ${l.variantName}`, sku: l.sku, units: l.quantity, sellingPricePaise: l.unitPricePaise, taxRateBps: l.taxRateBps, hsn: l.hsnCode })),
          paymentMethod: order.paymentMethod === "cod" ? "COD" : "Prepaid",
          subTotalPaise: order.subtotalPaise + order.codFeePaise,
          discountPaise: order.discountPaise,
          shippingPaise: order.shippingPaise,
          weightKg: Math.max(0.1, Math.ceil(box.weightGrams / 100) / 10),
          lengthCm: box.lengthCm,
          breadthCm: box.breadthCm,
          heightCm: box.heightCm,
        });
        await setShipment(sh.id, { providerOrderId: created.providerOrderId, providerShipmentId: created.providerShipmentId, awb: created.awb, courierName: created.courierName, status: created.awb ? "awb_assigned" : "created", lastError: null });
      } catch (err) {
        const ambiguous = err instanceof ShippingError && err.ambiguous;
        await setShipment(sh.id, { status: ambiguous ? "creating" : "failed", lastError: (err as Error).message.slice(0, 500) });
        throw err;
      }
      sh = (await db().query.shipments.findFirst({ where: eq(shipments.id, sh.id) }))!;
    }
  }

  const providerShipmentId = sh.providerShipmentId;
  if (!providerShipmentId) throw new ShippingError("Provider shipment id missing; reconcile in Shiprocket panel");

  if (!sh.awb) {
    const r = await provider.assignAwb(providerShipmentId, order.shippingQuote.courierId);
    await setShipment(sh.id, { awb: r.awb, courierName: r.courierName, courierId: r.courierId, status: "awb_assigned", lastError: null });
    sh = { ...sh, awb: r.awb, courierName: r.courierName, status: "awb_assigned" };
  }
  if (!sh.labelUrl) {
    const url = await provider.generateLabel(providerShipmentId);
    await setShipment(sh.id, { labelUrl: url });
  }
  if (!sh.pickupScheduledAt) {
    await provider.schedulePickup(providerShipmentId);
    await setShipment(sh.id, { pickupScheduledAt: new Date(), status: sh.status === "awb_assigned" || sh.status === "created" ? "pickup_scheduled" : sh.status, lastError: null });
  }
  await audit({ action: "shipment.ready", entityType: "order", entityId: order.id, actorType: "system", data: { awb: sh.awb } });
}

/** Admin action: cancel at the provider (only before pickup) and mark cancelled locally. */
export async function cancelShipment(orderId: string, actorUserId: string) {
  const sh = await db().query.shipments.findFirst({ where: eq(shipments.orderId, orderId) });
  if (!sh) throw new ShipmentFlowError("No shipment for this order");
  if (!["pending", "creating", "created", "awb_assigned", "pickup_scheduled", "failed"].includes(sh.status))
    throw new ShipmentFlowError("Shipment is already moving and cannot be cancelled here");
  if (sh.providerOrderId) await shippingProvider().cancel(sh.providerOrderId);
  await db().transaction(async (tx) => {
    await tx.update(shipments).set({ status: "cancelled" }).where(eq(shipments.id, sh.id));
    await tx.update(orders).set({ status: "confirmed" }).where(and(eq(orders.id, orderId), eq(orders.status, "packed")));
    await audit({ action: "shipment.cancelled", entityType: "order", entityId: orderId, actorUserId }, tx);
  });
}

/** Admin action: allow a cancelled/failed shipment to be created again. */
export async function resetShipmentForRetry(orderId: string, actorUserId: string) {
  await db().transaction(async (tx) => {
    const sh = await tx.query.shipments.findFirst({ where: eq(shipments.orderId, orderId) });
    if (!sh || !["failed", "cancelled"].includes(sh.status)) throw new ShipmentFlowError("Shipment is not in a retryable state");
    if (sh.status === "cancelled") {
      // A cancelled provider order cannot be reused; start fresh with a suffixed reference.
      await tx.delete(shipments).where(eq(shipments.id, sh.id));
      const o = await tx.query.orders.findFirst({ where: eq(orders.id, orderId) });
      await tx.insert(shipments).values({ orderId, provider: sh.provider, externalReference: `${o!.orderNumber}-R${Date.now().toString(36).slice(-4).toUpperCase()}`, status: "pending" });
      await tx.update(orders).set({ status: "packed" }).where(and(eq(orders.id, orderId), eq(orders.status, "confirmed")));
    } else {
      await tx.update(shipments).set({ status: "pending", lastError: null }).where(eq(shipments.id, sh.id));
    }
    await enqueueJob(tx, "create_shipment", { orderId }, { dedupeKey: `ship:create:${orderId}:${Date.now()}` });
    await audit({ action: "shipment.retry", entityType: "order", entityId: orderId, actorUserId }, tx);
  });
}

export type TrackingUpdate = {
  awb?: string | null;
  reference?: string | null;
  providerStatus: string;
  providerStatusId?: number | null;
  etd?: string | null;
  events: TrackingEventInput[];
  occurredAt?: Date;
};

const ORDER_EFFECTS: Partial<Record<ShipmentStatus, "shipped" | "delivered" | "rto">> = {
  in_transit: "shipped",
  out_for_delivery: "shipped",
  undelivered: "shipped",
  delivered: "delivered",
  rto_initiated: "rto",
  rto_delivered: "rto",
};

/**
 * Applies a tracking update from a webhook or a poll. Events are deduplicated by content hash;
 * the shipment only moves forward (or into RTO), so out-of-order deliveries are harmless.
 */
export async function applyTrackingUpdate(u: TrackingUpdate) {
  const where = u.awb ? eq(shipments.awb, u.awb) : u.reference ? eq(shipments.externalReference, u.reference) : null;
  if (!where) return { applied: false, reason: "no identifier" };
  const sh = await db().query.shipments.findFirst({ where });
  if (!sh) return { applied: false, reason: "unknown shipment" };

  return db().transaction(async (tx) => {
    let inserted = 0;
    const all = [...u.events];
    if (u.occurredAt) all.push({ providerStatus: u.providerStatus, location: null, occurredAt: u.occurredAt, srStatusId: u.providerStatusId ?? null });
    for (const e of all) {
      const key = sha256Hex([sh.id, e.providerStatus, e.activity ?? "", e.location ?? "", e.occurredAt.toISOString()].join("|"));
      const r = await tx
        .insert(shipmentEvents)
        .values({ shipmentId: sh.id, eventKey: key, providerStatus: e.providerStatus.slice(0, 120), status: mapProviderStatus(e.providerStatus, e.srStatusId), location: e.location?.slice(0, 160) ?? null, occurredAt: e.occurredAt })
        .onConflictDoNothing({ target: shipmentEvents.eventKey })
        .returning({ id: shipmentEvents.id });
      inserted += r.length;
    }

    const [locked] = await tx.select().from(shipments).where(eq(shipments.id, sh.id)).for("update");
    const next = mapProviderStatus(u.providerStatus, u.providerStatusId);
    let advanced = false;
    if (locked && next && shouldAdvance(locked.status, next)) {
      advanced = true;
      await tx.update(shipments).set({ status: next, providerStatus: u.providerStatus.slice(0, 120), etd: u.etd ?? locked.etd, lastEventAt: new Date() }).where(eq(shipments.id, sh.id));
      const effect = ORDER_EFFECTS[next];
      if (effect === "shipped") {
        await tx.update(orders).set({ status: "shipped" }).where(and(eq(orders.id, sh.orderId), inArray(orders.status, ["packed", "confirmed"])));
      } else if (effect === "delivered") {
        await tx
          .update(orders)
          .set({ status: "delivered", deliveredAt: new Date(), paymentStatus: sql`CASE WHEN ${orders.paymentMethod} = 'cod' THEN 'cod_collected'::order_payment_status ELSE ${orders.paymentStatus} END` })
          .where(and(eq(orders.id, sh.orderId), inArray(orders.status, ["packed", "shipped", "confirmed"])));
      } else if (effect === "rto") {
        await tx
          .update(orders)
          .set({ status: "rto", ...(next === "rto_delivered" ? { needsAttention: true, attentionReason: "RTO received at origin — inspect parcel and restock from the order page." } : {}) })
          .where(eq(orders.id, sh.orderId));
      }
      if (["in_transit", "out_for_delivery", "delivered"].includes(next)) {
        await enqueueOrderEmail(tx, sh.orderId, `shipment_${next}` as const);
      }
      await audit({ action: "shipment.status", entityType: "order", entityId: sh.orderId, actorType: "webhook", data: { from: locked.status, to: next, provider: u.providerStatus } }, tx);
    } else if (locked && u.etd && u.etd !== locked.etd) {
      await tx.update(shipments).set({ etd: u.etd }).where(eq(shipments.id, sh.id));
    }
    return { applied: advanced || inserted > 0, advanced, inserted };
  });
}

/** Poll the provider for one shipment (reconciliation for missed webhooks). */
export async function syncShipment(payload: { orderId: string }) {
  const sh = await db().query.shipments.findFirst({ where: eq(shipments.orderId, payload.orderId) });
  if (!sh?.awb) return;
  const t = await shippingProvider().track(sh.awb);
  await applyTrackingUpdate({ awb: sh.awb, providerStatus: t.providerStatus, providerStatusId: t.providerStatusId, etd: t.etd, events: t.events });
}

/** Queue tracking syncs for shipments still in motion (scheduled reconciliation). */
export async function queueActiveShipmentSyncs(limit = 100) {
  const active = await db()
    .select({ orderId: shipments.orderId })
    .from(shipments)
    .where(inArray(shipments.status, ["awb_assigned", "pickup_scheduled", "in_transit", "out_for_delivery", "undelivered", "rto_initiated"]))
    .orderBy(desc(shipments.updatedAt))
    .limit(limit);
  const bucket = Math.floor(Date.now() / (30 * 60_000));
  for (const a of active) await enqueueJob(db(), "sync_shipment", { orderId: a.orderId }, { dedupeKey: `ship:sync:${a.orderId}:${bucket}`, maxAttempts: 3 });
  return active.length;
}
