import { and, desc, eq, gte, inArray, lt, ne, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { orderItems, orders, refunds } from "@/lib/db/schema";
import { daysIn, gstSummary, type Range } from "@/lib/report-math";
import { getSettings } from "@/lib/settings";

/** A sale: paid online or accepted COD, and not cancelled, unpaid, returned or RTO. */
const saleWhere = (r: Range) =>
  and(
    gte(orders.placedAt, r.start),
    lt(orders.placedAt, r.end),
    inArray(orders.paymentStatus, ["paid", "cod_pending", "cod_collected", "partially_refunded"]),
    notInArray(orders.status, ["cancelled", "payment_failed", "rto", "returned"]),
  );

const sum = (col: unknown) => sql<number>`coalesce(sum(${col}),0)::bigint`.mapWith(Number);
const count = sql<number>`count(*)::int`;

export async function salesReport(r: Range) {
  const day = sql<string>`to_char(${orders.placedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`;
  const [daily, byMethod, [refunded]] = await Promise.all([
    db()
      .select({ day, orders: count, gross: sum(orders.subtotalPaise), discount: sum(orders.discountPaise), shipping: sum(orders.shippingPaise), codFee: sum(orders.codFeePaise), tax: sum(orders.taxPaise), total: sum(orders.totalPaise) })
      .from(orders)
      .where(saleWhere(r))
      .groupBy(sql`1`),
    db().select({ method: orders.paymentMethod, orders: count, total: sum(orders.totalPaise) }).from(orders).where(saleWhere(r)).groupBy(orders.paymentMethod),
    db()
      .select({ n: count, total: sum(refunds.amountPaise) })
      .from(refunds)
      .where(and(gte(refunds.createdAt, r.start), lt(refunds.createdAt, r.end), ne(refunds.status, "failed"))),
  ]);
  const map = new Map(daily.map((d) => [d.day, d]));
  const series = daysIn(r).map((d) => map.get(d) ?? { day: d, orders: 0, gross: 0, discount: 0, shipping: 0, codFee: 0, tax: 0, total: 0 });
  const totals = series.reduce(
    (a, d) => ({ orders: a.orders + d.orders, gross: a.gross + d.gross, discount: a.discount + d.discount, shipping: a.shipping + d.shipping, codFee: a.codFee + d.codFee, tax: a.tax + d.tax, total: a.total + d.total }),
    { orders: 0, gross: 0, discount: 0, shipping: 0, codFee: 0, tax: 0, total: 0 },
  );
  return { series, totals, averageOrderPaise: totals.orders ? Math.round(totals.total / totals.orders) : 0, byMethod, refunds: { count: refunded?.n ?? 0, totalPaise: refunded?.total ?? 0 } };
}

export async function productReport(r: Range, limit = 500) {
  return db()
    .select({ sku: orderItems.sku, product: orderItems.productName, variant: orderItems.variantName, units: sum(orderItems.quantity), revenue: sum(orderItems.lineTotalPaise) })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(saleWhere(r))
    .groupBy(orderItems.sku, orderItems.productName, orderItems.variantName)
    .orderBy(desc(sum(orderItems.lineTotalPaise)))
    .limit(limit);
}

export async function gstReport(r: Range) {
  const [rows, s] = await Promise.all([
    db()
      .select({ orderId: orders.id, subtotalPaise: orders.subtotalPaise, discountPaise: orders.discountPaise, address: orders.shippingAddress, hsn: orderItems.hsnCode, rateBps: orderItems.taxRateBps, lineTotalPaise: orderItems.lineTotalPaise, taxPaise: orderItems.taxPaise, quantity: orderItems.quantity })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(saleWhere(r))
      .orderBy(orders.id, orderItems.createdAt, orderItems.id),
    getSettings(),
  ]);
  const totals = new Map(rows.map((x) => [x.orderId, { subtotalPaise: x.subtotalPaise, discountPaise: x.discountPaise }]));
  return { sellerState: s.stateName, rows: gstSummary(rows.map((x) => ({ ...x, shipState: x.address.state })), totals, s.stateName) };
}
