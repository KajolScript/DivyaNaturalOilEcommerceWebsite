import { saveSettingsAction } from "@/app/admin/actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { defaultPolicy, POLICY_SLUGS, POLICY_TITLES } from "@/content/policies";
import { ADMIN_ONLY, requireStaffPage } from "@/lib/authz";
import { paiseToRupeeString } from "@/lib/money";
import { getSettings } from "@/lib/settings";

function F({ name, label, value, hint, type = "text" }: { name: string; label: string; value: string | number; hint?: string; type?: string }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={name} name={name} type={type} defaultValue={value} className={inputCls} />
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export default async function AdminSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaffPage(ADMIN_ONLY);
  const [sp, s] = await Promise.all([searchParams, getSettings()]);
  return (
    <>
      <PageHeader title="Settings" />
      <Flash sp={sp} />
      <form action={saveSettingsAction} className="space-y-6">
        <input type="hidden" name="returnTo" value="/admin/settings" />
        <Panel title="Store identity">
          <div className="grid gap-4 md:grid-cols-2">
            <F name="storeName" label="Store name" value={s.storeName} />
            <F name="tagline" label="Tagline" value={s.tagline} />
            <F name="legalName" label="Legal business name" value={s.legalName} hint="Shown on invoices and policies" />
            <F name="gstin" label="GSTIN" value={s.gstin} />
            <F name="fssaiLicense" label="FSSAI licence no." value={s.fssaiLicense} />
            <F name="stateName" label="Registered state" value={s.stateName} hint="Used for CGST/SGST vs IGST on invoices" />
            <F name="stateCode" label="GST state code" value={s.stateCode} />
            <F name="invoicePrefix" label="Invoice prefix" value={s.invoicePrefix} />
            <div className="md:col-span-2">
              <label htmlFor="registeredAddress" className="mb-1 block text-sm font-medium">Registered address</label>
              <textarea id="registeredAddress" name="registeredAddress" rows={3} defaultValue={s.registeredAddress} className={`${inputCls} h-auto py-2`} />
            </div>
          </div>
        </Panel>
        <Panel title="Customer contact">
          <div className="grid gap-4 md:grid-cols-2">
            <F name="supportEmail" label="Support email" value={s.supportEmail} type="email" />
            <F name="supportPhone" label="Support phone" value={s.supportPhone} />
            <F name="whatsappNumber" label="WhatsApp number" value={s.whatsappNumber} hint="Digits with country code, e.g. 91XXXXXXXXXX" />
            <F name="supportHours" label="Support hours" value={s.supportHours} />
          </div>
        </Panel>
        <Panel title="Shipping, COD & checkout">
          <div className="grid gap-4 md:grid-cols-3">
            <F name="pickupPincode" label="Pickup PIN code" value={s.pickupPincode} hint="Must match your Shiprocket pickup location" />
            <F name="shippingFlat" label="Flat shipping ₹" value={paiseToRupeeString(s.shippingFlatPaise)} />
            <F name="freeShippingThreshold" label="Free shipping above ₹ (0 = never)" value={paiseToRupeeString(s.freeShippingThresholdPaise)} />
            <F name="packagingWeightGrams" label="Packaging weight g" value={s.packagingWeightGrams} type="number" />
            <F name="reservationMinutes" label="Stock hold for online payment (min)" value={s.reservationMinutes} type="number" />
            <F name="returnWindowDays" label="Return window (days)" value={s.returnWindowDays} type="number" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="codEnabled" defaultChecked={s.codEnabled} /> Offer cash on delivery</label>
            <F name="codFee" label="COD fee ₹" value={paiseToRupeeString(s.codFeePaise)} />
            <F name="codMaxOrder" label="COD max order ₹ (0 = no limit)" value={paiseToRupeeString(s.codMaxOrderPaise)} />
          </div>
        </Panel>
        <Panel title="Analytics (optional, consent-gated)">
          <div className="grid gap-4 md:grid-cols-2">
            <F name="ga4Id" label="GA4 measurement ID" value={s.analytics.ga4Id} hint="G-XXXXXXX" />
            <F name="metaPixelId" label="Meta Pixel ID" value={s.analytics.metaPixelId} />
          </div>
        </Panel>
        <Panel title="Policies">
          <p className="mb-3 text-sm text-muted">Leave blank to use the draft template (shown with a “draft” banner). Format: “## Heading”, “- bullet”, blank line between paragraphs.</p>
          <div className="space-y-4">
            {POLICY_SLUGS.map((slug) => (
              <div key={slug}>
                <label htmlFor={`policy_${slug}`} className="mb-1 block text-sm font-medium">{POLICY_TITLES[slug]}</label>
                <textarea id={`policy_${slug}`} name={`policy_${slug}`} rows={8} defaultValue={s.policies[slug]} placeholder={defaultPolicy(slug, s)} className={`${inputCls} h-auto py-2 font-mono text-xs`} />
              </div>
            ))}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="policiesReviewed" defaultChecked={s.policiesReviewed} /> Policies have been reviewed and approved (removes draft banner)</label>
          </div>
        </Panel>
        <Button type="submit" size="lg">Save settings</Button>
      </form>
    </>
  );
}
