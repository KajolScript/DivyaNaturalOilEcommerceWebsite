import type { Metadata } from "next";
import { CartView } from "@/components/store/cart-view";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

export default async function CartPage() {
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 font-display text-3xl font-bold text-brand-800">Your cart</h1>
      <CartView freeShippingThresholdPaise={s.freeShippingThresholdPaise} shippingFlatPaise={s.shippingFlatPaise} />
    </div>
  );
}
