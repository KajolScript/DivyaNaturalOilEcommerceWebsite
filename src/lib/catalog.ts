import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { categories, inventory, productImages, products, productVariants, reviews, users } from "@/lib/db/schema";

export type CatalogVariant = {
  id: string;
  sku: string;
  name: string;
  pricePaise: number;
  mrpPaise: number;
  taxRateBps: number;
  available: number;
};
export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  isDemo: boolean;
  isFeatured: boolean;
  category: { slug: string; name: string } | null;
  image: { url: string; alt: string } | null;
  variants: CatalogVariant[];
  minPricePaise: number;
  inStock: boolean;
  createdAt: Date;
};

async function hydrate(rows: (typeof products.$inferSelect)[]): Promise<CatalogProduct[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [vars, imgs, cats] = await Promise.all([
    db()
      .select({ v: productVariants, onHand: inventory.onHand, reserved: inventory.reserved })
      .from(productVariants)
      .leftJoin(inventory, eq(inventory.variantId, productVariants.id))
      .where(and(inArray(productVariants.productId, ids), eq(productVariants.isActive, true)))
      .orderBy(asc(productVariants.sortOrder), asc(productVariants.pricePaise)),
    db().select().from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.sortOrder)),
    db().select().from(categories),
  ]);
  return rows
    .map((p) => {
      const variants = vars
        .filter((x) => x.v.productId === p.id)
        .map((x) => ({
          id: x.v.id,
          sku: x.v.sku,
          name: x.v.name,
          pricePaise: x.v.pricePaise,
          mrpPaise: x.v.mrpPaise,
          taxRateBps: x.v.taxRateBps,
          available: Math.max(0, (x.onHand ?? 0) - (x.reserved ?? 0)),
        }));
      const img = imgs.find((i) => i.productId === p.id);
      const cat = cats.find((c) => c.id === p.categoryId);
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        shortDescription: p.shortDescription,
        isDemo: p.isDemo,
        isFeatured: p.isFeatured,
        category: cat ? { slug: cat.slug, name: cat.name } : null,
        image: img ? { url: img.url, alt: img.alt } : null,
        variants,
        minPricePaise: variants.length ? Math.min(...variants.map((v) => v.pricePaise)) : 0,
        inStock: variants.some((v) => v.available > 0),
        createdAt: p.createdAt,
      };
    })
    .filter((p) => p.variants.length > 0);
}

export async function listCategories() {
  return db().select().from(categories).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder));
}

export type ShopQuery = { q?: string; category?: string; sort?: "featured" | "price_asc" | "price_desc" | "newest"; inStock?: boolean };

export async function listProducts(query: ShopQuery = {}) {
  const conds = [eq(products.isActive, true)];
  if (query.q) {
    const term = `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`).slice(0, 60)}%`;
    conds.push(or(ilike(products.name, term), ilike(products.shortDescription, term))!);
  }
  if (query.category) {
    const cat = await db().query.categories.findFirst({ where: eq(categories.slug, query.category) });
    if (!cat) return [];
    conds.push(eq(products.categoryId, cat.id));
  }
  const rows = await db()
    .select()
    .from(products)
    .where(and(...conds))
    .orderBy(desc(products.isFeatured), asc(products.sortOrder));
  let list = await hydrate(rows);
  if (query.inStock) list = list.filter((p) => p.inStock);
  if (query.sort === "price_asc") list.sort((a, b) => a.minPricePaise - b.minPricePaise);
  else if (query.sort === "price_desc") list.sort((a, b) => b.minPricePaise - a.minPricePaise);
  else if (query.sort === "newest") list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return list;
}

export async function featuredProducts(limit = 4) {
  const rows = await db()
    .select()
    .from(products)
    .where(and(eq(products.isActive, true), eq(products.isFeatured, true)))
    .orderBy(asc(products.sortOrder))
    .limit(limit);
  return hydrate(rows);
}

export async function getProductBySlug(slug: string) {
  const p = await db().query.products.findFirst({ where: and(eq(products.slug, slug), eq(products.isActive, true)) });
  if (!p) return null;
  const [card] = await hydrate([p]);
  if (!card) return null;
  const images = await db().select().from(productImages).where(eq(productImages.productId, p.id)).orderBy(asc(productImages.sortOrder));
  const approved = await db()
    .select({ id: reviews.id, rating: reviews.rating, title: reviews.title, body: reviews.body, createdAt: reviews.createdAt, verified: reviews.verifiedPurchase, author: users.name })
    .from(reviews)
    .innerJoin(users, eq(users.id, reviews.userId))
    .where(and(eq(reviews.productId, p.id), eq(reviews.status, "approved")))
    .orderBy(desc(reviews.createdAt))
    .limit(20);
  const [agg] = await db()
    .select({ count: sql<number>`count(*)::int`, avg: sql<number>`coalesce(avg(${reviews.rating}),0)::float` })
    .from(reviews)
    .where(and(eq(reviews.productId, p.id), eq(reviews.status, "approved")));
  return { ...card, product: p, images, reviews: approved, rating: { count: agg?.count ?? 0, average: agg?.avg ?? 0 } };
}

export async function hasDemoProducts() {
  const [r] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(products)
    .where(and(eq(products.isDemo, true), eq(products.isActive, true)));
  return (r?.n ?? 0) > 0;
}

export async function allProductSlugs() {
  return db().select({ slug: products.slug, updatedAt: products.updatedAt }).from(products).where(eq(products.isActive, true));
}
