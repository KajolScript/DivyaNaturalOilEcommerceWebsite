import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { logoutAction } from "@/app/(store)/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { requireUserPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/manage";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "My account", robots: { index: false } };

export default async function AccountPage() {
  const user = await requireUserPage("/account");
  const list = await db().select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(50);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-brand-800">Hello{user.name ? `, ${user.name.split(" ")[0]}` : ""}</h1>
          <p className="text-sm text-muted">{user.email}</p>
        </div>
        <div className="flex gap-2">
          {(user.role === "admin" || user.role === "staff") && (
            <Button asChild variant="outline" size="sm"><Link href="/admin">Admin</Link></Button>
          )}
          <Button asChild variant="outline" size="sm"><Link href="/account/addresses">Addresses</Link></Button>
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">Sign out</Button>
          </form>
        </div>
      </div>
      <section className="mt-8" aria-labelledby="orders-h">
        <h2 id="orders-h" className="font-display text-2xl font-bold">Your orders</h2>
        {list.length === 0 ? (
          <p className="mt-3 text-muted">No orders yet. <Link href="/shop" className="text-brand-700 underline">Start shopping</Link></p>
        ) : (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white">
            {list.map((o) => (
              <li key={o.id}>
                <Link href={`/account/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-brand-50">
                  <span>
                    <span className="font-semibold">{o.orderNumber}</span>
                    <span className="block text-sm text-muted">{formatDate(o.placedAt)}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <Badge tone={["cancelled", "payment_failed"].includes(o.status) ? "red" : "brand"}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                    <span className="font-semibold">{formatINR(o.totalPaise)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
