import { asc } from "drizzle-orm";
import { createProductAction } from "@/app/admin/actions";
import { ProductForm } from "@/components/admin/product-form";
import { Flash, PageHeader } from "@/components/admin/ui";
import { requireStaffPage, ADMIN_ONLY } from "@/lib/authz";
import { db } from "@/lib/db";
import { categories } from "@/lib/db/schema";

export default async function NewProduct({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaffPage(ADMIN_ONLY);
  const [sp, cats] = await Promise.all([searchParams, db().select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.sortOrder))]);
  return (
    <>
      <PageHeader title="New product" />
      <Flash sp={sp} />
      <ProductForm action={createProductAction} categories={cats} returnTo="/admin/products/new" />
    </>
  );
}
