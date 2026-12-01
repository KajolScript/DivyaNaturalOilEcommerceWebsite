import type { User } from "@/lib/db/schema";

export type Role = User["role"];

/** Pure role check (unit-tested); the DB-backed guards live in lib/authz.ts. */
export function hasRole(user: Pick<User, "role" | "isActive"> | null, roles: Role[]) {
  return !!user && user.isActive && roles.includes(user.role);
}
