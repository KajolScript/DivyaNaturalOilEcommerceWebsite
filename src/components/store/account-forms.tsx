"use client";

import { useActionState } from "react";
import { addAddress, requestReturnAction, type FormState } from "@/app/(store)/account/actions";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { INDIAN_STATES } from "@/lib/validation";

export function AddressForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addAddress, {});
  return (
    <form action={action} className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2" key={state.ok ? "reset" : "form"}>
      <div><Label htmlFor="a-name">Full name</Label><Input id="a-name" name="name" required autoComplete="name" /></div>
      <div><Label htmlFor="a-phone">Mobile</Label><Input id="a-phone" name="phone" type="tel" required autoComplete="tel-national" /></div>
      <div className="sm:col-span-2"><Label htmlFor="a-line1">House / street</Label><Input id="a-line1" name="line1" required autoComplete="address-line1" /></div>
      <div className="sm:col-span-2"><Label htmlFor="a-line2">Area (optional)</Label><Input id="a-line2" name="line2" autoComplete="address-line2" /></div>
      <div><Label htmlFor="a-landmark">Landmark (optional)</Label><Input id="a-landmark" name="landmark" /></div>
      <div><Label htmlFor="a-pin">PIN code</Label><Input id="a-pin" name="pincode" inputMode="numeric" maxLength={6} required autoComplete="postal-code" /></div>
      <div><Label htmlFor="a-city">City</Label><Input id="a-city" name="city" required autoComplete="address-level2" /></div>
      <div>
        <Label htmlFor="a-state">State</Label>
        <Select id="a-state" name="state" required defaultValue="">
          <option value="" disabled>Select state</option>
          {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </div>
      <div className="sm:col-span-2 space-y-2">
        {state.error && <Alert tone="error">{state.error}</Alert>}
        {state.ok && <Alert tone="success">Address saved.</Alert>}
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save address"}</Button>
      </div>
    </form>
  );
}

export function ReturnRequestForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(requestReturnAction, {});
  if (state.ok) return <Alert tone="success">Return requested. We&apos;ll contact you with next steps.</Alert>;
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-white p-4">
      <input type="hidden" name="orderId" value={orderId} />
      <div>
        <Label htmlFor="r-reason">Reason</Label>
        <Select id="r-reason" name="reason" required defaultValue="">
          <option value="" disabled>Choose a reason</option>
          <option>Damaged or leaking on arrival</option>
          <option>Wrong item received</option>
          <option>Item missing</option>
          <option>Other</option>
        </Select>
      </div>
      <div>
        <Label htmlFor="r-details">Details (optional)</Label>
        <Textarea id="r-details" name="details" maxLength={1000} />
      </div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Submitting…" : "Request return"}</Button>
    </form>
  );
}
