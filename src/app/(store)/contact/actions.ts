"use server";

import { headers } from "next/headers";
import { db } from "@/lib/db";
import { contactMessages } from "@/lib/db/schema";
import { clientIp, rateLimit, RateLimitError } from "@/lib/rate-limit";
import { contactSchema } from "@/lib/validation";

export type ContactState = { ok?: boolean; error?: string };

/** Stores the message for the admin inbox (Admin → Customers → Messages). */
export async function sendContact(_prev: ContactState, form: FormData): Promise<ContactState> {
  if (form.get("company")) return { ok: true }; // honeypot field: silently drop bots
  const parsed = contactSchema.safeParse({ name: form.get("name"), email: form.get("email"), phone: form.get("phone") || undefined, message: form.get("message") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    await rateLimit("contact", clientIp(await headers()), 5, 3600);
  } catch (e) {
    if (e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
  await db().insert(contactMessages).values({ ...parsed.data, phone: parsed.data.phone || null });
  return { ok: true };
}
