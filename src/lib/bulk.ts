import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { parseCsv, toCsv } from "@/lib/csv";
import { db, type DbOrTx } from "@/lib/db";
import { categories, inventory, products, productVariants } from "@/lib/db/schema";
import { adjustStock } from "@/lib/inventory";
import { paiseToRupeeString, rupeesToPaise } from "@/lib/money";

export const PRODUCT_CSV_COLUMNS = [
  "product_slug", "product_name", "category_slug", "hsn", "sku", "pack_size", "price", "mrp", "gst_percent",
  "weight_g", "length_cm", "breadth_cm", "height_cm", "stock_on_hand", "variant_active",
] as const;
type Column = (typeof PRODUCT_CSV_COLUMNS)[number];
export const MAX_IMPORT_ROWS = 1000;

export async function exportProductsCsv() {
  const rows = await db()
    .select({ p: products, v: productVariants, category: categories.slug, onHand: inventory.onHand })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
    .orderBy(asc(products.name), asc(productVariants.sortOrder));
  return toCsv(
    [...PRODUCT_CSV_COLUMNS],
    rows.map(({ p, v, category, onHand }) => [
      p.slug, p.name, category ?? "", p.hsnCode ?? "", v.sku, v.name, paiseToRupeeString(v.pricePaise), paiseToRupeeString(v.mrpPaise),
      v.taxRateBps / 100, v.weightGrams, v.lengthCm, v.breadthCm, v.heightCm, onHand ?? 0, v.isActive ? "yes" : "no",
    ]),
  );
}

const money = z.string().transform((s, ctx) => {
  try {
    const v = rupeesToPaise(s);
    if (v > 0) return v;
  } catch {
    /* reported below */
  }
  ctx.addIssue({ code: "custom", message: "must be a rupee amount above 0, e.g. 249.00" });
  return z.NEVER;
});
const whole = (min: number, max: number) => z.string().regex(/^\d+$/, "must be a whole number").transform(Number).pipe(z.number().min(min).max(max));

const rowSchema = z
  .object({
    product_slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use lowercase letters, numbers and dashes").max(80),
    product_name: z.string().max(120),
    category_slug: z.string().max(80),
    hsn: z.string().regex(/^$|^\d{4,8}$/, "must be 4–8 digits"),
    sku: z.string().transform((s) => s.toUpperCase()).pipe(z.string().regex(/^[A-Z0-9-]{3,40}$/, "3–40 letters, digits or dashes")),
    pack_size: z.string().min(1, "is required").max(40),
    price: money,
    mrp: money,
    gst_percent: z.enum(["0", "5", "12", "18", "28"], { message: "must be 0, 5, 12, 18 or 28" }),
    weight_g: whole(1, 100_000),
    length_cm: whole(1, 200),
    breadth_cm: whole(1, 200),
    height_cm: whole(1, 200),
    stock_on_hand: z.union([z.literal(""), whole(0, 1_000_000)]),
    variant_active: z.string().transform((s) => s.toLowerCase()).pipe(z.enum(["", "yes", "no"], { message: "must be yes or no" })),
  })
  .refine((r) => r.price <= r.mrp, { message: "price is higher than MRP", path: ["price"] });
export type ProductRow = z.infer<typeof rowSchema>;

/** Parses and validates a whole file. Nothing is written unless every row is valid. */
export function parseProductCsv(text: string): { rows: ProductRow[]; errors: string[] } {
  const table = parseCsv(text);
  const header = (table.shift() ?? []).map((h) => h.trim().toLowerCase());
  const missing = PRODUCT_CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { rows: [], errors: [`Missing columns: ${missing.join(", ")}`] };
  if (table.length === 0) return { rows: [], errors: ["The file has no data rows"] };
  if (table.length > MAX_IMPORT_ROWS) return { rows: [], errors: [`Too many rows (maximum ${MAX_IMPORT_ROWS})`] };
  const rows: ProductRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  table.forEach((cells, i) => {
    // Undo the spreadsheet-formula guard that our export adds.
    const get = (c: Column) => (cells[header.indexOf(c)] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    const parsed = rowSchema.safeParse(Object.fromEntries(PRODUCT_CSV_COLUMNS.map((c) => [c, get(c)])));
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push(`Row ${i + 2}: ${String(issue.path[0] ?? "")} ${issue.message}`);
      return;
    }
    if (seen.has(parsed.data.sku)) errors.push(`Row ${i + 2}: SKU ${parsed.data.sku} appears more than once`);
    seen.add(parsed.data.sku);
    rows.push(parsed.data);
  });
  return { rows, errors };
}

export type ImportResult = { ok: boolean; applied: boolean; errors: string[]; productsCreated: number; variantsCreated: number; variantsUpdated: number; stockChanges: number };
class Rollback extends Error {}

