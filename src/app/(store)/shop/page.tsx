import type { Metadata } from "next";
import Link from "next/link";
import { ProductCard } from "@/components/store/product-card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { listCategories, listProducts, type ShopQuery } from "@/lib/catalog";

export const metadata: Metadata = { title: "Shop edible oils", description: "Browse Divya Naturals edible oils by category, size and price.", alternates: { canonical: "/shop" } };

const SORTS = [
  { value: "featured", label: "Featured" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "newest", label: "Newest" },
] as const;

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ShopPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = one(sp.q)?.trim().slice(0, 60) || undefined;
  const category = one(sp.category) || undefined;
  const sortRaw = one(sp.sort);
  const sort = (SORTS.some((s) => s.value === sortRaw) ? sortRaw : "featured") as ShopQuery["sort"];
  const inStock = one(sp.instock) === "1";
  const [cats, products] = await Promise.all([listCategories(), listProducts({ q, category, sort, inStock })]);
  const activeCat = cats.find((c) => c.slug === category);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="font-display text-3xl font-bold text-brand-800 md:text-4xl">{activeCat ? activeCat.name : "All oils"}</h1>
      <form id="search" method="get" action="/shop" className="mt-6 grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto_auto] lg:items-end" role="search">
        <div>
          <Label htmlFor="q">Search</Label>
          <Input id="q" name="q" type="search" defaultValue={q} placeholder="e.g. mustard, coconut" maxLength={60} />
        </div>
        <div>
          <Label htmlFor="category">Category</Label>
          <Select id="category" name="category" defaultValue={category ?? ""}>
            <option value="">All categories</option>
            {cats.map((c) => (
              <option key={c.id} value={c.slug}>{c.name}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="sort">Sort by</Label>
          <Select id="sort" name="sort" defaultValue={sort}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </Select>
        </div>
        <label className="flex h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="instock" value="1" defaultChecked={inStock} className="h-5 w-5 accent-brand-700" />
          In stock only
        </label>
        <Button type="submit">Apply</Button>
      </form>

      <p className="mt-6 text-sm text-muted" aria-live="polite">
        {products.length} product{products.length === 1 ? "" : "s"}
        {q ? ` for “${q}”` : ""}
      </p>
      {products.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-line bg-white p-10 text-center">
          <p className="font-semibold">No products match your filters.</p>
          <Link href="/shop" className="mt-2 inline-block text-brand-700 underline">Clear filters</Link>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {products.map((p, i) => (
            <ProductCard key={p.id} product={p} priority={i < 4} />
          ))}
        </div>
      )}
    </div>
  );
}
