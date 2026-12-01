"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/authz";
import { db } from "@/lib/db";
import { orderItems, orders, reviews } from "@/lib/db/schema";
import { rateLimit, RateLimitError } from "@/lib/rate-limit";
import { reviewSchema } from "@/lib/validation";

export type ReviewState = { ok?: boolean; error?: string };

export async function submitReview(_prev: ReviewState, form: FormData): Promise<ReviewState> {
  const user = await currentUser();
  if (!user) return { error: "Please sign in to write a review." };
  const parsed = reviewSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your review." };
  try {
    await rateLimit("review", user.id, 5, 3600);
  } catch (e) {
    if (e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
  const purchased = await db()
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.userId, user.id), eq(orderItems.productId, parsed.data.productId), inArray(orders.status, ["delivered", "returned"])))
    .limit(1);
  const r = await db()
    .insert(reviews)
    .values({
      productId: parsed.data.productId,
      userId: user.id,
      rating: parsed.data.rating,
      title: parsed.data.title || null,
      body: parsed.data.body,
      verifiedPurchase: purchased.length > 0,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning({ id: reviews.id });
  if (r.length === 0) return { error: "You have already reviewed this product." };
  revalidatePath("/products/[slug]", "page");
  return { ok: true };
}
