import { requirePermissionPage } from "@/lib/authz";
import { asc, desc, eq } from "drizzle-orm";
import { adjustStockAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { inventory, inventoryMovements, products, productVariants } from "@/lib/db/schema";
import { formatDate } from "@/lib/utils";

export default async function AdminInventory({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("inventory");
  const sp = await searchParams;
  const [rows, moves] = await Promise.all([
    db()
      .select({ variantId: productVariants.id, sku: productVariants.sku, variant: productVariants.name, product: products.name, onHand: inventory.onHand, reserved: inventory.reserved, threshold: inventory.lowStockThreshold })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(inventory, eq(inventory.variantId, productVariants.id))
      .orderBy(asc(products.name), asc(productVariants.sortOrder)),
    db()
      .select({ m: inventoryMovements, sku: productVariants.sku })
      .from(inventoryMovements)
      .innerJoin(productVariants, eq(productVariants.id, inventoryMovements.variantId))
      .orderBy(desc(inventoryMovements.createdAt))
      .limit(40),
  ]);
  return (
    <>
      <PageHeader title="Inventory" />
      <Flash sp={sp} />
      <Table>
        <thead><tr><th>SKU</th><th>Product</th><th className="text-right">On hand</th><th className="text-right">Reserved</th><th className="text-right">Available</th><th>Adjust</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const avail = r.onHand - r.reserved;
            return (
              <tr key={r.variantId} className={avail <= r.threshold ? "bg-amber-50" : undefined}>
                <td className="font-mono text-xs">{r.sku}</td>
                <td>{r.product} · {r.variant}</td>
                <td className="text-right">{r.onHand}</td>
                <td className="text-right">{r.reserved}</td>
                <td className="text-right font-semibold">{avail}</td>
                <td>
                  <form action={adjustStockAction} className="flex flex-wrap gap-1">
                    <input type="hidden" name="variantId" value={r.variantId} />
                    <input type="hidden" name="returnTo" value="/admin/inventory" />
                    <input name="delta" type="number" required placeholder="+/−" aria-label={`Change for ${r.sku}`} className={`${inputCls} w-20`} />
                    <select name="reason" aria-label="Reason" className={`${inputCls} w-28`}><option value="restock">Restock</option><option value="adjustment">Adjustment</option></select>
                    <input name="note" placeholder="Note" aria-label="Note" className={`${inputCls} w-28`} />
                    <input name="lowStockThreshold" type="number" min={0} defaultValue={r.threshold} aria-label="Low stock threshold" title="Low-stock threshold" className={`${inputCls} w-16`} />
                    <Button type="submit" size="sm">Apply</Button>
                  </form>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <h2 className="mb-2 mt-8 font-semibold">Recent stock movements</h2>
      <Table>
        <thead><tr><th>When</th><th>SKU</th><th>Reason</th><th className="text-right">On hand Δ</th><th className="text-right">Reserved Δ</th><th>Note</th></tr></thead>
        <tbody>
          {moves.map(({ m, sku }) => (
            <tr key={m.id}><td className="text-xs">{formatDate(m.createdAt, true)}</td><td className="font-mono text-xs">{sku}</td><td>{m.reason.replace(/_/g, " ")}</td><td className="text-right">{m.onHandDelta}</td><td className="text-right">{m.reservedDelta}</td><td className="text-xs">{m.note}</td></tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
