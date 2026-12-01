import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/lib/db";
import { orderItems, orders, shipments } from "@/lib/db/schema";
import { env, requireVars, siteUrl } from "@/lib/env";
import { sha256Hex } from "@/lib/crypto";
import { emailSender } from "@/lib/email/send";
import {
  adminNewOrderEmail,
  orderCancelledEmail,
  orderConfirmedEmail,
  refundEmail,
  shipmentUpdateEmail,
  type OrderEmailData,
} from "@/lib/email/templates";
import { enqueueJob } from "@/lib/jobs";
import { getSettings } from "@/lib/settings";
import { SHIPMENT_STATUS_LABEL, type ShipmentStatus } from "@/lib/shipping/status-map";

/**
 * Opaque order-tracking token: HMAC(AUTH_SECRET, order id). Recomputable for emails and
 * idempotent replays; only its SHA-256 is stored, so a DB leak does not expose working links.
 * Rotating AUTH_SECRET invalidates previously issued tracking links.
 */
export function trackingTokenFor(orderId: string) {
  const { AUTH_SECRET } = requireVars(env(), ["AUTH_SECRET"], "AUTH_SECRET");
  return createHmac("sha256", AUTH_SECRET).update(`track:${orderId}`).digest("base64url");
}
export const trackingTokenHash = (token: string) => sha256Hex(token);
export const trackingUrl = (orderId: string) => `${siteUrl()}/track/${trackingTokenFor(orderId)}`;

export type EmailKind =
  | "order_confirmed"
  | "admin_new_order"
  | "order_cancelled"
  | "refund_initiated"
  | `shipment_${ShipmentStatus}`;

export async function enqueueOrderEmail(tx: DbOrTx, orderId: string, kind: EmailKind, extra: Record<string, unknown> = {}) {
  await enqueueJob(tx, "send_email", { orderId, kind, ...extra }, { dedupeKey: `email:${kind}:${orderId}${extra.refundId ? `:${extra.refundId}` : ""}` });
}

/** Job handler: renders from current DB state at send time. Email failures never touch order state. */
export async function sendOrderEmail(payload: { orderId: string; kind: EmailKind; amountPaise?: number; reason?: string; refundId?: string }) {
  const order = await db().query.orders.findFirst({ where: eq(orders.id, payload.orderId) });
  if (!order) return;
  const s = await getSettings();
  const lines = await db().select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const data: OrderEmailData = {
    storeName: s.storeName,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    totalPaise: order.totalPaise,
    paymentMethod: order.paymentMethod,
    lines,
    trackUrl: trackingUrl(order.id),
    supportEmail: s.supportEmail || undefined,
  };
  let to = order.email;
  let content: { subject: string; html: string; text: string };
  if (payload.kind === "order_confirmed") content = orderConfirmedEmail(data);
  else if (payload.kind === "admin_new_order") {
    const adminTo = env().STORE_NOTIFICATION_EMAIL;
    if (!adminTo) return;
    to = adminTo;
    content = adminNewOrderEmail({ ...data, adminUrl: `${siteUrl()}/admin/orders/${order.id}` });
  } else if (payload.kind === "order_cancelled") content = orderCancelledEmail({ ...data, reason: payload.reason ?? "" });
  else if (payload.kind === "refund_initiated") content = refundEmail({ ...data, amountPaise: payload.amountPaise ?? 0 });
  else {
    const status = payload.kind.replace("shipment_", "") as ShipmentStatus;
    const sh = await db().query.shipments.findFirst({ where: eq(shipments.orderId, order.id) });
    content = shipmentUpdateEmail({ ...data, statusLabel: SHIPMENT_STATUS_LABEL[status], courierName: sh?.courierName, awb: sh?.awb });
  }
  await emailSender().send({ to, ...content, idempotencyKey: `${payload.kind}-${order.id}${payload.refundId ? `-${payload.refundId}` : ""}` });
}
