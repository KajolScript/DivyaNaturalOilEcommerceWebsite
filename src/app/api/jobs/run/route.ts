import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { runMaintenance } from "@/lib/job-runner";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Scheduler entry point (Vercel Cron sends "Authorization: Bearer $CRON_SECRET").
 * Reconciles payments, queues tracking polls and drains the durable job queue.
 */
async function handle(req: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  const header = req.headers.get("authorization") ?? "";
  if (!safeEqual(header, `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runMaintenance();
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
