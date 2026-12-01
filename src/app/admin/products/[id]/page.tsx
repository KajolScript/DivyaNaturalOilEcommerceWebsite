import { asc, eq } from "drizzle-orm";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { addImageAction, deleteImageAction, saveVariantAction, updateProductAction } from "@/app/admin/actions";
import { ImageUploader } from "@/components/admin/image-uploader";
import { ProductForm } from "@/components/admin/product-form";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { ADMIN_ONLY, requireStaffPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { categories, inventory, productImages, products, productVariants, type ProductVariant } from "@/lib/db/schema";
import { paiseToRupeeString } from "@/lib/money";
import { cloudinaryConfigured } from "@/lib/uploads/cloudinary";

function VariantForm({ productId, v, returnTo }: { productId: string; v?: ProductVariant; returnTo: string }) {
  const id = v?.id ?? "new";
  const cell = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`${name}-${id}`} className="mb-1 block text-xs font-medium text-muted">{label}</label>
      <input id={`${name}-${id}`} name={name} className={inputCls} {...props} />
    </div>
  );
  return (
    <form action={saveVariantAction} className="grid grid-cols-2 gap-2 border-t border-line py-3 sm:grid-cols-4 lg:grid-cols-6">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {v && <input type="hidden" name="variantId" value={v.id} />}
      {cell("sku", "SKU", { required: true, defaultValue: v?.sku })}
      {cell("name", "Pack size", { required: true, defaultValue: v?.name, placeholder: "1 L" })}
      {cell("price", "Price ₹ (incl. GST)", { required: true, inputMode: "decimal", defaultValue: v ? paiseToRupeeString(v.pricePaise) : "" })}
      {cell("mrp", "MRP ₹", { required: true, inputMode: "decimal", defaultValue: v ? paiseToRupeeString(v.mrpPaise) : "" })}
      <div>
        <label htmlFor={`tax-${id}`} className="mb-1 block text-xs font-medium text-muted">GST</label>
        <select id={`tax-${id}`} name="taxRateBps" defaultValue={String(v?.taxRateBps ?? 500)} className={inputCls}>
          {[0, 500, 1200, 1800, 2800].map((r) => <option key={r} value={r}>{r / 100}%</option>)}
        </select>
      </div>
      {cell("weightGrams", "Packed weight g", { required: true, type: "number", min: 1, defaultValue: v?.weightGrams })}
      {cell("lengthCm", "L cm", { required: true, type: "number", min: 1, defaultValue: v?.lengthCm })}
      {cell("breadthCm", "B cm", { required: true, type: "number", min: 1, defaultValue: v?.breadthCm })}
      {cell("heightCm", "H cm", { required: true, type: "number", min: 1, defaultValue: v?.heightCm })}
      {cell("sortOrder", "Sort", { type: "number", min: 0, defaultValue: v?.sortOrder ?? 0 })}
      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={v?.isActive ?? true} /> Active</label>
      <div className="flex items-end"><Button type="submit" size="sm">{v ? "Save" : "Add variant"}</Button></div>
    </form>
  );
}

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaffPage(ADMIN_ONLY);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const p = await db().query.products.findFirst({ where: eq(products.id, id) });
  if (!p) notFound();
  const [cats, vars, imgs] = await Promise.all([
    db().select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.sortOrder)),
    db().select({ v: productVariants, onHand: inventory.onHand, reserved: inventory.reserved }).from(productVariants).leftJoin(inventory, eq(inventory.variantId, productVariants.id)).where(eq(productVariants.productId, id)).orderBy(asc(productVariants.sortOrder)),
    db().select().from(productImages).where(eq(productImages.productId, id)).orderBy(asc(productImages.sortOrder)),
  ]);
  const back = `/admin/products/${id}`;
  return (
    <>
      <PageHeader title={p.name}>
        <Button asChild variant="outline" size="sm"><Link href={`/products/${p.slug}`} target="_blank">View in store</Link></Button>
      </PageHeader>
      <Flash sp={sp} />
      <ProductForm action={updateProductAction} product={p} categories={cats} returnTo={back} />
      <Panel title="Variants (pack sizes)" className="mt-6">
        <p className="text-xs text-muted">Prices are GST-inclusive. Stock is managed on the Inventory page.</p>
        {vars.map(({ v, onHand, reserved }) => (
          <div key={v.id}>
            <p className="pt-2 text-xs text-muted">{v.sku}: on hand {onHand ?? 0}, reserved {reserved ?? 0}</p>
            <VariantForm productId={id} v={v} returnTo={back} />
          </div>
        ))}
        <p className="pt-3 text-sm font-semibold">Add a variant</p>
        <VariantForm productId={id} returnTo={back} />
      </Panel>
      <Panel title="Images" className="mt-6">
        <ul className="mb-4 flex flex-wrap gap-3">
          {imgs.map((img) => (
            <li key={img.id} className="w-32 text-xs">
              <div className="relative h-32 w-32 overflow-hidden rounded-lg border border-line bg-ivory">
                <Image src={img.url} alt={img.alt} fill sizes="128px" className="object-contain" />
              </div>
              <p className="mt-1 truncate" title={img.alt}>{img.alt}</p>
              <form action={deleteImageAction}>
                <input type="hidden" name="imageId" value={img.id} />
                <input type="hidden" name="returnTo" value={back} />
                <button type="submit" className="text-red-700 underline">Remove</button>
              </form>
            </li>
          ))}
          {imgs.length === 0 && <li className="text-sm text-muted">No images yet.</li>}
        </ul>
        <ImageUploader productId={id} returnTo={back} action={addImageAction} enabled={cloudinaryConfigured()} />
      </Panel>
    </>
  );
}
