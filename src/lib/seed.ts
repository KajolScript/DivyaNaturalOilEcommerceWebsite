import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { categories, coupons, inventory, productImages, products, productVariants, settings } from "@/lib/db/schema";
import { defaultSettings } from "@/lib/settings";

/**
 * DEMO catalogue. Every product is flagged is_demo=true and shown with a "Demo" badge.
 * Names, prices, pack sizes, nutrition and label data are placeholders to be replaced with the
 * real, approved pack-label data before launch. No certifications, reviews or health claims.
 */
const DEMO_LABEL = [
  {
    label: "Label details",
    value:
      "Demo product. Replace with manufacturer/packer name and address, FSSAI licence number, net quantity, batch, best-before and storage instructions exactly as printed on the approved pack label.",
  },
];
const DEMO_NUTRITION = [
  { label: "Energy", value: "Demo value — replace from lab-tested label" },
  { label: "Total fat", value: "Demo value — replace from lab-tested label" },
];

type V = { sku: string; name: string; price: number; mrp: number; grams: number; dims: [number, number, number]; stock: number };
type P = { slug: string; name: string; category: string; hsn: string; image: string; short: string; ingredients: string; featured: boolean; variants: V[] };

const CATS = [
  { slug: "cold-pressed-oils", name: "Cold-Pressed Oils", description: "Oils pressed from seeds without added heat during extraction.", sortOrder: 1 },
  { slug: "kachi-ghani-oils", name: "Kachi Ghani Oils", description: "Traditionally extracted oils with a pronounced aroma.", sortOrder: 2 },
  { slug: "everyday-cooking-oils", name: "Everyday Cooking Oils", description: "Oils for daily Indian cooking.", sortOrder: 3 },
];

const PRODUCTS: P[] = [
  {
    slug: "cold-pressed-groundnut-oil",
    name: "Cold-Pressed Groundnut Oil",
    category: "cold-pressed-oils",
    hsn: "1508",
    image: "/demo/groundnut.svg",
    short: "Nutty, golden groundnut oil for everyday tadkas and frying.",
    ingredients: "Groundnut (peanut) oil — demo text, replace with label ingredients.",
    featured: true,
    variants: [
      { sku: "DN-GN-500", name: "500 ml", price: 18900, mrp: 21000, grams: 520, dims: [8, 8, 22], stock: 40 },
      { sku: "DN-GN-1L", name: "1 L", price: 34900, mrp: 39000, grams: 1000, dims: [9, 9, 28], stock: 60 },
      { sku: "DN-GN-5L", name: "5 L", price: 159900, mrp: 179900, grams: 4800, dims: [18, 14, 32], stock: 12 },
    ],
  },
  {
    slug: "kachi-ghani-mustard-oil",
    name: "Kachi Ghani Mustard Oil",
    category: "kachi-ghani-oils",
    hsn: "1514",
    image: "/demo/mustard.svg",
    short: "Pungent mustard oil for pickles, fish curries and North Indian cooking.",
    ingredients: "Mustard oil — demo text, replace with label ingredients.",
    featured: true,
    variants: [
      { sku: "DN-MU-1L", name: "1 L", price: 24900, mrp: 28000, grams: 1000, dims: [9, 9, 28], stock: 50 },
      { sku: "DN-MU-5L", name: "5 L", price: 114900, mrp: 129900, grams: 4800, dims: [18, 14, 32], stock: 10 },
    ],
  },
  {
    slug: "cold-pressed-coconut-oil",
    name: "Cold-Pressed Coconut Oil",
    category: "cold-pressed-oils",
    hsn: "1513",
    image: "/demo/coconut.svg",
    short: "Mild coconut oil for South Indian dishes and baking.",
    ingredients: "Coconut oil — demo text, replace with label ingredients.",
    featured: true,
    variants: [
      { sku: "DN-CO-500", name: "500 ml", price: 22900, mrp: 25000, grams: 520, dims: [8, 8, 22], stock: 30 },
      { sku: "DN-CO-1L", name: "1 L", price: 42900, mrp: 47500, grams: 1000, dims: [9, 9, 28], stock: 25 },
    ],
  },
  {
    slug: "cold-pressed-sesame-oil",
    name: "Cold-Pressed Sesame (Gingelly) Oil",
    category: "cold-pressed-oils",
    hsn: "1515",
    image: "/demo/sesame.svg",
    short: "Aromatic gingelly oil for podi, chutneys and tempering.",
    ingredients: "Sesame oil — demo text, replace with label ingredients.",
    featured: false,
    variants: [
      { sku: "DN-SE-500", name: "500 ml", price: 27900, mrp: 30000, grams: 520, dims: [8, 8, 22], stock: 20 },
      { sku: "DN-SE-1L", name: "1 L", price: 52900, mrp: 58000, grams: 1000, dims: [9, 9, 28], stock: 3 },
    ],
  },
  {
    slug: "sunflower-oil",
    name: "Sunflower Oil",
    category: "everyday-cooking-oils",
    hsn: "1512",
    image: "/demo/sunflower.svg",
    short: "Light, neutral oil for everyday cooking.",
    ingredients: "Sunflower oil — demo text, replace with label ingredients.",
    featured: false,
    variants: [{ sku: "DN-SU-1L", name: "1 L", price: 17900, mrp: 19900, grams: 1000, dims: [9, 9, 28], stock: 0 }],
  },
];

