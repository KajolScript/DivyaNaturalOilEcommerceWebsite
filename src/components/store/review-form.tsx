"use client";

import { useActionState } from "react";
import { submitReview, type ReviewState } from "@/app/(store)/products/[slug]/actions";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

export function ReviewForm({ productId }: { productId: string }) {
  const [state, action, pending] = useActionState<ReviewState, FormData>(submitReview, {});
  if (state.ok) return <Alert tone="success">Thanks! Your review will appear after moderation.</Alert>;
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-white p-4">
      <input type="hidden" name="productId" value={productId} />
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <div>
          <Label htmlFor="rating">Rating</Label>
          <Select id="rating" name="rating" defaultValue="5" required>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>{n} star{n > 1 ? "s" : ""}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="title">Title (optional)</Label>
          <Input id="title" name="title" maxLength={100} />
        </div>
      </div>
      <div>
        <Label htmlFor="body">Your review</Label>
        <Textarea id="body" name="body" required minLength={10} maxLength={2000} />
      </div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Button type="submit" disabled={pending}>{pending ? "Submitting…" : "Submit review"}</Button>
    </form>
  );
}
