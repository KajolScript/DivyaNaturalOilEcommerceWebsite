import { z } from "zod";
import { getMedia } from "@/lib/media";

export const runtime = "nodejs";

/** Public photo delivery. A photo never changes under the same id, so it can be cached for a year. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = z.string().uuid().safeParse(id).success ? await getMedia(id) : null;
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": row.contentType,
      "Content-Length": String(row.size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
