import Link from "next/link";
import { whatsappLink, type StoreSettings } from "@/lib/settings";

export function Footer({ settings }: { settings: StoreSettings }) {
  const wa = whatsappLink(settings, "Hello Divya Naturals");
  return (
    <footer className="mt-16 bg-brand-900 text-brand-50">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 md:grid-cols-4">
        <div>
          <p className="font-display text-2xl font-bold text-sun-400">{settings.storeName}</p>
          {settings.tagline && <p className="mt-2 text-sm text-brand-100">{settings.tagline}</p>}
        </div>
        <div>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-sun-300">Shop</h2>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:underline" href="/shop">All products</Link></li>
            <li><Link className="hover:underline" href="/recipes">Recipes</Link></li>
            <li><Link className="hover:underline" href="/track">Track your order</Link></li>
            <li><Link className="hover:underline" href="/account">My account</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-sun-300">Policies</h2>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:underline" href="/policies/shipping">Shipping</Link></li>
            <li><Link className="hover:underline" href="/policies/refund">Returns &amp; refunds</Link></li>
            <li><Link className="hover:underline" href="/policies/privacy">Privacy</Link></li>
            <li><Link className="hover:underline" href="/policies/terms">Terms</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-sun-300">Get in touch</h2>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:underline" href="/contact">Contact us</Link></li>
            {wa && <li><a className="hover:underline" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>}
            {settings.supportEmail && <li><a className="hover:underline" href={`mailto:${settings.supportEmail}`}>{settings.supportEmail}</a></li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-brand-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-brand-200 sm:flex-row sm:justify-between">
          <p>© {new Date().getFullYear()} {settings.legalName || settings.storeName}</p>
          {(settings.gstin || settings.fssaiLicense) && (
            <p>
              {settings.gstin && <>GSTIN {settings.gstin}</>}
              {settings.gstin && settings.fssaiLicense && " · "}
              {settings.fssaiLicense && <>FSSAI Lic. {settings.fssaiLicense}</>}
            </p>
          )}
        </div>
      </div>
    </footer>
  );
}
