import { asc, eq } from "drizzle-orm";
import { bulkEditAction } from "@/app/admin/bulk-actions";
import { CsvImport } from "@/components/admin/csv-import";
import { Flash, inputCls, PageHeader, Panel, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { can, requirePermissionPage } from "@/lib/authz";
import { PRODUCT_CSV_COLUMNS } from "@/lib/bulk";
import { db } from "@/lib/db";
import { inventory, products, productVariants } from "@/lib/db/schema";
import { paiseToRupeeString } from "@/lib/money";

export const metadata = { title: "Bulk tools" };

export default async function BulkPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requirePermissionPage("catalog");
  const canStock = can(me, "inventory");
  const [sp, rows] = await Promise.all([
    searchParams,
    db()
      .select({ v: productVariants, product: products.name, onHand: inventory.onHand, reserved: inventory.reserved })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
      .orderBy(asc(products.name), asc(productVariants.sortOrder))
      .limit(500),
  ]);
  const cell = (name: string, id: string, value: string, label: string, disabled = false) => (
    <>
      <input type="hidden" name={`orig_${name}_${id}`} value={disabled ? "" : value} />
      <input name={`${name}_${id}`} defaultValue={value} disabled={disabled} inputMode="decimal" aria-label={label} className={`${inputCls} w-24 disabled:opacity-50`} />
    </>
  );
  return (
    <>
      <PageHeader title="Bulk tools">
        <Button asChild size="sm" variant="outline"><a href="/api/admin/products/export">Download products CSV</a></Button>
      </PageHeader>
      <Flash sp={sp} />
      <Panel title="Import products from CSV">
        <p className="mb-3 text-sm text-muted">Download the CSV, edit it in Excel or Google Sheets, save as CSV and upload it here. Rows are matched by SKU. Leave <code>stock_on_hand</code> blank to keep current stock.</p>
        <p className="mb-3 break-words text-xs text-muted">Columns: {PRODUCT_CSV_COLUMNS.join(", ")}</p>
        <CsvImport />
      </Panel>
      <h2 className="mb-2 mt-8 font-semibold">Edit prices and stock together</h2>
      <form action={bulkEditAction}>
        <input type="hidden" name="returnTo" value="/admin/bulk" />
        <Table>
          <thead><tr><th>Product</th><th>SKU</th><th>Price ₹</th><th>MRP ₹</th><th>Stock on hand</th></tr></thead>
          <tbody>
            {rows.map(({ v, product, onHand, reserved }) => (
              <tr key={v.id}>
                <td><input type="hidden" name="variantId" value={v.id} />{product} · {v.name}</td>
                <td className="font-mono text-xs">{v.sku}</td>
                <td>{cell("price", v.id, paiseToRupeeString(v.pricePaise), `Price for ${v.sku}`)}</td>
                <td>{cell("mrp", v.id, paiseToRupeeString(v.mrpPaise), `MRP for ${v.sku}`)}</td>
                <td>{cell("stock", v.id, String(onHand ?? 0), `Stock for ${v.sku}`, !canStock)}{!!reserved && <span className="ml-1 text-xs text-muted">{reserved} reserved</span>}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <Button type="submit" className="mt-3">Save all changes</Button>
      </form>
    </>
  );
}
