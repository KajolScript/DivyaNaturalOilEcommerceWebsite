import { includedTax, type Paise } from "@/lib/money";
import type { StoreSettings } from "@/lib/settings";

export type PricedLineInput = {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  hsnCode: string | null;
  unitPricePaise: Paise;
  mrpPaise: Paise;
  taxRateBps: number;
  weightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  quantity: number;
};

export type CouponRule = {
  id: string;
  code: string;
  type: "percent" | "flat";
  value: number;
  minSubtotalPaise: number;
  maxDiscountPaise: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
};

export type CouponCheck = { ok: true; discountPaise: Paise } | { ok: false; reason: string };

export function evaluateCoupon(c: CouponRule, subtotalPaise: Paise, now = new Date()): CouponCheck {
  if (!c.isActive) return { ok: false, reason: "This coupon is not active." };
  if (c.startsAt && now < c.startsAt) return { ok: false, reason: "This coupon is not active yet." };
  if (c.endsAt && now > c.endsAt) return { ok: false, reason: "This coupon has expired." };
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit)
    return { ok: false, reason: "This coupon has reached its usage limit." };
  if (subtotalPaise < c.minSubtotalPaise) return { ok: false, reason: "Order value is below the coupon minimum." };
  let discount = c.type === "percent" ? Math.floor((subtotalPaise * c.value) / 100) : c.value;
  if (c.maxDiscountPaise !== null) discount = Math.min(discount, c.maxDiscountPaise);
  discount = Math.min(discount, subtotalPaise);
  if (discount <= 0) return { ok: false, reason: "This coupon does not apply to your cart." };
  return { ok: true, discountPaise: discount };
}

export type PricedLine = PricedLineInput & { lineTotalPaise: Paise; discountSharePaise: Paise; taxPaise: Paise };

export type Totals = {
  lines: PricedLine[];
  subtotalPaise: Paise;
  discountPaise: Paise;
  shippingPaise: Paise;
  codFeePaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
  itemsWeightGrams: number;
  packedWeightGrams: number;
};

export function shippingChargeFor(subtotalAfterDiscount: Paise, s: StoreSettings): Paise {
  if (s.freeShippingThresholdPaise > 0 && subtotalAfterDiscount >= s.freeShippingThresholdPaise) return 0;
  return s.shippingFlatPaise;
}

/**
 * Deterministic order pricing. The server is the only place this runs for real orders;
 * the browser only ever displays the numbers returned by the server.
 */
export function priceOrder(
  input: PricedLineInput[],
  s: StoreSettings,
  opts: { discountPaise?: Paise; paymentMethod?: "online" | "cod" } = {},
): Totals {
  if (input.length === 0) throw new Error("Cart is empty");
  const lines = input.map((l) => {
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 50) throw new Error("Invalid quantity");
    return { ...l, lineTotalPaise: l.unitPricePaise * l.quantity, discountSharePaise: 0, taxPaise: 0 };
  });
  const subtotalPaise = lines.reduce((a, l) => a + l.lineTotalPaise, 0);
  const discountPaise = Math.min(opts.discountPaise ?? 0, subtotalPaise);

  // Allocate the discount across lines proportionally; the last line absorbs rounding.
  let allocated = 0;
  lines.forEach((l, i) => {
    const share =
      i === lines.length - 1
        ? discountPaise - allocated
        : Math.floor((discountPaise * l.lineTotalPaise) / Math.max(subtotalPaise, 1));
    l.discountSharePaise = share;
    allocated += share;
    l.taxPaise = includedTax(l.lineTotalPaise - share, l.taxRateBps);
  });

  const afterDiscount = subtotalPaise - discountPaise;
  const shippingPaise = shippingChargeFor(afterDiscount, s);
  const codFeePaise = opts.paymentMethod === "cod" ? s.codFeePaise : 0;
  const itemsWeightGrams = lines.reduce((a, l) => a + l.weightGrams * l.quantity, 0);
  return {
    lines,
    subtotalPaise,
    discountPaise,
    shippingPaise,
    codFeePaise,
    taxPaise: lines.reduce((a, l) => a + l.taxPaise, 0),
    totalPaise: afterDiscount + shippingPaise + codFeePaise,
    itemsWeightGrams,
    packedWeightGrams: itemsWeightGrams + s.packagingWeightGrams,
  };
}

/** Rough parcel box: widest footprint, stacked heights. Admin can override when packing. */
export function parcelDimensions(lines: Pick<PricedLineInput, "lengthCm" | "breadthCm" | "heightCm" | "quantity">[]) {
  const length = Math.max(...lines.map((l) => l.lengthCm));
  const breadth = Math.max(...lines.map((l) => l.breadthCm));
  const height = Math.min(
    120,
    lines.reduce((a, l) => a + l.heightCm * l.quantity, 0),
  );
  return { lengthCm: length, breadthCm: breadth, heightCm: Math.max(height, 1) };
}

export function codEligibility(s: StoreSettings, totalPaise: Paise, courierCod: boolean) {
  if (!s.codEnabled) return { eligible: false, reason: "Cash on delivery is not offered at the moment." };
  if (!courierCod) return { eligible: false, reason: "Cash on delivery is not available for this PIN code." };
  if (s.codMaxOrderPaise > 0 && totalPaise > s.codMaxOrderPaise)
    return { eligible: false, reason: "Order value exceeds the cash on delivery limit." };
  return { eligible: true as const, reason: null };
}
