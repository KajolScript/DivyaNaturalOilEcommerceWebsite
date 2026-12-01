import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { PageHeader, Panel, StatusBadge, Table } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { inventory, jobs, orders, productVariants, returns, reviews, webhookEvents } from "@/lib/db/schema";
import { requireStaffPage } from "@/lib/authz";
import { can } from "@/lib/authz-pure";
import { formatINR } from "@/lib/money";
import { daysAgo, formatDate } from "@/lib/utils";

export default async function AdminDashboard() {
  const me = await requireStaffPage();
  const showMoney = can(me, "reports");
  const showOrders = can(me, "orders");
  const d = db();
  const revenue = (days: number) =>
    d
      .select({ total: sql<number>`coalesce(sum(${orders.totalPaise}),0)::int`, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(gte(orders.placedAt, daysAgo(days)), inArray(orders.paymentStatus, ["paid", "cod_pending", "cod_collected"])));
  const [[r1], [r7], [r30], [toPack], [attention], lowStock, [deadJobs], [failedHooks], [pendingReviews], [openReturns], recent] = await Promise.all([
    revenue(1),
    revenue(7),
    revenue(30),
    d.select({ n: sql<number>`count(*)::int` }).from(orders).where(eq(orders.status, "confirmed")),
    d.select({ n: sql<number>`count(*)::int` }).from(orders).where(eq(orders.needsAttention, true)),
    d
      .select({ sku: productVariants.sku, name: productVariants.name, onHand: inventory.onHand, reserved: inventory.reserved, threshold: inventory.lowStockThreshold })
      .from(inventory)
      .innerJoin(productVariants, eq(productVariants.id, inventory.variantId))
      .where(sql`${inventory.onHand} - ${inventory.reserved} <= ${inventory.lowStockThreshold}`)
      .limit(10),
    d.select({ n: sql<number>`count(*)::int` }).from(jobs).where(eq(jobs.status, "dead")),
    d.select({ n: sql<number>`count(*)::int` }).from(webhookEvents).where(eq(webhookEvents.status, "failed")),
    d.select({ n: sql<number>`count(*)::int` }).from(reviews).where(eq(reviews.status, "pending")),
    d.select({ n: sql<number>`count(*)::int` }).from(returns).where(inArray(returns.status, ["requested", "approved"])),
    d.select().from(orders).orderBy(desc(orders.placedAt)).limit(10),
  ]);
  const kpis: { label: string; value: string; sub: string; href?: string }[] = [
    ...(showMoney
      ? [
          { label: "Today", value: formatINR(r1?.total ?? 0), sub: `${r1?.n ?? 0} orders` },
          { label: "Last 7 days", value: formatINR(r7?.total ?? 0), sub: `${r7?.n ?? 0} orders` },
          { label: "Last 30 days", value: formatINR(r30?.total ?? 0), sub: `${r30?.n ?? 0} orders` },
        ]
      : []),
    ...(showOrders ? [{ label: "To pack", value: String(toPack?.n ?? 0), sub: "confirmed orders", href: "/admin/orders?status=confirmed" }] : []),
  ];
  const alerts = [
    { n: attention?.n ?? 0, label: "orders need attention", href: "/admin/orders?attention=1" },
    { n: deadJobs?.n ?? 0, label: "failed background jobs", href: "/admin/operations" },
    { n: failedHooks?.n ?? 0, label: "failed webhooks", href: "/admin/operations" },
    { n: pendingReviews?.n ?? 0, label: "reviews awaiting moderation", href: "/admin/reviews" },
    { n: openReturns?.n ?? 0, label: "open return requests", href: "/admin/returns" },
  ].filter((a) => a.n > 0);

  return (
    <>
      <PageHeader title="Dashboard" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((k) => (
          <Panel key={k.label}>
            <p className="text-xs font-semibold uppercase text-muted">{k.label}</p>
            <p className="mt-1 text-2xl font-bold">{k.href ? <Link href={k.href} className="hover:underline">{k.value}</Link> : k.value}</p>
            <p className="text-xs text-muted">{k.sub}</p>
          </Panel>
        ))}
      </div>
      {showMoney && <p className="mt-2 text-xs text-muted">Revenue counts paid online orders and COD orders (pending + collected), GST inclusive.</p>}
      {alerts.length > 0 && (
        <Panel title="Needs action" className="mt-6">
          <ul className="space-y-1 text-sm">
            {alerts.map((a) => (
              <li key={a.label}><Link href={a.href} className="font-semibold text-red-800 underline">{a.n} {a.label}</Link></li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mt-6 grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div>
          {showOrders && (
            <>
          <h2 className="mb-2 font-semibold">Recent orders</h2>
          <Table>
            <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Payment</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {recent.map((o) => (
                <tr key={o.id}>
                  <td><Link href={`/admin/orders/${o.id}`} className="font-semibold text-brand-700 underline">{o.orderNumber}</Link><br /><span className="text-xs text-muted">{formatDate(o.placedAt, true)}</span></td>
                  <td>{o.customerName}</td>
                  <td><StatusBadge value={o.status} /></td>
                  <td><StatusBadge value={o.paymentStatus} /></td>
                  <td className="text-right">{formatINR(o.totalPaise)}</td>
                </tr>
              ))}
              {recent.length === 0 && <tr><td colSpan={5} className="text-center text-muted">No orders yet</td></tr>}
            </tbody>
          </Table>
            </>
          )}
        </div>
        <Panel title="Low stock">
          {lowStock.length === 0 ? <p className="text-sm text-muted">All variants above threshold.</p> : (
            <ul className="space-y-1 text-sm">
              {lowStock.map((l) => <li key={l.sku} className="flex justify-between"><span>{l.sku} · {l.name}</span><span className="font-semibold">{l.onHand - l.reserved}</span></li>)}
            </ul>
          )}
          <Link href="/admin/inventory" className="mt-3 inline-block text-sm text-brand-700 underline">Manage inventory</Link>
        </Panel>
      </div>
    </>
  );
}
