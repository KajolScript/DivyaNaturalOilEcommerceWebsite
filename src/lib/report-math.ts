/** Pure report helpers (unit-tested). Report dates are calendar days in India (IST). */
export type Range = { from: string; to: string; start: Date; end: Date };

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 366;
export const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
const startOfIstDay = (day: string) => new Date(`${day}T00:00:00+05:30`);
const isDay = (s: string | null | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(startOfIstDay(s).getTime()) && istDay(startOfIstDay(s)) === s;

/** Defaults to the last 30 days; swaps reversed dates and caps the span at one year. */
export function parseRange(from?: string | null, to?: string | null, now = new Date()): Range {
  let t = isDay(to) ? to : istDay(now);
  let f = isDay(from) ? from : istDay(new Date(startOfIstDay(t).getTime() - 29 * DAY));
  if (f > t) [f, t] = [t, f];
  if ((startOfIstDay(t).getTime() - startOfIstDay(f).getTime()) / DAY >= MAX_RANGE_DAYS)
    f = istDay(new Date(startOfIstDay(t).getTime() - (MAX_RANGE_DAYS - 1) * DAY));
  return { from: f, to: t, start: startOfIstDay(f), end: new Date(startOfIstDay(t).getTime() + DAY) };
}

export function daysIn(r: Range) {
  const out: string[] = [];
  for (let t = r.start.getTime(); t < r.end.getTime(); t += DAY) out.push(istDay(new Date(t)));
  return out;
}

export type GstLine = { orderId: string; hsn: string | null; rateBps: number; lineTotalPaise: number; taxPaise: number; quantity: number; shipState: string };
export type GstOrder = { subtotalPaise: number; discountPaise: number };
export type GstRow = { hsn: string; rateBps: number; supply: "intra" | "inter" | "unknown"; quantity: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; taxPaise: number };

/**
 * GST on goods grouped by HSN, rate and supply type. Each order's discount is allocated across its
 * lines proportionally (the same rule checkout uses). Shipping and COD charges are not included.
 */
export function gstSummary(lines: GstLine[], orderTotals: Map<string, GstOrder>, sellerState: string): GstRow[] {
  const byOrder = new Map<string, GstLine[]>();
  for (const l of lines) byOrder.set(l.orderId, [...(byOrder.get(l.orderId) ?? []), l]);
  const rows = new Map<string, GstRow>();
  for (const [orderId, ls] of byOrder) {
    const o = orderTotals.get(orderId)!;
    let allocated = 0;
    ls.forEach((l, i) => {
      const share = i === ls.length - 1 ? o.discountPaise - allocated : Math.floor((o.discountPaise * l.lineTotalPaise) / Math.max(o.subtotalPaise, 1));
      allocated += share;
      const supply = !sellerState ? "unknown" : l.shipState.toLowerCase() === sellerState.toLowerCase() ? "intra" : "inter";
      const key = `${l.hsn ?? ""}|${l.rateBps}|${supply}`;
      const row = rows.get(key) ?? { hsn: l.hsn ?? "—", rateBps: l.rateBps, supply, quantity: 0, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0 };
      row.quantity += l.quantity;
      row.taxablePaise += l.lineTotalPaise - share - l.taxPaise;
      row.taxPaise += l.taxPaise;
      if (supply === "intra") {
        const half = Math.floor(l.taxPaise / 2);
        row.cgstPaise += half;
        row.sgstPaise += l.taxPaise - half;
      } else if (supply === "inter") row.igstPaise += l.taxPaise;
      rows.set(key, row);
    });
  }
  return [...rows.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rateBps - b.rateBps || a.supply.localeCompare(b.supply));
}
