import { requirePermissionPage } from "@/lib/authz";
import { desc } from "drizzle-orm";
import { saveCouponAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { coupons, type Coupon } from "@/lib/db/schema";
import { paiseToRupeeString } from "@/lib/money";

const istDate = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10) : "");

function L({ f, t, id }: { f: string; t: string; id: string }) {
  return <label htmlFor={`${f}-${id}`} className="mb-1 block text-xs text-muted">{t}</label>;
}

function CouponForm({ c }: { c?: Coupon }) {
  const id = c?.id ?? "new";
  return (
    <form action={saveCouponAction} className="grid grid-cols-2 gap-2 border-t border-line py-3 md:grid-cols-6">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div><L id={id} f="code" t="Code" /><input id={`code-${id}`} name="code" required defaultValue={c?.code} className={inputCls} /></div>
      <div><L id={id} f="type" t="Type" /><select id={`type-${id}`} name="type" defaultValue={c?.type ?? "percent"} className={inputCls}><option value="percent">% off</option><option value="flat">₹ off</option></select></div>
      <div><L id={id} f="value" t="Value (% or ₹)" /><input id={`value-${id}`} name="value" required defaultValue={c ? (c.type === "percent" ? String(c.value) : paiseToRupeeString(c.value)) : ""} className={inputCls} /></div>
      <div><L id={id} f="minSubtotal" t="Min order ₹" /><input id={`minSubtotal-${id}`} name="minSubtotal" defaultValue={c ? paiseToRupeeString(c.minSubtotalPaise) : "0"} className={inputCls} /></div>
      <div><L id={id} f="maxDiscount" t="Max discount ₹" /><input id={`maxDiscount-${id}`} name="maxDiscount" defaultValue={c?.maxDiscountPaise ? paiseToRupeeString(c.maxDiscountPaise) : ""} className={inputCls} /></div>
      <div><L id={id} f="usageLimit" t={`Usage limit (used ${c?.usedCount ?? 0})`} /><input id={`usageLimit-${id}`} name="usageLimit" type="number" min={1} defaultValue={c?.usageLimit ?? ""} className={inputCls} /></div>
      <div><L id={id} f="startsAt" t="Starts" /><input id={`startsAt-${id}`} name="startsAt" type="date" defaultValue={istDate(c?.startsAt ?? null)} className={inputCls} /></div>
      <div><L id={id} f="endsAt" t="Ends" /><input id={`endsAt-${id}`} name="endsAt" type="date" defaultValue={istDate(c?.endsAt ?? null)} className={inputCls} /></div>
      <div className="col-span-2"><L id={id} f="description" t="Description" /><input id={`description-${id}`} name="description" defaultValue={c?.description ?? ""} className={inputCls} /></div>
      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={c?.isActive ?? true} /> Active</label>
      <div className="flex items-end"><Button type="submit" size="sm">{c ? "Save" : "Create"}</Button></div>
    </form>
  );
}

export default async function AdminCoupons({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("marketing");
  const [sp, list] = await Promise.all([searchParams, db().select().from(coupons).orderBy(desc(coupons.createdAt))]);
  return (
    <>
      <PageHeader title="Coupons" />
      <Flash sp={sp} />
      <Panel>
        {list.map((c) => <CouponForm key={c.id} c={c} />)}
        <p className="pt-3 text-sm font-semibold">New coupon</p>
        <CouponForm />
      </Panel>
    </>
  );
}
