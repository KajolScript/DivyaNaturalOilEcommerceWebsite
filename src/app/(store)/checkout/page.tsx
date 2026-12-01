import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { CheckoutForm } from "@/components/store/checkout-form";
import { currentUser } from "@/lib/authz";
import { db } from "@/lib/db";
import { addresses } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default async function CheckoutPage() {
  const [user, s] = await Promise.all([currentUser(), getSettings()]);
  const saved = user
    ? await db().select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
    : [];
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 font-display text-3xl font-bold text-brand-800">Checkout</h1>
      <CheckoutForm
        storeName={s.storeName}
        user={user ? { email: user.email, name: user.name } : null}
        savedAddresses={saved.map((a) => ({ id: a.id, name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode }))}
      />
    </div>
  );
}
