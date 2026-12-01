import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireRole, STAFF } from "@/lib/authz";
import { db } from "@/lib/db";
import { orders, orderStatus } from "@/lib/db/schema";
import { errorResponse } from "@/lib/http";
import { csvCell } from "@/lib/csv";
import { paiseToRupeeString } from "@/lib/money";

export const runtime = "nodejs";


export async function GET(req: Request) {
  try {
    await requireRole(STAFF);
    const url = new URL(req.url);
    const status = orderStatus.enumValues.find((s) => s === url.searchParams.get("status"));
    const rows = await db().select().from(orders).where(status ? eq(orders.status, status) : undefined).orderBy(desc(orders.placedAt)).limit(10_000);
    const header = ["order_number", "placed_at", "status", "payment_method", "payment_status", "customer_name", "email", "phone", "city", "state", "pincode", "subtotal", "discount", "shipping", "cod_fee", "gst_included", "total", "coupon"];
    const lines = rows.map((o) =>
      [
        o.orderNumber,
        o.placedAt.toISOString(),
        o.status,
        o.paymentMethod,
        o.paymentStatus,
        o.customerName,
        o.email,
        o.phone,
        o.shippingAddress.city,
        o.shippingAddress.state,
        o.shippingAddress.pincode,
        paiseToRupeeString(o.subtotalPaise),
        paiseToRupeeString(o.discountPaise),
        paiseToRupeeString(o.shippingPaise),
        paiseToRupeeString(o.codFeePaise),
        paiseToRupeeString(o.taxPaise),
        paiseToRupeeString(o.totalPaise),
        o.couponCode ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
    const body = "﻿" + [header.join(","), ...lines].join("\r\n");
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err, "orders-export");
  }
}
