"use server";

import { z } from "zod";
import { signOut } from "@/lib/auth";
import { ADMIN_ONLY, STAFF } from "@/lib/authz";
import { PERMISSION_KEYS } from "@/lib/authz-pure";
import { changeOwnPassword, createStaff, resetStaffPassword, updateStaff } from "@/lib/staff";
import { rateLimit } from "@/lib/rate-limit";
import { emailSchema } from "@/lib/validation";
import { redirect } from "next/navigation";
import { adminAction } from "./_lib";

const role = z.enum(["admin", "staff"]);
const perms = (form: FormData) => z.array(z.enum(PERMISSION_KEYS)).parse(form.getAll("permissions"));

const _createStaff = adminAction(ADMIN_ONLY, async (form, user) => {
  const d = z.object({ name: z.string().trim().min(2).max(80), email: emailSchema, role, password: z.string() }).parse(Object.fromEntries(form));
  await createStaff({ ...d, permissions: perms(form) }, user.id);
  return "Team member added. Share the temporary password privately and ask them to change it.";
}, "/admin/team");
export async function createStaffAction(form: FormData) { return _createStaff(form); }

const _updateStaff = adminAction(ADMIN_ONLY, async (form, user) => {
  const d = z.object({ userId: z.string().uuid(), role }).parse(Object.fromEntries(form));
  await updateStaff(d.userId, { role: d.role, permissions: perms(form), isActive: form.get("isActive") === "on" }, user.id);
  return "Access updated";
}, "/admin/team");
export async function updateStaffAction(form: FormData) { return _updateStaff(form); }

const _resetPassword = adminAction(ADMIN_ONLY, async (form, user) => {
  const d = z.object({ userId: z.string().uuid(), password: z.string() }).parse(Object.fromEntries(form));
  await resetStaffPassword(d.userId, d.password, user.id);
  return "Password reset. Their existing sessions are signed out.";
}, "/admin/team");
export async function resetStaffPasswordAction(form: FormData) { return _resetPassword(form); }

const _changePassword = adminAction(STAFF, async (form, user) => {
  const d = z.object({ current: z.string().max(128), next: z.string().max(128), confirm: z.string().max(128) }).parse(Object.fromEntries(form));
  if (d.next !== d.confirm) throw new Error("New passwords don't match");
  await rateLimit("password-change", user.id, 8, 900);
  await changeOwnPassword(user.id, d.current, d.next);
  // This session is now stale; sign out so the user logs in with the new password.
  await signOut({ redirect: false });
  redirect("/login?next=/admin");
}, "/admin/my-password");
export async function changePasswordAction(form: FormData) { return _changePassword(form); }
