import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { BRAND } from "@/content/brand";
import { db } from "@/lib/db";
import { recipes, settings } from "@/lib/db/schema";

/** Editable website text, managed in Admin → Website content. Plain text only (never HTML). */
const text = (max: number, def: string) => z.string().trim().max(max).default(def);
/** Internal path or https URL only, so a saved link can never be a javascript: URL. */
export const safeLink = z.string().trim().max(300).regex(/^$|^\/(?!\/)[^\s\\]*$|^https:\/\/[^\s]+$/, "Use a path like /shop or an https:// link");
export const bannerImage = z
  .string()
  .trim()
  .max(500)
  .regex(/^$|^https:\/\/res\.cloudinary\.com\/[^\s]+$|^\/(images|brand|demo)\/(?!.*\.\.)[\w\-./]+\.(png|jpe?g|webp|avif|svg)$/, "Use a Cloudinary image URL or a bundled /images/… file");

export const siteContentSchema = z.object({
  announcementText: text(160, ""),
  announcementLink: safeLink.default(""),
  heroBadge: text(40, "Edible oils"),
  heroTitle: z.string().trim().min(1).max(100).default(BRAND.heroTitle),
  heroSubtitle: text(240, BRAND.heroSubtitle),
  heroButtonText: z.string().trim().min(1).max(30).default("Shop oils"),
  heroButtonLink: safeLink.default("/shop"),
  heroImageUrl: bannerImage.default(""),
  storyTitle: z.string().trim().min(1).max(80).default(BRAND.storyTitle),
  storyText: text(5000, BRAND.story.join("\n\n")),
  guideTitle: z.string().trim().min(1).max(80).default("Know your oil label"),
  guideCards: z.array(z.object({ title: z.string().min(1).max(80), body: z.string().max(300) })).max(8).default(BRAND.labelGuide),
  showCategories: z.boolean().default(true),
  showStory: z.boolean().default(true),
  showGuide: z.boolean().default(true),
  showRecipes: z.boolean().default(true),
});
export type SiteContent = z.infer<typeof siteContentSchema>;

const KEY = "content";
export const defaultContent = () => siteContentSchema.parse({});
export const paragraphs = (s: string) => s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

export async function getContent(): Promise<SiteContent> {
  const row = await db().query.settings.findFirst({ where: eq(settings.key, KEY) });
  const parsed = siteContentSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : defaultContent();
}

export async function saveContent(value: SiteContent, actorUserId: string) {
  const data = siteContentSchema.parse(value);
  await db()
    .insert(settings)
    .values({ key: KEY, value: data, updatedBy: actorUserId })
    .onConflictDoUpdate({ target: settings.key, set: { value: data, updatedBy: actorUserId, updatedAt: new Date() } });
}

export function publishedRecipes(limit = 100) {
  return db().select().from(recipes).where(eq(recipes.isPublished, true)).orderBy(asc(recipes.sortOrder), asc(recipes.title)).limit(limit);
}

export async function getPublishedRecipe(slug: string) {
  return (await db().query.recipes.findFirst({ where: and(eq(recipes.slug, slug), eq(recipes.isPublished, true)) })) ?? null;
}
