import { requirePermissionPage } from "@/lib/authz";
import { and, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import Link from "next/link";
import { bulkPackAction } from "@/app/admin/bulk-actions";
import { Flash, inputCls, PageHeader, StatusBadge, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { orders, orderStatus } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/utils";

type SP = Promise<{ status?: string; q?: string; attention?: string; page?: string; ok?: string; error?: string }>;

export default async function AdminOrders({ searchParams }: { searchParams: SP }) {
  await requirePermissionPage("orders");
  const sp = await searchParams;
  const conds: SQL[] = [];
  const status = orderStatus.enumValues.find((s) => s === sp.status);
  if (status) conds.push(eq(orders.status, status));
  if (sp.attention === "1") conds.push(eq(orders.needsAttention, true));
  const q = sp.q?.trim().slice(0, 80);
  if (q) {
    const t = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    conds.push(or(ilike(orders.orderNumber, t), ilike(orders.email, t), ilike(orders.phone, t), ilike(orders.customerName, t))!);
  }
  const page = Math.max(1, Number(sp.page) || 1);
  const list = await db().select().from(orders).where(conds.length ? and(...conds) : undefined).orderBy(desc(orders.placedAt)).limit(51).offset((page - 1) * 50);
  const hasNext = list.length > 50;
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}), ...(sp.attention ? { attention: sp.attention } : {}), page: String(p) })}`;
  const exportQs = new URLSearchParams({ ...(status ? { status } : {}) }).toString();

  return (
    <>
      <PageHeader title="Orders">
        <Button asChild variant="outline" size="sm"><a href={`/api/admin/orders/export${exportQs ? `?${exportQs}` : ""}`}>Export CSV</a></Button>
      </PageHeader>
      <Flash sp={sp} />
      <form className="mb-4 flex flex-wrap gap-2" method="get">
        <label className="sr-only" htmlFor="q">Search</label>
        <input id="q" name="q" defaultValue={q} placeholder="Order no., email, phone, name" className={`${inputCls} max-w-xs`} />
        <label className="sr-only" htmlFor="status">Status</label>
        <select id="status" name="status" defaultValue={status ?? ""} className={`${inputCls} max-w-[12rem]`}>
          <option value="">All statuses</option>
          {orderStatus.enumValues.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="attention" value="1" defaultChecked={sp.attention === "1"} /> Needs attention</label>
        <Button type="submit" size="sm">Filter</Button>
      </form>
      <form action="/admin/orders/packing-slips" method="get">
      <input type="hidden" name="returnTo" value="/admin/orders" />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">With selected orders:</span>
        <Button type="submit" size="sm" formAction={bulkPackAction}>Mark packed &amp; ship</Button>
        <Button type="submit" size="sm" variant="outline">Print packing slips</Button>
        <Button type="submit" size="sm" variant="outline" formAction="/api/admin/orders/export">Export selected</Button>
      </div>
      <Table>
        <thead><tr><th><span className="sr-only">Select</span></th><th>Order</th><th>Customer</th><th>Status</th><th>Payment</th><th>Method</th><th className="text-right">Total</th></tr></thead>
        <tbody>
          {list.slice(0, 50).map((o) => (
            <tr key={o.id} className={o.needsAttention ? "bg-red-50" : undefined}>
              <td><input type="checkbox" name="ids" value={o.id} aria-label={`Select order ${o.orderNumber}`} className="h-4 w-4" /></td>
              <td>
                <Link href={`/admin/orders/${o.id}`} className="font-semibold text-brand-700 underline">{o.orderNumber}</Link>
                {o.needsAttention && <span className="ml-1 text-xs font-bold text-red-700">!</span>}
                <br /><span className="text-xs text-muted">{formatDate(o.placedAt, true)}</span>
              </td>
              <td>{o.customerName}<br /><span className="text-xs text-muted">{o.shippingAddress.city} {o.shippingAddress.pincode}</span></td>
              <td><StatusBadge value={o.status} /></td>
              <td><StatusBadge value={o.paymentStatus} /></td>
              <td className="uppercase">{o.paymentMethod}</td>
              <td className="text-right">{formatINR(o.totalPaise)}</td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={7} className="text-center text-muted">No orders found</td></tr>}
        </tbody>
      </Table>
      </form>
      <div className="mt-4 flex gap-3 text-sm">
        {page > 1 && <Link href={qs(page - 1)} className="text-brand-700 underline">← Previous</Link>}
        {hasNext && <Link href={qs(page + 1)} className="text-brand-700 underline">Next →</Link>}
      </div>
    </>
  );
}
