"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cartCount, useCart } from "@/stores/cart";

export function CartButton() {
  const lines = useCart((s) => s.lines);
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate persisted cart count after mount
  useEffect(() => setMounted(true), []);
  const count = mounted ? cartCount(lines) : 0;
  return (
    <Link href="/cart" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-brand-50" aria-label={`Cart, ${count} item${count === 1 ? "" : "s"}`}>
      <ShoppingBag className="h-6 w-6 text-brand-800" aria-hidden />
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-sun-400 px-1 text-xs font-bold text-ink">{count}</span>
      )}
    </Link>
  );
}
