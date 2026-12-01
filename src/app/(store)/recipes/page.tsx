import type { Metadata } from "next";
import Link from "next/link";
import { publishedRecipes } from "@/lib/content";

export const metadata: Metadata = { title: "Recipes", description: "Everyday Indian recipes with edible oils.", alternates: { canonical: "/recipes" } };

export default async function RecipesPage() {
  const list = await publishedRecipes();
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold text-brand-800">Recipes</h1>
      <p className="mt-2 text-muted">Simple home-style dishes for every day.</p>
      <ul className="mt-8 grid gap-4 md:grid-cols-3">
        {list.map((r) => (
          <li key={r.slug}>
            <Link href={`/recipes/${r.slug}`} className="block h-full rounded-2xl border border-line bg-white p-5 transition hover:shadow-md">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{r.oil} · {r.time} · Serves {r.serves}</p>
              <h2 className="mt-1 font-display text-xl font-bold">{r.title}</h2>
              <p className="mt-2 text-sm text-muted">{r.intro}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
