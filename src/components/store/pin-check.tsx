"use client";

import { MapPin } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

type Result = { serviceable: boolean; cod: { eligible: boolean; reason: string | null }; courier: { estimatedDays: number | null; etd: string | null } | null };

export function PinCheck({ items }: { items: { variantId: string; quantity: number }[] }) {
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setError("Enter a valid 6-digit PIN code");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, pincode: pin, paymentMethod: "online" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not check this PIN code");
      setResult(j);
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={check} className="rounded-2xl border border-line bg-white p-4" aria-labelledby="pin-h">
      <h2 id="pin-h" className="flex items-center gap-2 font-semibold"><MapPin className="h-4 w-4 text-brand-700" aria-hidden /> Check delivery</h2>
      <div className="mt-3 flex gap-2">
        <div className="flex-1">
          <Label htmlFor="pin-check" className="sr-only">PIN code</Label>
          <Input id="pin-check" inputMode="numeric" autoComplete="postal-code" maxLength={6} placeholder="PIN code" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} aria-invalid={!!error} aria-describedby={error ? "pin-err" : undefined} />
        </div>
        <Button type="submit" variant="outline" disabled={loading}>{loading ? "Checking…" : "Check"}</Button>
      </div>
      <div aria-live="polite" className="mt-2 text-sm">
        {error && <p id="pin-err" className="text-red-700">{error}</p>}
        {result && !result.serviceable && <p className="text-red-700">Sorry, we don&apos;t deliver to {pin} yet.</p>}
        {result?.serviceable && (
          <p className="text-brand-800">
            Delivers to {pin}
            {result.courier?.estimatedDays ? ` in about ${result.courier.estimatedDays} day${result.courier.estimatedDays > 1 ? "s" : ""}` : ""}.{" "}
            {result.cod.eligible ? "Cash on delivery available." : "Prepaid only."}
          </p>
        )}
      </div>
    </form>
  );
}
