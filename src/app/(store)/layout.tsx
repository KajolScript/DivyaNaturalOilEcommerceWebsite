import { ConsentAndAnalytics } from "@/components/store/consent";
import { Footer } from "@/components/store/footer";
import { Header } from "@/components/store/header";
import { hasDemoProducts } from "@/lib/catalog";
import { getContent } from "@/lib/content";
import { env } from "@/lib/env";
import { getSettings } from "@/lib/settings";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [settings, demo, content] = await Promise.all([getSettings(), hasDemoProducts(), getContent()]);
  return (
    <>
      <Header demo={demo} staging={env().appEnv === "staging"} announcement={{ text: content.announcementText, link: content.announcementLink }} />
      <main id="main" className="min-h-[60vh]">
        {children}
      </main>
      <Footer settings={settings} />
      <ConsentAndAnalytics
        ga4Id={settings.analytics.ga4Id || process.env.NEXT_PUBLIC_GA4_ID}
        metaPixelId={settings.analytics.metaPixelId || process.env.NEXT_PUBLIC_META_PIXEL_ID}
      />
    </>
  );
}
