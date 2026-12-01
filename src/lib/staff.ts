import { and, eq, ne, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth-password";
import type { Permission } from "@/lib/authz-pure";
import { db, type DbOrTx } from "@/lib/db";
import { users } from "@/lib/db/schema";

export class StaffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaffError";
  }
}

export const MIN_STAFF_PASSWORD = 12;
function checkPassword(password: string) {
  if (password.length < MIN_STAFF_PASSWORD || password.length > 128) throw new StaffError(`Password must be ${MIN_STAFF_PASSWORD}–128 characters`);
}

async function assertAnotherAdmin(tx: DbOrTx, userId: string) {
  const n = await tx.$count(users, and(eq(users.role, "admin"), eq(users.isActive, true), ne(users.id, userId)));
  if (n === 0) throw new StaffError("At least one other active admin is required");
}

/** Admin creates a staff/admin login. An existing customer with that email is upgraded with a new password. */
export async function createStaff(input: { name: string; email: string; role: "admin" | "staff"; permissions: Permission[]; password: string }, actorId: string) {
  checkPassword(input.password);
  const passwordHash = await hashPassword(input.password);
  const values = { name: input.name, role: input.role, permissions: input.role === "staff" ? input.permissions : null, passwordHash, isActive: true };
  const existing = await db().query.users.findFirst({ where: sql`lower(${users.email}) = ${input.email}` });
  let id: string;
  if (existing) {
    if (existing.role !== "customer") throw new StaffError("That email already has a team account");
    await db().update(users).set({ ...values, sessionVersion: existing.sessionVersion + 1 }).where(eq(users.id, existing.id));
    id = existing.id;
  } else {
    const [u] = await db().insert(users).values({ ...values, email: input.email }).returning({ id: users.id });
    id = u!.id;
  }
  await audit({ action: "staff.created", entityType: "user", entityId: id, actorUserId: actorId, data: { role: input.role, permissions: input.permissions } });
  return id;
}

export async function updateStaff(userId: string, input: { role: "admin" | "staff"; permissions: Permission[]; isActive: boolean }, actorId: string) {
  if (userId === actorId) throw new StaffError("You can't change your own role or access");
  await db().transaction(async (tx) => {
    const target = await tx.query.users.findFirst({ where: eq(users.id, userId) });
    if (!target || target.role === "customer") throw new StaffError("Team member not found");
    if (target.role === "admin" && (input.role !== "admin" || !input.isActive)) await assertAnotherAdmin(tx, userId);
    await tx.update(users).set({ role: input.role, permissions: input.role === "staff" ? input.permissions : null, isActive: input.isActive }).where(eq(users.id, userId));
    await audit({ action: "staff.updated", entityType: "user", entityId: userId, actorUserId: actorId, data: input }, tx);
  });
}

export async function resetStaffPassword(userId: string, password: string, actorId: string) {
  checkPassword(password);
  const target = await db().query.users.findFirst({ where: eq(users.id, userId) });
  if (!target || target.role === "customer") throw new StaffError("Team member not found");
  if (userId === actorId) throw new StaffError("Use 'My password' to change your own password");
  await db().update(users).set({ passwordHash: await hashPassword(password), sessionVersion: target.sessionVersion + 1 }).where(eq(users.id, userId));
  await audit({ action: "staff.password_reset", entityType: "user", entityId: userId, actorUserId: actorId });
}

/** Change your own password; requires the current one and signs out every existing session. */
export async function changeOwnPassword(userId: string, current: string, next: string) {
  checkPassword(next);
  const u = await db().query.users.findFirst({ where: eq(users.id, userId) });
  if (!u?.passwordHash || !(await bcrypt.compare(current, u.passwordHash))) throw new StaffError("Current password is incorrect");
  if (current === next) throw new StaffError("Choose a different password");
  await db().update(users).set({ passwordHash: await hashPassword(next), sessionVersion: u.sessionVersion + 1 }).where(eq(users.id, userId));
  await audit({ action: "user.password_changed", entityType: "user", entityId: userId, actorUserId: userId });
}
