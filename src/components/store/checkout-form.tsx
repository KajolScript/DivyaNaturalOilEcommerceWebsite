"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/card";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/input";
import { trackPurchase } from "@/lib/analytics";
import { formatINR } from "@/lib/money";
import { addressSchema, emailSchema, INDIAN_STATES } from "@/lib/validation";
import { useCart } from "@/stores/cart";

const formSchema = z.object({
  email: emailSchema,
  address: addressSchema,
  paymentMethod: z.enum(["online", "cod"]),
  couponCode: z.string().max(40).optional(),
  note: z.string().max(500).optional(),
  saveAddress: z.boolean().optional(),
});
type FormIn = z.input<typeof formSchema>;
type FormOut = z.output<typeof formSchema>;

type Quote = {
  totals: { subtotalPaise: number; discountPaise: number; shippingPaise: number; codFeePaise: number; taxPaise: number; totalPaise: number };
  serviceable: boolean;
  cod: { eligible: boolean; reason: string | null };
  courier: { name: string | null; estimatedDays: number | null } | null;
  couponCode: string | null;
};
type CheckoutResult = {
  orderNumber: string;
  trackingToken: string;
  totalPaise: number;
  status: string;
  paymentMethod: "online" | "cod";
  razorpay: { keyId: string; orderId: string; amount: number; currency: string; mock: boolean } | null;
};
type SavedAddress = { id: string; name: string; phone: string; line1: string; line2: string | null; landmark: string | null; city: string; state: string; pincode: string };

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, cb: (r: unknown) => void) => void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load the payment window. Check your connection and try again."));
    document.body.appendChild(s);
  });
}

const KEY_STORE = "dn-checkout-key";
function newKey() {
  return crypto.randomUUID();
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "Request failed");
  return j as T;
}

