"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX = 5 * 1024 * 1024;

/**
 * Signed direct upload to Cloudinary. The server signs (admin-only) and later re-verifies
 * format and size before attaching the asset to the product.
 */
export function ImageUploader({ productId, returnTo, action, enabled }: { productId: string; returnTo: string; action: (f: FormData) => Promise<void>; enabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publicIdRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  if (!enabled) {
    return <p className="text-sm text-muted">Image uploads are disabled until Cloudinary credentials are configured.</p>;
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!TYPES.includes(file.type)) return setError("Use JPG, PNG, WebP or AVIF.");
    if (file.size > MAX) return setError("Image must be 5 MB or smaller.");
    const alt = (formRef.current?.elements.namedItem("alt") as HTMLInputElement | null)?.value.trim();
    if (!alt || alt.length < 3) return setError("Enter alt text first.");
    setBusy(true);
    try {
      const sig = await fetch("/api/admin/uploads/sign", { method: "POST" }).then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Could not sign upload");
        return j as { cloudName: string; apiKey: string; timestamp: number; folder: string; allowed_formats: string; signature: string };
      });
      const body = new FormData();
      body.append("file", file);
      body.append("api_key", sig.apiKey);
      body.append("timestamp", String(sig.timestamp));
      body.append("folder", sig.folder);
      body.append("allowed_formats", sig.allowed_formats);
      body.append("signature", sig.signature);
      const up = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`, { method: "POST", body });
      const j = await up.json();
      if (!up.ok || !j.public_id) throw new Error(j.error?.message ?? "Upload failed");
      publicIdRef.current!.value = j.public_id;
      formRef.current!.requestSubmit();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="publicId" ref={publicIdRef} />
      <div>
        <label htmlFor="alt" className="mb-1 block text-sm font-medium">Alt text</label>
        <input id="alt" name="alt" className="h-10 rounded-lg border border-line px-3 text-sm" placeholder="Describe the image" />
      </div>
      <label className="inline-flex">
        <span className="sr-only">Choose image</span>
        <input type="file" accept={TYPES.join(",")} onChange={onFile} disabled={busy} className="text-sm" />
      </label>
      {busy && <Button type="button" size="sm" disabled>Uploading…</Button>}
      {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
    </form>
  );
}
