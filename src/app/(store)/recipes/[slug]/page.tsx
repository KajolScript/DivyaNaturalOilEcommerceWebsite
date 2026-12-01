import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductBySlug } from "@/lib/catalog";
import { getPublishedRecipe, publishedRecipes } from "@/lib/content";
import { siteUrl } from "@/lib/env";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const r = await getPublishedRecipe((await params).slug);
  return r ? { title: r.title, description: r.intro, alternates: { canonical: `/recipes/${r.slug}` } } : {};
}

export default async function RecipePage({ params }: { params: Params }) {
  const r = await getPublishedRecipe((await params).slug);
  if (!r) notFound();
  const [others, product] = await Promise.all([publishedRecipes(7), r.productSlug ? getProductBySlug(r.productSlug) : null]);
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: r.title,
    description: r.intro,
    recipeYield: `${r.serves} servings`,
    recipeIngredient: r.ingredients,
    recipeInstructions: r.steps.map((s) => ({ "@type": "HowToStep", text: s })),
    url: `${siteUrl()}/recipes/${r.slug}`,
  }).replace(/</g, "\\u003c");
  return (
    <article className="mx-auto max-w-3xl px-4 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      <Link href="/recipes" className="text-sm text-brand-700 underline">← All recipes</Link>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-brand-700">{r.oil} · {r.time} · Serves {r.serves}</p>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-brand-800">{r.title}</h1>
      <p className="mt-3 text-lg text-muted">{r.intro}</p>
      <div className="mt-8 grid gap-8 md:grid-cols-[16rem_1fr]">
        <section aria-labelledby="ing-h">
          <h2 id="ing-h" className="font-display text-xl font-bold">Ingredients</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">{r.ingredients.map((i) => <li key={i}>{i}</li>)}</ul>
        </section>
        <section aria-labelledby="steps-h">
          <h2 id="steps-h" className="font-display text-xl font-bold">Method</h2>
          <ol className="mt-3 list-decimal space-y-3 pl-5">{r.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </section>
      </div>
      {product && (
        <p className="mt-10 rounded-2xl bg-sun-100 p-4">
          Cooking with {r.oil.toLowerCase()}? <Link href={`/products/${product.slug}`} className="font-semibold text-brand-800 underline">See it in our shop</Link>.
        </p>
      )}
      <nav aria-label="More recipes" className="mt-8 text-sm">
        More: {others.filter((x) => x.slug !== r.slug).map((x, i) => (
          <span key={x.slug}>{i > 0 && " · "}<Link href={`/recipes/${x.slug}`} className="text-brand-700 underline">{x.title}</Link></span>
        ))}
      </nav>
    </article>
  );
}
