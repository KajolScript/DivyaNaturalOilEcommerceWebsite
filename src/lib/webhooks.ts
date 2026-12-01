import { and, eq, sql } from "drizzle-orm";
import { sha256Hex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { webhookEvents } from "@/lib/db/schema";
import { applyRefundEvent, confirmOnlinePayment, PaymentError, recordPaymentFailure } from "@/lib/orders/payments";
import { applyTrackingUpdate } from "@/lib/orders/shipments";
import { parseProviderDate } from "@/lib/shipping/shiprocket";

/**
 * Records a verified webhook once. Returns null when the same event was already processed
 * (duplicate delivery), otherwise the stored row id to process.
 */
export async function recordWebhook(provider: string, eventId: string, eventType: string, payload: unknown) {
  const inserted = await db()
    .insert(webhookEvents)
    .values({ provider, eventId, eventType, payload: payload as object })
    .onConflictDoNothing()
    .returning({ id: webhookEvents.id });
  if (inserted[0]) return inserted[0].id;
  const existing = await db().query.webhookEvents.findFirst({ where: and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)) });
  if (!existing || existing.status === "processed" || existing.status === "ignored") return null;
  return existing.id; // previously failed/unfinished: process again
}

export async function finishWebhook(id: string, status: "processed" | "ignored" | "failed", error?: string) {
  await db()
    .update(webhookEvents)
    .set({ status, error: error?.slice(0, 500) ?? null, processedAt: new Date(), attempts: sql`${webhookEvents.attempts} + 1` })
    .where(eq(webhookEvents.id, id));
}

type RzpPayment = { id: string; order_id: string | null; error_code?: string | null; error_description?: string | null };
type RzpEvent = {
  event: string;
  payload?: { payment?: { entity: RzpPayment }; refund?: { entity: { id: string } } };
};

/** Dispatches one Razorpay event. Never trusts the payload's status/amount for payment state. */
export async function processRazorpayEvent(evt: RzpEvent): Promise<"processed" | "ignored"> {
  const payment = evt.payload?.payment?.entity;
  try {
    switch (evt.event) {
      case "payment.authorized":
      case "payment.captured":
      case "order.paid":
        if (!payment?.order_id) return "ignored";
        await confirmOnlinePayment(payment.order_id, payment.id, "webhook");
        return "processed";
      case "payment.failed":
        if (!payment?.order_id) return "ignored";
        await recordPaymentFailure(payment.order_id, payment.id, payment.error_code ?? null, payment.error_description ?? null);
        return "processed";
      case "refund.processed":
      case "refund.failed": {
        const id = evt.payload?.refund?.entity.id;
        if (!id) return "ignored";
        await applyRefundEvent(id, evt.event === "refund.processed" ? "processed" : "failed");
        return "processed";
      }
      default:
        return "ignored";
    }
  } catch (err) {
    // Payments for orders this store didn't create (e.g. payment links) are not ours to handle.
    if (err instanceof PaymentError && err.status === 404) return "ignored";
    throw err;
  }
}

type SrScan = { date?: string; status?: string; activity?: string; location?: string; "sr-status"?: string | number; "sr-status-label"?: string };
export type ShiprocketWebhook = {
  awb?: string | number;
  order_id?: string;
  current_status?: string;
  shipment_status?: string;
  shipment_status_id?: number;
  current_status_id?: number;
  current_timestamp?: string;
  etd?: string;
  scans?: SrScan[];
};

export function shiprocketEventId(p: ShiprocketWebhook) {
  return sha256Hex([p.awb, p.current_status, p.shipment_status_id, p.current_timestamp, p.scans?.length ?? 0].join("|"));
}

export async function processShiprocketEvent(p: ShiprocketWebhook) {
  const status = p.current_status || p.shipment_status;
  if (!status || (!p.awb && !p.order_id)) return "ignored" as const;
  const r = await applyTrackingUpdate({
    awb: p.awb ? String(p.awb) : null,
    reference: p.order_id ?? null,
    providerStatus: status,
    providerStatusId: p.shipment_status_id ?? null,
    etd: p.etd ?? null,
    occurredAt: p.current_timestamp ? parseProviderDate(p.current_timestamp) : undefined,
    events: (p.scans ?? [])
      .filter((s) => s.date && (s.activity || s["sr-status-label"]))
      .map((s) => ({
        providerStatus: s["sr-status-label"] && s["sr-status-label"] !== "NA" ? s["sr-status-label"] : s.activity!,
        activity: s.activity ?? null,
        location: s.location ?? null,
        occurredAt: parseProviderDate(s.date),
        srStatusId: Number.isFinite(Number(s["sr-status"])) ? Number(s["sr-status"]) : null,
      })),
  });
  return r.applied || !("reason" in r) || r.reason !== "unknown shipment" ? ("processed" as const) : ("ignored" as const);
}
