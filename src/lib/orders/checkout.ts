import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { orderNumber } from "@/lib/crypto";
import { db, type DbOrTx } from "@/lib/db";
import { addresses, coupons, orderItems, orders, payments, productVariants, products, type Order } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { commitReservation, OutOfStockError, releaseReservation, reserveStock } from "@/lib/inventory";
import { paymentGateway } from "@/lib/payments/razorpay";
import { codEligibility, evaluateCoupon, priceOrder, type PricedLineInput, type Totals } from "@/lib/pricing";
import { getSettings, type StoreSettings } from "@/lib/settings";
import { shippingProvider } from "@/lib/shipping/shiprocket";
import type { CheckoutInput } from "@/lib/validation";
import { enqueueOrderEmail, trackingTokenFor, trackingTokenHash } from "./notify";

export class CheckoutError extends Error {
  constructor(message: string, public code: string = "checkout_error", public status = 400) {
    super(message);
    this.name = "CheckoutError";
  }
}

type CartItem = { variantId: string; quantity: number };

/** Loads current catalogue data for cart lines. Throws if anything is missing or inactive. */
export async function loadCartLines(items: CartItem[], tx: DbOrTx = db()): Promise<PricedLineInput[]> {
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.variantId, (merged.get(i.variantId) ?? 0) + i.quantity);
  const ids = [...merged.keys()];
  const rows = await tx
    .select({ v: productVariants, p: products })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(inArray(productVariants.id, ids));
  const byId = new Map(rows.map((r) => [r.v.id, r]));
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r || !r.v.isActive || !r.p.isActive) throw new CheckoutError("An item in your cart is no longer available.", "unavailable");
    const quantity = merged.get(id)!;
    if (quantity > 50) throw new CheckoutError("Maximum 50 units per item.", "quantity");
    return {
      variantId: r.v.id,
      productId: r.p.id,
      productName: r.p.name,
      variantName: r.v.name,
      sku: r.v.sku,
      hsnCode: r.p.hsnCode,
      unitPricePaise: r.v.pricePaise,
      mrpPaise: r.v.mrpPaise,
      taxRateBps: r.v.taxRateBps,
      weightGrams: r.v.weightGrams,
      lengthCm: r.v.lengthCm,
      breadthCm: r.v.breadthCm,
      heightCm: r.v.heightCm,
      quantity,
    };
  });
}

async function couponDiscount(code: string | undefined, subtotal: number, tx: DbOrTx = db()) {
  if (!code) return { coupon: null, discountPaise: 0 };
  const coupon = await tx.query.coupons.findFirst({ where: eq(coupons.code, code.toUpperCase()) });
  if (!coupon) throw new CheckoutError("Coupon code not found.", "coupon");
  const res = evaluateCoupon(coupon, subtotal);
  if (!res.ok) throw new CheckoutError(res.reason, "coupon");
  return { coupon, discountPaise: res.discountPaise };
}

export type Quote = {
  totals: Omit<Totals, "lines"> & { lines: { variantId: string; quantity: number; lineTotalPaise: number }[] };
  serviceable: boolean;
  cod: { eligible: boolean; reason: string | null };
  courier: { courierId: number | null; courierName: string | null; estimatedDays: number | null; etd: string | null; ratePaise: number | null } | null;
  couponCode: string | null;
};

function originPincode(s: StoreSettings) {
  if (s.pickupPincode) return s.pickupPincode;
  if (env().SHIPPING_MODE === "mock") return "110001";
  throw new CheckoutError("Shipping is not configured yet. Please contact the store.", "shipping_config", 503);
}

/** Server-side quote: catalogue prices, coupon, serviceability and COD eligibility for a PIN. */
export async function quoteOrder(input: {
  items: CartItem[];
  pincode: string;
  paymentMethod: "online" | "cod";
  couponCode?: string;
}): Promise<Quote & { _lines: PricedLineInput[]; _totals: Totals; _couponId: string | null; _settings: StoreSettings }> {
  const s = await getSettings();
  const lines = await loadCartLines(input.items);
  const base = priceOrder(lines, s);
  const { coupon, discountPaise } = await couponDiscount(input.couponCode, base.subtotalPaise);
  const totals = priceOrder(lines, s, { discountPaise, paymentMethod: input.paymentMethod });
  const svc = await shippingProvider().serviceability({
    pickupPincode: originPincode(s),
    deliveryPincode: input.pincode,
    weightKg: Math.max(0.1, Math.ceil(totals.packedWeightGrams / 100) / 10),
    cod: input.paymentMethod === "cod",
    declaredValuePaise: totals.subtotalPaise - totals.discountPaise,
  });
  const totalForCod = input.paymentMethod === "cod" ? totals.totalPaise : totals.totalPaise + s.codFeePaise;
  const cod = svc.serviceable ? codEligibility(s, totalForCod, svc.codAvailable) : { eligible: false, reason: "We do not deliver to this PIN code yet." };
  const r = svc.recommended;
  return {
    totals: { ...totals, lines: totals.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, lineTotalPaise: l.lineTotalPaise })) },
    serviceable: svc.serviceable,
    cod,
    courier: r ? { courierId: r.courierId, courierName: r.courierName, estimatedDays: r.estimatedDays, etd: r.etd, ratePaise: r.ratePaise } : null,
    couponCode: coupon?.code ?? null,
    _lines: lines,
    _totals: totals,
    _couponId: coupon?.id ?? null,
    _settings: s,
  };
}

