import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/card";
import { defaultPolicy, parsePolicy, POLICY_SLUGS, POLICY_TITLES, type PolicySlug } from "@/content/policies";
import { getSettings } from "@/lib/settings";

type Params = Promise<{ slug: string }>;
const isSlug = (s: string): s is PolicySlug => (POLICY_SLUGS as readonly string[]).includes(s);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  return isSlug(slug) ? { title: POLICY_TITLES[slug], alternates: { canonical: `/policies/${slug}` } } : {};
}

export default async function PolicyPage({ params }: { params: Params }) {
  const { slug } = await params;
  if (!isSlug(slug)) notFound();
  const s = await getSettings();
  const text = s.policies[slug]?.trim() || defaultPolicy(slug, s);
  const blocks = parsePolicy(text);
  return (
    <article className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="font-display text-3xl font-bold text-brand-800">{POLICY_TITLES[slug]}</h1>
      {!s.policiesReviewed && (
        <Alert tone="warn" className="mt-4">Draft policy — to be reviewed and confirmed by the store owner before launch.</Alert>
      )}
      <div className="prose-policy mt-6">
        {blocks.map((b, i) =>
          b.type === "h2" ? <h2 key={i}>{b.text}</h2> : b.type === "p" ? <p key={i}>{b.text}</p> : (
            <ul key={i}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
          ),
        )}
      </div>
    </article>
  );
}
