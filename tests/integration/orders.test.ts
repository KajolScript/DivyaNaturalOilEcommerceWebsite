import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/lib/db";
import { jobs, orderItems, orders, payments, shipmentEvents, shipments } from "@/lib/db/schema";
import { sentMockEmails } from "@/lib/email/send";
import { runJobs } from "@/lib/job-runner";
import { CheckoutError, placeOrder } from "@/lib/orders/checkout";
import { getPublicTracking } from "@/lib/orders/manage";
import { confirmOnlinePayment, expireUnpaidOrder, PaymentError, reconcilePendingPayments, recordPaymentFailure } from "@/lib/orders/payments";
import { applyTrackingUpdate, markPacked, processCreateShipment } from "@/lib/orders/shipments";
import { mockGateway } from "@/lib/payments/razorpay";
import { checkoutInput, freshDb, setStock, stockOf, variantBySku } from "../helpers";

let database: Database;
beforeEach(async () => {
  database = await freshDb();
});

async function onlineOrder(sku = "DN-GN-1L", qty = 1) {
  const v = await variantBySku(database, sku);
  const r = await placeOrder(checkoutInput([{ variantId: v.id, quantity: qty }]), null);
  return { v, r };
}

describe("checkout", () => {
  it("prices on the server, snapshots lines and holds stock for online orders", async () => {
    const { v, r } = await onlineOrder("DN-GN-1L", 2);
    expect(r.status).toBe("pending_payment");
    expect(r.razorpay?.orderId).toMatch(/^order_mock/);
    expect(r.totalPaise).toBe(2 * v.pricePaise + 6000); // below free-shipping threshold
    expect(await stockOf(database, v.id)).toEqual({ onHand: 60, reserved: 2 });
    const items = await database.select().from(orderItems).where(eq(orderItems.orderId, r.orderId));
    expect(items[0]).toMatchObject({ sku: "DN-GN-1L", unitPricePaise: v.pricePaise, quantity: 2 });
  });

  it("is idempotent for repeated submissions", async () => {
    const v = await variantBySku(database, "DN-MU-1L");
    const input = checkoutInput([{ variantId: v.id, quantity: 1 }]);
    const [a, b] = await Promise.all([placeOrder(input, null), placeOrder(input, null)]);
    const c = await placeOrder(input, null);
    expect(new Set([a.orderId, b.orderId, c.orderId]).size).toBe(1);
    expect((await stockOf(database, v.id)).reserved).toBe(1);
    expect(await database.$count(orders)).toBe(1);
  });

  it("never oversells under concurrent checkouts (stock race)", async () => {
    const v = await variantBySku(database, "DN-SE-1L");
    await setStock(database, v.id, 2);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }]), null)));
    const ok = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(2);
    expect(rejected.every((r) => r.reason instanceof CheckoutError && r.reason.code === "out_of_stock")).toBe(true);
    const s = await stockOf(database, v.id);
    expect(s.reserved).toBe(2);
    expect(s.onHand - s.reserved).toBe(0);
  });

  it("confirms COD immediately, commits stock and queues emails that never break the order", async () => {
    const v = await variantBySku(database, "DN-GN-1L");
    const r = await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { paymentMethod: "cod" }), null);
    expect(r.status).toBe("confirmed");
    expect(await stockOf(database, v.id)).toEqual({ onHand: 59, reserved: 0 });
    const before = sentMockEmails.length;
    const run = await runJobs();
    expect(run.done).toBeGreaterThanOrEqual(1);
    expect(sentMockEmails.length).toBeGreaterThan(before);
    expect(sentMockEmails.at(-1)?.text).toContain("/track/");
  });

  it("rejects COD for prepaid-only PINs and unserviceable PINs", async () => {
    const v = await variantBySku(database, "DN-GN-1L");
    await expect(placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { paymentMethod: "cod", address: { ...checkoutInput([]).address, pincode: "800001" } }), null)).rejects.toThrow(CheckoutError);
    await expect(placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { address: { ...checkoutInput([]).address, pincode: "900001" } }), null)).rejects.toThrow(/don't deliver/);
  });

  it("applies coupons atomically with usage limits", async () => {
    const v = await variantBySku(database, "DN-GN-5L");
    const r = await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { couponCode: "DEMO10" }), null);
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o?.discountPaise).toBe(10000);
    await expect(placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { couponCode: "NOPE" }), null)).rejects.toThrow(/Coupon/);
  });
});

