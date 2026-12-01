import { createHash } from "node:crypto";
import { env, requireVars, type ServerEnv } from "@/lib/env";

export const ALLOWED_IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp", "avif"] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const UPLOAD_FOLDER = "divya-naturals/products";

export function cloudinaryConfigured(e: ServerEnv = env()) {
  return e.UPLOADS_MODE === "live" && !!(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET);
}

/** Cloudinary signature: SHA-1 of alphabetically sorted "k=v" pairs joined by & with the API secret appended. */
export function signParams(params: Record<string, string | number>, apiSecret: string) {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1")
    .update(toSign + apiSecret)
    .digest("hex");
}

export function signedUploadParams(e: ServerEnv = env()) {
  const c = requireVars(e, ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"], "Cloudinary");
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { allowed_formats: ALLOWED_IMAGE_FORMATS.join(","), folder: UPLOAD_FOLDER, timestamp };
  return { cloudName: c.CLOUDINARY_CLOUD_NAME, apiKey: c.CLOUDINARY_API_KEY, ...params, signature: signParams(params, c.CLOUDINARY_API_SECRET) };
}

type Resource = { public_id: string; format: string; bytes: number; width: number; height: number; secure_url: string };

/**
 * Server-side check of an uploaded asset before it is attached to a product: it must live in our
 * folder, be an allowed image format and be within the size limit. Rejected assets are deleted.
 */
export async function verifyUploadedImage(publicId: string, e: ServerEnv = env()): Promise<Resource> {
  const c = requireVars(e, ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"], "Cloudinary");
  if (!publicId.startsWith(`${UPLOAD_FOLDER}/`) || !/^[\w\-/]+$/.test(publicId)) throw new Error("Invalid image reference");
  const auth = `Basic ${Buffer.from(`${c.CLOUDINARY_API_KEY}:${c.CLOUDINARY_API_SECRET}`).toString("base64")}`;
  const path = publicId.split("/").map(encodeURIComponent).join("/");
  const res = await fetch(`https://api.cloudinary.com/v1_1/${c.CLOUDINARY_CLOUD_NAME}/resources/image/upload/${path}`, {
    headers: { Authorization: auth },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error("Uploaded image not found");
  const r = (await res.json()) as Resource;
  const okFormat = (ALLOWED_IMAGE_FORMATS as readonly string[]).includes(r.format);
  if (!okFormat || r.bytes > MAX_IMAGE_BYTES) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signParams({ public_id: publicId, timestamp }, c.CLOUDINARY_API_SECRET);
    await fetch(`https://api.cloudinary.com/v1_1/${c.CLOUDINARY_CLOUD_NAME}/image/destroy`, {
      method: "POST",
      body: new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), api_key: c.CLOUDINARY_API_KEY, signature }),
    }).catch(() => undefined);
    throw new Error(okFormat ? "Image exceeds 5 MB" : "Unsupported image format");
  }
  return r;
}
