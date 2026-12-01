"use server";

import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/lib/auth";
import { hashPassword } from "@/lib/auth-password";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { clientIp, rateLimit, RateLimitError } from "@/lib/rate-limit";
import { loginSchema, registerSchema } from "@/lib/validation";

export type AuthState = { error?: string };

function safeNext(next: FormDataEntryValue | null) {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : "/account";
}

export async function loginAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = loginSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password." };
  try {
    await rateLimit("login-ip", clientIp(await headers()), 30, 900);
    await signIn("credentials", { ...parsed.data, redirectTo: safeNext(form.get("next")) });
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message };
    if (err instanceof AuthError) return { error: "Incorrect email or password." };
    throw err; // NEXT_REDIRECT must propagate
  }
  return {};
}

export async function registerAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = registerSchema.safeParse({ name: form.get("name"), email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  try {
    await rateLimit("register", clientIp(await headers()), 5, 3600);
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message };
    throw err;
  }
  const { name, email, password } = parsed.data;
  const exists = await db().query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
  if (exists) return { error: "An account with this email already exists. Try signing in." };
  // Public sign-up always creates customers; admins/staff are created only by scripts/create-admin.ts.
  await db().insert(users).values({ name, email, passwordHash: await hashPassword(password), role: "customer" }).onConflictDoNothing();
  try {
    await signIn("credentials", { email, password, redirectTo: safeNext(form.get("next")) });
  } catch (err) {
    if (err instanceof AuthError) return { error: "Account created. Please sign in." };
    throw err;
  }
  return {};
}

export async function logoutAction() {
  await signOut({ redirectTo: "/" });
}
