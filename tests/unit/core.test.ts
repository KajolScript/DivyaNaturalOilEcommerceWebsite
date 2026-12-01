import { describe, expect, it } from "vitest";
import { parsePolicy } from "@/content/policies";
import { hasRole } from "@/lib/authz-pure";
import { hmacSha256Hex, orderNumber } from "@/lib/crypto";
import { csvCell } from "@/lib/csv";
import { ConfigError, readEnv, siteUrl } from "@/lib/env";
import { discountPercent, formatINR, includedTax, paiseToRupeeString, rupeesToPaise } from "@/lib/money";
import { paymentGateway } from "@/lib/payments/razorpay";
import { codEligibility, evaluateCoupon, priceOrder, type CouponRule, type PricedLineInput } from "@/lib/pricing";
import { defaultSettings } from "@/lib/settings";
import { parseProviderDate, shippingProvider } from "@/lib/shipping/shiprocket";
import { mapProviderStatus, shouldAdvance } from "@/lib/shipping/status-map";
import { signParams } from "@/lib/uploads/cloudinary";

const line = (over: Partial<PricedLineInput> = {}): PricedLineInput => ({
  variantId: "v1",
  productId: "p1",
  productName: "Oil",
  variantName: "1 L",
  sku: "SKU-1",
  hsnCode: "1508",
  unitPricePaise: 34900,
  mrpPaise: 39000,
  taxRateBps: 500,
  weightGrams: 1000,
  lengthCm: 9,
  breadthCm: 9,
  heightCm: 28,
  quantity: 1,
  ...over,
});

describe("money", () => {
  it("parses rupees without float error", () => {
    expect(rupeesToPaise("249.5")).toBe(24950);
    expect(rupeesToPaise("0.1")).toBe(10);
    expect(rupeesToPaise("1000")).toBe(100000);
    expect(() => rupeesToPaise("1.005")).toThrow();
    expect(() => rupeesToPaise("-1")).toThrow();
    expect(paiseToRupeeString(5)).toBe("0.05");
  });
  it("computes GST included in an inclusive price", () => {
    expect(includedTax(10500, 500)).toBe(500);
    expect(includedTax(34900, 500)).toBe(1662);
    expect(includedTax(1000, 0)).toBe(0);
  });
  it("formats INR and discount", () => {
    expect(formatINR(34900)).toContain("349.00");
    expect(discountPercent(34900, 39000)).toBe(10);
    expect(discountPercent(500, 400)).toBe(0);
  });
});

describe("pricing", () => {
  const s = { ...defaultSettings(), shippingFlatPaise: 6000, freeShippingThresholdPaise: 99900, codFeePaise: 4000 };
  it("charges shipping under the threshold and COD fee only for COD", () => {
    const t = priceOrder([line({ quantity: 2 })], s, { paymentMethod: "cod" });
    expect(t.subtotalPaise).toBe(69800);
    expect(t.shippingPaise).toBe(6000);
    expect(t.codFeePaise).toBe(4000);
    expect(t.totalPaise).toBe(69800 + 6000 + 4000);
  });
  it("gives free shipping at the threshold, after discount", () => {
    const t = priceOrder([line({ quantity: 3 })], s, { discountPaise: 0 });
    expect(t.shippingPaise).toBe(0);
    const d = priceOrder([line({ quantity: 3 })], s, { discountPaise: 5000 });
    expect(d.shippingPaise).toBe(6000);
  });
  it("allocates discount across lines exactly and taxes discounted value", () => {
    const t = priceOrder([line({ variantId: "a", unitPricePaise: 10001 }), line({ variantId: "b", unitPricePaise: 20003 })], s, { discountPaise: 3333 });
    expect(t.lines.reduce((a, l) => a + l.discountSharePaise, 0)).toBe(3333);
    expect(t.taxPaise).toBe(t.lines.reduce((a, l) => a + includedTax(l.lineTotalPaise - l.discountSharePaise, 500), 0));
  });
  it("rejects bad quantities and empty carts", () => {
    expect(() => priceOrder([], s)).toThrow();
    expect(() => priceOrder([line({ quantity: 0 })], s)).toThrow();
    expect(() => priceOrder([line({ quantity: 1.5 })], s)).toThrow();
  });
  it("evaluates coupons", () => {
    const base: CouponRule = { id: "c", code: "X", type: "percent", value: 10, minSubtotalPaise: 50000, maxDiscountPaise: 10000, startsAt: null, endsAt: null, usageLimit: 2, usedCount: 0, isActive: true };
    expect(evaluateCoupon(base, 40000)).toEqual({ ok: false, reason: expect.stringContaining("minimum") });
    expect(evaluateCoupon(base, 60000)).toEqual({ ok: true, discountPaise: 6000 });
    expect(evaluateCoupon(base, 500000)).toEqual({ ok: true, discountPaise: 10000 });
    expect(evaluateCoupon({ ...base, usedCount: 2 }, 60000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, endsAt: new Date(Date.now() - 1000) }, 60000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, isActive: false }, 60000).ok).toBe(false);
    expect(evaluateCoupon({ ...base, type: "flat", value: 999999, maxDiscountPaise: null, minSubtotalPaise: 0 }, 5000)).toEqual({ ok: true, discountPaise: 5000 });
  });
  it("checks COD eligibility", () => {
    expect(codEligibility({ ...s, codEnabled: false }, 1000, true).eligible).toBe(false);
    expect(codEligibility({ ...s, codEnabled: true }, 1000, false).eligible).toBe(false);
    expect(codEligibility({ ...s, codEnabled: true, codMaxOrderPaise: 500 }, 1000, true).eligible).toBe(false);
    expect(codEligibility({ ...s, codEnabled: true }, 1000, true).eligible).toBe(true);
  });
});

