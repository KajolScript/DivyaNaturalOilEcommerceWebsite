import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { payments } from "@/lib/db/schema";
import { assertSameOrigin, errorResponse, json, readJson } from "@/lib/http";
import { mockGateway } from "@/lib/payments/razorpay";

export const runtime = "nodejs";

const schema = z.object({ razorpay_order_id: z.string().min(5).max(64), outcome: z.enum(["success", "failed"]) });

/**
 * TEST MODE ONLY (PAYMENTS_MODE=mock, refused when APP_ENV=production): stands in for the
 * Razorpay popup by producing a signed callback that then goes through the real verify path.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const gw = mockGateway();
    const body = schema.parse(await readJson(req));
    const p = await db().query.payments.findFirst({ where: eq(payments.providerOrderId, body.razorpay_order_id) });
    if (!p) return json({ error: "Unknown order" }, 404);
    const sim = gw.simulate(body.razorpay_order_id, p.amountPaise, body.outcome);
    return json({ razorpay_order_id: body.razorpay_order_id, razorpay_payment_id: sim.paymentId, razorpay_signature: sim.signature });
  } catch (err) {
    return errorResponse(err, "mock-payment");
  }
}
