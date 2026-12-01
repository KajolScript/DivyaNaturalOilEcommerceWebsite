import "server-only";
import { redirect, unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { AuthzError, requirePermission, requireRole, type Permission, type Role } from "@/lib/authz";
import type { User } from "@/lib/db/schema";

function safeReturn(to: FormDataEntryValue | null, fallback: string) {
  const s = typeof to === "string" ? to : "";
  return s.startsWith("/admin") && !s.includes("//") ? s.split("?")[0]! : fallback;
}

function withFlash(path: string, key: "ok" | "error", msg: string) {
  return `${path}?${key}=${encodeURIComponent(msg.slice(0, 200))}`;
}

/**
 * Wraps an admin server action: enforces role server-side, converts expected failures into a
 * flash message on the originating page, and never leaks stack traces to the browser.
 */
export function adminAction(access: Role[] | Permission, fn: (form: FormData, user: User) => Promise<string | { to: string; msg: string } | void>, fallback = "/admin") {
  return async (form: FormData) => {
    let user: User;
    try {
      user = typeof access === "string" ? await requirePermission(access) : await requireRole(access);
    } catch (e) {
      if (e instanceof AuthzError) redirect(e.status === 401 ? "/login?next=/admin" : "/access-denied");
      throw e;
    }
    const back = safeReturn(form.get("returnTo"), fallback);
    let target: string;
    try {
      const r = await fn(form, user);
      target = typeof r === "object" && r ? withFlash(safeReturn(r.to, back), "ok", r.msg) : withFlash(back, "ok", r || "Saved");
    } catch (e) {
      unstable_rethrow(e); // let redirect()/notFound() inside actions work
      const msg =
        e instanceof ZodError
          ? (e.issues[0] ? `${e.issues[0].path.join(".")}: ${e.issues[0].message}` : "Invalid input")
          : e instanceof Error && e.name !== "Error"
            ? e.message
            : e instanceof Error && /violates|duplicate key/.test(e.message)
              ? "That conflicts with existing data (duplicate or constraint)."
              : e instanceof Error
                ? e.message
                : "Action failed";
      if (!(e instanceof ZodError)) console.error(`[admin-action] ${e instanceof Error ? e.name : "error"}`);
      target = withFlash(back, "error", msg);
    }
    redirect(target);
  };
}
