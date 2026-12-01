import { Search, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { CartButton } from "./cart-button";
import { MobileNav } from "./mobile-nav";

const LINKS = [
  { href: "/shop", label: "Shop" },
  { href: "/recipes", label: "Recipes" },
  { href: "/about", label: "Our Story" },
  { href: "/contact", label: "Contact" },
  { href: "/track", label: "Track Order" },
];

export function Header({ demo, staging = false, announcement }: { demo: boolean; staging?: boolean; announcement?: { text: string; link: string } }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ivory/95 backdrop-blur">
      {staging && (
        <p className="bg-ink px-4 py-1.5 text-center text-xs font-semibold text-white">
          Preview site for review — payments and shipping are in test mode. No real orders are placed.
        </p>
      )}
      {announcement?.text && (
        <p className="bg-brand-700 px-4 py-1.5 text-center text-xs font-semibold text-white">
          {announcement.link ? <a href={announcement.link} className="underline">{announcement.text}</a> : announcement.text}
        </p>
      )}
      {demo && (
        <p className="bg-sun-400 px-4 py-1.5 text-center text-xs font-semibold text-ink">
          Demo catalogue: products, prices and label details are placeholders and not for sale.
        </p>
      )}
      <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 md:h-20">
        <div className="flex items-center gap-1">
          <MobileNav links={LINKS} />
          <Link href="/" className="flex items-center" aria-label="Divya Naturals home">
            <Image src="/brand/divya-naturals-logo.png" alt="Divya Naturals" width={1620} height={966} priority className="h-12 w-auto md:h-16" sizes="120px" />
          </Link>
        </div>
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-1">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="rounded-full px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-50 hover:text-brand-800">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center">
          <Link href="/shop#search" className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-brand-50" aria-label="Search products">
            <Search className="h-5 w-5 text-brand-800" aria-hidden />
          </Link>
          <Link href="/account" className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-brand-50" aria-label="Your account">
            <User className="h-5 w-5 text-brand-800" aria-hidden />
          </Link>
          <CartButton />
        </div>
      </div>
    </header>
  );
}
