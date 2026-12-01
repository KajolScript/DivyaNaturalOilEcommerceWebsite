import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { users, type User } from "@/lib/db/schema";

import { hasRole, type Role } from "@/lib/authz-pure";

export { hasRole, type Role };

export class AuthzError extends Error {
  constructor(public status: 401 | 403, message = status === 401 ? "Sign in required" : "Not allowed") {
    super(message);
    this.name = "AuthzError";
  }
}

/** Current user loaded fresh from the DB (role / active flag are never trusted from the JWT). */
export async function currentUser(): Promise<User | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await db().query.users.findFirst({ where: eq(users.id, id) });
  return user && user.isActive ? user : null;
}


/** For server actions / route handlers: throws AuthzError. */
export async function requireRole(roles: Role[]) {
  const user = await currentUser();
  if (!user) throw new AuthzError(401);
  if (!hasRole(user, roles)) throw new AuthzError(403);
  return user;
}

export const STAFF: Role[] = ["admin", "staff"];
export const ADMIN_ONLY: Role[] = ["admin"];

/** For pages: redirects instead of throwing. */
export async function requireStaffPage(roles: Role[] = STAFF) {
  const user = await currentUser();
  if (!user) redirect("/login?next=/admin");
  if (!hasRole(user, roles)) redirect("/access-denied");
  return user;
}

export async function requireUserPage(next = "/account") {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}
