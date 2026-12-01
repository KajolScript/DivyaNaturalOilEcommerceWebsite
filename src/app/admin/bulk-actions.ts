"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { can, requirePermission } from "@/lib/authz";
import { applyBulkEdits, importProducts, type BulkEdit, type ImportResult } from "@/lib/bulk";
import { runJobs } from "@/lib/job-runner";
import { rupeesToPaise } from "@/lib/money";
import { markPacked } from "@/lib/orders/shipments";
import { rateLimit } from "@/lib/rate-limit";
import { adminAction } from "./_lib";

const MAX_BYTES = 500_000;

export type ImportState = { result?: ImportResult; error?: string };

export async function importCsvAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const user = await requirePermission("catalog");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file" };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 500 KB" };
  try {
    await rateLimit("csv-import", user.id, 30, 600);
    const result = await importProducts(await file.text(), { actorId: user.id, dryRun: form.get("mode") !== "apply", canStock: can(user, "inventory") });
    if (result.applied) revalidatePath("/shop");
    return { result };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Import failed" };
  }
}

const _bulkEdit = adminAction("catalog", async (form, user) => {
  const ids = z.array(z.string().uuid()).max(500).parse(form.getAll("variantId"));
  const edits: BulkEdit[] = [];
  for (const id of ids) {
    const field = (k: string) => ({ now: String(form.get(`${k}_${id}`) ?? "").trim(), was: String(form.get(`orig_${k}_${id}`) ?? "") });
    const edit: BulkEdit = { variantId: id };
    for (const [key, target] of [["price", "pricePaise"], ["mrp", "mrpPaise"]] as const) {
      const f = field(key);
      if (f.now !== f.was) edit[target] = rupeesToPaise(f.now);
    }
    const stock = field("stock");
    if (stock.was !== "" && stock.now !== stock.was) edit.stockDelta = z.coerce.number().int().min(0).max(1_000_000).parse(stock.now) - Number(stock.was);
    if (edit.pricePaise !== undefined || edit.mrpPaise !== undefined || edit.stockDelta) edits.push(edit);
  }
  if (!edits.length) return "Nothing changed";
  await applyBulkEdits(edits, user.id, can(user, "inventory"));
  revalidatePath("/shop");
  return `Updated ${edits.length} pack size${edits.length === 1 ? "" : "s"}`;
}, "/admin/bulk");
export async function bulkEditAction(form: FormData) { return _bulkEdit(form); }

const _bulkPack = adminAction("orders", async (form, user) => {
  const ids = z.array(z.string().uuid()).min(1, "Select at least one order").max(50, "Select up to 50 orders").parse(form.getAll("ids"));
  let packed = 0;
  let skipped = 0;
  for (const id of ids) {
    try {
      await markPacked(id, user.id);
      packed++;
    } catch (e) {
      if (!(e instanceof Error) || e.name !== "ShipmentFlowError") throw e;
      skipped++;
    }
  }
  // Shipments are created by the durable queue; anything not finished here is retried later.
  const jobs = packed ? await runJobs({ types: ["create_shipment"], limit: 10 }) : null;
  if (!packed) redirect(`/admin/orders?error=${encodeURIComponent("None of the selected orders can be packed (they must be confirmed and paid, or COD).")}`);
  return `Packed ${packed} order${packed === 1 ? "" : "s"}${skipped ? `, skipped ${skipped} not ready` : ""}${jobs?.failed ? `; ${jobs.failed} shipment(s) need retry` : ""}`;
}, "/admin/orders");
export async function bulkPackAction(form: FormData) { return _bulkPack(form); }
