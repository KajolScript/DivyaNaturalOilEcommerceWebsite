"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { refreshCart, type CartAvailability } from "@/app/(store)/cart/actions";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/card";
import { formatINR } from "@/lib/money";
import { MAX_QTY, useCart } from "@/stores/cart";
import { PinCheck } from "./pin-check";

export function CartView({ freeShippingThresholdPaise, shippingFlatPaise }: { freeShippingThresholdPaise: number; shippingFlatPaise: number }) {
  const { lines, setQty, remove, replacePrices } = useCart();
  const [mounted, setMounted] = useState(false);
  const [avail, setAvail] = useState<CartAvailability | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- persisted cart is client-only
  useEffect(() => setMounted(true), []);
  const idsKey = lines.map((l) => l.variantId).sort().join(",");
  useEffect(() => {
    if (!mounted || !idsKey) return;
    let cancelled = false;
    refreshCart(idsKey.split(",")).then((a) => {
      if (cancelled) return;
      setAvail(a);
      replacePrices(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.pricePaise])));
    });
    return () => {
      cancelled = true;
    };
  }, [mounted, idsKey, replacePrices]);

  const subtotal = useMemo(() => lines.reduce((a, l) => a + l.pricePaise * l.quantity, 0), [lines]);
  const problems = lines.filter((l) => avail && (!avail[l.variantId]?.active || (avail[l.variantId]?.available ?? 0) < l.quantity));

  if (!mounted) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (lines.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-white p-10 text-center">
        <p className="font-display text-xl font-bold">Your cart is empty</p>
        <p className="mt-1 text-muted">Find an oil you&apos;ll love.</p>
        <Button asChild className="mt-4"><Link href="/shop">Start shopping</Link></Button>
      </div>
    );
  }
  const shippingEstimate = freeShippingThresholdPaise > 0 && subtotal >= freeShippingThresholdPaise ? 0 : shippingFlatPaise;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <section aria-label="Cart items">
        {problems.length > 0 && (
          <Alert tone="warn" className="mb-4">Some items changed availability. Adjust quantities before checkout.</Alert>
        )}
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
          {lines.map((l) => {
            const a = avail?.[l.variantId];
            const max = Math.min(MAX_QTY, a?.available ?? MAX_QTY);
            const unavailable = a && (!a.active || a.available <= 0);
            return (
              <li key={l.variantId} className="flex gap-4 p-4">
                <Link href={`/products/${l.slug}`} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-ivory">
                  {l.image && <Image src={l.image} alt="" fill sizes="80px" className="object-contain p-1" />}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={`/products/${l.slug}`} className="font-semibold hover:text-brand-700">{l.productName}</Link>
                  <p className="text-sm text-muted">{l.variantName} · {formatINR(l.pricePaise)}</p>
                  {unavailable && <p className="text-sm font-semibold text-red-700">No longer available</p>}
                  {!unavailable && a && a.available < l.quantity && <p className="text-sm font-semibold text-amber-800">Only {a.available} available</p>}
                  <div className="mt-1 flex items-center gap-3">
                    <div className="flex items-center rounded-full border border-line" role="group" aria-label={`Quantity for ${l.productName} ${l.variantName}`}>
                      <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full" aria-label="Decrease quantity" onClick={() => setQty(l.variantId, l.quantity - 1)}>
                        <Minus className="h-4 w-4" aria-hidden />
                      </button>
                      <span className="w-7 text-center text-sm font-semibold">{l.quantity}</span>
                      <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-40" aria-label="Increase quantity" disabled={l.quantity >= max} onClick={() => setQty(l.variantId, l.quantity + 1)}>
                        <Plus className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    <button type="button" className="inline-flex items-center gap-1 text-sm text-red-700 hover:underline" onClick={() => remove(l.variantId)}>
                      <Trash2 className="h-4 w-4" aria-hidden /> Remove
                    </button>
                  </div>
                </div>
                <p className="font-semibold">{formatINR(l.pricePaise * l.quantity)}</p>
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="space-y-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <h2 className="font-display text-xl font-bold">Summary</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(subtotal)}</dd></div>
            <div className="flex justify-between"><dt>Shipping (estimate)</dt><dd>{shippingEstimate === 0 ? "Free" : formatINR(shippingEstimate)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-muted">Prices include GST. Final shipping, coupon and COD fee are calculated at checkout.</p>
          <Button asChild className="mt-4 w-full" size="lg" aria-disabled={problems.length > 0}>
            <Link href={problems.length > 0 ? "#" : "/checkout"} onClick={(e) => problems.length > 0 && e.preventDefault()}>Proceed to checkout</Link>
          </Button>
        </div>
        <PinCheck items={lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }))} />
      </aside>
    </div>
  );
}
