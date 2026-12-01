import { requirePermissionPage } from "@/lib/authz";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PrintButton } from "@/components/admin/print-button";
import { db } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { formatINR, includedTax } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Invoice" };

/** Printable invoice. GST identity comes from Admin → Settings; nothing is invented. */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermissionPage("orders");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const o = await db().query.orders.findFirst({ where: eq(orders.id, id) });
  if (!o) notFound();
  const [items, s] = await Promise.all([db().select().from(orderItems).where(eq(orderItems.orderId, id)), getSettings()]);
  const a = o.billingAddress;
  const configured = !!(s.legalName && s.gstin && s.registeredAddress && s.stateName);
  const intra = !!s.stateName && s.stateName.toLowerCase() === a.state.toLowerCase();
  const goodsTax = items.reduce((t, i) => t + i.taxPaise, 0);
  const charges = o.shippingPaise + o.codFeePaise;

  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm text-black print:p-0">
      <div className="mb-4 flex justify-between print:hidden">
        <a href={`/admin/orders/${id}`} className="text-brand-700 underline">← Back to order</a>
        <PrintButton />
      </div>
      {!configured && (
        <p className="mb-4 rounded border border-amber-400 bg-amber-50 p-2 text-amber-900">
          Seller GST details are incomplete (Admin → Settings). This document is an order summary, not a tax invoice.
        </p>
      )}
      <header className="flex justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-xl font-bold">{configured ? "Tax Invoice" : "Order Summary"}</h1>
          <p>Invoice no: {s.invoicePrefix}-{o.orderNumber}</p>
          <p>Date: {formatDate(o.paidAt ?? o.placedAt)}</p>
          <p>Order: {o.orderNumber}</p>
        </div>
        <div className="text-right">
          <p className="font-bold">{s.legalName || s.storeName}</p>
          {s.registeredAddress && <p className="whitespace-pre-line">{s.registeredAddress}</p>}
          {s.gstin && <p>GSTIN: {s.gstin}</p>}
          {s.stateName && <p>State: {s.stateName}{s.stateCode ? ` (${s.stateCode})` : ""}</p>}
          {s.fssaiLicense && <p>FSSAI Lic.: {s.fssaiLicense}</p>}
        </div>
      </header>
      <section className="grid grid-cols-2 gap-4 border-b py-4">
        <div>
          <p className="font-semibold">Bill / ship to</p>
          <p>{a.name}</p>
          <p>{a.line1}{a.line2 ? `, ${a.line2}` : ""}</p>
          <p>{a.city}, {a.state} {a.pincode}</p>
          <p>{a.phone}</p>
        </div>
        <div className="text-right">
          <p>Place of supply: {a.state}</p>
          <p>Payment: {o.paymentMethod === "cod" ? "Cash on delivery" : "Prepaid (online)"}</p>
        </div>
      </section>
      <table className="mt-4 w-full border-collapse text-xs">
        <thead>
          <tr className="border-b text-left">
            <th className="py-1">Item</th><th>HSN</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">GST %</th><th className="text-right">Amount (incl. GST)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-b">
              <td className="py-1">{i.productName} — {i.variantName} ({i.sku})</td>
              <td>{i.hsnCode ?? "—"}</td>
              <td className="text-right">{i.quantity}</td>
              <td className="text-right">{formatINR(i.unitPricePaise)}</td>
              <td className="text-right">{i.taxRateBps / 100}%</td>
              <td className="text-right">{formatINR(i.lineTotalPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto mt-4 grid w-72 grid-cols-2 gap-1">
        <dt>Subtotal</dt><dd className="text-right">{formatINR(o.subtotalPaise)}</dd>
        {o.discountPaise > 0 && <><dt>Discount</dt><dd className="text-right">−{formatINR(o.discountPaise)}</dd></>}
        <dt>Goods (excl. GST)</dt><dd className="text-right">{formatINR(o.subtotalPaise - o.discountPaise - goodsTax)}</dd>
        {intra ? (
          <>
            <dt>CGST</dt><dd className="text-right">{formatINR(Math.floor(goodsTax / 2))}</dd>
            <dt>SGST</dt><dd className="text-right">{formatINR(goodsTax - Math.floor(goodsTax / 2))}</dd>
          </>
        ) : (
          <><dt>IGST</dt><dd className="text-right">{formatINR(goodsTax)}</dd></>
        )}
        {o.shippingPaise > 0 && <><dt>Shipping</dt><dd className="text-right">{formatINR(o.shippingPaise)}</dd></>}
        {o.codFeePaise > 0 && <><dt>COD fee</dt><dd className="text-right">{formatINR(o.codFeePaise)}</dd></>}
        <dt className="border-t pt-1 font-bold">Total</dt><dd className="border-t pt-1 text-right font-bold">{formatINR(o.totalPaise)}</dd>
      </dl>
      {charges > 0 && (
        <p className="mt-2 text-xs text-gray-600">
          Shipping/COD charges shown inclusive of applicable GST (approx. {formatINR(includedTax(charges, items[0]?.taxRateBps ?? 0))} at the principal supply rate). Confirm treatment with your accountant.
        </p>
      )}
      <p className="mt-8 text-xs text-gray-600">This is a computer-generated document.</p>
    </div>
  );
}
