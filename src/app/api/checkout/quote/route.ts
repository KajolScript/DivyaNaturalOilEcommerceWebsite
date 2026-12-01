import { assertSameOrigin, errorResponse, json, readJson } from "@/lib/http";
import { quoteOrder } from "@/lib/orders/checkout";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { quoteSchema } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await rateLimit("quote", clientIp(req.headers), 60, 600);
    const input = quoteSchema.parse(await readJson(req));
    const q = await quoteOrder(input);
    return json({ totals: q.totals, serviceable: q.serviceable, cod: q.cod, courier: q.courier ? { name: q.courier.courierName, estimatedDays: q.courier.estimatedDays, etd: q.courier.etd } : null, couponCode: q.couponCode });
  } catch (err) {
    return errorResponse(err, "quote");
  }
}
