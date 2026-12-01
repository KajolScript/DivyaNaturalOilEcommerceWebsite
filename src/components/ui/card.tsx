import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-line bg-white shadow-sm", className)} {...props} />;
}

export function Badge({ className, tone = "brand", ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: "brand" | "sun" | "gray" | "red" | "blue" }) {
  const tones = {
    brand: "bg-brand-100 text-brand-800",
    sun: "bg-sun-100 text-ink border border-sun-600/40",
    gray: "bg-stone-100 text-stone-700",
    red: "bg-red-100 text-red-800",
    blue: "bg-sky-100 text-sky-800",
  } as const;
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)} {...props} />;
}

export function Alert({ className, tone = "info", ...props }: React.HTMLAttributes<HTMLDivElement> & { tone?: "info" | "error" | "success" | "warn" }) {
  const tones = {
    info: "bg-sky-50 border-sky-200 text-sky-900",
    error: "bg-red-50 border-red-200 text-red-900",
    success: "bg-brand-50 border-brand-200 text-brand-900",
    warn: "bg-sun-100 border-sun-600/40 text-ink",
  } as const;
  return <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-xl border px-4 py-3 text-sm", tones[tone], className)} {...props} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-stone-200/70", className)} />;
}
