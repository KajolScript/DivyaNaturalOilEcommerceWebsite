import { can, requireRole, STAFF, AuthzError } from "@/lib/authz";
import { assertSameOrigin, errorResponse, json } from "@/lib/http";
import { MediaError, saveMedia } from "@/lib/media";
import { MAX_UPLOAD_BYTES } from "@/lib/media-types";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** Photo upload for team members who manage products or website content. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireRole(STAFF);
    if (!can(user, "catalog") && !can(user, "content")) throw new AuthzError(403);
    await rateLimit("upload", user.id, 60, 600);
    // Refuse oversized bodies before reading them (allowing for multipart overhead).
    if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 50_000) throw new MediaError("Photo must be 2 MB or smaller", 413);
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new MediaError("Choose a photo");
    return json({ url: await saveMedia(Buffer.from(await file.arrayBuffer()), user.id) }, 201);
  } catch (err) {
    if (err instanceof MediaError) return json({ error: err.message }, err.status);
    return errorResponse(err, "upload");
  }
}
