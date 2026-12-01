import { asc, inArray } from "drizzle-orm";
import { createStaffAction, resetStaffPasswordAction, updateStaffAction } from "@/app/admin/team-actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { ADMIN_ONLY, requireStaffPage } from "@/lib/authz";
import { DEFAULT_STAFF_PERMISSIONS, PERMISSIONS } from "@/lib/authz-pure";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

function PermissionBoxes({ selected }: { selected: string[] }) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <legend className="mb-1 text-xs font-semibold text-muted">Staff access (ignored for admins, who can do everything)</legend>
      {PERMISSIONS.map((p) => (
        <label key={p.key} className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="permissions" value={p.key} defaultChecked={selected.includes(p.key)} className="mt-1" />
          <span><span className="font-medium">{p.label}</span><span className="block text-xs text-muted">{p.description}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireStaffPage(ADMIN_ONLY);
  const [sp, team] = await Promise.all([searchParams, db().select().from(users).where(inArray(users.role, ["admin", "staff"])).orderBy(asc(users.email))]);
  return (
    <>
      <PageHeader title="Team" />
      <Flash sp={sp} />
      <p className="mb-4 text-sm text-muted">Refunds, store settings and team management are always admin-only.</p>
      <div className="space-y-4">
        {team.map((u) => (
          <Panel key={u.id}>
            <p className="mb-3 flex flex-wrap items-center gap-2">
              <span className="font-semibold">{u.name ?? u.email}</span>
              <span className="text-sm text-muted">{u.email}</span>
              <Badge tone={u.role === "admin" ? "blue" : "gray"}>{u.role}</Badge>
              {!u.isActive && <Badge tone="red">disabled</Badge>}
              {u.id === me.id && <Badge>you</Badge>}
            </p>
            {u.id !== me.id && (
              <>
                <form action={updateStaffAction} className="space-y-3">
                  <input type="hidden" name="userId" value={u.id} />
                  <input type="hidden" name="returnTo" value="/admin/team" />
                  <div className="flex flex-wrap items-center gap-3">
                    <select name="role" defaultValue={u.role} aria-label="Role" className={`${inputCls} w-32`}><option value="staff">Staff</option><option value="admin">Admin</option></select>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={u.isActive} /> Can sign in</label>
                  </div>
                  <PermissionBoxes selected={u.permissions ?? DEFAULT_STAFF_PERMISSIONS} />
                  <Button type="submit" size="sm">Save access</Button>
                </form>
                <form action={resetStaffPasswordAction} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                  <input type="hidden" name="userId" value={u.id} />
                  <input type="hidden" name="returnTo" value="/admin/team" />
                  <input name="password" type="password" required minLength={12} autoComplete="new-password" placeholder="New temporary password (12+)" aria-label="New temporary password" className={`${inputCls} max-w-xs`} />
                  <Button type="submit" size="sm" variant="outline">Reset password</Button>
                </form>
              </>
            )}
          </Panel>
        ))}
      </div>
      <Panel title="Add a team member" className="mt-6">
        <form action={createStaffAction} className="space-y-3">
          <input type="hidden" name="returnTo" value="/admin/team" />
          <div className="grid gap-2 md:grid-cols-4">
            <input name="name" required minLength={2} placeholder="Name" aria-label="Name" className={inputCls} />
            <input name="email" type="email" required placeholder="Email" aria-label="Email" className={inputCls} />
            <input name="password" type="password" required minLength={12} autoComplete="new-password" placeholder="Temporary password (12+)" aria-label="Temporary password" className={inputCls} />
            <select name="role" defaultValue="staff" aria-label="Role" className={inputCls}><option value="staff">Staff</option><option value="admin">Admin</option></select>
          </div>
          <PermissionBoxes selected={DEFAULT_STAFF_PERMISSIONS} />
          <Button type="submit">Add team member</Button>
        </form>
      </Panel>
    </>
  );
}
