"use client";

import { MAX_UPLOAD_BYTES } from "@/lib/media-types";

const MAX_SIDE = 1600;

/** Shrinks a camera photo in the browser (max 1600px, WebP) so uploads are quick and small. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob) throw new Error("This browser could not process the photo");
  return blob;
}

export async function uploadPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Use a JPG, PNG or WebP photo");
  if (file.size > 25 * 1024 * 1024) throw new Error("That file is too large (over 25 MB)");
  const blob = await shrink(file);
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error("The photo is still over 2 MB. Try a smaller one.");
  const body = new FormData();
  body.append("file", blob, "photo.webp");
  const res = await fetch("/api/admin/uploads", { method: "POST", body });
  const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !j.url) throw new Error(j.error ?? "Upload failed");
  return j.url;
}
