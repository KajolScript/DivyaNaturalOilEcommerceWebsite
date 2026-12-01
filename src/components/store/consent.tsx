"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const KEY = "dn-consent-v1";
type Choice = "granted" | "denied";

function readChoice(): Choice | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

const GA_ID = /^G-[A-Z0-9]{4,15}$/;
const PIXEL_ID = /^\d{5,20}$/;

/** Analytics load only after explicit opt-in. No PII is ever sent (see lib/analytics.ts). */
export function ConsentAndAnalytics({ ga4Id, metaPixelId }: { ga4Id?: string; metaPixelId?: string }) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read stored consent after mount
    setChoice(readChoice());
    setReady(true);
  }, []);
  const ga = ga4Id && GA_ID.test(ga4Id) ? ga4Id : undefined;
  const pixel = metaPixelId && PIXEL_ID.test(metaPixelId) ? metaPixelId : undefined;
  if (!(ga || pixel) || !ready) return null;

  const decide = (c: Choice) => {
    try {
      localStorage.setItem(KEY, c);
    } catch {
      /* storage blocked */
    }
    setChoice(c);
  };

  const gaInit = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)};window.gtag=gtag;gtag("js",new Date());gtag("config","${ga}",{anonymize_ip:true});`;
  const pixelInit = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");fbq("init","${pixel}");fbq("track","PageView");`;

  return (
    <>
      {choice === "granted" && ga && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">{gaInit}</Script>
        </>
      )}
      {choice === "granted" && pixel && <Script id="meta-pixel" strategy="afterInteractive">{pixelInit}</Script>}
      {choice === null && (
        <div role="dialog" aria-label="Cookie preferences" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-line bg-white p-4 shadow-xl">
          <p className="text-sm text-ink">We use optional analytics cookies to understand how the store is used. No personal details are shared. You can say no.</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => decide("granted")}>Allow analytics</Button>
            <Button size="sm" variant="outline" onClick={() => decide("denied")}>Only essential</Button>
          </div>
        </div>
      )}
    </>
  );
}
