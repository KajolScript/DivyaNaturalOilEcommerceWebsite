import { Mail, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import { ContactForm } from "@/components/store/contact-form";
import { Button } from "@/components/ui/button";
import { getSettings, whatsappLink } from "@/lib/settings";

export const metadata: Metadata = { title: "Contact us", alternates: { canonical: "/contact" } };

export default async function ContactPage() {
  const s = await getSettings();
  const wa = whatsappLink(s, "Hello Divya Naturals, I have a question");
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold text-brand-800">Contact us</h1>
      <div className="mt-8 grid gap-8 md:grid-cols-[1fr_18rem]">
        <ContactForm />
        <aside className="space-y-4">
          {wa && (
            <Button asChild size="lg" className="w-full bg-[#1f7a43] hover:bg-[#17663a]">
              <a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-5 w-5" aria-hidden /> Chat on WhatsApp</a>
            </Button>
          )}
          <ul className="space-y-3 text-sm">
            {s.supportEmail && <li className="flex items-center gap-2"><Mail className="h-4 w-4 text-brand-700" aria-hidden /><a href={`mailto:${s.supportEmail}`} className="underline">{s.supportEmail}</a></li>}
            {s.supportPhone && <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-brand-700" aria-hidden /><a href={`tel:${s.supportPhone}`} className="underline">{s.supportPhone}</a></li>}
            {s.supportHours && <li className="text-muted">{s.supportHours}</li>}
            {s.registeredAddress && <li className="whitespace-pre-line text-muted">{s.registeredAddress}</li>}
          </ul>
          {!wa && !s.supportEmail && !s.supportPhone && <p className="text-sm text-muted">Use the form and we&apos;ll reply by email.</p>}
        </aside>
      </div>
    </div>
  );
}
