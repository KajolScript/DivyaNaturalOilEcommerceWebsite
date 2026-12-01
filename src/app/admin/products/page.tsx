import { requirePermissionPage } from "@/lib/authz";
import { asc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { Flash, PageHeader, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { db } from "@/lib/db";
import { categories, inventory, products, productVariants } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";

export default async function AdminProducts({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("catalog");
  const sp = await searchParams;
  const rows = await db()
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      isActive: products.isActive,
      isDemo: products.isDemo,
      isFeatured: products.isFeatured,
      category: categories.name,
      variants: sql<number>`count(${productVariants.id})::int`,
      minPrice: sql<number | null>`min(${productVariants.pricePaise})`,
      stock: sql<number>`coalesce(sum(${inventory.onHand} - ${inventory.reserved}),0)::int`,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(productVariants, eq(productVariants.productId, products.id))
    .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
    .groupBy(products.id, categories.name)
    .orderBy(asc(products.sortOrder), asc(products.name));
  return (
    <>
      <PageHeader title="Products">
        <Button asChild size="sm"><Link href="/admin/products/new">New product</Link></Button>
      </PageHeader>
      <Flash sp={sp} />
      <Table>
        <thead><tr><th>Product</th><th>Category</th><th>Variants</th><th>From</th><th>Available</th><th>Flags</th></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/admin/products/${p.id}`} className="font-semibold text-brand-700 underline">{p.name}</Link><br /><span className="text-xs text-muted">/{p.slug}</span></td>
              <td>{p.category ?? "—"}</td>
              <td>{p.variants}</td>
              <td>{p.minPrice ? formatINR(p.minPrice) : "—"}</td>
              <td>{p.stock}</td>
              <td className="space-x-1">
                {!p.isActive && <Badge tone="gray">Hidden</Badge>}
                {p.isDemo && <Badge tone="sun">Demo</Badge>}
                {p.isFeatured && <Badge>Bestseller</Badge>}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="text-center text-muted">No products yet</td></tr>}
        </tbody>
      </Table>
    </>
  );
}
