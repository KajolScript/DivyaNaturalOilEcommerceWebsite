"use client";

type Fn = (...args: unknown[]) => void;

/** Fires a purchase event with amounts and SKUs only — never names, emails, phones or addresses. */
export function trackPurchase(orderNumber: string, totalPaise: number, items: { sku: string; quantity: number; pricePaise: number }[]) {
  if (typeof window === "undefined") return;
  const w = window as unknown as { gtag?: Fn; fbq?: Fn };
  const value = totalPaise / 100;
  w.gtag?.("event", "purchase", {
    transaction_id: orderNumber,
    currency: "INR",
    value,
    items: items.map((i) => ({ item_id: i.sku, quantity: i.quantity, price: i.pricePaise / 100 })),
  });
  w.fbq?.("track", "Purchase", { currency: "INR", value, content_ids: items.map((i) => i.sku), content_type: "product" });
}
