import { CheckCircle2, Package } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/store/auto-refresh";
import { Alert, Badge } from "@/components/ui/card";
import { formatINR } from "@/lib/money";
import { getPublicTracking } from "@/lib/orders/manage";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Order status", robots: { index: false, follow: false }, referrer: "no-referrer" };

const STEPS = [
  { key: "confirmed", label: "Confirmed" },
  { key: "packed", label: "Packed" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
] as const;

export default async function TrackTokenPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ placed?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const t = await getPublicTracking(token);
  if (!t) notFound();
  const stepIndex = STEPS.findIndex((s) => s.key === t.status);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      {sp.placed === "1" && t.status !== "pending_payment" && (
        <Alert tone="success" className="mb-6 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          <span>Thank you! Your order is placed. A confirmation email is on its way. Bookmark this page to track your order.</span>
        </Alert>
      )}
      {t.status === "pending_payment" && (
        <Alert tone="warn" className="mb-6"><AutoRefresh />We haven&apos;t received payment confirmation yet. If you completed the payment, this page will update shortly.</Alert>
      )}
      <h1 className="font-display text-3xl font-bold text-brand-800">Order {t.orderNumber}</h1>
      <p className="mt-1 text-sm text-muted">
        Placed {formatDate(t.placedAt, true)} · {t.paymentMethod === "cod" ? "Cash on delivery" : "Paid online"} · {formatINR(t.totalPaise)} · Delivering to {t.deliveryCity}
      </p>
      <p className="mt-3"><Badge tone={["cancelled", "payment_failed", "rto"].includes(t.status) ? "red" : "brand"}>{t.statusLabel}</Badge></p>

      {stepIndex >= 0 && (
        <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Order progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="text-center" aria-current={i === stepIndex ? "step" : undefined}>
              <span className={`mx-auto block h-2 rounded-full ${i <= stepIndex ? "bg-brand-700" : "bg-stone-200"}`} />
              <span className={`mt-2 block text-xs font-semibold ${i <= stepIndex ? "text-brand-800" : "text-muted"}`}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <section className="mt-8 rounded-2xl border border-line bg-white p-4" aria-labelledby="items-h">
        <h2 id="items-h" className="font-display text-xl font-bold">Items</h2>
        <ul className="mt-2 divide-y divide-line text-sm">
          {t.items.map((i, idx) => (
            <li key={idx} className="flex justify-between py-2">
              <span>{i.productName} · {i.variantName}</span>
              <span>× {i.quantity}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-white p-4" aria-labelledby="ship-h">
        <h2 id="ship-h" className="flex items-center gap-2 font-display text-xl font-bold"><Package className="h-5 w-5 text-brand-700" aria-hidden /> Shipment</h2>
        {!t.shipment ? (
          <p className="mt-2 text-sm text-muted">Your order will be packed and handed to a courier soon.</p>
        ) : (
          <>
            <p className="mt-2 text-sm">
              <strong>{t.shipment.statusLabel}</strong>
              {t.shipment.courierName && <> · {t.shipment.courierName}</>}
              {t.shipment.awb && <> · AWB {t.shipment.awb}</>}
              {t.shipment.etd && <> · Expected by {formatDate(t.shipment.etd)}</>}
            </p>
            {t.shipment.events.length > 0 && (
              <ol className="mt-4 space-y-3 border-l-2 border-brand-200 pl-4">
                {[...t.shipment.events].reverse().map((e, i) => (
                  <li key={i} className="text-sm">
                    <p className="font-semibold">{e.providerStatus}</p>
                    <p className="text-muted">{formatDate(e.occurredAt, true)}{e.location ? ` · ${e.location}` : ""}</p>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>
      <p className="mt-6 text-sm text-muted">
        Need help? <Link href="/contact" className="font-semibold text-brand-700 underline">Contact us</Link> with your order number.
      </p>
    </div>
  );
}
