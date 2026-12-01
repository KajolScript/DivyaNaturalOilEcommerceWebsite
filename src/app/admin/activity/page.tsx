import { and, desc, eq, ilike, type SQL } from "drizzle-orm";
import Link from "next/link";
import { inputCls, PageHeader, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { ADMIN_ONLY, requireStaffPage } from "@/lib/authz";
import { db } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import { formatDate } from "@/lib/utils";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireStaffPage(ADMIN_ONLY);
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 60);
  const page = Math.max(1, Number(sp.page) || 1);
  const conds: SQL[] = [];
  if (q) conds.push(ilike(auditLogs.action, `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`));
  const rows = await db()
    .select({ log: auditLogs, email: users.email })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(auditLogs.createdAt))
    .limit(51)
    .offset((page - 1) * 50);
  const qs = (p: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader title="Activity log" />
      <form method="get" className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Filter by action, e.g. order, refund, staff" aria-label="Filter by action" className={`${inputCls} max-w-sm`} />
        <Button type="submit" size="sm">Filter</Button>
      </form>
      <Table>
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th><th>Details</th></tr></thead>
        <tbody>
          {rows.slice(0, 50).map(({ log, email }) => (
            <tr key={log.id}>
              <td className="whitespace-nowrap text-xs">{formatDate(log.createdAt, true)}</td>
              <td className="text-xs">{email ?? log.actorType}</td>
              <td>{log.action}</td>
              <td className="text-xs">{log.entityType === "order" && log.entityId ? <Link href={`/admin/orders/${log.entityId}`} className="text-brand-700 underline">order</Link> : log.entityType}</td>
              <td className="max-w-md break-words font-mono text-xs text-muted">{log.data ? JSON.stringify(log.data).slice(0, 200) : ""}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="text-center text-muted">No activity</td></tr>}
        </tbody>
      </Table>
      <div className="mt-4 flex gap-3 text-sm">
        {page > 1 && <Link href={qs(page - 1)} className="text-brand-700 underline">← Newer</Link>}
        {rows.length > 50 && <Link href={qs(page + 1)} className="text-brand-700 underline">Older →</Link>}
      </div>
    </>
  );
}
