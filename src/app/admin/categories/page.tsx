import { requirePermissionPage } from "@/lib/authz";
import { asc } from "drizzle-orm";
import { saveCategoryAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { categories } from "@/lib/db/schema";

type Cat = typeof categories.$inferSelect;

function CatForm({ c }: { c?: Cat }) {
  return (
    <form action={saveCategoryAction} className="grid grid-cols-2 gap-2 border-t border-line py-3 md:grid-cols-[1fr_1fr_2fr_5rem_auto_auto]">
      {c && <input type="hidden" name="id" value={c.id} />}
      <input name="name" required defaultValue={c?.name} placeholder="Name" aria-label="Name" className={inputCls} />
      <input name="slug" defaultValue={c?.slug} placeholder="slug (auto)" aria-label="Slug" className={inputCls} />
      <input name="description" defaultValue={c?.description ?? ""} placeholder="Description" aria-label="Description" className={inputCls} />
      <input name="sortOrder" type="number" min={0} defaultValue={c?.sortOrder ?? 0} aria-label="Sort order" className={inputCls} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={c?.isActive ?? true} /> Active</label>
      <Button type="submit" size="sm">{c ? "Save" : "Add"}</Button>
    </form>
  );
}

export default async function AdminCategories({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("catalog");
  const [sp, cats] = await Promise.all([searchParams, db().select().from(categories).orderBy(asc(categories.sortOrder))]);
  return (
    <>
      <PageHeader title="Categories" />
      <Flash sp={sp} />
      <Panel>
        {cats.map((c) => <CatForm key={c.id} c={c} />)}
        <p className="pt-3 text-sm font-semibold">New category</p>
        <CatForm />
      </Panel>
    </>
  );
}