describe("payments", () => {
  it("marks paid only after verified capture, once, even with duplicate callbacks/webhooks", async () => {
    const { v, r } = await onlineOrder();
    const sim = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    const results = await Promise.all([
      confirmOnlinePayment(r.razorpay!.orderId, sim.paymentId, "checkout_callback"),
      confirmOnlinePayment(r.razorpay!.orderId, sim.paymentId, "webhook"),
    ]);
    expect(results.every((x) => x.status === "paid")).toBe(true);
    await confirmOnlinePayment(r.razorpay!.orderId, sim.paymentId, "webhook");
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ status: "confirmed", paymentStatus: "paid" });
    expect(await stockOf(database, v.id)).toEqual({ onHand: 59, reserved: 0 });
    const emailJobs = await database.select().from(jobs).where(eq(jobs.type, "send_email"));
    expect(emailJobs.filter((j) => (j.payload as { kind: string }).kind === "order_confirmed")).toHaveLength(1);
  });

  it("handles a failed attempt followed by a successful retry, and ignores late failures", async () => {
    const { r } = await onlineOrder();
    const fail = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "failed");
    expect((await confirmOnlinePayment(r.razorpay!.orderId, fail.paymentId, "webhook")).status).toBe("failed");
    let o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o?.status).toBe("pending_payment");
    const ok = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    await confirmOnlinePayment(r.razorpay!.orderId, ok.paymentId, "checkout_callback");
    // Out-of-order: a failure event delivered after capture must not downgrade the order.
    await recordPaymentFailure(r.razorpay!.orderId, fail.paymentId, "BAD", "late");
    o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o?.paymentStatus).toBe("paid");
    const p = await database.query.payments.findFirst({ where: eq(payments.orderId, r.orderId) });
    expect(p?.status).toBe("captured");
  });

  it("rejects payments whose amount does not match and flags the order", async () => {
    const { r } = await onlineOrder();
    const wrong = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise - 100, "success");
    await expect(confirmOnlinePayment(r.razorpay!.orderId, wrong.paymentId, "webhook")).rejects.toThrow(PaymentError);
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ paymentStatus: "pending", needsAttention: true });
  });

  it("expires unpaid orders, releases stock, and still honours a late capture", async () => {
    const { v, r } = await onlineOrder();
    await database.update(orders).set({ reservationExpiresAt: new Date(Date.now() - 60_000), placedAt: new Date(Date.now() - 3600_000) }).where(eq(orders.id, r.orderId));
    const sum = await reconcilePendingPayments();
    expect(sum.expired).toBe(1);
    expect(await stockOf(database, v.id)).toEqual({ onHand: 60, reserved: 0 });
    expect(await expireUnpaidOrder(r.orderId)).toBe(false); // idempotent
    const late = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    await confirmOnlinePayment(r.razorpay!.orderId, late.paymentId, "webhook");
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ status: "confirmed", paymentStatus: "paid", needsAttention: false });
    expect(await stockOf(database, v.id)).toEqual({ onHand: 59, reserved: 0 });
  });

  it("flags a late capture when stock is gone", async () => {
    const { v, r } = await onlineOrder("DN-SE-1L");
    await expireUnpaidOrder(r.orderId);
    await setStock(database, v.id, 0);
    const late = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    await confirmOnlinePayment(r.razorpay!.orderId, late.paymentId, "webhook");
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ paymentStatus: "paid", needsAttention: true });
  });
});

describe("shipping and tracking", () => {
  async function paidOrder() {
    const { r } = await onlineOrder();
    const sim = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    await confirmOnlinePayment(r.razorpay!.orderId, sim.paymentId, "checkout_callback");
    return r;
  }

  it("refuses to ship unpaid orders", async () => {
    const { r } = await onlineOrder();
    await expect(markPacked(r.orderId, (await adminId())!)).rejects.toThrow(/verified payment/);
  });

  it("creates the shipment idempotently and applies deduplicated, ordered tracking", async () => {
    const r = await paidOrder();
    const admin = await adminId();
    await markPacked(r.orderId, admin!);
    await processCreateShipment({ orderId: r.orderId });
    await processCreateShipment({ orderId: r.orderId }); // retry must not duplicate anything
    const sh = await database.query.shipments.findFirst({ where: eq(shipments.orderId, r.orderId) });
    expect(sh).toMatchObject({ status: "pickup_scheduled" });
    expect(sh?.awb).toMatch(/^MOCKAWB/);
    expect(sh?.labelUrl).toBeTruthy();

    const scan = { providerStatus: "PICKED UP", activity: "Shipment picked up", location: "Jaipur Hub", occurredAt: new Date("2026-11-01T10:00:00+05:30") };
    const u1 = await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "IN TRANSIT", providerStatusId: 18, events: [scan] });
    const u2 = await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "IN TRANSIT", providerStatusId: 18, events: [scan] });
    expect(u1).toMatchObject({ advanced: true, inserted: 1 });
    expect(u2).toMatchObject({ advanced: false, inserted: 0 });
    await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "DELIVERED", providerStatusId: 7, events: [] });
    await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "IN TRANSIT", providerStatusId: 18, events: [] }); // late, out of order
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o?.status).toBe("delivered");
    expect(await database.$count(shipmentEvents)).toBe(1);
  });

  it("maps RTO and flags the order for restock", async () => {
    const r = await paidOrder();
    await markPacked(r.orderId, (await adminId())!);
    await processCreateShipment({ orderId: r.orderId });
    const sh = await database.query.shipments.findFirst({ where: eq(shipments.orderId, r.orderId) });
    await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "IN TRANSIT", events: [] });
    await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "RTO INITIATED", events: [] });
    await applyTrackingUpdate({ awb: sh!.awb, providerStatus: "RTO DELIVERED", events: [] });
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ status: "rto", needsAttention: true });
  });

  it("public tracking by opaque token exposes no personal data", async () => {
    const r = await paidOrder();
    const t = await getPublicTracking(r.trackingToken);
    expect(t?.orderNumber).toBe(r.orderNumber);
    const json = JSON.stringify(t);
    for (const pii of ["buyer@example.com", "9876543210", "Asha", "Verma", "12 Test Lane", "302001"]) expect(json).not.toContain(pii);
    expect(await getPublicTracking("not-a-real-token-but-long-enough")).toBeNull();
    expect(await getPublicTracking("../../etc")).toBeNull();
  });

  async function adminId() {
    const { users } = await import("@/lib/db/schema");
    const [u] = await database.insert(users).values({ email: `admin${Date.now()}${Math.random()}@example.com`, role: "admin" }).returning();
    return u?.id;
  }
});
