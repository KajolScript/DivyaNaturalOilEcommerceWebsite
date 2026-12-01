import { requirePermission } from "@/lib/authz";
import { csvResponse, toCsv } from "@/lib/csv";
import { errorResponse, json } from "@/lib/http";
import { paiseToRupeeString as rs } from "@/lib/money";
import { parseRange } from "@/lib/report-math";
import { gstReport, productReport, salesReport } from "@/lib/reports";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  try {
    await requirePermission("reports");
    const { kind } = await ctx.params;
    const url = new URL(req.url);
    const r = parseRange(url.searchParams.get("from"), url.searchParams.get("to"));
    const name = `${kind}-${r.from}-to-${r.to}.csv`;
    if (kind === "sales") {
      const s = await salesReport(r);
      return csvResponse(name, toCsv(["date", "orders", "items", "discount", "shipping", "cod_fee", "gst_in_items", "total"], s.series.map((d) => [d.day, d.orders, rs(d.gross), rs(d.discount), rs(d.shipping), rs(d.codFee), rs(d.tax), rs(d.total)])));
    }
    if (kind === "products") {
      const rows = await productReport(r, 5000);
      return csvResponse(name, toCsv(["sku", "product", "pack", "units", "item_sales"], rows.map((p) => [p.sku, p.product, p.variant, p.units, rs(p.revenue)])));
    }
    if (kind === "gst") {
      const g = await gstReport(r);
      return csvResponse(name, toCsv(["hsn", "gst_rate_percent", "supply", "units", "taxable_value", "cgst", "sgst", "igst", "total_gst"], g.rows.map((x) => [x.hsn, x.rateBps / 100, x.supply, x.quantity, rs(x.taxablePaise), rs(x.cgstPaise), rs(x.sgstPaise), rs(x.igstPaise), rs(x.taxPaise)])));
    }
    return json({ error: "Unknown report" }, 404);
  } catch (err) {
    return errorResponse(err, "report-export");
  }
}