export async function seedDemo(database: Database, log: (m: string) => void = () => {}) {
  await database.insert(settings).values({ key: "store", value: defaultSettings() }).onConflictDoNothing();

  const catIds = new Map<string, string>();
  for (const c of CATS) {
    await database.insert(categories).values(c).onConflictDoNothing({ target: categories.slug });
    const row = await database.query.categories.findFirst({ where: eq(categories.slug, c.slug) });
    catIds.set(c.slug, row!.id);
  }

  for (const [i, p] of PRODUCTS.entries()) {
    const existing = await database.query.products.findFirst({ where: eq(products.slug, p.slug) });
    if (existing) continue;
    const [prod] = await database
      .insert(products)
      .values({
        slug: p.slug,
        name: p.name,
        categoryId: catIds.get(p.category)!,
        shortDescription: p.short,
        description: `${p.short} This is demo catalogue copy — replace with your approved product description.`,
        ingredients: p.ingredients,
        nutrition: DEMO_NUTRITION,
        nutritionBasis: "Per 100 g (demo — replace)",
        labelInfo: DEMO_LABEL,
        hsnCode: p.hsn,
        isFeatured: p.featured,
        isDemo: true,
        sortOrder: i,
      })
      .returning();
    await database.insert(productImages).values({ productId: prod!.id, url: p.image, alt: `${p.name} — demo illustration`, width: 800, height: 800 });
    for (const [j, v] of p.variants.entries()) {
      const [variant] = await database
        .insert(productVariants)
        .values({
          productId: prod!.id,
          sku: v.sku,
          name: v.name,
          pricePaise: v.price,
          mrpPaise: v.mrp,
          taxRateBps: 500,
          weightGrams: v.grams,
          lengthCm: v.dims[0],
          breadthCm: v.dims[1],
          heightCm: v.dims[2],
          sortOrder: j,
        })
        .returning();
      await database.insert(inventory).values({ variantId: variant!.id, onHand: v.stock, reserved: 0 });
    }
    log(`seeded ${p.name}`);
  }

  await database
    .insert(coupons)
    .values({ code: "DEMO10", description: "Demo coupon: 10% off up to ₹100 on orders above ₹499", type: "percent", value: 10, minSubtotalPaise: 49900, maxDiscountPaise: 10000, isActive: true })
    .onConflictDoNothing({ target: coupons.code });
}
