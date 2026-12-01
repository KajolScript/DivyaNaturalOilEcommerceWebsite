import Image from "next/image";
import Link from "next/link";
import { Badge } from "@/components/ui/card";
import type { CatalogProduct } from "@/lib/catalog";
import { discountPercent, formatINR } from "@/lib/money";
import { AddToCartButton } from "./add-to-cart";

export function ProductCard({ product, priority = false }: { product: CatalogProduct; priority?: boolean }) {
  const v = product.variants.find((x) => x.available > 0) ?? product.variants[0]!;
  const off = discountPercent(v.pricePaise, v.mrpPaise);
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-sm transition hover:shadow-md">
      <Link href={`/products/${product.slug}`} className="relative block aspect-square bg-ivory">
        {product.image ? (
          <Image src={product.image.url} alt={product.image.alt} fill sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" className="object-contain p-4 transition group-hover:scale-[1.03]" priority={priority} />
        ) : (
          <span className="flex h-full items-center justify-center text-sm text-muted">No image</span>
        )}
        <span className="absolute left-2 top-2 flex flex-col gap-1">
          {product.isDemo && <Badge tone="sun">Demo</Badge>}
          {off > 0 && <Badge tone="brand">{off}% off</Badge>}
        </span>
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        {product.category && <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{product.category.name}</p>}
        <h3 className="font-display text-lg font-bold leading-tight">
          <Link href={`/products/${product.slug}`} className="hover:text-brand-700">
            {product.name}
          </Link>
        </h3>
        <p className="text-sm text-muted">{v.name}</p>
        <div className="mt-auto flex items-baseline gap-2">
          <span className="text-lg font-bold text-ink">{formatINR(v.pricePaise, { whole: true })}</span>
          {v.mrpPaise > v.pricePaise && (
            <span className="text-sm text-muted line-through">
              <span className="sr-only">MRP </span>
              {formatINR(v.mrpPaise, { whole: true })}
            </span>
          )}
        </div>
        {product.inStock ? (
          <AddToCartButton
            line={{ variantId: v.id, productName: product.name, variantName: v.name, slug: product.slug, image: product.image?.url ?? null, pricePaise: v.pricePaise }}
            max={v.available}
            size="sm"
          />
        ) : (
          <p className="text-sm font-semibold text-red-700">Out of stock</p>
        )}
      </div>
    </article>
  );
}
