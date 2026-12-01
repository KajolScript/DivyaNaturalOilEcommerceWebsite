import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AddressForm } from "@/components/store/account-forms";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { requireUserPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { addresses } from "@/lib/db/schema";
import { deleteAddress, makeDefaultAddress } from "../actions";

export const metadata: Metadata = { title: "Addresses", robots: { index: false } };

export default async function AddressesPage() {
  const user = await requireUserPage("/account/addresses");
  const list = await db().select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/account" className="text-sm text-brand-700 underline">← My account</Link>
      <h1 className="mt-2 font-display text-3xl font-bold text-brand-800">Saved addresses</h1>
      {list.length === 0 ? (
        <p className="mt-4 text-muted">No saved addresses yet.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-line bg-white p-4">
              <address className="not-italic text-sm">
                <span className="font-semibold">{a.name}</span> {a.isDefault && <Badge>Default</Badge>}
                <br />
                {a.line1}
                {a.line2 ? `, ${a.line2}` : ""}
                <br />
                {a.city}, {a.state} {a.pincode}
                <br />
                {a.phone}
              </address>
              <div className="flex gap-2">
                {!a.isDefault && (
                  <form action={makeDefaultAddress}>
                    <input type="hidden" name="id" value={a.id} />
                    <Button size="sm" variant="outline" type="submit">Make default</Button>
                  </form>
                )}
                <form action={deleteAddress}>
                  <input type="hidden" name="id" value={a.id} />
                  <Button size="sm" variant="ghost" type="submit" className="text-red-700">Delete</Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
      <h2 className="mt-10 font-display text-xl font-bold">Add an address</h2>
      <div className="mt-3">
        <AddressForm />
      </div>
    </div>
  );
}