describe("razorpay signatures (live adapter)", () => {
  const e = readEnv({ APP_ENV: "production", PAYMENTS_MODE: "live", RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "key_secret", RAZORPAY_WEBHOOK_SECRET: "wh_secret", NEXT_PUBLIC_SITE_URL: "https://x.test" });
  const g = paymentGateway(e);
  it("verifies checkout signature = HMAC(order_id|payment_id, key_secret)", () => {
    const sig = hmacSha256Hex("key_secret", "order_1|pay_1");
    expect(g.verifyCheckoutSignature("order_1", "pay_1", sig)).toBe(true);
    expect(g.verifyCheckoutSignature("order_1", "pay_2", sig)).toBe(false);
    expect(g.verifyCheckoutSignature("order_1", "pay_1", "0".repeat(64))).toBe(false);
  });
  it("verifies webhook signature over the raw body", () => {
    const body = '{"event":"payment.captured","x":1}';
    const sig = hmacSha256Hex("wh_secret", body);
    expect(g.verifyWebhookSignature(body, sig)).toBe(true);
    expect(g.verifyWebhookSignature(body + " ", sig)).toBe(false);
    expect(g.verifyWebhookSignature(body, null)).toBe(false);
  });
});

describe("fail-closed configuration", () => {
  it("refuses mock adapters in production", () => {
    const e = readEnv({ APP_ENV: "production", PAYMENTS_MODE: "mock", SHIPPING_MODE: "mock" });
    expect(() => paymentGateway(e)).toThrow(ConfigError);
    expect(() => shippingProvider(e)).toThrow(ConfigError);
  });
  it("requires live credentials", () => {
    const e = readEnv({ APP_ENV: "production" });
    expect(() => paymentGateway(e)).toThrow(/Razorpay is not configured/);
    expect(() => shippingProvider(e)).toThrow(/Shiprocket is not configured/);
    expect(() => siteUrl(e)).toThrow(ConfigError);
  });
  it("defaults to production when NODE_ENV=production", () => {
    expect(readEnv({ NODE_ENV: "production" }).appEnv).toBe("production");
    expect(readEnv({ NODE_ENV: "development" }).appEnv).toBe("development");
  });
});

describe("shipping status mapping", () => {
  it("maps labels with RTO/undelivered precedence", () => {
    expect(mapProviderStatus("RTO DELIVERED")).toBe("rto_delivered");
    expect(mapProviderStatus("RTO IN TRANSIT")).toBe("rto_initiated");
    expect(mapProviderStatus("UNDELIVERED")).toBe("undelivered");
    expect(mapProviderStatus("DELIVERED")).toBe("delivered");
    expect(mapProviderStatus("OUT FOR DELIVERY")).toBe("out_for_delivery");
    expect(mapProviderStatus("IN TRANSIT")).toBe("in_transit");
    expect(mapProviderStatus("PICKED UP")).toBe("in_transit");
    expect(mapProviderStatus("CANCELED")).toBe("cancelled");
    expect(mapProviderStatus("Something new", 7)).toBe("delivered");
    expect(mapProviderStatus("Something new", 999)).toBeNull();
  });
  it("never moves backwards except into RTO", () => {
    expect(shouldAdvance("delivered", "in_transit")).toBe(false);
    expect(shouldAdvance("in_transit", "pickup_scheduled")).toBe(false);
    expect(shouldAdvance("in_transit", "delivered")).toBe(true);
    expect(shouldAdvance("out_for_delivery", "rto_initiated")).toBe(true);
    expect(shouldAdvance("rto_initiated", "in_transit")).toBe(false);
    expect(shouldAdvance("undelivered", "out_for_delivery")).toBe(true);
  });
  it("parses provider timestamps as IST", () => {
    expect(parseProviderDate("2023-05-19 11:59:16").toISOString()).toBe("2023-05-19T06:29:16.000Z");
    expect(parseProviderDate("23 05 2023 11:43:52").toISOString()).toBe("2023-05-23T06:13:52.000Z");
  });
});

describe("misc", () => {
  it("authorizes roles", () => {
    expect(hasRole({ role: "admin", isActive: true }, ["admin"])).toBe(true);
    expect(hasRole({ role: "customer", isActive: true }, ["admin", "staff"])).toBe(false);
    expect(hasRole({ role: "admin", isActive: false }, ["admin"])).toBe(false);
    expect(hasRole(null, ["admin"])).toBe(false);
  });
  it("neutralises CSV formula injection", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell('a"b')).toBe(`"a""b"`);
    expect(csvCell(null)).toBe(`""`);
  });
  it("signs Cloudinary params in sorted order", () => {
    expect(signParams({ timestamp: 1, folder: "f" }, "s")).toBe(signParams({ folder: "f", timestamp: 1 }, "s"));
  });
  it("parses policy text safely", () => {
    const b = parsePolicy("## H\n- a\n- b\n\npara <script>");
    expect(b).toEqual([{ type: "h2", text: "H" }, { type: "ul", items: ["a", "b"] }, { type: "p", text: "para <script>" }]);
  });
  it("generates order numbers", () => {
    expect(orderNumber()).toMatch(/^DN\d{6}[A-Z2-9]{6}$/);
  });
});