export type CheckoutResult = {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  totalPaise: number;
  paymentMethod: "online" | "cod";
  status: Order["status"];
  razorpay: { keyId: string; orderId: string; amount: number; currency: string; mock: boolean } | null;
};

function isUniqueViolation(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

async function resultFor(order: Order): Promise<CheckoutResult> {
  let razorpay: CheckoutResult["razorpay"] = null;
  if (order.paymentMethod === "online" && order.status === "pending_payment") {
    razorpay = await ensureGatewayOrder(order);
  }
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    trackingToken: trackingTokenFor(order.id),
    totalPaise: order.totalPaise,
    paymentMethod: order.paymentMethod,
    status: order.status,
    razorpay,
  };
}

/** Creates (once) the Razorpay order for an online order. Safe to call repeatedly. */
async function ensureGatewayOrder(order: Order) {
  const gateway = paymentGateway();
  const existing = await db().query.payments.findFirst({
    where: and(eq(payments.orderId, order.id), eq(payments.provider, "razorpay"), sql`${payments.providerOrderId} IS NOT NULL`),
  });
  if (existing?.providerOrderId) {
    return { keyId: gateway.keyId, orderId: existing.providerOrderId, amount: existing.amountPaise, currency: existing.currency, mock: gateway.mode === "mock" };
  }
  try {
    const go = await gateway.createOrder({
      amountPaise: order.totalPaise,
      currency: "INR",
      receipt: order.orderNumber,
      notes: { order_number: order.orderNumber },
    });
    if (go.amount !== order.totalPaise || go.currency !== "INR") throw new Error("Gateway order amount mismatch");
    await db()
      .insert(payments)
      .values({ orderId: order.id, provider: "razorpay", providerOrderId: go.id, amountPaise: go.amount, currency: go.currency, status: "created" })
      .onConflictDoNothing();
    return { keyId: gateway.keyId, orderId: go.id, amount: go.amount, currency: go.currency, mock: gateway.mode === "mock" };
  } catch (err) {
    // Could not start payment: free the stock and close the order so nothing stays half-open.
    await db().transaction(async (tx) => {
      await releaseReservation(tx, order.id, "payment gateway unavailable");
      await tx
        .update(orders)
        .set({ status: "payment_failed", paymentStatus: "failed", cancelledAt: new Date() })
        .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")));
      if (order.couponId) await tx.update(coupons).set({ usedCount: sql`GREATEST(${coupons.usedCount} - 1, 0)` }).where(eq(coupons.id, order.couponId));
      await audit({ action: "payment.gateway_order_failed", entityType: "order", entityId: order.id, data: { error: (err as Error).message } }, tx);
    });
    throw new CheckoutError("We couldn't start the payment. Please try again in a moment.", "gateway", 502);
  }
}

/**
 * Places an order. Idempotent on input.idempotencyKey: repeated submissions (double clicks,
 * retries after network errors) return the same order instead of creating another.
 */
