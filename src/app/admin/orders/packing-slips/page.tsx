import { asc, inArray } from "drizzle-orm";
import Link from "next/link";
import { z } from "zod";
import { PrintButton } from "@/components/admin/print-button";
import { requirePermissionPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { orderItems, orders } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Packing slips" };

export default async function PackingSlips({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  await requirePermissionPage("orders");
  const raw = (await searchParams).ids;
  const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((i) => z.string().uuid().safeParse(i).success).slice(0, 50);
  const list = ids.length ? await db().select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.placedAt)) : [];
  const items = ids.length ? await db().select().from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-3xl text-black">
      <div className="mb-4 flex justify-between print:hidden">
        <Link href="/admin/orders" className="text-brand-700 underline">← Orders</Link>
        {list.length > 0 && <PrintButton />}
      </div>
      {list.length === 0 && <p>Select one or more orders on the Orders page first.</p>}
      {list.map((o) => {
        const a = o.shippingAddress;
        return (
          <section key={o.id} className="mb-6 break-inside-avoid break-after-page rounded-lg border border-black bg-white p-4 text-sm last:break-after-auto">
            <div className="flex justify-between gap-4 border-b pb-2">
              <div><p className="font-bold">{s.legalName || s.storeName}</p>{s.registeredAddress && <p className="whitespace-pre-line text-xs">{s.registeredAddress}</p>}</div>
              <div className="text-right"><p className="font-mono text-base font-bold">{o.orderNumber}</p><p className="text-xs">{formatDate(o.placedAt)}</p></div>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <address className="not-italic">
                <strong>Ship to: {a.name}</strong><br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}{a.landmark ? ` (${a.landmark})` : ""}<br />{a.city}, {a.state} <strong>{a.pincode}</strong><br />Phone: {a.phone}
              </address>
              <p className="shrink-0 self-start rounded border-2 border-black px-3 py-2 text-center font-bold">{o.paymentMethod === "cod" ? <>COD<br />Collect {formatINR(o.totalPaise)}</> : "PREPAID"}</p>
            </div>
            <table className="w-full border-collapse">
              <thead><tr className="border-y text-left"><th className="py-1">Item</th><th>SKU</th><th className="text-right">Qty</th><th className="w-16 text-right">Packed</th></tr></thead>
              <tbody>
                {items.filter((i) => i.orderId === o.id).map((i) => (
                  <tr key={i.id} className="border-b"><td className="py-1">{i.productName} · {i.variantName}</td><td className="font-mono text-xs">{i.sku}</td><td className="text-right font-bold">{i.quantity}</td><td className="text-right">☐</td></tr>
                ))}
              </tbody>
            </table>
            {o.customerNote && <p className="mt-2">Note: {o.customerNote}</p>}
          </section>
        );
      })}
    </div>
  );
}
