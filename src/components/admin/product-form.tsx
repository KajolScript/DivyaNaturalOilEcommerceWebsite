import { inputCls } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/db/schema";

const lines = (rows: { label: string; value: string }[] | undefined) => (rows ?? []).map((r) => (r.value ? `${r.label}: ${r.value}` : r.label)).join("\n");

/** Server-rendered product form used for both create and edit. */
export function ProductForm({
  action,
  product,
  categories,
  returnTo,
}: {
  action: (form: FormData) => Promise<void>;
  product?: Product;
  categories: { id: string; name: string }[];
  returnTo: string;
}) {
  const f = (id: string, label: string, el: React.ReactNode, hint?: string) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      {el}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-line bg-white p-4 md:grid-cols-2">
      {product && <input type="hidden" name="id" value={product.id} />}
      <input type="hidden" name="returnTo" value={returnTo} />
      {f("name", "Name", <input id="name" name="name" required defaultValue={product?.name} className={inputCls} />)}
      {f("slug", "URL slug", <input id="slug" name="slug" defaultValue={product?.slug} className={inputCls} />, "Leave blank to generate from the name")}
      {f(
        "categoryId",
        "Category",
        <select id="categoryId" name="categoryId" defaultValue={product?.categoryId ?? ""} className={inputCls}>
          <option value="">None</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>,
      )}
      {f("hsnCode", "HSN code", <input id="hsnCode" name="hsnCode" defaultValue={product?.hsnCode ?? ""} className={inputCls} inputMode="numeric" />, "Confirm with your GST consultant")}
      <div className="md:col-span-2">{f("shortDescription", "Short description", <input id="shortDescription" name="shortDescription" maxLength={300} defaultValue={product?.shortDescription ?? ""} className={inputCls} />)}</div>
      <div className="md:col-span-2">{f("description", "Description", <textarea id="description" name="description" rows={5} defaultValue={product?.description ?? ""} className={`${inputCls} h-auto py-2`} />)}</div>
      <div className="md:col-span-2">{f("ingredients", "Ingredients (as on label)", <textarea id="ingredients" name="ingredients" rows={2} defaultValue={product?.ingredients ?? ""} className={`${inputCls} h-auto py-2`} />)}</div>
      {f("nutritionBasis", "Nutrition basis", <input id="nutritionBasis" name="nutritionBasis" defaultValue={product?.nutritionBasis ?? ""} placeholder="Per 100 g" className={inputCls} />)}
      <div />
      {f("nutrition", "Nutrition rows", <textarea id="nutrition" name="nutrition" rows={5} defaultValue={lines(product?.nutrition)} className={`${inputCls} h-auto py-2 font-mono`} />, "One per line — Label: value (copy exactly from the lab-tested label)")}
      {f("labelInfo", "Label details", <textarea id="labelInfo" name="labelInfo" rows={5} defaultValue={lines(product?.labelInfo)} className={`${inputCls} h-auto py-2 font-mono`} />, "One per line — e.g. FSSAI Lic. No.: …, Best before: …, Storage: …")}
      {f("seoTitle", "SEO title", <input id="seoTitle" name="seoTitle" maxLength={70} defaultValue={product?.seoTitle ?? ""} className={inputCls} />)}
      {f("seoDescription", "SEO description", <input id="seoDescription" name="seoDescription" maxLength={170} defaultValue={product?.seoDescription ?? ""} className={inputCls} />)}
      {f("sortOrder", "Sort order", <input id="sortOrder" name="sortOrder" type="number" min={0} defaultValue={product?.sortOrder ?? 0} className={inputCls} />)}
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="isActive" defaultChecked={product?.isActive ?? true} /> Active</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="isFeatured" defaultChecked={product?.isFeatured ?? false} /> Bestseller</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="isDemo" defaultChecked={product?.isDemo ?? false} /> Demo data</label>
      </div>
      <div className="md:col-span-2"><Button type="submit">{product ? "Save product" : "Create product"}</Button></div>
    </form>
  );
}
