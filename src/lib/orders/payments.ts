import { randomUUID } from "node:crypto";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { coupons, orders, payments, refunds } from "@/lib/db/schema";
import { commitReservation, OutOfStockError, reacquireAndCommit, releaseReservation } from "@/lib/inventory";
import { GatewayError, paymentGateway, type GatewayPayment } from "@/lib/payments/razorpay";
import { enqueueOrderEmail } from "./notify";

export class PaymentError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "PaymentError";
  }
}

type Source = "checkout_callback" | "webhook" | "reconciliation";

/**
 * The single path that can mark an online order paid. It never trusts the browser or a webhook
 * payload: the payment is fetched from Razorpay, matched to our gateway order, amount and
 * currency, captured if only authorized, and then applied once under a row lock.
 */
export async function confirmOnlinePayment(providerOrderId: string, providerPaymentId: string, source: Source) {
  const gateway = paymentGateway();
  const record = await db().query.payments.findFirst({ where: eq(payments.providerOrderId, providerOrderId) });
  if (!record) throw new PaymentError("Unknown payment order", 404);
  const order = await db().query.orders.findFirst({ where: eq(orders.id, record.orderId) });
  if (!order) throw new PaymentError("Unknown order", 404);

  let p: GatewayPayment = await gateway.fetchPayment(providerPaymentId);
  if (p.order_id !== providerOrderId) throw new PaymentError("Payment does not belong to this order", 400);
  if (p.amount !== order.totalPaise || p.currency !== order.currency) {
    await flagOrder(order.id, `Payment ${providerPaymentId} amount/currency mismatch`, { amount: p.amount, currency: p.currency });
    throw new PaymentError("Payment amount mismatch", 400);
  }
  if (p.status === "failed") {
    await recordPaymentFailure(providerOrderId, p.id, p.error_code ?? null, p.error_description ?? null);
    return { status: "failed" as const, orderId: order.id };
  }
  if (p.status === "created") return { status: "pending" as const, orderId: order.id };
  if (p.status === "authorized") {
    try {
      p = await gateway.capture(p.id, order.totalPaise, order.currency);
    } catch (err) {
      // A concurrent capture (webhook vs callback) may have won; re-read the payment.
      if (err instanceof GatewayError && err.status === 400) p = await gateway.fetchPayment(p.id);
      else throw err;
    }
  }
  if (p.status !== "captured" && p.status !== "refunded") return { status: "pending" as const, orderId: order.id };

  const outcome = await db().transaction(async (tx) => {
    const [locked] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
    if (!locked) throw new PaymentError("Order vanished", 404);

    const samePayment = await tx.query.payments.findFirst({ where: eq(payments.providerPaymentId, p.id) });
    if (samePayment?.status === "captured") return "duplicate" as const;

    if (locked.paymentStatus === "paid" || locked.paymentStatus === "refunded" || locked.paymentStatus === "partially_refunded") {
      // A second, different successful payment for an already-paid order: record and flag for refund.
      await tx
        .insert(payments)
        .values({ orderId: locked.id, provider: "razorpay", providerPaymentId: p.id, amountPaise: p.amount, currency: p.currency, status: "captured", method: p.method, capturedAt: new Date() })
        .onConflictDoNothing();
      await tx
        .update(orders)
        .set({ needsAttention: true, attentionReason: `Duplicate payment ${p.id} captured — refund it from the payments panel.` })
        .where(eq(orders.id, locked.id));
      await audit({ action: "payment.duplicate_captured", entityType: "order", entityId: locked.id, actorType: "system", data: { paymentId: p.id, source } }, tx);
      return "duplicate_payment" as const;
    }

    await tx
      .update(payments)
      .set({ providerPaymentId: p.id, status: "captured", method: p.method ?? null, capturedAt: new Date(), errorCode: null, errorDescription: null })
      .where(eq(payments.id, record.id));

    let attention: string | null = null;
    const committed = await commitReservation(tx, locked.id);
    if (!committed && !locked.stockCommittedAt) {
      // Reservation had expired/been released before the payment landed.
      try {
        await reacquireAndCommit(tx, locked.id);
      } catch (err) {
        if (!(err instanceof OutOfStockError)) throw err;
        attention = "Paid after reservation expired and stock is no longer available — refund or restock.";
      }
      if (locked.couponId && (locked.status === "cancelled" || locked.status === "payment_failed")) {
        await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(eq(coupons.id, locked.couponId));
      }
    }
    await tx
      .update(orders)
      .set({
        status: "confirmed",
        paymentStatus: "paid",
        paidAt: new Date(),
        cancelledAt: null,
        ...(attention ? { needsAttention: true, attentionReason: attention } : {}),
      })
      .where(eq(orders.id, locked.id));
    await enqueueOrderEmail(tx, locked.id, "order_confirmed");
    await enqueueOrderEmail(tx, locked.id, "admin_new_order");
    await audit({ action: "payment.captured", entityType: "order", entityId: locked.id, actorType: source === "webhook" ? "webhook" : "system", data: { paymentId: p.id, source } }, tx);
    return "paid" as const;
  });
  return { status: outcome === "duplicate_payment" ? ("duplicate_payment" as const) : ("paid" as const), orderId: order.id };
}

