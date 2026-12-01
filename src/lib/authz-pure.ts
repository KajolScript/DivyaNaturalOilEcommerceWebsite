import type { User } from "@/lib/db/schema";

export type Role = User["role"];

/** Areas that can be granted to staff. Settings, staff management and refunds are admin-only. */
export const PERMISSIONS = [
  { key: "orders", label: "Orders", description: "View, pack, ship, cancel orders; returns; jobs" },
  { key: "catalog", label: "Products", description: "Products, variants, prices, categories, images, CSV import" },
  { key: "inventory", label: "Stock", description: "View and adjust stock" },
  { key: "customers", label: "Customers", description: "Customer list and contact messages" },
  { key: "marketing", label: "Marketing", description: "Coupons and review moderation" },
  { key: "reports", label: "Reports", description: "Sales, product and GST reports and downloads" },
  { key: "content", label: "Website content", description: "Home page text, banner and recipes" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key) as [Permission, ...Permission[]];
/** Applied to staff accounts that have no explicit list. */
export const DEFAULT_STAFF_PERMISSIONS: Permission[] = ["orders", "inventory", "customers"];

/** Pure role check (unit-tested); the DB-backed guards live in lib/authz.ts. */
export function hasRole(user: Pick<User, "role" | "isActive"> | null, roles: Role[]) {
  return !!user && user.isActive && roles.includes(user.role);
}

export function can(user: Pick<User, "role" | "isActive" | "permissions"> | null, permission: Permission) {
  if (!user || !user.isActive) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;
  return (user.permissions ?? DEFAULT_STAFF_PERMISSIONS).includes(permission);
}
