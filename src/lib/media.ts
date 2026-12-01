import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { media, productImages, settings } from "@/lib/db/schema";
import { MAX_UPLOAD_BYTES, MEDIA_URL } from "@/lib/media-types";

export class MediaError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
    this.name = "MediaError";
  }
}

/** Free database space is limited, so total photo storage is capped. */
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;

/**
 * Identifies the image from its bytes; the browser's file name and type are never trusted.
 * SVG and anything else is rejected because it could carry script.
 */
export function sniffImageType(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const at = (offset: number, sig: number[]) => sig.every((v, i) => b[offset + i] === v);
  if (b.length < 16) return null;
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp";
  return null;
}

export async function saveMedia(data: Buffer, userId: string) {
  if (data.length === 0 || data.length > MAX_UPLOAD_BYTES) throw new MediaError("Photo must be 2 MB or smaller", 413);
  const contentType = sniffImageType(data);
  if (!contentType) throw new MediaError("Use a JPG, PNG or WebP photo");
  const used = await db().select({ size: media.size }).from(media);
  if (used.reduce((a, r) => a + r.size, 0) + data.length > MAX_TOTAL_BYTES) throw new MediaError("Photo storage is full. Remove unused photos first.", 507);
  const [row] = await db().insert(media).values({ contentType, data, size: data.length, createdBy: userId }).returning({ id: media.id });
  return `/media/${row!.id}`;
}

export async function mediaExists(url: string) {
  if (!MEDIA_URL.test(url)) return false;
  return (await db().$count(media, eq(media.id, url.slice("/media/".length)))) > 0;
}

export async function getMedia(id: string) {
  return (await db().query.media.findFirst({ where: eq(media.id, id) })) ?? null;
}

/** Deletes a stored photo once nothing (product or home banner) points at it. */
export async function deleteMediaIfUnused(url: string) {
  if (!MEDIA_URL.test(url)) return;
  if ((await db().$count(productImages, eq(productImages.url, url))) > 0) return;
  const content = await db().query.settings.findFirst({ where: eq(settings.key, "content") });
  if ((content?.value as { heroImageUrl?: string } | undefined)?.heroImageUrl === url) return;
  await db().delete(media).where(eq(media.id, url.slice("/media/".length)));
}
