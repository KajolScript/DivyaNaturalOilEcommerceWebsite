import type { MetadataRoute } from "next";
import { POLICY_SLUGS } from "@/content/policies";
import { publishedRecipes } from "@/lib/content";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { and, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  // Demo products are noindex, so they are left out of the sitemap.
  const live = await db()
    .select({ slug: products.slug, updatedAt: products.updatedAt })
    .from(products)
    .where(and(eq(products.isActive, true), eq(products.isDemo, false)));
  const staticPages = ["", "/shop", "/recipes", "/about", "/contact"].map((p) => ({ url: `${base}${p}`, changeFrequency: "weekly" as const }));
  return [
    ...staticPages,
    ...live.map((p) => ({ url: `${base}/products/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "weekly" as const })),
    ...(await publishedRecipes()).map((r) => ({ url: `${base}/recipes/${r.slug}`, lastModified: r.updatedAt })),
    ...POLICY_SLUGS.map((s) => ({ url: `${base}/policies/${s}`, changeFrequency: "yearly" as const })),
  ];
}
