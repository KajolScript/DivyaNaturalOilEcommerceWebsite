/** All money is integer paise. Never use floating point for amounts. */
export type Paise = number;

export function assertPaise(value: number, label = "amount"): asserts value is Paise {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer (paise)`);
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatINR(paise: Paise, opts: { whole?: boolean } = {}) {
  const rupees = paise / 100;
  if (opts.whole && paise % 100 === 0) return inrWhole.format(rupees);
  return inr.format(rupees);
}

/** Parses a rupee string like "249.50" into paise without float error. */
export function rupeesToPaise(input: string | number): Paise {
  const s = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error("Invalid rupee amount");
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function paiseToRupeeString(paise: Paise) {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

/** GST included in a tax-inclusive amount, rounded half-up to the paisa. */
export function includedTax(grossPaise: Paise, rateBps: number): Paise {
  if (rateBps <= 0) return 0;
  return Math.round((grossPaise * rateBps) / (10_000 + rateBps));
}

export function discountPercent(pricePaise: Paise, mrpPaise: Paise) {
  if (mrpPaise <= 0 || pricePaise >= mrpPaise) return 0;
  return Math.floor(((mrpPaise - pricePaise) * 100) / mrpPaise);
}
