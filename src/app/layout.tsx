import type { Metadata, Viewport } from "next";
import { Baloo_2, Inter } from "next/font/google";
import { siteUrl } from "@/lib/env";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const baloo = Baloo_2({ subsets: ["latin"], variable: "--font-baloo", weight: ["600", "700", "800"], display: "swap" });

// Catalogue, stock and prices come from the database on every request.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: "Divya Naturals — Edible Oils", template: "%s | Divya Naturals" },
    description: "Shop Divya Naturals edible oils online with delivery across India.",
    openGraph: { type: "website", siteName: "Divya Naturals", images: [{ url: "/brand/divya-naturals-logo.png", width: 1620, height: 966, alt: "Divya Naturals" }] },
    icons: { icon: "/brand/divya-naturals-logo.png" },
  };
}

export const viewport: Viewport = { themeColor: "#2F6B22", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${baloo.variable}`}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
