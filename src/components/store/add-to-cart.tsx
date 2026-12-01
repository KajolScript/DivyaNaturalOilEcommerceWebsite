"use client";

import { Check, ShoppingBag } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MAX_QTY, useCart, type CartLine } from "@/stores/cart";

export function AddToCartButton({
  line,
  max,
  quantity = 1,
  size = "default",
  className,
}: {
  line: Omit<CartLine, "quantity">;
  max: number;
  quantity?: number;
  size?: "default" | "sm" | "lg";
  className?: string;
}) {
  const add = useCart((s) => s.add);
  const inCart = useCart((s) => s.lines.find((l) => l.variantId === line.variantId)?.quantity ?? 0);
  const [added, setAdded] = useState(false);
  const limit = Math.min(max, MAX_QTY);
  const disabled = limit <= 0 || inCart >= limit;
  return (
    <>
      <Button
        type="button"
        size={size}
        className={className}
        disabled={disabled}
        onClick={() => {
          add(line, Math.min(quantity, limit - inCart));
          setAdded(true);
          setTimeout(() => setAdded(false), 1800);
        }}
      >
        {added ? <Check className="h-4 w-4" aria-hidden /> : <ShoppingBag className="h-4 w-4" aria-hidden />}
        {disabled && limit > 0 ? "Max in cart" : added ? "Added" : "Add to cart"}
      </Button>
      <span className="sr-only" aria-live="polite">
        {added ? `${line.productName} ${line.variantName} added to cart` : ""}
      </span>
    </>
  );
}
