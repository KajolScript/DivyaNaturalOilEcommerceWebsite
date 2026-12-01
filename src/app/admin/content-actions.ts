"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { getContent, saveContent, siteContentSchema } from "@/lib/content";
import { db } from "@/lib/db";
import { recipes } from "@/lib/db/schema";
import { deleteMediaIfUnused } from "@/lib/media";
import { slugify } from "@/lib/utils";
import { adminAction } from "./_lib";

const str = (f: FormData, k: string) => (f.get(k) ?? "").toString().replace(/\r\n/g, "\n").trim();
const lines = (s: string, max: number) => s.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, max);

const _saveContent = adminAction("content", async (form, user) => {
  const guideCards = lines(str(form, "guideCards"), 8).map((l) => {
    const i = l.indexOf(":");
    return i > 0 ? { title: l.slice(0, i).trim(), body: l.slice(i + 1).trim() } : { title: l, body: "" };
  });
  const keys = ["announcementText", "announcementLink", "heroBadge", "heroTitle", "heroSubtitle", "heroButtonText", "heroButtonLink", "heroImageUrl", "storyTitle", "storyText", "guideTitle"] as const;
  const next = siteContentSchema.parse({
    ...Object.fromEntries(keys.map((k) => [k, str(form, k)])),
    guideCards,
    showCategories: form.get("showCategories") === "on",
    showStory: form.get("showStory") === "on",
    showGuide: form.get("showGuide") === "on",
    showRecipes: form.get("showRecipes") === "on",
  });
  const previous = (await getContent()).heroImageUrl;
  await saveContent(next, user.id);
  if (previous && previous !== next.heroImageUrl) await deleteMediaIfUnused(previous);
  await audit({ action: "content.updated", entityType: "settings", entityId: "content", actorUserId: user.id });
  revalidatePath("/", "layout");
  return "Website content saved. It is live now.";
}, "/admin/content");
export async function saveContentAction(form: FormData) { return _saveContent(form); }

const recipeSchema = z.object({
  title: z.string().trim().min(3).max(100),
  slug: z.string().trim().max(80).optional(),
  oil: z.string().trim().min(2).max(60),
  productSlug: z.string().trim().max(80).optional(),
  time: z.string().trim().min(1).max(30),
  serves: z.string().trim().min(1).max(20),
  intro: z.string().trim().min(10).max(400),
  ingredients: z.array(z.string().max(200)).min(1, "Add at least one ingredient"),
  steps: z.array(z.string().max(600)).min(1, "Add at least one step"),
  sortOrder: z.coerce.number().int().min(0).max(1000),
  isPublished: z.boolean(),
});

const _saveRecipe = adminAction("content", async (form, user) => {
  const id = str(form, "id");
  const d = recipeSchema.parse({
    ...Object.fromEntries(["title", "slug", "oil", "productSlug", "time", "serves", "intro", "sortOrder"].map((k) => [k, str(form, k)])),
    ingredients: lines(str(form, "ingredients"), 40),
    steps: lines(str(form, "steps"), 30),
    isPublished: form.get("isPublished") === "on",
  });
  const slug = slugify(d.slug || d.title);
  if (!slug) throw new Error("Enter a URL slug using English letters");
  const values = { ...d, slug, productSlug: d.productSlug || null };
  if (id) await db().update(recipes).set(values).where(eq(recipes.id, z.string().uuid().parse(id)));
  else await db().insert(recipes).values(values);
  await audit({ action: "recipe.saved", entityType: "recipe", entityId: slug, actorUserId: user.id });
  revalidatePath("/recipes");
  return { to: "/admin/recipes", msg: "Recipe saved" };
}, "/admin/recipes");
export async function saveRecipeAction(form: FormData) { return _saveRecipe(form); }

const _deleteRecipe = adminAction("content", async (form, user) => {
  if (form.get("confirm") !== "on") throw new Error("Tick the confirm box to delete the recipe");
  const [r] = await db().delete(recipes).where(eq(recipes.id, z.string().uuid().parse(form.get("id")))).returning({ slug: recipes.slug });
  if (r) await audit({ action: "recipe.deleted", entityType: "recipe", entityId: r.slug, actorUserId: user.id });
  revalidatePath("/recipes");
  return "Recipe deleted";
}, "/admin/recipes");
export async function deleteRecipeAction(form: FormData) { return _deleteRecipe(form); }
