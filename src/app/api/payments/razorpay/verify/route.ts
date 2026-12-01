import { z } from "zod";
import { assertSameOrigin, errorResponse, json, readJson } from "@/lib/http";
import { confirmOnlinePayment, PaymentError } from "@/lib/orders/payments";
import { paymentGateway } from "@/lib/payments/razorpay";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const schema = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(200),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

/**
 * Checkout success callback. The signature proves the browser got these ids from Razorpay, but
 * the order is only marked paid after confirmOnlinePayment re-fetches and verifies the payment.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await rateLimit("pay-verify", clientIp(req.headers), 30, 600);
    const body = schema.parse(await readJson(req));
    if (!paymentGateway().verifyCheckoutSignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)) {
      throw new PaymentError("Payment signature verification failed", 400);
    }
    const r = await confirmOnlinePayment(body.razorpay_order_id, body.razorpay_payment_id, "checkout_callback");
    return json({ status: r.status });
  } catch (err) {
    return errorResponse(err, "payment-verify");
  }
}