/** Records a failed attempt. The order stays open so the customer can retry until expiry. */
export async function recordPaymentFailure(providerOrderId: string, paymentId: string | null, code: string | null, description: string | null) {
  await db().transaction(async (tx) => {
    const record = await tx.query.payments.findFirst({ where: eq(payments.providerOrderId, providerOrderId) });
    if (!record || record.status === "captured") return; // never downgrade a captured payment
    await tx
      .update(payments)
      .set({ status: "failed", errorCode: code?.slice(0, 100) ?? null, errorDescription: description?.slice(0, 300) ?? null })
      .where(and(eq(payments.id, record.id), sql`${payments.status} <> 'captured'`));
    await audit({ action: "payment.failed", entityType: "order", entityId: record.orderId, actorType: "system", data: { paymentId, code } }, tx);
  });
}

async function flagOrder(orderId: string, reason: string, data: Record<string, unknown>) {
  await db().update(orders).set({ needsAttention: true, attentionReason: reason }).where(eq(orders.id, orderId));
  await audit({ action: "order.flagged", entityType: "order", entityId: orderId, actorType: "system", data: { reason, ...data } });
}

/** Expires an unpaid online order: releases stock, returns the coupon use. Idempotent. */
export async function expireUnpaidOrder(orderId: string, reason = "Payment not completed in time") {
  return db().transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!o || o.status !== "pending_payment") return false;
    await releaseReservation(tx, o.id, reason);
    await tx.update(orders).set({ status: "payment_failed", paymentStatus: "failed", cancelledAt: new Date() }).where(eq(orders.id, o.id));
    if (o.couponId) await tx.update(coupons).set({ usedCount: sql`GREATEST(${coupons.usedCount} - 1, 0)` }).where(eq(coupons.id, o.couponId));
    await audit({ action: "order.expired", entityType: "order", entityId: o.id, actorType: "system", data: { reason } }, tx);
    return true;
  });
}

/**
 * Reconciliation for missed/out-of-order webhooks: asks Razorpay for the payments of every open
 * online order, applies captures, and only then expires orders whose reservation lapsed.
 */
