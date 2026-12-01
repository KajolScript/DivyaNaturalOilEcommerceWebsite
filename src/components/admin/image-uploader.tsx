"use client";

import { useRef, useState } from "react";
import { uploadPhoto } from "@/lib/upload-client";

/** Uploads a product photo, then attaches it to the product with a server action. */
export function ImageUploader({ productId, returnTo, action }: { productId: string; returnTo: string; action: (f: FormData) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    const alt = (formRef.current?.elements.namedItem("alt") as HTMLInputElement | null)?.value.trim();
    if (!alt || alt.length < 3) {
      input.value = "";
      return setError("First describe the photo (for example: 1 L groundnut oil bottle).");
    }
    setBusy(true);
    try {
      urlRef.current!.value = await uploadPhoto(file);
      input.value = "";
      formRef.current!.requestSubmit();
    } catch (err) {
      input.value = "";
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="url" ref={urlRef} />
      <div>
        <label htmlFor="alt" className="mb-1 block text-sm font-medium">Describe the photo</label>
        <input id="alt" name="alt" className="h-10 w-72 max-w-full rounded-lg border border-line px-3 text-sm" placeholder="1 L groundnut oil bottle" />
      </div>
      <label className="text-sm">
        <span className="mb-1 block font-medium">Choose photo</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} disabled={busy} className="text-sm" />
      </label>
      <p className="w-full text-xs text-muted">JPG, PNG or WebP. Large photos are resized automatically. Square photos look best.</p>
      <p aria-live="polite" className="w-full text-sm">
        {busy && <span className="text-muted">Uploading…</span>}
        {error && <span role="alert" className="text-red-700">{error}</span>}
      </p>
    </form>
  );
}
