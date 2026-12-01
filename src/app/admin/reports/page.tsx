import { inputCls, PageHeader, Panel, Table } from "@/components/admin/ui";
import { SalesChart } from "@/components/admin/sales-chart";
import { Button } from "@/components/ui/button";
import { requirePermissionPage } from "@/lib/authz";
import { formatINR } from "@/lib/money";
import { istDay, parseRange } from "@/lib/report-math";
import { gstReport, productReport, salesReport } from "@/lib/reports";
import { daysAgo } from "@/lib/utils";

export const metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePermissionPage("reports");
  const sp = await searchParams;
  const range = parseRange(sp.from, sp.to);
  const [sales, top, gst] = await Promise.all([salesReport(range), productReport(range, 10), gstReport(range)]);
  const q = `from=${range.from}&to=${range.to}`;
  const today = istDay(daysAgo(0));
  const presets = [
    { label: "7 days", from: istDay(daysAgo(6)) },
    { label: "30 days", from: istDay(daysAgo(29)) },
    { label: "90 days", from: istDay(daysAgo(89)) },
    { label: "This month", from: `${today.slice(0, 7)}-01` },
  ];
  const kpis = [
    { label: "Sales", value: formatINR(sales.totals.total) },
    { label: "Orders", value: String(sales.totals.orders) },
    { label: "Average order", value: formatINR(sales.averageOrderPaise) },
    { label: "Discounts given", value: formatINR(sales.totals.discount) },
    { label: "Shipping + COD fees", value: formatINR(sales.totals.shipping + sales.totals.codFee) },
    { label: `Refunds (${sales.refunds.count})`, value: formatINR(sales.refunds.totalPaise) },
  ];
  const exportBtn = (kind: string, label: string) => (
    <Button asChild size="sm" variant="outline"><a href={`/api/admin/reports/${kind}?${q}`}>{label}</a></Button>
  );
  return (
    <>
      <PageHeader title="Reports">
        {exportBtn("sales", "Daily sales CSV")}
        {exportBtn("products", "Products CSV")}
        {exportBtn("gst", "GST CSV")}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted">From<input type="date" name="from" defaultValue={range.from} className={inputCls} /></label>
          <label className="text-xs text-muted">To<input type="date" name="to" defaultValue={range.to} className={inputCls} /></label>
          <Button type="submit" size="sm">Show</Button>
        </form>
        {presets.map((p) => <a key={p.label} href={`?from=${p.from}&to=${today}`} className="px-2 py-2 text-sm text-brand-700 underline">{p.label}</a>)}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Panel key={k.label}><p className="text-xs font-semibold uppercase text-muted">{k.label}</p><p className="mt-1 text-xl font-bold">{k.value}</p></Panel>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Counts paid online and accepted COD orders by order date (IST). Cancelled, unpaid, returned and RTO orders are excluded; refunds are listed separately.</p>
      <Panel title="Daily sales" className="mt-6"><SalesChart data={sales.series} /></Panel>
      <div className="mt-6 grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div>
          <h2 className="mb-2 font-semibold">Best-selling products</h2>
          <Table>
            <thead><tr><th>Product</th><th>SKU</th><th className="text-right">Units</th><th className="text-right">Item sales</th></tr></thead>
            <tbody>
              {top.map((p) => <tr key={`${p.sku}-${p.product}-${p.variant}`}><td>{p.product} · {p.variant}</td><td className="font-mono text-xs">{p.sku}</td><td className="text-right">{p.units}</td><td className="text-right">{formatINR(p.revenue)}</td></tr>)}
              {top.length === 0 && <tr><td colSpan={4} className="text-center text-muted">No sales</td></tr>}
            </tbody>
          </Table>
        </div>
        <Panel title="Payment method">
          {sales.byMethod.length === 0 ? <p className="text-sm text-muted">No sales</p> : (
            <ul className="space-y-2 text-sm">
              {sales.byMethod.map((m) => <li key={m.method} className="flex justify-between"><span>{m.method === "cod" ? "Cash on delivery" : "Online"} ({m.orders})</span><strong>{formatINR(m.total)}</strong></li>)}
            </ul>
          )}
        </Panel>
      </div>
      <h2 className="mb-2 mt-6 font-semibold">GST on goods, by HSN and rate</h2>
      {!gst.sellerState && <p className="mb-2 text-sm text-amber-800">Set your registered state in Settings to split CGST/SGST and IGST.</p>}
      <Table>
        <thead><tr><th>HSN</th><th>Rate</th><th>Supply</th><th className="text-right">Units</th><th className="text-right">Taxable</th><th className="text-right">CGST</th><th className="text-right">SGST</th><th className="text-right">IGST</th><th className="text-right">Total GST</th></tr></thead>
        <tbody>
          {gst.rows.map((g) => (
            <tr key={`${g.hsn}-${g.rateBps}-${g.supply}`}><td>{g.hsn}</td><td>{g.rateBps / 100}%</td><td>{g.supply === "intra" ? "Within state" : g.supply === "inter" ? "Other state" : "Not set"}</td><td className="text-right">{g.quantity}</td><td className="text-right">{formatINR(g.taxablePaise)}</td><td className="text-right">{formatINR(g.cgstPaise)}</td><td className="text-right">{formatINR(g.sgstPaise)}</td><td className="text-right">{formatINR(g.igstPaise)}</td><td className="text-right">{formatINR(g.taxPaise)}</td></tr>
          ))}
          {gst.rows.length === 0 && <tr><td colSpan={9} className="text-center text-muted">No sales</td></tr>}
        </tbody>
      </Table>
      <p className="mt-2 text-xs text-muted">Goods only: GST on shipping and COD charges is not included. This is a working summary; confirm filing figures with your accountant.</p>
      <h2 className="mb-2 mt-6 font-semibold">Day by day</h2>
      <Table>
        <thead><tr><th>Date</th><th className="text-right">Orders</th><th className="text-right">Items</th><th className="text-right">Discount</th><th className="text-right">GST in items</th><th className="text-right">Total</th></tr></thead>
        <tbody>
          {[...sales.series].reverse().filter((d) => d.orders > 0).map((d) => <tr key={d.day}><td>{d.day}</td><td className="text-right">{d.orders}</td><td className="text-right">{formatINR(d.gross)}</td><td className="text-right">{formatINR(d.discount)}</td><td className="text-right">{formatINR(d.tax)}</td><td className="text-right">{formatINR(d.total)}</td></tr>)}
          {sales.totals.orders === 0 && <tr><td colSpan={6} className="text-center text-muted">No sales</td></tr>}
        </tbody>
      </Table>
    </>
  );
}