async function applyRows(tx: DbOrTx, rows: ProductRow[], actorId: string, canStock: boolean, out: ImportResult) {
  const productIds = new Map<string, string>();
  const catRows = await tx.select().from(categories);
  for (const [i, r] of rows.entries()) {
    const line = `Row ${i + 2}`;
    const category = r.category_slug ? catRows.find((c) => c.slug === r.category_slug) : undefined;
    if (r.category_slug && !category) throw new Rollback(`${line}: unknown category "${r.category_slug}"`);
    let productId = productIds.get(r.product_slug);
    if (!productId) {
      const existing = await tx.query.products.findFirst({ where: eq(products.slug, r.product_slug) });
      const patch = { ...(r.product_name ? { name: r.product_name } : {}), ...(category ? { categoryId: category.id } : {}), ...(r.hsn ? { hsnCode: r.hsn } : {}) };
      if (existing) {
        productId = existing.id;
        if (Object.keys(patch).length) await tx.update(products).set(patch).where(eq(products.id, productId));
      } else {
        if (!r.product_name) throw new Rollback(`${line}: product_name is required for a new product`);
        // New products start hidden so descriptions, label details and images can be added first.
        const [p] = await tx.insert(products).values({ ...patch, name: r.product_name, slug: r.product_slug, isActive: false }).returning({ id: products.id });
        productId = p!.id;
        out.productsCreated++;
      }
      productIds.set(r.product_slug, productId);
    }
    const values = {
      name: r.pack_size, pricePaise: r.price, mrpPaise: r.mrp, taxRateBps: Number(r.gst_percent) * 100, weightGrams: r.weight_g,
      lengthCm: r.length_cm, breadthCm: r.breadth_cm, heightCm: r.height_cm, ...(r.variant_active ? { isActive: r.variant_active === "yes" } : {}),
    };
    const v = await tx.query.productVariants.findFirst({ where: eq(productVariants.sku, r.sku) });
    let variantId: string;
    if (v) {
      if (v.productId !== productId) throw new Rollback(`${line}: SKU ${r.sku} belongs to another product`);
      variantId = v.id;
      const changed = Object.entries(values).some(([k, val]) => v[k as keyof typeof v] !== val);
      if (changed) {
        await tx.update(productVariants).set(values).where(eq(productVariants.id, v.id));
        out.variantsUpdated++;
      }
    } else {
      const [created] = await tx.insert(productVariants).values({ ...values, productId, sku: r.sku }).returning({ id: productVariants.id });
      variantId = created!.id;
      await tx.insert(inventory).values({ variantId, onHand: 0 });
      out.variantsCreated++;
    }
    if (r.stock_on_hand !== "") {
      const stock = await tx.query.inventory.findFirst({ where: eq(inventory.variantId, variantId) });
      const delta = r.stock_on_hand - (stock?.onHand ?? 0);
      if (delta !== 0) {
        if (!canStock) throw new Rollback(`${line}: you don't have permission to change stock — leave stock_on_hand blank`);
        if (stock && r.stock_on_hand < stock.reserved) throw new Rollback(`${line}: stock cannot be lower than the ${stock.reserved} reserved for open orders`);
        await adjustStock(tx, variantId, delta, "adjustment", actorId, "CSV import");
        out.stockChanges++;
      }
    }
  }
}

/** Imports (upsert by SKU) in one transaction. With dryRun the same work is done, then rolled back. */
export async function importProducts(text: string, opts: { actorId: string; dryRun: boolean; canStock: boolean }): Promise<ImportResult> {
  const out: ImportResult = { ok: false, applied: false, errors: [], productsCreated: 0, variantsCreated: 0, variantsUpdated: 0, stockChanges: 0 };
  let parsed: ReturnType<typeof parseProductCsv>;
  try {
    parsed = parseProductCsv(text);
  } catch (e) {
    return { ...out, errors: [(e as Error).message] };
  }
  if (parsed.errors.length) return { ...out, errors: parsed.errors.slice(0, 25) };
  const DRY = "dry-run";
  try {
    await db().transaction(async (tx) => {
      await applyRows(tx, parsed.rows, opts.actorId, opts.canStock, out);
      if (opts.dryRun) throw new Rollback(DRY);
      await audit({ action: "products.csv_imported", entityType: "product", actorUserId: opts.actorId, data: { rows: parsed.rows.length, productsCreated: out.productsCreated, variantsCreated: out.variantsCreated, variantsUpdated: out.variantsUpdated, stockChanges: out.stockChanges } }, tx);
    });
  } catch (e) {
    if (e instanceof Rollback) {
      if (e.message !== DRY) return { ...out, errors: [e.message] };
      return { ...out, ok: true };
    }
    return { ...out, errors: ["The import conflicts with existing data. Nothing was changed."] };
  }
  return { ...out, ok: true, applied: true };
}

export type BulkEdit = { variantId: string; pricePaise?: number; mrpPaise?: number; stockDelta?: number };

/** Applies grid edits atomically. Stock is applied as a change, so sales made meanwhile are kept. */
export async function applyBulkEdits(edits: BulkEdit[], actorId: string, canStock: boolean) {
  await db().transaction(async (tx) => {
    for (const e of edits) {
      const v = await tx.query.productVariants.findFirst({ where: eq(productVariants.id, e.variantId) });
      if (!v) throw new Error("A variant no longer exists. Reload the page.");
      if (e.pricePaise !== undefined || e.mrpPaise !== undefined) {
        const price = e.pricePaise ?? v.pricePaise;
        const mrp = e.mrpPaise ?? v.mrpPaise;
        if (price <= 0 || price > mrp) throw new Error(`${v.sku}: price must be above 0 and not higher than MRP`);
        await tx.update(productVariants).set({ pricePaise: price, mrpPaise: mrp }).where(eq(productVariants.id, v.id));
      }
      if (e.stockDelta) {
        if (!canStock) throw new Error("You don't have permission to change stock");
        await adjustStock(tx, v.id, e.stockDelta, "adjustment", actorId, "bulk edit");
      }
    }
    await audit({ action: "products.bulk_edited", entityType: "product", actorUserId: actorId, data: { variants: edits.length } }, tx);
  });
}
