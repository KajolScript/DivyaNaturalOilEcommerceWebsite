import { NextResponse } from "next/server";
import { sha256Hex } from "@/lib/crypto";
import { paymentGateway } from "@/lib/payments/razorpay";
import { finishWebhook, processRazorpayEvent, recordWebhook } from "@/lib/webhooks";

export const runtime = "nodejs";

/**
 * Razorpay webhook. The signature is verified over the exact raw body before parsing.
 * Events are deduplicated by x-razorpay-event-id; delivery order is not guaranteed, which the
 * payment service tolerates because it re-fetches the payment and applies changes idempotently.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 200_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let gateway;
  try {
    gateway = paymentGateway();
  } catch {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }
  if (!gateway.verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  let evt: { event?: string };
  try {
    evt = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const eventId = req.headers.get("x-razorpay-event-id") || sha256Hex(raw);
  const id = await recordWebhook("razorpay", eventId, evt.event ?? "unknown", evt);
  if (!id) return NextResponse.json({ ok: true, duplicate: true });
  try {
    const outcome = await processRazorpayEvent(evt as Parameters<typeof processRazorpayEvent>[0]);
    await finishWebhook(id, outcome);
    return NextResponse.json({ ok: true, outcome });
  } catch (err) {
    await finishWebhook(id, "failed", err instanceof Error ? err.message : "error");
    // Non-2xx makes Razorpay retry; reconciliation also covers anything left behind.
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
