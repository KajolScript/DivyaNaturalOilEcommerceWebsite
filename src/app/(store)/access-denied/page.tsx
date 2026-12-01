import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Access denied", robots: { index: false } };

export default function AccessDenied() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="font-display text-3xl font-bold text-brand-800">Access denied</h1>
      <p className="mt-3 text-muted">Your account doesn&apos;t have permission to view that page.</p>
      <Link href="/" className="mt-6 inline-block font-semibold text-brand-700 underline">Back to the store</Link>
    </div>
  );
}
