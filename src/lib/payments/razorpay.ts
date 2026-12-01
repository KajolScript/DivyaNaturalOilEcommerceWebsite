import { assertMockAllowed, env, requireVars, type ServerEnv } from "@/lib/env";
import { hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";

/**
 * Razorpay gateway adapter (Orders API + Payments API over HTTPS with Basic auth).
 * Contracts per https://razorpay.com/docs/payments/server-integration/nodejs/integration-steps/
 * and https://razorpay.com/docs/webhooks/validate-test/.
 */
export type GatewayOrder = { id: string; amount: number; currency: string; receipt?: string };
export type GatewayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method?: string;
  captured?: boolean;
  error_code?: string | null;
  error_description?: string | null;
};
export type GatewayRefund = { id: string; payment_id: string; amount: number; status: "pending" | "processed" | "failed" };

export interface PaymentGateway {
  readonly mode: "live" | "mock";
  readonly keyId: string;
  createOrder(input: { amountPaise: number; currency: "INR"; receipt: string; notes?: Record<string, string> }): Promise<GatewayOrder>;
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  capture(paymentId: string, amountPaise: number, currency: string): Promise<GatewayPayment>;
  refund(paymentId: string, amountPaise: number, idempotencyKey: string, notes?: Record<string, string>): Promise<GatewayRefund>;
  /** Verifies the Checkout success signature: HMAC_SHA256(order_id|payment_id, key_secret). */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean;
  /** Verifies X-Razorpay-Signature over the exact raw request body. */
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
}

export class GatewayError extends Error {
  constructor(message: string, public status?: number, public retryable = false) {
    super(message);
    this.name = "GatewayError";
  }
}

function checkoutSignature(secret: string, orderId: string, paymentId: string) {
  return hmacSha256Hex(secret, `${orderId}|${paymentId}`);
}

class LiveRazorpay implements PaymentGateway {
  readonly mode = "live" as const;
  private readonly base = "https://api.razorpay.com/v1";
  constructor(
    readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `Razorpay ${method} ${path.split("/")[1]} failed (${res.status})`;
      try {
        const j = JSON.parse(text) as { error?: { description?: string } };
        if (j.error?.description) msg += `: ${j.error.description}`;
      } catch {
        /* ignore */
      }
      throw new GatewayError(msg, res.status, res.status >= 500 || res.status === 429);
    }
    return JSON.parse(text) as T;
  }

  createOrder(input: { amountPaise: number; currency: "INR"; receipt: string; notes?: Record<string, string> }) {
    return this.call<GatewayOrder>("POST", "/orders", {
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      notes: input.notes,
    });
  }
  fetchPayment(paymentId: string) {
    return this.call<GatewayPayment>("GET", `/payments/${encodeURIComponent(paymentId)}`);
  }
  async fetchOrderPayments(orderId: string) {
    const r = await this.call<{ items: GatewayPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`);
    return r.items;
  }
  capture(paymentId: string, amountPaise: number, currency: string) {
    return this.call<GatewayPayment>("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, {
      amount: amountPaise,
      currency,
    });
  }
  refund(paymentId: string, amountPaise: number, idempotencyKey: string, notes?: Record<string, string>) {
    return this.call<GatewayRefund>(
      "POST",
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      { amount: amountPaise, speed: "normal", notes },
      { "X-Refund-Idempotency": idempotencyKey },
    );
  }
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqual(checkoutSignature(this.keySecret, orderId, paymentId), signature);
  }
  verifyWebhookSignature(rawBody: string, signature: string | null) {
    if (!signature) return false;
    return safeEqual(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }
}

/**
 * Explicitly-selected test double (PAYMENTS_MODE=mock, never in production). Payment ids encode
 * the order and amount so verification is stateless; signatures use a fixed local secret, so the
 * real verification code path still runs.
 */
export const MOCK_KEY_SECRET = "mock_key_secret_for_local_testing_only";
class MockRazorpay implements PaymentGateway {
  readonly mode = "mock" as const;
  readonly keyId = "rzp_test_mock";
  constructor(private readonly webhookSecret: string) {}
  async createOrder(input: { amountPaise: number; currency: "INR"; receipt: string }) {
    return { id: `order_mock${randomToken(9).replace(/[-_]/g, "x")}`, amount: input.amountPaise, currency: input.currency, receipt: input.receipt };
  }
  decode(paymentId: string): GatewayPayment {
    // pay_mock.<status>.<amount>.<orderId>
    const [, status, amount, orderId] = paymentId.split(".");
    if (!status || !amount || !orderId) throw new GatewayError("Unknown mock payment", 404);
    return {
      id: paymentId,
      order_id: orderId,
      amount: Number(amount),
      currency: "INR",
      status: status === "failed" ? "failed" : "captured",
      captured: status !== "failed",
      method: "upi",
      error_code: status === "failed" ? "BAD_REQUEST_ERROR" : null,
      error_description: status === "failed" ? "Mock payment declined" : null,
    };
  }
  async fetchPayment(paymentId: string) {
    return this.decode(paymentId);
  }
  async fetchOrderPayments() {
    return [];
  }
  async capture(paymentId: string) {
    return { ...this.decode(paymentId), status: "captured" as const, captured: true };
  }
  async refund(paymentId: string, amountPaise: number) {
    return { id: `rfnd_mock${randomToken(8)}`, payment_id: paymentId, amount: amountPaise, status: "processed" as const };
  }
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqual(checkoutSignature(MOCK_KEY_SECRET, orderId, paymentId), signature);
  }
  verifyWebhookSignature(rawBody: string, signature: string | null) {
    return !!signature && safeEqual(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }
  /** Used by the test-mode checkout panel to produce a signed callback. */
  simulate(orderId: string, amountPaise: number, outcome: "success" | "failed") {
    const paymentId = `pay_mock.${outcome === "success" ? "captured" : "failed"}.${amountPaise}.${orderId}`;
    return { paymentId, signature: checkoutSignature(MOCK_KEY_SECRET, orderId, paymentId) };
  }
}

export function paymentGateway(e: ServerEnv = env()): PaymentGateway {
  if (e.PAYMENTS_MODE === "mock") {
    assertMockAllowed(e, "Payments");
    return new MockRazorpay(e.RAZORPAY_WEBHOOK_SECRET ?? "mock_webhook_secret");
  }
  const c = requireVars(e, ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"], "Razorpay");
  return new LiveRazorpay(c.RAZORPAY_KEY_ID, c.RAZORPAY_KEY_SECRET, c.RAZORPAY_WEBHOOK_SECRET);
}

export function mockGateway(e: ServerEnv = env()) {
  const g = paymentGateway(e);
  if (!(g instanceof MockRazorpay)) throw new GatewayError("Mock gateway not enabled", 404);
  return g;
}
