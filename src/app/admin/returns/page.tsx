import { requirePermissionPage } from "@/lib/authz";
import { desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { updateReturnAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, StatusBadge, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { orders, returns, shipments } from "@/lib/db/schema";
import { formatDate } from "@/lib/utils";

export default async function AdminReturns({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("orders");
  const sp = await searchParams;
  const [rets, rto] = await Promise.all([
    db().select({ r: returns, orderNumber: orders.orderNumber, orderId: orders.id }).from(returns).innerJoin(orders, eq(orders.id, returns.orderId)).orderBy(desc(returns.createdAt)).limit(100),
    db()
      .select({ orderId: orders.id, orderNumber: orders.orderNumber, status: orders.status, sh: shipments.status, awb: shipments.awb })
      .from(orders)
      .innerJoin(shipments, eq(shipments.orderId, orders.id))
      .where(inArray(shipments.status, ["rto_initiated", "rto_delivered", "undelivered"]))
      .limit(100),
  ]);
  return (
    <>
      <PageHeader title="Returns & RTO" />
      <Flash sp={sp} />
      <h2 className="mb-2 font-semibold">Customer return requests</h2>
      <Table>
        <thead><tr><th>Order</th><th>Requested</th><th>Reason</th><th>Status</th><th>Update</th></tr></thead>
        <tbody>
          {rets.map(({ r, orderNumber, orderId }) => (
            <tr key={r.id}>
              <td><Link href={`/admin/orders/${orderId}`} className="text-brand-700 underline">{orderNumber}</Link></td>
              <td className="text-xs">{formatDate(r.createdAt, true)}</td>
              <td>{r.reason}{r.details && <p className="text-xs text-muted">{r.details}</p>}</td>
              <td><StatusBadge value={r.status} />{r.restocked && <span className="ml-1 text-xs">restocked</span>}</td>
              <td>
                {!["closed", "rejected", "refunded"].includes(r.status) && (
                  <form action={updateReturnAction} className="flex flex-wrap gap-1">
                    <input type="hidden" name="returnId" value={r.id} />
                    <input type="hidden" name="returnTo" value="/admin/returns" />
                    <select name="status" aria-label="New status" className={`${inputCls} w-32`} defaultValue={r.status === "requested" ? "approved" : "received"}>
                      <option value="approved">Approve</option><option value="rejected">Reject</option><option value="received">Received</option><option value="refunded">Refunded</option><option value="closed">Close</option>
                    </select>
                    <input name="note" placeholder="Note" aria-label="Note" className={`${inputCls} w-32`} />
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="restock" /> Restock</label>
                    <Button size="sm" type="submit">Update</Button>
                  </form>
                )}
              </td>
            </tr>
          ))}
          {rets.length === 0 && <tr><td colSpan={5} className="text-center text-muted">No return requests</td></tr>}
        </tbody>
      </Table>
      <p className="mt-2 text-xs text-muted">Refund money from the order page (Payments & refunds), then mark the return refunded.</p>
      <h2 className="mb-2 mt-8 font-semibold">RTO / delivery exceptions</h2>
      <Table>
        <thead><tr><th>Order</th><th>Order status</th><th>Shipment</th><th>AWB</th></tr></thead>
        <tbody>
          {rto.map((x) => (
            <tr key={x.orderId}><td><Link href={`/admin/orders/${x.orderId}`} className="text-brand-700 underline">{x.orderNumber}</Link></td><td><StatusBadge value={x.status} /></td><td><StatusBadge value={x.sh} /></td><td>{x.awb}</td></tr>
          ))}
          {rto.length === 0 && <tr><td colSpan={4} className="text-center text-muted">No RTO or failed deliveries</td></tr>}
        </tbody>
      </Table>
    </>
  );
}
