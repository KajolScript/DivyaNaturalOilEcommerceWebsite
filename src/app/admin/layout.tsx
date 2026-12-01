import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { logoutAction } from "@/app/(store)/(auth)/actions";
import { requireStaffPage } from "@/lib/authz";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/inventory", label: "Inventory" },
  { href: "/admin/returns", label: "Returns & RTO" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/coupons", label: "Coupons" },
  { href: "/admin/reviews", label: "Reviews" },
  { href: "/admin/operations", label: "Jobs & webhooks" },
  { href: "/admin/settings", label: "Settings" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaffPage();
  return (
    <div className="min-h-dvh bg-stone-50 lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="border-b border-line bg-white print:hidden lg:min-h-dvh lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 p-4">
          <Link href="/admin" className="flex items-center gap-2">
            <Image src="/brand/divya-naturals-logo.png" alt="Divya Naturals" width={1620} height={966} className="h-10 w-auto" sizes="70px" />
            <span className="text-xs font-bold uppercase text-muted">Admin</span>
          </Link>
          <Link href="/" className="text-xs text-brand-700 underline lg:hidden">Store</Link>
        </div>
        <nav aria-label="Admin" className="overflow-x-auto px-2 pb-3 lg:pb-0">
          <ul className="flex gap-1 lg:flex-col">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium hover:bg-brand-50">{n.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden border-t border-line p-4 text-xs text-muted lg:block">
          <p className="truncate">{user.email}</p>
          <p className="capitalize">{user.role}</p>
          <div className="mt-2 flex gap-3">
            <Link href="/" className="text-brand-700 underline">View store</Link>
            <form action={logoutAction}><button type="submit" className="text-brand-700 underline">Sign out</button></form>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 p-4 md:p-8">{children}</main>
    </div>
  );
}
