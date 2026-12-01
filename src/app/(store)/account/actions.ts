"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/authz";
import { db } from "@/lib/db";
import { addresses } from "@/lib/db/schema";
import { OrderActionError, requestReturn } from "@/lib/orders/manage";
import { getSettings } from "@/lib/settings";
import { addressSchema } from "@/lib/validation";

export type FormState = { ok?: boolean; error?: string };
const ANY_USER = ["customer", "staff", "admin"] as const;

export async function addAddress(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireRole([...ANY_USER]);
  const parsed = addressSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const count = await db().$count(addresses, eq(addresses.userId, user.id));
  if (count >= 10) return { error: "You can save up to 10 addresses." };
  await db().insert(addresses).values({ ...parsed.data, line2: parsed.data.line2 || null, landmark: parsed.data.landmark || null, userId: user.id, isDefault: count === 0 });
  revalidatePath("/account/addresses");
  return { ok: true };
}

export async function deleteAddress(form: FormData) {
  const user = await requireRole([...ANY_USER]);
  const id = z.string().uuid().parse(form.get("id"));
  await db().delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, user.id)));
  revalidatePath("/account/addresses");
}

export async function makeDefaultAddress(form: FormData) {
  const user = await requireRole([...ANY_USER]);
  const id = z.string().uuid().parse(form.get("id"));
  await db().transaction(async (tx) => {
    await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
    await tx.update(addresses).set({ isDefault: true }).where(and(eq(addresses.id, id), eq(addresses.userId, user.id)));
  });
  revalidatePath("/account/addresses");
}

const returnSchema = z.object({ orderId: z.string().uuid(), reason: z.string().trim().min(3).max(200), details: z.string().trim().max(1000).optional() });

export async function requestReturnAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireRole([...ANY_USER]);
  const parsed = returnSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    const s = await getSettings();
    await requestReturn(parsed.data.orderId, user.id, parsed.data.reason, parsed.data.details, s.returnWindowDays);
  } catch (e) {
    if (e instanceof OrderActionError) return { error: e.message };
    throw e;
  }
  revalidatePath(`/account/orders/${parsed.data.orderId}`);
  return { ok: true };
}
