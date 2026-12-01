import { asc } from "drizzle-orm";
import Link from "next/link";
import { deleteRecipeAction, saveRecipeAction } from "@/app/admin/content-actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { requirePermissionPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { products, recipes, type RecipeRow } from "@/lib/db/schema";

export const metadata = { title: "Recipes" };

function RecipeForm({ r, productList }: { r?: RecipeRow; productList: { slug: string; name: string }[] }) {
  const id = r?.id ?? "new";
  const field = (name: string, label: string, value: string | number, required = true) => (
    <label className="block text-xs text-muted" htmlFor={`${name}-${id}`}>{label}<input id={`${name}-${id}`} name={name} defaultValue={value} required={required} className={inputCls} /></label>
  );
  const area = (name: string, label: string, value: string, rows: number) => (
    <label className="block text-xs text-muted" htmlFor={`${name}-${id}`}>{label}<textarea id={`${name}-${id}`} name={name} rows={rows} defaultValue={value} required className={`${inputCls} h-auto py-2`} /></label>
  );
  return (
    <form action={saveRecipeAction} className="space-y-3">
      {r && <input type="hidden" name="id" value={r.id} />}
      <input type="hidden" name="returnTo" value="/admin/recipes" />
      <div className="grid gap-3 md:grid-cols-3">
        {field("title", "Title", r?.title ?? "")}
        {field("oil", "Oil used", r?.oil ?? "")}
        {field("slug", "URL slug (blank = from title)", r?.slug ?? "", false)}
        {field("time", "Cooking time", r?.time ?? "")}
        {field("serves", "Serves", r?.serves ?? "")}
        {field("sortOrder", "Sort order", r?.sortOrder ?? 0)}
      </div>
      <label className="block text-xs text-muted">Linked product
        <select name="productSlug" defaultValue={r?.productSlug ?? ""} className={inputCls}>
          <option value="">None</option>
          {productList.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
      </label>
      {area("intro", "Short introduction", r?.intro ?? "", 2)}
      <div className="grid gap-3 md:grid-cols-2">
        {area("ingredients", "Ingredients (one per line)", r?.ingredients.join("\n") ?? "", 8)}
        {area("steps", "Method (one step per line)", r?.steps.join("\n") ?? "", 8)}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isPublished" defaultChecked={r?.isPublished ?? true} /> Show on website</label>
        <Button type="submit" size="sm">{r ? "Save recipe" : "Add recipe"}</Button>
      </div>
    </form>
  );
}

export default async function RecipesAdmin({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("content");
  const [sp, list, productList] = await Promise.all([
    searchParams,
    db().select().from(recipes).orderBy(asc(recipes.sortOrder), asc(recipes.title)),
    db().select({ slug: products.slug, name: products.name }).from(products).orderBy(asc(products.name)),
  ]);
  return (
    <>
      <PageHeader title="Recipes">
        <Button asChild variant="outline" size="sm"><Link href="/recipes" target="_blank">View recipes</Link></Button>
      </PageHeader>
      <Flash sp={sp} />
      <div className="space-y-3">
        {list.map((r) => (
          <details key={r.id} className="rounded-2xl border border-line bg-white p-4">
            <summary className="cursor-pointer font-semibold">{r.title} {!r.isPublished && <Badge tone="gray">hidden</Badge>}</summary>
            <div className="mt-4">
              <RecipeForm r={r} productList={productList} />
              <form action={deleteRecipeAction} className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="returnTo" value="/admin/recipes" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" required /> Yes, delete permanently</label>
                <Button type="submit" size="sm" variant="destructive">Delete</Button>
              </form>
            </div>
          </details>
        ))}
        {list.length === 0 && <p className="text-muted">No recipes yet.</p>}
      </div>
      <Panel title="Add a recipe" className="mt-6"><RecipeForm productList={productList} /></Panel>
    </>
  );
}
