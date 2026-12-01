import { ArrowRight, ChefHat, Leaf, ShieldCheck, Truck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { ProductCard } from "@/components/store/product-card";
import { Button } from "@/components/ui/button";
import { getContent, paragraphs, publishedRecipes } from "@/lib/content";
import { featuredProducts, listCategories } from "@/lib/catalog";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";

export default async function HomePage() {
  const [products, cats, settings, content, recipes] = await Promise.all([featuredProducts(4), listCategories(), getSettings(), getContent(), publishedRecipes(3)]);
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 md:grid-cols-2 md:py-20">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-brand-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-brand-800">
              <Leaf className="h-3.5 w-3.5" aria-hidden /> {content.heroBadge}
            </p>
            <h1 className="font-display text-4xl font-extrabold leading-tight text-brand-800 md:text-6xl">{content.heroTitle}</h1>
            <p className="mt-4 max-w-md text-lg text-muted">{content.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href={content.heroButtonLink || "/shop"}>
                  {content.heroButtonText} <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/recipes">Recipe ideas</Link>
              </Button>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md">
            {content.heroImageUrl ? (
              <Image src={content.heroImageUrl} alt="" width={1200} height={900} priority sizes="(min-width: 768px) 28rem, 90vw" className="h-auto w-full rounded-3xl" />
            ) : (
              <Image src="/brand/divya-naturals-logo.png" alt="" width={1620} height={966} priority sizes="(min-width: 768px) 28rem, 90vw" className="h-auto w-full p-6" />
            )}
          </div>
        </div>
      </section>

      <section aria-label="Store promises" className="border-y border-line bg-white">
        <ul className="mx-auto grid max-w-6xl gap-4 px-4 py-6 text-sm sm:grid-cols-3">
          <li className="flex items-center gap-3">
            <Truck className="h-6 w-6 shrink-0 text-brand-700" aria-hidden />
            <span>
              {settings.freeShippingThresholdPaise > 0
                ? `Free shipping on orders above ${formatINR(settings.freeShippingThresholdPaise, { whole: true })}`
                : "Delivery across serviceable PIN codes in India"}
            </span>
          </li>
          <li className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 shrink-0 text-brand-700" aria-hidden />
            <span>Secure online payments via Razorpay{settings.codEnabled ? " · Cash on delivery available" : ""}</span>
          </li>
          <li className="flex items-center gap-3">
            <ChefHat className="h-6 w-6 shrink-0 text-brand-700" aria-hidden />
            <span>Recipes and label guidance for every kitchen</span>
          </li>
        </ul>
      </section>

      {content.showCategories && cats.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="cats-h">
          <h2 id="cats-h" className="font-display text-3xl font-bold text-brand-800">Shop by category</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-3">
            {cats.map((c) => (
              <li key={c.id}>
                <Link href={`/shop?category=${c.slug}`} className="block h-full rounded-2xl border border-line bg-white p-5 transition hover:border-brand-500 hover:shadow-md">
                  <span className="font-display text-xl font-bold">{c.name}</span>
                  {c.description && <span className="mt-1 block text-sm text-muted">{c.description}</span>}
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                    Browse <ArrowRight className="h-4 w-4" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="best-h">
        <div className="flex items-end justify-between gap-4">
          <h2 id="best-h" className="font-display text-3xl font-bold text-brand-800">Bestsellers</h2>
          <Link href="/shop" className="text-sm font-semibold text-brand-700 hover:underline">View all</Link>
        </div>
        {products.length === 0 ? (
          <p className="mt-6 text-muted">Products will appear here soon.</p>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
            {products.map((p, i) => (
              <ProductCard key={p.id} product={p} priority={i < 2} />
            ))}
          </div>
        )}
      </section>

      {content.showStory && (
      <section className="bg-brand-800 text-white" aria-labelledby="story-h">
        <div className="mx-auto max-w-6xl px-4 py-14 md:grid md:grid-cols-2 md:gap-12">
          <h2 id="story-h" className="font-display text-3xl font-bold text-sun-400">{content.storyTitle}</h2>
          <div className="mt-4 space-y-4 text-brand-50 md:mt-0">
            {paragraphs(content.storyText).map((p) => (
              <p key={p}>{p}</p>
            ))}
            <Link href="/about" className="inline-flex items-center gap-1 font-semibold text-sun-300 hover:underline">
              Read more <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      )}

      {content.showGuide && content.guideCards.length > 0 && (
      <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="quality-h">
        <h2 id="quality-h" className="font-display text-3xl font-bold text-brand-800">{content.guideTitle}</h2>
        <p className="mt-2 max-w-2xl text-muted">What to check on any edible oil pack before you buy.</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {content.guideCards.map((g) => (
            <li key={g.title} className="rounded-2xl border border-line bg-white p-5">
              <h3 className="font-display text-lg font-bold">{g.title}</h3>
              <p className="mt-1 text-sm text-muted">{g.body}</p>
            </li>
          ))}
        </ul>
      </section>

      )}

      {content.showRecipes && recipes.length > 0 && (
      <section className="bg-sun-100" aria-labelledby="recipes-h">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <h2 id="recipes-h" className="font-display text-3xl font-bold text-brand-800">From our kitchen</h2>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {recipes.map((r) => (
              <li key={r.slug}>
                <Link href={`/recipes/${r.slug}`} className="block h-full rounded-2xl bg-white p-5 shadow-sm transition hover:shadow-md">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{r.oil} · {r.time}</p>
                  <h3 className="mt-1 font-display text-xl font-bold">{r.title}</h3>
                  <p className="mt-2 text-sm text-muted">{r.intro}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      )}
    </>
  );
}
