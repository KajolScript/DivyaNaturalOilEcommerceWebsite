"use client";

import { Button } from "@/components/ui/button";

export default function StoreError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <h1 className="font-display text-3xl font-bold text-brand-800">Something went wrong</h1>
      <p className="mt-3 text-muted">We couldn&apos;t load this page. Please try again — your cart is saved.</p>
      <Button className="mt-6" onClick={() => reset()}>Try again</Button>
    </div>
  );
}
