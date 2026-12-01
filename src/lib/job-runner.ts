import { claimJobs, completeJob, failJob, type JobType } from "@/lib/jobs";
import { ConfigError } from "@/lib/env";
import { sendOrderEmail, type EmailKind } from "@/lib/orders/notify";
import { reconcilePendingPayments } from "@/lib/orders/payments";
import { processCreateShipment, queueActiveShipmentSyncs, syncShipment } from "@/lib/orders/shipments";
import { EmailError } from "@/lib/email/send";
import { ShippingError } from "@/lib/shipping/shiprocket";
import type { Job } from "@/lib/db/schema";

async function handle(job: Job) {
  const p = job.payload as Record<string, unknown>;
  switch (job.type as JobType) {
    case "send_email":
      return sendOrderEmail(p as { orderId: string; kind: EmailKind });
    case "create_shipment":
      return processCreateShipment(p as { orderId: string });
    case "sync_shipment":
      return syncShipment(p as { orderId: string });
    default:
      throw new ConfigError(`Unknown job type ${job.type}`);
  }
}

function retryable(err: unknown) {
  if (err instanceof ConfigError) return true; // fix config, then it succeeds on a later run
  if (err instanceof EmailError) return err.retryable;
  if (err instanceof ShippingError) return err.retryable || err.ambiguous || err.status === undefined;
  return true;
}

export async function runJobs(opts: { limit?: number; types?: JobType[] } = {}) {
  const jobs = await claimJobs(opts.limit ?? 20, opts.types);
  const result = { claimed: jobs.length, done: 0, failed: 0 };
  for (const job of jobs) {
    try {
      await handle(job);
      await completeJob(job.id);
      result.done++;
    } catch (err) {
      result.failed++;
      await failJob(job, err, { retryable: retryable(err) });
    }
  }
  return result;
}

/** One scheduled tick: reconcile payments, queue tracking polls, drain the outbox. */
export async function runMaintenance() {
  const payments = await reconcilePendingPayments();
  const syncsQueued = await queueActiveShipmentSyncs();
  const jobs = await runJobs({ limit: 50 });
  return { payments, syncsQueued, jobs };
}
