import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ReturnRequestForm } from "@/components/store/account-forms";
import { Badge } from "@/components/ui/card";
import { requireUserPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { orderItems, orders, returns } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/manage";
import { trackingTokenFor } from "@/lib/orders/notify";
import { getSettings } from "@/lib/settings";
import { formatDate, msSince } from "@/lib/utils";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

export default async function AccountOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUserPage(`/account/orders/${id}`);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const o = await db().query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.userId, user.id)) });
  if (!o) notFound();
  const [items, rets, s] = await Promise.all([
    db().select().from(orderItems).where(eq(orderItems.orderId, o.id)),
    db().select().from(returns).where(eq(returns.orderId, o.id)),
    getSettings(),
  ]);
  const a = o.shippingAddress;
  const canReturn = o.status === "delivered" && o.deliveredAt && msSince(o.deliveredAt) <= s.returnWindowDays * 86_400_000 && !rets.some((r) => ["requested", "approved", "received"].includes(r.status));

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/account" className="text-sm text-brand-700 underline">← My orders</Link>
      <h1 className="mt-2 font-display text-3xl font-bold text-brand-800">Order {o.orderNumber}</h1>
      <p className="mt-1 text-sm text-muted">Placed {formatDate(o.placedAt, true)}</p>
      <p className="mt-2 flex flex-wrap gap-2">
        <Badge>{ORDER_STATUS_LABEL[o.status]}</Badge>
        <Link href={`/track/${trackingTokenFor(o.id)}`} className="text-sm font-semibold text-brand-700 underline">Track shipment</Link>
      </p>
      <section className="mt-6 rounded-2xl border border-line bg-white p-4">
        <ul className="divide-y divide-line text-sm">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between py-2">
              <span>{i.productName} · {i.variantName} × {i.quantity}</span>
              <span>{formatINR(i.lineTotalPaise)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(o.subtotalPaise)}</dd></div>
          {o.discountPaise > 0 && <div className="flex justify-between"><dt>Discount {o.couponCode ? `(${o.couponCode})` : ""}</dt><dd>−{formatINR(o.discountPaise)}</dd></div>}
          <div className="flex justify-between"><dt>Shipping</dt><dd>{o.shippingPaise === 0 ? "Free" : formatINR(o.shippingPaise)}</dd></div>
          {o.codFeePaise > 0 && <div className="flex justify-between"><dt>COD fee</dt><dd>{formatINR(o.codFeePaise)}</dd></div>}
          <div className="flex justify-between font-bold"><dt>Total</dt><dd>{formatINR(o.totalPaise)}</dd></div>
        </dl>
      </section>
      <section className="mt-6 rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="font-semibold">Delivery address</h2>
        <address className="mt-1 not-italic text-muted">
          {a.name}, {a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode} · {a.phone}
        </address>
      </section>
      {rets.length > 0 && (
        <section className="mt-6 rounded-2xl border border-line bg-white p-4 text-sm">
          <h2 className="font-semibold">Returns</h2>
          <ul className="mt-1">
            {rets.map((r) => <li key={r.id}>{formatDate(r.createdAt)} — {r.reason} — <strong>{r.status}</strong></li>)}
          </ul>
        </section>
      )}
      {canReturn && (
        <section className="mt-6">
          <h2 className="mb-2 font-display text-xl font-bold">Request a return</h2>
          <ReturnRequestForm orderId={o.id} />
        </section>
      )}
    </div>
  );
}
