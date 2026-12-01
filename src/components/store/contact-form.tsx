"use client";

import { useActionState } from "react";
import { sendContact, type ContactState } from "@/app/(store)/contact/actions";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(sendContact, {});
  if (state.ok) return <Alert tone="success">Thanks — your message has been received. We&apos;ll get back to you soon.</Alert>;
  return (
    <form action={action} className="space-y-4 rounded-2xl border border-line bg-white p-6">
      <div className="hidden" aria-hidden>
        <label>Company <input name="company" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label htmlFor="c-name">Name</Label><Input id="c-name" name="name" required autoComplete="name" /></div>
        <div><Label htmlFor="c-email">Email</Label><Input id="c-email" name="email" type="email" required autoComplete="email" /></div>
      </div>
      <div><Label htmlFor="c-phone">Phone (optional)</Label><Input id="c-phone" name="phone" type="tel" autoComplete="tel" /></div>
      <div><Label htmlFor="c-msg">Message</Label><Textarea id="c-msg" name="message" required minLength={10} maxLength={2000} /></div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send message"}</Button>
    </form>
  );
}
