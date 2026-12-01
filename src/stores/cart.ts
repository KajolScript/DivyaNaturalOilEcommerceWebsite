"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Display snapshot only — the server re-prices every line at quote and checkout time. */
export type CartLine = {
  variantId: string;
  quantity: number;
  productName: string;
  variantName: string;
  slug: string;
  image: string | null;
  pricePaise: number;
};

type CartState = {
  lines: CartLine[];
  add: (line: Omit<CartLine, "quantity">, qty?: number) => void;
  setQty: (variantId: string, qty: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  replacePrices: (prices: Record<string, number>) => void;
};

export const MAX_QTY = 10;

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      add: (line, qty = 1) =>
        set((s) => {
          const existing = s.lines.find((l) => l.variantId === line.variantId);
          if (existing) {
            return { lines: s.lines.map((l) => (l.variantId === line.variantId ? { ...l, ...line, quantity: Math.min(MAX_QTY, l.quantity + qty) } : l)) };
          }
          return { lines: [...s.lines, { ...line, quantity: Math.min(MAX_QTY, qty) }] };
        }),
      setQty: (variantId, qty) =>
        set((s) => ({
          lines: qty <= 0 ? s.lines.filter((l) => l.variantId !== variantId) : s.lines.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(MAX_QTY, qty) } : l)),
        })),
      remove: (variantId) => set((s) => ({ lines: s.lines.filter((l) => l.variantId !== variantId) })),
      clear: () => set({ lines: [] }),
      replacePrices: (prices) => set((s) => ({ lines: s.lines.map((l) => (prices[l.variantId] !== undefined ? { ...l, pricePaise: prices[l.variantId]! } : l)) })),
    }),
    { name: "dn-cart-v1", storage: createJSONStorage(() => localStorage), version: 1 },
  ),
);

export const cartCount = (lines: CartLine[]) => lines.reduce((a, l) => a + l.quantity, 0);
