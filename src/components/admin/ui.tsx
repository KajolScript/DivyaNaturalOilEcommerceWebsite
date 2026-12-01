import { Alert, Badge } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-display text-2xl font-bold text-brand-800 md:text-3xl">{title}</h1>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Flash({ sp }: { sp: { ok?: string; error?: string } }) {
  if (sp.error) return <Alert tone="error" className="mb-4">{sp.error}</Alert>;
  if (sp.ok) return <Alert tone="success" className="mb-4">{sp.ok}</Alert>;
  return null;
}

export function Panel({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white p-4", className)}>
      {title && <h2 className="mb-3 font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Table({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:bg-stone-50 [&_th]:px-3 [&_th]:py-2 [&_th]:font-semibold [&_tr]:border-b [&_tr]:border-line">{children}</table>
    </div>
  );
}

const TONES: Record<string, "brand" | "sun" | "gray" | "red" | "blue"> = {
  pending_payment: "sun",
  confirmed: "blue",
  packed: "blue",
  shipped: "brand",
  delivered: "brand",
  cancelled: "gray",
  payment_failed: "red",
  rto: "red",
  returned: "gray",
  paid: "brand",
  pending: "sun",
  failed: "red",
  cod_pending: "sun",
  cod_collected: "brand",
  refunded: "gray",
  partially_refunded: "gray",
  dead: "red",
  done: "brand",
  running: "blue",
  processed: "brand",
  ignored: "gray",
  received: "sun",
};

export function StatusBadge({ value }: { value: string }) {
  return <Badge tone={TONES[value] ?? "gray"}>{value.replace(/_/g, " ")}</Badge>;
}

export const inputCls = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm";