export function CheckoutForm({
  user,
  savedAddresses,
  storeName,
}: {
  user: { email: string; name: string | null } | null;
  savedAddresses: SavedAddress[];
  storeName: string;
}) {
  const router = useRouter();
  const lines = useCart((s) => s.lines);
  const clearCart = useCart((s) => s.clear);
  const [mounted, setMounted] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState<CheckoutResult | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | undefined>();
  const [idemKey, setIdemKey] = useState("");

  const items = useMemo(() => lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), [lines]);
  const cartSig = JSON.stringify(items);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- persisted cart is client-only
    setMounted(true);
  }, []);

  // One idempotency key per cart content; reused across retries of the same checkout.
  useEffect(() => {
    let key: string;
    try {
      const stored = JSON.parse(sessionStorage.getItem(KEY_STORE) ?? "null") as { sig: string; key: string } | null;
      if (stored && stored.sig === cartSig) key = stored.key;
      else {
        key = newKey();
        sessionStorage.setItem(KEY_STORE, JSON.stringify({ sig: cartSig, key }));
      }
    } catch {
      key = newKey();
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is client-only
    setIdemKey(key);
  }, [cartSig]);

  const rotateKey = () => {
    const key = newKey();
    setIdemKey(key);
    try {
      sessionStorage.setItem(KEY_STORE, JSON.stringify({ sig: cartSig, key }));
    } catch {
      /* ignore */
    }
    return key;
  };

  const first = savedAddresses[0];
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: user?.email ?? "",
      paymentMethod: "online",
      saveAddress: !!user && savedAddresses.length === 0,
      address: first
        ? { name: first.name, phone: first.phone, line1: first.line1, line2: first.line2 ?? "", landmark: first.landmark ?? "", city: first.city, state: first.state as FormIn["address"]["state"], pincode: first.pincode }
        : { name: user?.name ?? "", phone: "", line1: "", line2: "", landmark: "", city: "", state: undefined as unknown as FormIn["address"]["state"], pincode: "" },
    },
  });
  const pincode = useWatch({ control, name: "address.pincode" });
  const method = useWatch({ control, name: "paymentMethod" });

  const runQuote = useCallback(
    async (pin: string, pm: "online" | "cod", coupon?: string) => {
      if (!/^[1-9][0-9]{5}$/.test(pin) || items.length === 0) {
        setQuote(null);
        return;
      }
      setQuoting(true);
      setQuoteError(null);
      try {
        const q = await postJson<Quote>("/api/checkout/quote", { items, pincode: pin, paymentMethod: pm, couponCode: coupon });
        setQuote(q);
        if (pm === "cod" && !q.cod.eligible) setValue("paymentMethod", "online");
      } catch (err) {
        setQuote(null);
        setQuoteError((err as Error).message);
        if (coupon) setAppliedCoupon(undefined);
      } finally {
        setQuoting(false);
      }
    },
    [items, setValue],
  );

  useEffect(() => {
    const t = setTimeout(() => void runQuote(pincode ?? "", method ?? "online", appliedCoupon), 350);
    return () => clearTimeout(t);
  }, [pincode, method, appliedCoupon, runQuote]);

  const finish = (r: CheckoutResult) => {
    trackPurchase(r.orderNumber, r.totalPaise, lines.map((l) => ({ sku: l.variantId, quantity: l.quantity, pricePaise: l.pricePaise })));
    clearCart();
    try {
      sessionStorage.removeItem(KEY_STORE);
    } catch {
      /* ignore */
    }
    router.push(`/track/${r.trackingToken}?placed=1`);
  };

  const verify = async (payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }, r: CheckoutResult) => {
    const v = await postJson<{ status: string }>("/api/payments/razorpay/verify", payload);
    if (v.status === "paid" || v.status === "duplicate_payment") finish(r);
    else if (v.status === "failed") setSubmitError("Your payment was declined. You can try again.");
    else setSubmitError("We're waiting for confirmation from the bank. Check your order status in a minute — you won't be charged twice.");
  };

  const openPayment = async (r: CheckoutResult, email: string, phone: string, name: string) => {
    if (!r.razorpay) return;
    if (r.razorpay.mock) {
      setPending(r);
      return;
    }
    await loadRazorpay();
    const rzp = new window.Razorpay!({
      key: r.razorpay.keyId,
      order_id: r.razorpay.orderId,
      amount: r.razorpay.amount,
      currency: r.razorpay.currency,
      name: storeName,
      description: `Order ${r.orderNumber}`,
      prefill: { email, contact: phone, name },
      theme: { color: "#2F6B22" },
      handler: (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        setSubmitting(true);
        verify(resp, r)
          .catch((e) => setSubmitError((e as Error).message))
          .finally(() => setSubmitting(false));
      },
      modal: { ondismiss: () => setSubmitError("Payment was not completed. Your items are held for a few minutes — you can try again.") },
    });
    rzp.on("payment.failed", () => setSubmitError("Payment failed. Please try again or use another method."));
    rzp.open();
  };

  const onSubmit = async (data: FormOut) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const body = { ...data, couponCode: appliedCoupon, items, idempotencyKey: idemKey || rotateKey() };
      let r = await postJson<CheckoutResult>("/api/checkout", body);
      if (r.status === "payment_failed" || r.status === "cancelled") {
        // A previous attempt with this key was closed; start a fresh order.
        r = await postJson<CheckoutResult>("/api/checkout", { ...body, idempotencyKey: rotateKey() });
      }
      if (r.paymentMethod === "cod" || r.status === "confirmed") return finish(r);
      await openPayment(r, data.email, data.address.phone, data.address.name);
    } catch (err) {
      setSubmitError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const simulate = async (outcome: "success" | "failed") => {
    if (!pending?.razorpay) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const signed = await postJson<{ razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }>("/api/payments/mock", {
        razorpay_order_id: pending.razorpay.orderId,
        outcome,
      });
      await verify(signed, pending);
      if (outcome === "failed") setPending(null);
    } catch (err) {
      setSubmitError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!mounted) return <Skeleton className="h-96 w-full" />;
  if (lines.length === 0 && !pending) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-white p-10 text-center">
        <p className="font-display text-xl font-bold">Your cart is empty</p>
        <Button asChild className="mt-4"><Link href="/shop">Continue shopping</Link></Button>
      </div>
    );
  }

  const fieldProps = (name: string, err?: { message?: string }) => ({ "aria-invalid": !!err, "aria-describedby": err ? `${name}-err` : undefined });
  const a = errors.address;
  const subtotal = lines.reduce((s, l) => s + l.pricePaise * l.quantity, 0);

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-8 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-6">
        {!user && (
          <Alert tone="info">
            Checking out as a guest. <Link href="/login?next=/checkout" className="font-semibold underline">Sign in</Link> to use saved addresses and see order history.
          </Alert>
        )}
        <section className="rounded-2xl border border-line bg-white p-4 md:p-6" aria-labelledby="contact-h">
          <h2 id="contact-h" className="font-display text-xl font-bold">Contact</h2>
          <div className="mt-4">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" {...register("email")} {...fieldProps("email", errors.email)} />
            <FieldError id="email-err" message={errors.email?.message} />
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-white p-4 md:p-6" aria-labelledby="addr-h">
          <h2 id="addr-h" className="font-display text-xl font-bold">Delivery address</h2>
          {savedAddresses.length > 1 && (
            <div className="mt-4">
              <Label htmlFor="saved">Saved addresses</Label>
              <Select
                id="saved"
                defaultValue={first?.id}
                onChange={(e) => {
                  const s = savedAddresses.find((x) => x.id === e.target.value);
                  if (!s) return;
                  setValue("address", { name: s.name, phone: s.phone, line1: s.line1, line2: s.line2 ?? "", landmark: s.landmark ?? "", city: s.city, state: s.state as FormIn["address"]["state"], pincode: s.pincode }, { shouldValidate: true });
                }}
              >
                {savedAddresses.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {s.line1}, {s.city} {s.pincode}</option>
                ))}
              </Select>
            </div>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">Full name</Label>
              <Input id="name" autoComplete="name" {...register("address.name")} {...fieldProps("name", a?.name)} />
              <FieldError id="name-err" message={a?.name?.message} />
            </div>
            <div>
              <Label htmlFor="phone">Mobile number</Label>
              <Input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" {...register("address.phone")} {...fieldProps("phone", a?.phone)} />
              <FieldError id="phone-err" message={a?.phone?.message} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="line1">House / flat, street</Label>
              <Input id="line1" autoComplete="address-line1" {...register("address.line1")} {...fieldProps("line1", a?.line1)} />
              <FieldError id="line1-err" message={a?.line1?.message} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="line2">Area / locality (optional)</Label>
              <Input id="line2" autoComplete="address-line2" {...register("address.line2")} />
            </div>
            <div>
              <Label htmlFor="landmark">Landmark (optional)</Label>
              <Input id="landmark" {...register("address.landmark")} />
            </div>
            <div>
              <Label htmlFor="pincode">PIN code</Label>
              <Input id="pincode" inputMode="numeric" maxLength={6} autoComplete="postal-code" {...register("address.pincode")} {...fieldProps("pincode", a?.pincode)} />
              <FieldError id="pincode-err" message={a?.pincode?.message} />
            </div>
            <div>
              <Label htmlFor="city">City</Label>
              <Input id="city" autoComplete="address-level2" {...register("address.city")} {...fieldProps("city", a?.city)} />
              <FieldError id="city-err" message={a?.city?.message} />
            </div>
            <div>
              <Label htmlFor="state">State</Label>
              <Select id="state" autoComplete="address-level1" defaultValue="" {...register("address.state")} {...fieldProps("state", a?.state)}>
                <option value="" disabled>Select state</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
              <FieldError id="state-err" message={a?.state?.message} />
            </div>
          </div>
          {user && (
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5 accent-brand-700" {...register("saveAddress")} /> Save this address to my account
            </label>
          )}
          <div className="mt-4">
            <Label htmlFor="note">Delivery note (optional)</Label>
            <Textarea id="note" maxLength={500} {...register("note")} />
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-white p-4 md:p-6" aria-labelledby="pay-h">
          <h2 id="pay-h" className="font-display text-xl font-bold">Payment</h2>
          <fieldset className="mt-4 space-y-3">
            <legend className="sr-only">Payment method</legend>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50">
              <input type="radio" value="online" className="mt-1 h-5 w-5 accent-brand-700" {...register("paymentMethod")} />
              <span>
                <span className="font-semibold">Pay online</span>
                <span className="block text-sm text-muted">UPI, cards, net banking and wallets via Razorpay</span>
              </span>
            </label>
            <label className={`flex items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50 ${quote?.cod.eligible ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
              <input type="radio" value="cod" className="mt-1 h-5 w-5 accent-brand-700" disabled={!quote?.cod.eligible} {...register("paymentMethod")} />
              <span>
                <span className="font-semibold">Cash on delivery</span>
                <span className="block text-sm text-muted">
                  {quote ? (quote.cod.eligible ? `Extra COD fee may apply` : quote.cod.reason) : "Enter your PIN code to check availability"}
                </span>
              </span>
            </label>
          </fieldset>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
        <section className="rounded-2xl border border-line bg-white p-4" aria-labelledby="sum-h">
          <h2 id="sum-h" className="font-display text-xl font-bold">Order summary</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-2">
                <span>{l.productName} · {l.variantName} × {l.quantity}</span>
                <span className="shrink-0">{formatINR(l.pricePaise * l.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            <Label htmlFor="coupon" className="sr-only">Coupon code</Label>
            <Input id="coupon" placeholder="Coupon code" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} maxLength={40} />
            <Button type="button" variant="outline" disabled={!couponInput || !quote} onClick={() => setAppliedCoupon(couponInput.trim() || undefined)}>Apply</Button>
          </div>
          {appliedCoupon && quote?.couponCode && (
            <p className="mt-1 text-sm text-brand-800">
              {quote.couponCode} applied.{" "}
              <button type="button" className="underline" onClick={() => { setAppliedCoupon(undefined); setCouponInput(""); }}>Remove</button>
            </p>
          )}
          <div aria-live="polite" className="mt-4">
            {quoting && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Updating totals…</p>}
            {quoteError && <Alert tone="error">{quoteError}</Alert>}
            {quote && !quote.serviceable && <Alert tone="error">Sorry, we don&apos;t deliver to this PIN code yet.</Alert>}
            {quote ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(quote.totals.subtotalPaise)}</dd></div>
                {quote.totals.discountPaise > 0 && <div className="flex justify-between text-brand-800"><dt>Discount</dt><dd>−{formatINR(quote.totals.discountPaise)}</dd></div>}
                <div className="flex justify-between"><dt>Shipping</dt><dd>{quote.totals.shippingPaise === 0 ? "Free" : formatINR(quote.totals.shippingPaise)}</dd></div>
                {quote.totals.codFeePaise > 0 && <div className="flex justify-between"><dt>COD fee</dt><dd>{formatINR(quote.totals.codFeePaise)}</dd></div>}
                <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>Total</dt><dd>{formatINR(quote.totals.totalPaise)}</dd></div>
                <p className="text-xs text-muted">Includes GST of {formatINR(quote.totals.taxPaise)}.{quote.courier?.estimatedDays ? ` Estimated delivery in ${quote.courier.estimatedDays} days.` : ""}</p>
              </dl>
            ) : (
              <p className="text-sm text-muted">Subtotal {formatINR(subtotal)}. Enter your PIN code for shipping and total.</p>
            )}
          </div>
          {submitError && <Alert tone="error" className="mt-4">{submitError}</Alert>}
          <Button type="submit" size="lg" className="mt-4 w-full" disabled={submitting || !quote?.serviceable || quoting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
            {method === "cod" ? "Place order (COD)" : "Pay securely"}
          </Button>
          <p className="mt-2 text-center text-xs text-muted">
            By placing the order you agree to our <Link href="/policies/terms" className="underline">terms</Link> and <Link href="/policies/refund" className="underline">refund policy</Link>.
          </p>
        </section>

        {pending?.razorpay?.mock && (
          <section className="rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50 p-4" aria-labelledby="mock-h">
            <h2 id="mock-h" className="font-bold text-amber-900">TEST MODE payment</h2>
            <p className="mt-1 text-sm text-amber-900">
              Payments are running against the local mock gateway (PAYMENTS_MODE=mock). No money moves. Order {pending.orderNumber}, {formatINR(pending.totalPaise)}.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => simulate("success")} disabled={submitting}>Simulate successful payment</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => simulate("failed")} disabled={submitting}>Simulate failed payment</Button>
            </div>
          </section>
        )}
      </aside>
    </form>
  );
}
