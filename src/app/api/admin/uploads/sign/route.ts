import { ADMIN_ONLY, requireRole } from "@/lib/authz";
import { assertSameOrigin, errorResponse, json } from "@/lib/http";
import { cloudinaryConfigured, signedUploadParams } from "@/lib/uploads/cloudinary";

export const runtime = "nodejs";

/** Issues a short-lived signed upload for admins only. The API secret never leaves the server. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await requireRole(ADMIN_ONLY);
    if (!cloudinaryConfigured()) return json({ error: "Image uploads are not configured (Cloudinary)." }, 503);
    return json(signedUploadParams());
  } catch (err) {
    return errorResponse(err, "upload-sign");
  }
}
