import { and, eq, sql } from "drizzle-orm";
import { randomToken } from "@/lib/crypto";
import { db, type DbOrTx } from "@/lib/db";
import { jobs, type Job } from "@/lib/db/schema";

export type JobType = "send_email" | "create_shipment" | "sync_shipment";

/**
 * Durable outbox. Enqueue inside the same transaction as the state change that requires the
 * side effect, so the job exists if and only if the change committed. Workers run from the
 * /api/jobs/run endpoint (scheduler) or the admin "Run jobs now" action — never in-memory only.
 */
export async function enqueueJob(
  tx: DbOrTx,
  type: JobType,
  payload: Record<string, unknown>,
  opts: { dedupeKey?: string; runAfter?: Date; maxAttempts?: number } = {},
) {
  await tx
    .insert(jobs)
    .values({
      type,
      payload,
      dedupeKey: opts.dedupeKey ?? null,
      runAfter: opts.runAfter ?? new Date(),
      maxAttempts: opts.maxAttempts ?? 8,
    })
    .onConflictDoNothing({ target: jobs.dedupeKey });
}

const STALE_LOCK_MINUTES = 10;

export async function claimJobs(limit: number, types?: JobType[]): Promise<Job[]> {
  const worker = `w_${randomToken(6)}`;
  const typeFilter = types?.length
    ? sql`AND type IN (${sql.join(
        types.map((t) => sql`${t}`),
        sql`, `,
      )})`
    : sql``;
  // Reclaim jobs whose worker died mid-run.
  await db()
    .update(jobs)
    .set({ status: "pending", lockedAt: null, lockedBy: null })
    .where(and(eq(jobs.status, "running"), sql`${jobs.lockedAt} < now() - make_interval(mins => ${STALE_LOCK_MINUTES})`));

  const res = await db().execute(sql`
    UPDATE jobs SET status = 'running', locked_at = now(), locked_by = ${worker}, attempts = attempts + 1, updated_at = now()
    WHERE id IN (
      SELECT id FROM jobs
      WHERE status = 'pending' AND run_after <= now() ${typeFilter}
      ORDER BY run_after
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`);
  const ids = (res.rows as { id: string }[]).map((r) => r.id);
  if (ids.length === 0) return [];
  return db().query.jobs.findMany({ where: (j, { inArray }) => inArray(j.id, ids) });
}

export async function completeJob(id: string) {
  await db()
    .update(jobs)
    .set({ status: "done", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null })
    .where(eq(jobs.id, id));
}

export function backoffMs(attempt: number) {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, attempt - 1));
}

export async function failJob(job: Job, error: unknown, opts: { retryable?: boolean } = {}) {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
  const dead = opts.retryable === false || job.attempts >= job.maxAttempts;
  await db()
    .update(jobs)
    .set({
      status: dead ? "dead" : "pending",
      lastError: message,
      lockedAt: null,
      lockedBy: null,
      runAfter: new Date(Date.now() + backoffMs(job.attempts)),
    })
    .where(eq(jobs.id, job.id));
}

/** Admin action: put a dead job back in the queue. */
export async function retryJob(id: string) {
  await db()
    .update(jobs)
    .set({ status: "pending", runAfter: new Date(), attempts: 0, lastError: null })
    .where(and(eq(jobs.id, id), sql`${jobs.status} IN ('dead','pending')`));
}
