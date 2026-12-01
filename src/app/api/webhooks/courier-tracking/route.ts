import { NextResponse } from "next/server";
import { shippingProvider } from "@/lib/shipping/shiprocket";
import { finishWebhook, processShiprocketEvent, recordWebhook, shiprocketEventId, type ShiprocketWebhook } from "@/lib/webhooks";

export const runtime = "nodejs";

/**
 * Shiprocket tracking webhook. The path deliberately avoids the words Shiprocket forbids in
 * webhook URLs ("shiprocket", "kartrocket", "sr", "kr"). Authenticated by the x-api-key token
 * configured in Shiprocket → Settings → API → Webhooks. Shiprocket expects HTTP 200 for
 * accepted deliveries, so processing failures are recorded for admin retry instead of 5xx.
 */
export async function POST(req: Request) {
  let provider;
  try {
    provider = shippingProvider();
  } catch {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }
  if (!provider.verifyWebhook(req.headers)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 500_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: ShiprocketWebhook;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const id = await recordWebhook("shiprocket", shiprocketEventId(body), body.current_status ?? body.shipment_status ?? "tracking", body);
  if (!id) return NextResponse.json({ ok: true, duplicate: true });
  try {
    const outcome = await processShiprocketEvent(body);
    await finishWebhook(id, outcome);
  } catch (err) {
    await finishWebhook(id, "failed", err instanceof Error ? err.message : "error");
  }
  return NextResponse.json({ ok: true });
}
