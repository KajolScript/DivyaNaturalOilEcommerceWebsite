import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/utils";

/** Single-series daily revenue columns: one hue, zero baseline, per-bar tooltip. The table below is the text view. */
export function SalesChart({ data }: { data: { day: string; total: number; orders: number }[] }) {
  const max = Math.max(...data.map((d) => d.total), 0);
  if (max === 0) return <p className="py-8 text-center text-sm text-muted">No sales in this period.</p>;
  return (
    <figure>
      <p className="text-xs text-muted" aria-hidden>{formatINR(max, { whole: true })} (highest day)</p>
      <div className="mt-1 flex h-48 items-end gap-0.5 border-b border-line" role="img" aria-label={`Daily sales from ${data[0]!.day} to ${data.at(-1)!.day}. Highest day ${formatINR(max)}. Full figures are in the table below.`}>
        {data.map((d, i) => (
          <div key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
            <div className="w-full max-w-6 rounded-t bg-brand-600 group-hover:bg-brand-800" style={{ height: d.total ? `max(2px, ${(d.total / max) * 100}%)` : 0 }} />
            <div className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg border border-line bg-white px-2 py-1 text-xs text-ink shadow-md group-hover:block ${i < data.length / 3 ? "left-0" : i > (data.length * 2) / 3 ? "right-0" : ""}`}>
              <strong>{formatINR(d.total)}</strong> · {d.orders} order{d.orders === 1 ? "" : "s"}
              <br />
              <span className="text-muted">{formatDate(`${d.day}T12:00:00+05:30`)}</span>
            </div>
          </div>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between text-xs text-muted">
        <span>{formatDate(`${data[0]!.day}T12:00:00+05:30`)}</span>
        <span>{formatDate(`${data.at(-1)!.day}T12:00:00+05:30`)}</span>
      </figcaption>
    </figure>
  );
}
