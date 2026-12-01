import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getContent, paragraphs } from "@/lib/content";

export const metadata: Metadata = { title: "Our story", description: "About Divya Naturals.", alternates: { canonical: "/about" } };

export default async function AboutPage() {
  const content = await getContent();
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="grid items-center gap-8 md:grid-cols-[1fr_16rem]">
        <div>
          <h1 className="font-display text-4xl font-extrabold text-brand-800">{content.storyTitle}</h1>
          <div className="mt-4 space-y-4 text-lg leading-relaxed">
            {paragraphs(content.storyText).map((p) => <p key={p}>{p}</p>)}
          </div>
        </div>
        <Image src="/brand/divya-naturals-logo.png" alt="Divya Naturals logo" width={1620} height={966} className="h-auto w-full" sizes="16rem" />
      </div>
      <section className="mt-12" aria-labelledby="label-h">
        <h2 id="label-h" className="font-display text-2xl font-bold">{content.guideTitle}</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {content.guideCards.map((g) => (
            <li key={g.title} className="rounded-2xl border border-line bg-white p-5">
              <h3 className="font-semibold">{g.title}</h3>
              <p className="mt-1 text-sm text-muted">{g.body}</p>
            </li>
          ))}
        </ul>
      </section>
      <Button asChild size="lg" className="mt-10"><Link href="/shop">Shop our oils</Link></Button>
    </div>
  );
}
