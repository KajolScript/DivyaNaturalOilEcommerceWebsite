import { requirePermissionPage } from "@/lib/authz";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { markMessageHandledAction, setUserActiveAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Panel, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { db } from "@/lib/db";
import { contactMessages, orders, users } from "@/lib/db/schema";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export default async function AdminCustomers({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  await requirePermissionPage("customers");
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 80);
  const t = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const [list, msgs] = await Promise.all([
    db()
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
        orders: sql<number>`count(${orders.id})::int`,
        spent: sql<number>`coalesce(sum(case when ${orders.paymentStatus} in ('paid','cod_collected') then ${orders.totalPaise} else 0 end),0)::int`,
      })
      .from(users)
      .leftJoin(orders, eq(orders.userId, users.id))
      .where(t ? or(ilike(users.email, t), ilike(users.name, t)) : undefined)
      .groupBy(users.id)
      .orderBy(desc(users.createdAt))
      .limit(100),
    db().select().from(contactMessages).orderBy(desc(contactMessages.createdAt)).limit(30),
  ]);
  return (
    <>
      <PageHeader title="Customers" />
      <Flash sp={sp} />
      <form method="get" className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search customers" className={`${inputCls} max-w-xs`} />
        <Button size="sm" type="submit">Search</Button>
      </form>
      <Table>
        <thead><tr><th>Customer</th><th>Role</th><th>Joined</th><th className="text-right">Orders</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
        <tbody>
          {list.map((u) => (
            <tr key={u.id}>
              <td>{u.name ?? "—"}<br /><span className="text-xs text-muted">{u.email}</span></td>
              <td><Badge tone={u.role === "customer" ? "gray" : "blue"}>{u.role}</Badge></td>
              <td className="text-xs">{formatDate(u.createdAt)}</td>
              <td className="text-right">{u.orders}</td>
              <td className="text-right">{formatINR(u.spent)}</td>
              <td>
                <form action={setUserActiveAction} className="flex items-center gap-2">
                  <input type="hidden" name="userId" value={u.id} />
                  <input type="hidden" name="returnTo" value="/admin/customers" />
                  <input type="hidden" name="active" value={u.isActive ? "false" : "true"} />
                  <span className="text-xs">{u.isActive ? "Active" : "Disabled"}</span>
                  <Button size="sm" variant="ghost" type="submit">{u.isActive ? "Disable" : "Enable"}</Button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-2 text-xs text-muted">Guest orders are listed on the Orders page. Admin/staff accounts are created with the bootstrap script only.</p>
      <Panel title="Contact messages" className="mt-8">
        <ul className="divide-y divide-line text-sm">
          {msgs.map((m) => (
            <li key={m.id} className={`py-3 ${m.handled ? "opacity-60" : ""}`}>
              <p className="font-semibold">{m.name} · <a href={`mailto:${m.email}`} className="underline">{m.email}</a>{m.phone && ` · ${m.phone}`} <span className="text-xs font-normal text-muted">{formatDate(m.createdAt, true)}</span></p>
              <p className="mt-1 whitespace-pre-line">{m.message}</p>
              {!m.handled && (
                <form action={markMessageHandledAction} className="mt-1">
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="returnTo" value="/admin/customers" />
                  <button type="submit" className="text-xs text-brand-700 underline">Mark handled</button>
                </form>
              )}
            </li>
          ))}
          {msgs.length === 0 && <li className="py-3 text-muted">No messages</li>}
        </ul>
      </Panel>
    </>
  );
}