export async function reconcilePendingPayments(opts: { olderThanMinutes?: number; limit?: number } = {}) {
  const cutoff = new Date(Date.now() - (opts.olderThanMinutes ?? 2) * 60_000);
  const open = await db()
    .select({ order: orders, providerOrderId: payments.providerOrderId })
    .from(orders)
    .leftJoin(payments, and(eq(payments.orderId, orders.id), eq(payments.provider, "razorpay")))
    .where(and(eq(orders.status, "pending_payment"), lt(orders.placedAt, cutoff)))
    .limit(opts.limit ?? 50);
  const summary = { checked: 0, paid: 0, expired: 0, errors: 0 };
  const gateway = paymentGateway();
  for (const row of open) {
    summary.checked++;
    try {
      let paid = false;
      if (row.providerOrderId) {
        const list = await gateway.fetchOrderPayments(row.providerOrderId);
        const good = list.find((p) => p.status === "captured" || p.status === "authorized");
        if (good) {
          const r = await confirmOnlinePayment(row.providerOrderId, good.id, "reconciliation");
          paid = r.status === "paid" || r.status === "duplicate_payment";
        }
      }
      if (paid) summary.paid++;
      else if (row.order.reservationExpiresAt && row.order.reservationExpiresAt < new Date()) {
        if (await expireUnpaidOrder(row.order.id)) summary.expired++;
      }
    } catch {
      summary.errors++;
    }
  }
  return summary;
}

/** Admin-initiated refund through Razorpay. Amount defaults to the remaining refundable amount. */
export async function refundOrder(orderId: string, amountPaise: number | null, reason: string, actorUserId: string) {
  const order = await db().query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order) throw new PaymentError("Order not found", 404);
  const captured = await db().query.payments.findMany({ where: and(eq(payments.orderId, orderId), eq(payments.status, "captured")) });
  const payment = captured.find((p) => p.provider === "razorpay" && p.providerPaymentId);
  if (!payment?.providerPaymentId) throw new PaymentError("No captured online payment to refund");
  const prior = await db().query.refunds.findMany({ where: and(eq(refunds.orderId, orderId), inArray(refunds.status, ["pending", "processed"])) });
  const refunded = prior.reduce((a, r) => a + r.amountPaise, 0);
  const capturedTotal = captured.reduce((a, p) => a + p.amountPaise, 0);
  const remaining = capturedTotal - refunded;
  const amount = amountPaise ?? remaining;
  if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) throw new PaymentError("Refund amount exceeds the refundable balance");

  const idem = `rf_${randomUUID().replace(/-/g, "")}`;
  const [row] = await db()
    .insert(refunds)
    .values({ orderId, paymentId: payment.id, idempotencyKey: idem, amountPaise: amount, status: "pending", reason, createdBy: actorUserId })
    .returning();
  try {
    const r = await paymentGateway().refund(payment.providerPaymentId, amount, idem, { order_number: order.orderNumber });
    await db().transaction(async (tx) => {
      await tx.update(refunds).set({ providerRefundId: r.id, status: r.status === "processed" ? "processed" : r.status === "failed" ? "failed" : "pending" }).where(eq(refunds.id, row!.id));
      const totalRefunded = refunded + amount;
      await tx
        .update(orders)
        .set({ paymentStatus: totalRefunded >= order.totalPaise ? "refunded" : "partially_refunded" })
        .where(eq(orders.id, orderId));
      await enqueueOrderEmail(tx, orderId, "refund_initiated", { amountPaise: amount, refundId: row!.id });
      await audit({ action: "refund.created", entityType: "order", entityId: orderId, actorUserId, data: { amount, refundId: r.id, reason } }, tx);
    });
    return row!.id;
  } catch (err) {
    await db().update(refunds).set({ status: "failed" }).where(eq(refunds.id, row!.id));
    await audit({ action: "refund.failed", entityType: "order", entityId: orderId, actorUserId, data: { error: (err as Error).message } });
    throw new PaymentError(`Refund failed: ${(err as Error).message}`, 502);
  }
}

/** Applies refund.processed / refund.failed webhooks. */
export async function applyRefundEvent(providerRefundId: string, status: "processed" | "failed") {
  await db().update(refunds).set({ status }).where(eq(refunds.providerRefundId, providerRefundId));
}
