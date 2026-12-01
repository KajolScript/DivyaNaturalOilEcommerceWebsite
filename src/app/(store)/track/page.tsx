import type { Metadata } from "next";
import { TrackLookup } from "@/components/store/track-lookup";

export const metadata: Metadata = { title: "Track your order", robots: { index: false } };

export default function TrackPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="font-display text-3xl font-bold text-brand-800">Track your order</h1>
      <p className="mt-2 text-muted">Use the tracking link in your confirmation email, or enter your order details below.</p>
      <div className="mt-6">
        <TrackLookup />
      </div>
    </div>
  );
}
