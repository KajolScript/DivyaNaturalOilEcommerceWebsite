import { requirePermission } from "@/lib/authz";
import { exportProductsCsv } from "@/lib/bulk";
import { csvResponse } from "@/lib/csv";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requirePermission("catalog");
    return csvResponse(`products-${new Date().toISOString().slice(0, 10)}.csv`, await exportProductsCsv());
  } catch (err) {
    return errorResponse(err, "products-export");
  }
}