export async function placeOrder(input: CheckoutInput, userId: string | null): Promise<CheckoutResult> {
  const prior = await db().query.orders.findFirst({ where: eq(orders.idempotencyKey, input.idempotencyKey) });
  if (prior) {
    if (prior.email !== input.email) throw new CheckoutError("Duplicate request.", "idempotency", 409);
    return resultFor(prior);
  }

  const q = await quoteOrder({ items: input.items, pincode: input.address.pincode, paymentMethod: input.paymentMethod, couponCode: input.couponCode });
  if (!q.serviceable) throw new CheckoutError("Sorry, we don't deliver to this PIN code yet.", "unserviceable");
  if (input.paymentMethod === "cod" && !q.cod.eligible) throw new CheckoutError(q.cod.reason ?? "Cash on delivery unavailable.", "cod");

  const s = q._settings;
  const totals = q._totals;
  const orderId = randomUUID();
  const token = trackingTokenFor(orderId);
  const address = {
    name: input.address.name,
    phone: input.address.phone,
    line1: input.address.line1,
    line2: input.address.line2 || null,
    landmark: input.address.landmark || null,
    city: input.address.city,
    state: input.address.state,
    pincode: input.address.pincode,
  };
  const isCod = input.paymentMethod === "cod";

  try {
    const order = await db().transaction(async (tx) => {
      if (q._couponId) {
        const ok = await tx
          .update(coupons)
          .set({ usedCount: sql`${coupons.usedCount} + 1` })
          .where(and(eq(coupons.id, q._couponId), sql`(${coupons.usageLimit} IS NULL OR ${coupons.usedCount} < ${coupons.usageLimit})`))
          .returning({ id: coupons.id });
        if (ok.length === 0) throw new CheckoutError("This coupon has reached its usage limit.", "coupon");
      }
      const [created] = await tx
        .insert(orders)
        .values({
          id: orderId,
          orderNumber: orderNumber(),
          userId,
          email: input.email,
          phone: input.address.phone,
          customerName: input.address.name,
          status: isCod ? "confirmed" : "pending_payment",
          paymentMethod: input.paymentMethod,
          paymentStatus: isCod ? "cod_pending" : "pending",
          subtotalPaise: totals.subtotalPaise,
          discountPaise: totals.discountPaise,
          shippingPaise: totals.shippingPaise,
          codFeePaise: totals.codFeePaise,
          taxPaise: totals.taxPaise,
          totalPaise: totals.totalPaise,
          couponId: q._couponId,
          couponCode: q.couponCode,
          shippingAddress: address,
          billingAddress: address,
          shippingQuote: {
            provider: shippingProvider().name,
            courierId: q.courier?.courierId ?? null,
            courierName: q.courier?.courierName ?? null,
            etd: q.courier?.etd ?? null,
            estimatedDays: q.courier?.estimatedDays ?? null,
            providerRatePaise: q.courier?.ratePaise ?? null,
            chargedPaise: totals.shippingPaise,
            weightGrams: totals.packedWeightGrams,
            quotedAt: new Date().toISOString(),
          },
          idempotencyKey: input.idempotencyKey,
          trackingTokenHash: trackingTokenHash(token),
          reservationExpiresAt: isCod ? null : new Date(Date.now() + s.reservationMinutes * 60_000),
          customerNote: input.note || null,
        })
        .returning();
      await tx.insert(orderItems).values(
        totals.lines.map((l) => ({
          orderId,
          productId: l.productId,
          variantId: l.variantId,
          productName: l.productName,
          variantName: l.variantName,
          sku: l.sku,
          hsnCode: l.hsnCode,
          unitPricePaise: l.unitPricePaise,
          mrpPaise: l.mrpPaise,
          taxRateBps: l.taxRateBps,
          quantity: l.quantity,
          lineTotalPaise: l.lineTotalPaise,
          taxPaise: l.taxPaise,
          weightGrams: l.weightGrams,
        })),
      );
      await reserveStock(tx, orderId, totals.lines);
      if (isCod) {
        await commitReservation(tx, orderId);
        await tx.insert(payments).values({ orderId, provider: "cod", amountPaise: totals.totalPaise, status: "created", method: "cod" });
        await enqueueOrderEmail(tx, orderId, "order_confirmed");
        await enqueueOrderEmail(tx, orderId, "admin_new_order");
      }
      if (userId && input.saveAddress) {
        const has = await tx.query.addresses.findFirst({ where: and(eq(addresses.userId, userId), eq(addresses.line1, address.line1), eq(addresses.pincode, address.pincode)) });
        if (!has) await tx.insert(addresses).values({ userId, ...address });
      }
      await audit({ action: "order.placed", entityType: "order", entityId: orderId, actorUserId: userId, data: { method: input.paymentMethod, total: totals.totalPaise } }, tx);
      return created!;
    });
    return resultFor(order);
  } catch (err) {
    if (isUniqueViolation(err)) {
      const existing = await db().query.orders.findFirst({ where: eq(orders.idempotencyKey, input.idempotencyKey) });
      if (existing && existing.email === input.email) return resultFor(existing);
    }
    if (err instanceof OutOfStockError) throw new CheckoutError("Some items just went out of stock. Please review your cart.", "out_of_stock", 409);
    throw err;
  }
}
