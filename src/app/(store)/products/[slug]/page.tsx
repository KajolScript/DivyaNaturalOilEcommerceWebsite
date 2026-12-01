import { Star } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewForm } from "@/components/store/review-form";
import { VariantPicker } from "@/components/store/variant-picker";
import { Alert, Badge } from "@/components/ui/card";
import { currentUser } from "@/lib/authz";
import { getProductBySlug } from "@/lib/catalog";
import { siteUrl } from "@/lib/env";
import { paiseToRupeeString } from "@/lib/money";
import { formatDate } from "@/lib/utils";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return { title: "Product not found" };
  const title = p.product.seoTitle || p.name;
  const description = p.product.seoDescription || p.shortDescription || undefined;
  return {
    title,
    description,
    alternates: { canonical: `/products/${p.slug}` },
    openGraph: { title, description, images: p.image ? [{ url: p.image.url, alt: p.image.alt }] : undefined },
    robots: p.isDemo ? { index: false, follow: true } : undefined,
  };
}

function productJsonLd(p: NonNullable<Awaited<ReturnType<typeof getProductBySlug>>>) {
  const base = siteUrl();
  const abs = (u: string) => (u.startsWith("http") ? u : `${base}${u}`);
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.shortDescription ?? undefined,
    image: p.images.map((i) => abs(i.url)),
    brand: { "@type": "Brand", name: "Divya Naturals" },
    sku: p.variants[0]?.sku,
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      sku: v.sku,
      name: `${p.name} ${v.name}`,
      price: paiseToRupeeString(v.pricePaise),
      priceCurrency: "INR",
      availability: v.available > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: `${base}/products/${p.slug}`,
    })),
  };
  if (p.rating.count > 0) {
    data.aggregateRating = { "@type": "AggregateRating", ratingValue: p.rating.average.toFixed(1), reviewCount: p.rating.count };
  }
  // Escape "<" so product text can never terminate the script tag.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const [p, user] = await Promise.all([getProductBySlug(slug), currentUser()]);
  if (!p) notFound();
  const main = p.images[0];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productJsonLd(p) }} />
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
        <ol className="flex flex-wrap gap-1">
          <li><Link href="/shop" className="hover:underline">Shop</Link> /</li>
          {p.category && <li><Link href={`/shop?category=${p.category.slug}`} className="hover:underline">{p.category.name}</Link> /</li>}
          <li aria-current="page" className="text-ink">{p.name}</li>
        </ol>
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        <div>
          <div className="relative aspect-square overflow-hidden rounded-3xl border border-line bg-white">
            {main ? (
              <Image src={main.url} alt={main.alt} fill priority sizes="(min-width: 768px) 50vw, 100vw" className="object-contain p-6" />
            ) : (
              <span className="flex h-full items-center justify-center text-muted">No image</span>
            )}
          </div>
          {p.images.length > 1 && (
            <ul className="mt-3 grid grid-cols-4 gap-2">
              {p.images.slice(1, 5).map((img) => (
                <li key={img.id} className="relative aspect-square overflow-hidden rounded-xl border border-line bg-white">
                  <Image src={img.url} alt={img.alt} fill sizes="25vw" className="object-contain p-2" />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className="flex flex-wrap gap-2">
            {p.isDemo && <Badge tone="sun">Demo product — not for sale</Badge>}
            {p.category && <Badge>{p.category.name}</Badge>}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-brand-800 md:text-4xl">{p.name}</h1>
          {p.rating.count > 0 && (
            <p className="mt-2 flex items-center gap-1 text-sm">
              <Star className="h-4 w-4 fill-sun-400 text-sun-600" aria-hidden />
              <span>{p.rating.average.toFixed(1)} out of 5</span>
              <span className="text-muted">({p.rating.count} review{p.rating.count > 1 ? "s" : ""})</span>
            </p>
          )}
          {p.shortDescription && <p className="mt-3 text-lg text-muted">{p.shortDescription}</p>}
          <div className="mt-6">
            <VariantPicker variants={p.variants} product={{ name: p.name, slug: p.slug, image: p.image?.url ?? null }} />
          </div>
          {p.isDemo && (
            <Alert tone="warn" className="mt-6">
              This is placeholder catalogue data for the demo store. Replace with real product details before launch.
            </Alert>
          )}
        </div>
      </div>

      <div className="mt-12 grid gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2" aria-labelledby="desc-h">
          <h2 id="desc-h" className="font-display text-2xl font-bold">About this oil</h2>
          <p className="mt-3 whitespace-pre-line leading-relaxed">{p.product.description}</p>
          {p.product.ingredients && (
            <>
              <h3 className="mt-6 font-display text-xl font-bold">Ingredients</h3>
              <p className="mt-2">{p.product.ingredients}</p>
            </>
          )}
        </section>
        <aside className="space-y-6">
          {p.product.nutrition.length > 0 && (
            <section aria-labelledby="nut-h" className="rounded-2xl border border-line bg-white p-4">
              <h2 id="nut-h" className="font-display text-xl font-bold">Nutrition information</h2>
              {p.product.nutritionBasis && <p className="text-xs text-muted">{p.product.nutritionBasis}</p>}
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {p.product.nutrition.map((n) => (
                    <tr key={n.label} className="border-t border-line">
                      <th scope="row" className="py-2 pr-2 text-left font-medium">{n.label}</th>
                      <td className="py-2 text-right">{n.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {(p.product.labelInfo.length > 0 || p.product.hsnCode) && (
            <section aria-labelledby="label-h" className="rounded-2xl border border-line bg-white p-4">
              <h2 id="label-h" className="font-display text-xl font-bold">Label details</h2>
              <dl className="mt-3 space-y-2 text-sm">
                {p.product.labelInfo.map((l) => (
                  <div key={l.label}>
                    <dt className="font-medium">{l.label}</dt>
                    <dd className="text-muted">{l.value}</dd>
                  </div>
                ))}
                {p.product.hsnCode && (
                  <div>
                    <dt className="font-medium">HSN code</dt>
                    <dd className="text-muted">{p.product.hsnCode}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </aside>
      </div>

      <section className="mt-12" aria-labelledby="reviews-h">
        <h2 id="reviews-h" className="font-display text-2xl font-bold">Customer reviews</h2>
        {p.reviews.length === 0 ? (
          <p className="mt-3 text-muted">No reviews yet.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {p.reviews.map((r) => (
              <li key={r.id} className="rounded-2xl border border-line bg-white p-4">
                <p className="flex items-center gap-2 text-sm">
                  <span className="font-semibold">{r.rating}/5</span>
                  {r.title && <span className="font-semibold">· {r.title}</span>}
                </p>
                <p className="mt-2">{r.body}</p>
                <p className="mt-2 text-xs text-muted">
                  {(r.author ?? "Customer").split(" ")[0]} · {formatDate(r.createdAt)}
                  {r.verified && " · Verified purchase"}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 max-w-xl">
          {user ? (
            <ReviewForm productId={p.id} />
          ) : (
            <p className="text-sm">
              <Link href={`/login?next=/products/${p.slug}`} className="font-semibold text-brand-700 underline">Sign in</Link> to write a review.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
