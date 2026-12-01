import { requirePermissionPage } from "@/lib/authz";
import { asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  cancelOrderAction,
  cancelShipmentAction,
  clearAttentionAction,
  markPackedAction,
  receiveRtoAction,
  refundAction,
  resumeShipmentAction,
  retryShipmentAction,
  syncShipmentAction,
} from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Panel, StatusBadge } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { db } from "@/lib/db";
import { auditLogs, orderItems, orders, payments, refunds, returns, shipmentEvents, shipments } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/utils";

function Hidden({ id }: { id: string }) {
  return (
    <>
      <input type="hidden" name="orderId" value={id} />
      <input type="hidden" name="returnTo" value={`/admin/orders/${id}`} />
    </>
  );
}

type P = { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> };

export default async function AdminOrderDetail({ params, searchParams }: P) {
  await requirePermissionPage("orders");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const o = await db().query.orders.findFirst({ where: eq(orders.id, id) });
  if (!o) notFound();
  const [items, pays, refs, sh, rets, logs] = await Promise.all([
    db().select().from(orderItems).where(eq(orderItems.orderId, id)),
    db().select().from(payments).where(eq(payments.orderId, id)).orderBy(asc(payments.createdAt)),
    db().select().from(refunds).where(eq(refunds.orderId, id)).orderBy(asc(refunds.createdAt)),
    db().query.shipments.findFirst({ where: eq(shipments.orderId, id) }),
    db().select().from(returns).where(eq(returns.orderId, id)),
    db().select().from(auditLogs).where(eq(auditLogs.entityId, id)).orderBy(desc(auditLogs.createdAt)).limit(50),
  ]);
  const events = sh ? await db().select().from(shipmentEvents).where(eq(shipmentEvents.shipmentId, sh.id)).orderBy(desc(shipmentEvents.occurredAt)).limit(30) : [];
  const a = o.shippingAddress;
  const canPack = o.status === "confirmed" && ((o.paymentMethod === "online" && o.paymentStatus === "paid") || (o.paymentMethod === "cod" && o.paymentStatus === "cod_pending"));
  const captured = pays.filter((p) => p.status === "captured" && p.provider === "razorpay");
  const refunded = refs.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amountPaise, 0);
  const refundable = captured.reduce((s, p) => s + p.amountPaise, 0) - refunded;

  return (
    <>
      <PageHeader title={`Order ${o.orderNumber}`}>
        <Button asChild variant="outline" size="sm"><Link href={`/admin/orders/${id}/invoice`}>Invoice</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link href="/admin/orders">All orders</Link></Button>
      </PageHeader>
      <Flash sp={sp} />
      {o.needsAttention && (
        <Alert tone="error" className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span><strong>Needs attention:</strong> {o.attentionReason}</span>
          <form action={clearAttentionAction}><Hidden id={id} /><Button size="sm" variant="outline" type="submit">Mark resolved</Button></form>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        <StatusBadge value={o.status} /> <StatusBadge value={o.paymentStatus} /> <span className="uppercase text-muted">{o.paymentMethod}</span>
        <span className="text-muted">· Placed {formatDate(o.placedAt, true)}</span>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Panel title="Items">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr><th>Item</th><th>SKU</th><th>HSN</th><th className="text-right">Qty</th><th className="text-right">Unit</th><th className="text-right">Total</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="py-2">{i.productName} · {i.variantName}</td><td>{i.sku}</td><td>{i.hsnCode ?? "—"}</td>
                    <td className="text-right">{i.quantity}</td><td className="text-right">{formatINR(i.unitPricePaise)}</td><td className="text-right">{formatINR(i.lineTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-3 grid grid-cols-2 gap-1 border-t border-line pt-3 text-sm sm:w-72 sm:ml-auto">
              <dt>Subtotal</dt><dd className="text-right">{formatINR(o.subtotalPaise)}</dd>
              <dt>Discount {o.couponCode && `(${o.couponCode})`}</dt><dd className="text-right">−{formatINR(o.discountPaise)}</dd>
              <dt>Shipping</dt><dd className="text-right">{formatINR(o.shippingPaise)}</dd>
              <dt>COD fee</dt><dd className="text-right">{formatINR(o.codFeePaise)}</dd>
              <dt className="font-bold">Total</dt><dd className="text-right font-bold">{formatINR(o.totalPaise)}</dd>
              <dt className="text-muted">GST included</dt><dd className="text-right text-muted">{formatINR(o.taxPaise)}</dd>
            </dl>
          </Panel>

          <Panel title="Shipment">
            {!sh ? (
              <p className="text-sm text-muted">No shipment yet.{canPack ? " Mark the order packed to create it." : ""}</p>
            ) : (
              <div className="space-y-2 text-sm">
                <p><StatusBadge value={sh.status} /> {sh.providerStatus && <span className="text-muted">({sh.providerStatus})</span>}</p>
                <p>Reference: {sh.externalReference} · Provider order: {sh.providerOrderId ?? "—"} · Shipment: {sh.providerShipmentId ?? "—"}</p>
                <p>Courier: {sh.courierName ?? "—"} · AWB: {sh.awb ?? "—"} {sh.etd && `· ETD ${sh.etd}`}</p>
                {sh.labelUrl && <p><a href={sh.labelUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline">Download label</a></p>}
                {sh.pickupScheduledAt && <p>Pickup requested {formatDate(sh.pickupScheduledAt, true)}</p>}
                {sh.lastError && <Alert tone="error">Last error: {sh.lastError}</Alert>}
                <div className="flex flex-wrap gap-2 pt-2">
                  {["failed", "cancelled"].includes(sh.status) && <form action={retryShipmentAction}><Hidden id={id} /><Button size="sm" type="submit">Retry shipment</Button></form>}
                  {["pending", "creating", "created", "awb_assigned"].includes(sh.status) && (
                    <form action={resumeShipmentAction}><Hidden id={id} /><Button size="sm" variant="outline" type="submit">Resume shipment steps</Button></form>
                  )}
                  {sh.awb && <form action={syncShipmentAction}><Hidden id={id} /><Button size="sm" variant="outline" type="submit">Sync tracking</Button></form>}
                  {["pending", "creating", "created", "awb_assigned", "pickup_scheduled", "failed"].includes(sh.status) && (
                    <form action={cancelShipmentAction}><Hidden id={id} /><Button size="sm" variant="destructive" type="submit">Cancel shipment</Button></form>
                  )}
                </div>
                {events.length > 0 && (
                  <ol className="mt-3 space-y-1 border-l-2 border-brand-200 pl-3">
                    {events.map((e) => <li key={e.id}>{formatDate(e.occurredAt, true)} — {e.providerStatus}{e.location ? ` · ${e.location}` : ""}</li>)}
                  </ol>
                )}
              </div>
            )}
            {canPack && (
              <form action={markPackedAction} className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4 sm:grid-cols-5">
                <Hidden id={id} />
                <p className="col-span-full text-sm text-muted">Packed parcel (optional; defaults from variants: {o.shippingQuote.weightGrams} g)</p>
                <input name="lengthCm" type="number" min={1} placeholder="L cm" className={inputCls} aria-label="Length cm" />
                <input name="breadthCm" type="number" min={1} placeholder="B cm" className={inputCls} aria-label="Breadth cm" />
                <input name="heightCm" type="number" min={1} placeholder="H cm" className={inputCls} aria-label="Height cm" />
                <input name="weightGrams" type="number" min={1} placeholder="Weight g" className={inputCls} aria-label="Weight grams" />
                <Button type="submit" size="sm">Mark packed &amp; ship</Button>
              </form>
            )}
            {o.status === "rto" && (
              <form action={receiveRtoAction} className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-sm">
                <Hidden id={id} />
                <label className="flex items-center gap-2"><input type="checkbox" name="restock" defaultChecked /> Restock items</label>
                <Button type="submit" size="sm">Mark RTO received</Button>
              </form>
            )}
          </Panel>

          <Panel title="Payments & refunds">
            <ul className="space-y-1 text-sm">
              {pays.map((p) => (
                <li key={p.id}>{p.provider} · <StatusBadge value={p.status} /> · {formatINR(p.amountPaise)} {p.method && `· ${p.method}`} · {p.providerPaymentId ?? p.providerOrderId ?? ""} {p.errorDescription && <span className="text-red-700">· {p.errorDescription}</span>}</li>
              ))}
              {refs.map((r) => <li key={r.id}>Refund {formatINR(r.amountPaise)} · <StatusBadge value={r.status} /> · {r.providerRefundId ?? "—"} · {r.reason}</li>)}
              {pays.length === 0 && <li className="text-muted">No payment records.</li>}
            </ul>
            {refundable > 0 && (
              <form action={refundAction} className="mt-4 grid gap-2 border-t border-line pt-4 sm:grid-cols-[8rem_1fr_auto]">
                <Hidden id={id} />
                <input name="amount" placeholder={`₹ max ${(refundable / 100).toFixed(2)}`} className={inputCls} aria-label="Refund amount in rupees (blank = full)" />
                <input name="reason" required minLength={3} placeholder="Reason" className={inputCls} aria-label="Refund reason" />
                <Button type="submit" size="sm" variant="destructive">Refund (admin)</Button>
              </form>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Customer">
            <p className="text-sm font-semibold">{o.customerName}</p>
            <p className="text-sm">{o.email}<br />{o.phone}</p>
            <address className="mt-2 text-sm not-italic text-muted">
              {a.line1}{a.line2 ? `, ${a.line2}` : ""}{a.landmark ? ` (${a.landmark})` : ""}<br />{a.city}, {a.state} {a.pincode}
            </address>
            {o.customerNote && <p className="mt-2 rounded-lg bg-sun-100 p-2 text-sm">Note: {o.customerNote}</p>}
            <p className="mt-2 text-xs text-muted">Quote: {o.shippingQuote.courierName ?? "—"} · {o.shippingQuote.weightGrams} g</p>
          </Panel>
          {rets.length > 0 && (
            <Panel title="Returns">
              <ul className="text-sm">{rets.map((r) => <li key={r.id}>{r.reason} — <StatusBadge value={r.status} /> <Link className="underline" href="/admin/returns">manage</Link></li>)}</ul>
            </Panel>
          )}
          {["pending_payment", "confirmed", "packed"].includes(o.status) && (
            <Panel title="Cancel order">
              <form action={cancelOrderAction} className="space-y-2">
                <Hidden id={id} />
                <input name="reason" required minLength={3} placeholder="Reason (sent to customer)" className={inputCls} aria-label="Cancellation reason" />
                <Button type="submit" size="sm" variant="destructive">Cancel order</Button>
              </form>
            </Panel>
          )}
          <Panel title="Audit trail">
            <ul className="max-h-80 space-y-1 overflow-y-auto text-xs">
              {logs.map((l) => <li key={l.id}><span className="text-muted">{formatDate(l.createdAt, true)}</span> · {l.action} <span className="text-muted">({l.actorType})</span></li>)}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
