import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { logoutAction } from "@/app/(store)/(auth)/actions";
import { requireStaffPage } from "@/lib/authz";
import { can, type Permission } from "@/lib/authz-pure";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };

/** need: an area permission, "admin" for admin-only pages, or null for every team member. */
const NAV: { href: string; label: string; need: Permission | "admin" | null }[] = [
  { href: "/admin", label: "Dashboard", need: null },
  { href: "/admin/reports", label: "Reports", need: "reports" },
  { href: "/admin/orders", label: "Orders", need: "orders" },
  { href: "/admin/products", label: "Products", need: "catalog" },
  { href: "/admin/categories", label: "Categories", need: "catalog" },
  { href: "/admin/bulk", label: "Bulk tools", need: "catalog" },
  { href: "/admin/inventory", label: "Inventory", need: "inventory" },
  { href: "/admin/returns", label: "Returns & RTO", need: "orders" },
  { href: "/admin/customers", label: "Customers", need: "customers" },
  { href: "/admin/coupons", label: "Coupons", need: "marketing" },
  { href: "/admin/reviews", label: "Reviews", need: "marketing" },
  { href: "/admin/content", label: "Website content", need: "content" },
  { href: "/admin/recipes", label: "Recipes", need: "content" },
  { href: "/admin/operations", label: "Jobs & webhooks", need: "orders" },
  { href: "/admin/team", label: "Team", need: "admin" },
  { href: "/admin/activity", label: "Activity log", need: "admin" },
  { href: "/admin/settings", label: "Settings", need: "admin" },
  { href: "/admin/my-password", label: "My password", need: null },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaffPage();
  const nav = NAV.filter((n) => n.need === null || (n.need === "admin" ? user.role === "admin" : can(user, n.need)));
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
            {nav.map((n) => (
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
