"use client";

import { useActionState } from "react";
import { lookupOrder, type LookupState } from "@/app/(store)/track/actions";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

export function TrackLookup() {
  const [state, action, pending] = useActionState<LookupState, FormData>(lookupOrder, {});
  return (
    <form action={action} className="space-y-4 rounded-2xl border border-line bg-white p-6">
      <div>
        <Label htmlFor="orderNumber">Order number</Label>
        <Input id="orderNumber" name="orderNumber" required placeholder="DN…" autoCapitalize="characters" />
      </div>
      <div>
        <Label htmlFor="email">Email used at checkout</Label>
        <Input id="email" name="email" type="email" required autoComplete="email" />
      </div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Looking up…" : "Track order"}</Button>
    </form>
  );
}
