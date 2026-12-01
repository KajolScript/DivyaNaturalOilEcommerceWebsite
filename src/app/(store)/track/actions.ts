"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { trackingTokenFor } from "@/lib/orders/notify";
import { clientIp, rateLimit, RateLimitError } from "@/lib/rate-limit";
import { emailSchema } from "@/lib/validation";

const schema = z.object({ orderNumber: z.string().trim().toUpperCase().regex(/^DN[0-9A-Z]{6,20}$/, "Enter the order number from your confirmation"), email: emailSchema });

export type LookupState = { error?: string };

/** Order lookup requires both the order number and the email used at checkout. */
export async function lookupOrder(_prev: LookupState, form: FormData): Promise<LookupState> {
  const parsed = schema.safeParse({ orderNumber: form.get("orderNumber"), email: form.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    await rateLimit("track-lookup", clientIp(await headers()), 10, 900);
  } catch (e) {
    if (e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
  const o = await db().query.orders.findFirst({ where: and(eq(orders.orderNumber, parsed.data.orderNumber), eq(orders.email, parsed.data.email)) });
  if (!o) return { error: "We couldn't find an order with those details." };
  redirect(`/track/${trackingTokenFor(o.id)}`);
}
