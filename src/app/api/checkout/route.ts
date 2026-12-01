import { currentUser } from "@/lib/authz";
import { assertSameOrigin, errorResponse, json, readJson } from "@/lib/http";
import { placeOrder } from "@/lib/orders/checkout";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { checkoutSchema } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await rateLimit("checkout", clientIp(req.headers), 20, 600);
    const input = checkoutSchema.parse(await readJson(req));
    const user = await currentUser();
    const r = await placeOrder(input, user?.id ?? null);
    return json(r, 201);
  } catch (err) {
    return errorResponse(err, "checkout");
  }
}
