import { requirePermissionPage } from "@/lib/authz";
import { desc, inArray, ne } from "drizzle-orm";
import { reconcileNowAction, reprocessWebhookAction, retryJobAction, runJobsNowAction } from "@/app/admin/actions";
import { Flash, PageHeader, Panel, StatusBadge, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { jobs, webhookEvents } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/utils";

export default async function AdminOperations({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("orders");
  const sp = await searchParams;
  const e = env();
  const [openJobs, hooks] = await Promise.all([
    db().select().from(jobs).where(ne(jobs.status, "done")).orderBy(desc(jobs.updatedAt)).limit(50),
    db().select().from(webhookEvents).where(inArray(webhookEvents.status, ["failed", "received"])).orderBy(desc(webhookEvents.receivedAt)).limit(50),
  ]);
  const modes = [
    ["Payments", e.PAYMENTS_MODE],
    ["Shipping", e.SHIPPING_MODE],
    ["Email", e.EMAIL_MODE],
    ["Uploads", e.UPLOADS_MODE],
  ];
  return (
    <>
      <PageHeader title="Jobs & webhooks">
        <form action={runJobsNowAction}><input type="hidden" name="returnTo" value="/admin/operations" /><Button size="sm" type="submit">Run jobs now</Button></form>
        <form action={reconcileNowAction}><input type="hidden" name="returnTo" value="/admin/operations" /><Button size="sm" variant="outline" type="submit">Reconcile payments now</Button></form>
      </PageHeader>
      <Flash sp={sp} />
      <Panel title="Integration modes" className="mb-6">
        <ul className="flex flex-wrap gap-4 text-sm">
          {modes.map(([k, v]) => <li key={k}>{k}: <strong className={v === "mock" ? "text-amber-800" : ""}>{v}</strong></li>)}
          <li>App env: <strong>{e.appEnv}</strong></li>
        </ul>
        <p className="mt-2 text-xs text-muted">The scheduler calls /api/jobs/run (see README). These buttons run the same work on demand.</p>
      </Panel>
      <h2 className="mb-2 font-semibold">Pending / failed jobs</h2>
      <Table>
        <thead><tr><th>Type</th><th>Status</th><th>Attempts</th><th>Next run</th><th>Last error</th><th /></tr></thead>
        <tbody>
          {openJobs.map((j) => (
            <tr key={j.id}>
              <td>{j.type}<br /><span className="text-xs text-muted">{String((j.payload as { orderId?: string }).orderId ?? "")}</span></td>
              <td><StatusBadge value={j.status} /></td>
              <td>{j.attempts}/{j.maxAttempts}</td>
              <td className="text-xs">{formatDate(j.runAfter, true)}</td>
              <td className="max-w-xs text-xs text-red-800">{j.lastError}</td>
              <td>
                {j.status !== "running" && (
                  <form action={retryJobAction}><input type="hidden" name="jobId" value={j.id} /><input type="hidden" name="returnTo" value="/admin/operations" /><Button size="sm" variant="outline" type="submit">Retry now</Button></form>
                )}
              </td>
            </tr>
          ))}
          {openJobs.length === 0 && <tr><td colSpan={6} className="text-center text-muted">Queue is empty</td></tr>}
        </tbody>
      </Table>
      <h2 className="mb-2 mt-8 font-semibold">Unprocessed webhooks</h2>
      <Table>
        <thead><tr><th>Provider</th><th>Event</th><th>Status</th><th>Received</th><th>Error</th><th /></tr></thead>
        <tbody>
          {hooks.map((h) => (
            <tr key={h.id}>
              <td>{h.provider}</td><td>{h.eventType}</td><td><StatusBadge value={h.status} /></td>
              <td className="text-xs">{formatDate(h.receivedAt, true)}</td>
              <td className="max-w-xs text-xs text-red-800">{h.error}</td>
              <td><form action={reprocessWebhookAction}><input type="hidden" name="webhookId" value={h.id} /><input type="hidden" name="returnTo" value="/admin/operations" /><Button size="sm" variant="outline" type="submit">Reprocess</Button></form></td>
            </tr>
          ))}
          {hooks.length === 0 && <tr><td colSpan={6} className="text-center text-muted">All webhooks processed</td></tr>}
        </tbody>
      </Table>
    </>
  );
}
