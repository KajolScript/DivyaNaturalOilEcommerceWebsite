"use client";

import { useState } from "react";
import { inputCls } from "@/components/admin/ui";
import { uploadPhoto } from "@/lib/upload-client";

/** Banner field for the website content form: upload a photo or clear it, then Save. */
export function BannerUploader({ initial }: { initial: string }) {
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error?: boolean; text: string } | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setNote(null);
    try {
      setUrl(await uploadPhoto(file));
      setNote({ text: "Photo uploaded. Press “Save website content” to show it." });
    } catch (err) {
      setNote({ error: true, text: (err as Error).message });
    } finally {
      input.value = "";
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Banner photo (optional)</p>
      {url && (
        // eslint-disable-next-line @next/next/no-img-element -- admin preview of the selected banner
        <img src={url} alt="Selected banner" className="max-h-40 rounded-lg border border-line" />
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} disabled={busy} aria-label="Upload banner photo" className="block text-sm" />
      <input type="hidden" name="heroImageUrl" value={url} />
      {url && (
        <button type="button" className={`${inputCls} w-auto`} onClick={() => { setUrl(""); setNote({ text: "Banner removed. Press Save to show the logo instead." }); }}>
          Remove banner photo
        </button>
      )}
      <p className="text-xs text-muted">Without a photo, the logo is shown.</p>
      <p aria-live="polite" className={`text-sm ${note?.error ? "text-red-700" : "text-muted"}`}>{busy ? "Uploading…" : note?.text}</p>
    </div>
  );
}
