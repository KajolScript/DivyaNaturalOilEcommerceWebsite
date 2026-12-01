import Link from "next/link";
import { saveContentAction } from "@/app/admin/content-actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { requirePermissionPage } from "@/lib/authz";
import { getContent } from "@/lib/content";

export const metadata = { title: "Website content" };

function Field({ name, label, value, hint, rows }: { name: string; label: string; value: string; hint?: string; rows?: number }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium">{label}</label>
      {rows ? <textarea id={name} name={name} rows={rows} defaultValue={value} className={`${inputCls} h-auto py-2`} /> : <input id={name} name={name} defaultValue={value} className={inputCls} />}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("content");
  const [sp, c] = await Promise.all([searchParams, getContent()]);
  const toggle = (name: keyof typeof c, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={c[name] === true} /> {label}</label>
  );
  return (
    <>
      <PageHeader title="Website content">
        <Button asChild variant="outline" size="sm"><Link href="/" target="_blank">View website</Link></Button>
      </PageHeader>
      <Flash sp={sp} />
      <p className="mb-4 text-sm text-muted">Changes go live as soon as you save. Don&apos;t add certifications, awards or health claims unless you can prove them.</p>
      <form action={saveContentAction} className="max-w-3xl space-y-6">
        <input type="hidden" name="returnTo" value="/admin/content" />
        <Panel title="Announcement strip (top of every page)">
          <div className="space-y-3">
            <Field name="announcementText" label="Message" value={c.announcementText} hint="Leave empty to hide the strip" />
            <Field name="announcementLink" label="Link (optional)" value={c.announcementLink} hint="Example: /shop" />
          </div>
        </Panel>
        <Panel title="Home page banner">
          <div className="grid gap-3 md:grid-cols-2">
            <Field name="heroBadge" label="Small label" value={c.heroBadge} />
            <Field name="heroTitle" label="Headline" value={c.heroTitle} />
            <div className="md:col-span-2"><Field name="heroSubtitle" label="Text under the headline" value={c.heroSubtitle} rows={2} /></div>
            <Field name="heroButtonText" label="Button text" value={c.heroButtonText} />
            <Field name="heroButtonLink" label="Button link" value={c.heroButtonLink} />
            <div className="md:col-span-2"><Field name="heroImageUrl" label="Banner image URL (optional)" value={c.heroImageUrl} hint="Cloudinary image address. Leave empty to show the logo." /></div>
          </div>
        </Panel>
        <Panel title="Brand story (home and Our Story pages)">
          <div className="space-y-3">
            <Field name="storyTitle" label="Title" value={c.storyTitle} />
            <Field name="storyText" label="Story" value={c.storyText} rows={8} hint="Leave a blank line between paragraphs" />
          </div>
        </Panel>
        <Panel title="Label guide cards">
          <div className="space-y-3">
            <Field name="guideTitle" label="Section title" value={c.guideTitle} />
            <Field name="guideCards" label="Cards" value={c.guideCards.map((g) => `${g.title}: ${g.body}`).join("\n")} rows={6} hint="One per line, written as  Title: text  (up to 8)" />
          </div>
        </Panel>
        <Panel title="Home page sections">
          <div className="flex flex-wrap gap-4">
            {toggle("showCategories", "Categories")}
            {toggle("showStory", "Brand story")}
            {toggle("showGuide", "Label guide")}
            {toggle("showRecipes", "Recipes")}
          </div>
        </Panel>
        <Button type="submit" size="lg">Save website content</Button>
      </form>
    </>
  );
}
