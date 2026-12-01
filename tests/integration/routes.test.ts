import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/db";
import { orders, shipments, users, webhookEvents } from "@/lib/db/schema";
import { hmacSha256Hex } from "@/lib/crypto";
import { placeOrder } from "@/lib/orders/checkout";
import { markPacked, processCreateShipment } from "@/lib/orders/shipments";
import { mockGateway } from "@/lib/payments/razorpay";
import { checkoutInput, freshDb, variantBySku } from "../helpers";

// Session is controlled per test; everything else (role lookup, DB) is real.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: async () => session.current, signIn: vi.fn(), signOut: vi.fn(), handlers: {} }));

let database: Database;
beforeEach(async () => {
  database = await freshDb();
  session.current = null;
});

const rzpWebhook = async (payload: object, eventId: string, secret = "test_webhook_secret") => {
  const { POST } = await import("@/app/api/webhooks/razorpay/route");
  const body = JSON.stringify(payload);
  return POST(new Request("http://localhost/api/webhooks/razorpay", { method: "POST", body, headers: { "x-razorpay-signature": hmacSha256Hex(secret, body), "x-razorpay-event-id": eventId } }));
};

describe("razorpay webhook route", () => {
  it("rejects bad signatures and deduplicates repeated events", async () => {
    const v = await variantBySku(database, "DN-GN-1L");
    const r = await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }]), null);
    const sim = mockGateway().simulate(r.razorpay!.orderId, r.totalPaise, "success");
    const evt = { event: "payment.captured", payload: { payment: { entity: { id: sim.paymentId, order_id: r.razorpay!.orderId } } } };

    expect((await rzpWebhook(evt, "evt_1", "wrong_secret")).status).toBe(400);
    const first = await rzpWebhook(evt, "evt_1");
    expect(first.status).toBe(200);
    const dup = await rzpWebhook(evt, "evt_1");
    expect(await dup.json()).toMatchObject({ duplicate: true });
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o?.paymentStatus).toBe("paid");
    expect(await database.$count(webhookEvents)).toBe(1);
  });

  it("ignores payments for orders this store did not create", async () => {
    const res = await rzpWebhook({ event: "payment.captured", payload: { payment: { entity: { id: "pay_x", order_id: "order_unknown" } } } }, "evt_2");
    expect(await res.json()).toMatchObject({ outcome: "ignored" });
  });
});

describe("courier tracking webhook route", () => {
  it("requires the x-api-key token and deduplicates", async () => {
    const v = await variantBySku(database, "DN-GN-1L");
    const r = await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { paymentMethod: "cod" }), null);
    const [admin] = await database.insert(users).values({ email: "ops@example.com", role: "admin" }).returning();
    await markPacked(r.orderId, admin!.id);
    await processCreateShipment({ orderId: r.orderId });
    const sh = await database.query.shipments.findFirst({ where: eq(shipments.orderId, r.orderId) });
    const { POST } = await import("@/app/api/webhooks/courier-tracking/route");
    const payload = JSON.stringify({ awb: sh!.awb, current_status: "DELIVERED", shipment_status_id: 7, current_timestamp: "23 11 2026 11:43:52", scans: [] });
    const unauth = await POST(new Request("http://localhost/x", { method: "POST", body: payload, headers: { "x-api-key": "nope" } }));
    expect(unauth.status).toBe(401);
    const ok = await POST(new Request("http://localhost/x", { method: "POST", body: payload, headers: { "x-api-key": "test_shipping_token" } }));
    expect(ok.status).toBe(200);
    const dup = await POST(new Request("http://localhost/x", { method: "POST", body: payload, headers: { "x-api-key": "test_shipping_token" } }));
    expect(await dup.json()).toMatchObject({ duplicate: true });
    const o = await database.query.orders.findFirst({ where: eq(orders.id, r.orderId) });
    expect(o).toMatchObject({ status: "delivered", paymentStatus: "cod_collected" });
  });
});

describe("authorization", () => {
  it("denies admin APIs and guards to anonymous users and customers", async () => {
    const { requireRole, STAFF } = await import("@/lib/authz");
    const { GET } = await import("@/app/api/admin/orders/export/route");
    await expect(requireRole(STAFF)).rejects.toMatchObject({ status: 401 });
    expect((await GET(new Request("http://localhost/api/admin/orders/export"))).status).toBe(401);

    const [customer] = await database.insert(users).values({ email: "c@example.com", role: "customer" }).returning();
    session.current = { user: { id: customer!.id } };
    await expect(requireRole(STAFF)).rejects.toMatchObject({ status: 403 });
    expect((await GET(new Request("http://localhost/api/admin/orders/export"))).status).toBe(403);

    // A JWT for a user who was later deactivated or demoted carries no authority.
    const [admin] = await database.insert(users).values({ email: "a@example.com", role: "admin" }).returning();
    session.current = { user: { id: admin!.id } };
    expect((await GET(new Request("http://localhost/api/admin/orders/export"))).status).toBe(200);
    await database.update(users).set({ isActive: false }).where(eq(users.id, admin!.id));
    await expect(requireRole(STAFF)).rejects.toMatchObject({ status: 401 });
  });

  it("protects the scheduler endpoint with CRON_SECRET", async () => {
    const { GET } = await import("@/app/api/jobs/run/route");
    expect((await GET(new Request("http://localhost/api/jobs/run"))).status).toBe(401);
    const ok = await GET(new Request("http://localhost/api/jobs/run", { headers: { authorization: "Bearer test_cron_secret" } }));
    expect(ok.status).toBe(200);
  });

  it("blocks cross-origin checkout posts", async () => {
    const { POST } = await import("@/app/api/checkout/route");
    const res = await POST(new Request("http://localhost:3000/api/checkout", { method: "POST", body: "{}", headers: { origin: "https://evil.example", host: "localhost:3000" } }));
    expect(res.status).toBe(403);
  });
});
