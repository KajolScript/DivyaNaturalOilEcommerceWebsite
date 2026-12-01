import { formatINR } from "@/lib/money";
import type { StoreSettings } from "@/lib/settings";

export const POLICY_SLUGS = ["privacy", "terms", "shipping", "refund"] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

export const POLICY_TITLES: Record<PolicySlug, string> = {
  privacy: "Privacy Policy",
  terms: "Terms & Conditions",
  shipping: "Shipping Policy",
  refund: "Returns & Refund Policy",
};

/**
 * DRAFT templates used until the owner saves reviewed text in Admin → Settings. They are
 * intentionally generic and pull business identity only from settings (never invented).
 * Have them reviewed by a qualified professional before launch.
 */
export function defaultPolicy(slug: PolicySlug, s: StoreSettings): string {
  const name = s.legalName || s.storeName;
  const contact = [s.supportEmail && `email ${s.supportEmail}`, s.supportPhone && `phone ${s.supportPhone}`].filter(Boolean).join(" or ") || "the contact page";
  switch (slug) {
    case "privacy":
      return `## What we collect
- Contact and delivery details you enter at checkout (name, email, mobile number, address).
- Order history, and account details if you create an account.
- Payment is processed by Razorpay; we do not store card, UPI or bank credentials.

## How we use it
- To process, ship and support your orders, and to send order and delivery updates.
- Delivery details are shared with our shipping partner only to deliver your order.

## Analytics
- Optional analytics cookies are used only if you allow them, and no personal details are sent to analytics providers.

## Your choices
- You can ask us to access, correct or delete your personal data by contacting ${name} via ${contact}.`;
    case "terms":
      return `## About these terms
These terms govern purchases from ${name}. By placing an order you agree to them.

## Products and prices
- Prices are in Indian Rupees and include applicable GST unless stated otherwise.
- Product images are representative; refer to the pack label for statutory information.

## Orders
- An order is confirmed once payment is verified, or once a cash-on-delivery order is accepted.
- We may cancel an order if an item becomes unavailable; any amount paid will be refunded.

## Contact
Questions about these terms: ${contact}.`;
    case "shipping":
      return `## Delivery
- We ship to serviceable PIN codes in India through our courier partners. Check your PIN code on the cart or checkout page.
- Shipping: ${s.shippingFlatPaise === 0 ? "free" : formatINR(s.shippingFlatPaise)} per order${s.freeShippingThresholdPaise > 0 ? `, free above ${formatINR(s.freeShippingThresholdPaise)}` : ""}.
${s.codEnabled ? `- Cash on delivery is available on eligible PIN codes${s.codFeePaise > 0 ? ` with a fee of ${formatINR(s.codFeePaise)}` : ""}.` : "- Cash on delivery is currently not offered."}

## Tracking
- You receive a private tracking link by email once your order is confirmed.

## Delays
- Estimated delivery dates come from the courier and may change due to weather, holidays or local restrictions.`;
    case "refund":
      return `## Returns
- If your order arrives damaged, leaking or incorrect, request a return within ${s.returnWindowDays} days of delivery from your account or by contacting us via ${contact}.
- Please keep the original packaging and share photos of the issue.

## Refunds
- Approved refunds for online payments go back to the original payment method. Bank processing times vary.
- Cash-on-delivery refunds are made by bank transfer after verification.

## Cancellations
- Orders can be cancelled before they are shipped by contacting us.`;
  }
}

/** Minimal, safe renderer: "## " headings, "- " bullet items, blank-line paragraphs. No HTML. */
export type PolicyBlock = { type: "h2"; text: string } | { type: "p"; text: string } | { type: "ul"; items: string[] };
export function parsePolicy(text: string): PolicyBlock[] {
  const blocks: PolicyBlock[] = [];
  let list: string[] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("- ")) {
      list ??= [];
      list.push(line.slice(2));
      continue;
    }
    if (list) {
      blocks.push({ type: "ul", items: list });
      list = null;
    }
    if (!line) continue;
    if (line.startsWith("## ")) blocks.push({ type: "h2", text: line.slice(3) });
    else blocks.push({ type: "p", text: line });
  }
  if (list) blocks.push({ type: "ul", items: list });
  return blocks;
}
