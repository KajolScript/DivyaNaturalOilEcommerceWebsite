"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import type { CatalogVariant } from "@/lib/catalog";
import { discountPercent, formatINR } from "@/lib/money";
import { MAX_QTY } from "@/stores/cart";
import { AddToCartButton } from "./add-to-cart";

export function VariantPicker({
  variants,
  product,
}: {
  variants: CatalogVariant[];
  product: { name: string; slug: string; image: string | null };
}) {
  const firstAvailable = variants.find((v) => v.available > 0) ?? variants[0]!;
  const [selectedId, setSelectedId] = useState(firstAvailable.id);
  const [qty, setQty] = useState(1);
  const v = variants.find((x) => x.id === selectedId) ?? firstAvailable;
  const max = Math.min(v.available, MAX_QTY);
  const off = discountPercent(v.pricePaise, v.mrpPaise);

  return (
    <div className="space-y-5">
      <div>
        <p className="flex items-baseline gap-3">
          <span className="text-3xl font-bold">{formatINR(v.pricePaise)}</span>
          {v.mrpPaise > v.pricePaise && (
            <>
              <span className="text-muted line-through">
                <span className="sr-only">MRP </span>
                {formatINR(v.mrpPaise)}
              </span>
              <span className="font-semibold text-brand-700">{off}% off</span>
            </>
          )}
        </p>
        <p className="mt-1 text-xs text-muted">Price inclusive of all taxes (GST {v.taxRateBps / 100}%). SKU {v.sku}</p>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Pack size</legend>
        <div className="flex flex-wrap gap-2">
          {variants.map((x) => {
            const selected = x.id === v.id;
            return (
              <label
                key={x.id}
                className={`cursor-pointer rounded-xl border-2 px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-brand-700 ${
                  selected ? "border-brand-700 bg-brand-50 text-brand-800" : "border-line bg-white"
                } ${x.available <= 0 ? "opacity-60" : ""}`}
              >
                <input
                  type="radio"
                  name="variant"
                  value={x.id}
                  checked={selected}
                  onChange={() => {
                    setSelectedId(x.id);
                    setQty(1);
                  }}
                  className="sr-only"
                />
                {x.name}
                <span className="block text-xs font-normal text-muted">{x.available > 0 ? formatINR(x.pricePaise, { whole: true }) : "Out of stock"}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <p className={`text-sm font-semibold ${v.available > 0 ? (v.available <= 5 ? "text-amber-800" : "text-brand-700") : "text-red-700"}`} aria-live="polite">
        {v.available <= 0 ? "Out of stock" : v.available <= 5 ? `Only ${v.available} left` : "In stock"}
      </p>

      {v.available > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-full border border-line bg-white" role="group" aria-label="Quantity">
            <button type="button" className="flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-40" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="Decrease quantity">
              <Minus className="h-4 w-4" aria-hidden />
            </button>
            <span className="w-8 text-center font-semibold" aria-live="polite">{qty}</span>
            <button type="button" className="flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-40" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max} aria-label="Increase quantity">
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <AddToCartButton
            size="lg"
            className="flex-1 sm:flex-none"
            quantity={qty}
            max={v.available}
            line={{ variantId: v.id, productName: product.name, variantName: v.name, slug: product.slug, image: product.image, pricePaise: v.pricePaise }}
          />
        </div>
      )}
    </div>
  );
}
