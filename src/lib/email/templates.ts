import { formatINR } from "@/lib/money";

type Line = { productName: string; variantName: string; quantity: number; lineTotalPaise: number };
export type OrderEmailData = {
  storeName: string;
  orderNumber: string;
  customerName: string;
  totalPaise: number;
  paymentMethod: "online" | "cod";
  lines: Line[];
  trackUrl: string;
  supportEmail?: string;
};

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

function layout(storeName: string, title: string, body: string, support?: string) {
  return `<!doctype html><html><body style="margin:0;background:#FFFDF2;font-family:Arial,Helvetica,sans-serif;color:#1f2a1a">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e7e3c8">
<tr><td style="background:#2F6B22;color:#fff;padding:16px 24px;font-size:20px;font-weight:bold;border-radius:12px 12px 0 0">${esc(storeName)}</td></tr>
<tr><td style="padding:24px"><h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:16px 24px;font-size:12px;color:#5b6152;border-top:1px solid #eee">${support ? `Questions? Write to ${esc(support)}.` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}

function linesTable(lines: Line[]) {
  const rows = lines
    .map(
      (l) =>
        `<tr style="border-bottom:1px solid #eee"><td>${esc(l.productName)} — ${esc(l.variantName)} × ${l.quantity}</td><td align="right">${formatINR(l.lineTotalPaise)}</td></tr>`,
    )
    .join("");
  return `<table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px">${rows}</table>`;
}

const textLines = (lines: Line[]) =>
  lines.map((l) => `- ${l.productName} (${l.variantName}) x ${l.quantity}: ${formatINR(l.lineTotalPaise)}`).join("\n");

export function orderConfirmedEmail(d: OrderEmailData) {
  const pay = d.paymentMethod === "cod" ? "Cash on delivery" : "Paid online";
  const html = layout(
    d.storeName,
    `Thank you, ${d.customerName}!`,
    `<p>Your order <strong>${esc(d.orderNumber)}</strong> is confirmed (${pay}).</p>${linesTable(d.lines)}
     <p style="font-size:16px"><strong>Total: ${formatINR(d.totalPaise)}</strong></p>
     <p><a href="${esc(d.trackUrl)}" style="background:#2F6B22;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Track your order</a></p>
     <p style="font-size:12px;color:#5b6152">Keep this link private — anyone with it can see your order status.</p>`,
    d.supportEmail,
  );
  return {
    subject: `Order ${d.orderNumber} confirmed`,
    html,
    text: `Thank you, ${d.customerName}!\nOrder ${d.orderNumber} is confirmed (${pay}).\n${textLines(d.lines)}\nTotal: ${formatINR(d.totalPaise)}\nTrack: ${d.trackUrl}`,
  };
}

export function shipmentUpdateEmail(d: OrderEmailData & { statusLabel: string; courierName?: string | null; awb?: string | null }) {
  const courier = d.courierName ? `<p>Courier: ${esc(d.courierName)}${d.awb ? ` · AWB ${esc(d.awb)}` : ""}</p>` : "";
  const html = layout(
    d.storeName,
    d.statusLabel,
    `<p>Hi ${esc(d.customerName)}, here is an update on order <strong>${esc(d.orderNumber)}</strong>.</p>${courier}<p><a href="${esc(d.trackUrl)}">View tracking</a></p>`,
    d.supportEmail,
  );
  return {
    subject: `Order ${d.orderNumber}: ${d.statusLabel}`,
    html,
    text: `Hi ${d.customerName}, order ${d.orderNumber}: ${d.statusLabel}.${d.courierName ? ` Courier: ${d.courierName}${d.awb ? ` AWB ${d.awb}` : ""}.` : ""}\nTrack: ${d.trackUrl}`,
  };
}

export function orderCancelledEmail(d: OrderEmailData & { reason: string }) {
  const html = layout(
    d.storeName,
    "Your order was cancelled",
    `<p>Hi ${esc(d.customerName)}, order <strong>${esc(d.orderNumber)}</strong> was cancelled. ${esc(d.reason)}</p>`,
    d.supportEmail,
  );
  return { subject: `Order ${d.orderNumber} cancelled`, html, text: `Hi ${d.customerName}, order ${d.orderNumber} was cancelled. ${d.reason}` };
}

export function refundEmail(d: OrderEmailData & { amountPaise: number }) {
  const html = layout(
    d.storeName,
    "Refund initiated",
    `<p>Hi ${esc(d.customerName)}, a refund of <strong>${formatINR(d.amountPaise)}</strong> for order ${esc(d.orderNumber)} has been initiated to your original payment method. Bank processing times vary.</p>`,
    d.supportEmail,
  );
  return {
    subject: `Refund initiated for order ${d.orderNumber}`,
    html,
    text: `Refund of ${formatINR(d.amountPaise)} initiated for order ${d.orderNumber}.`,
  };
}

export function adminNewOrderEmail(d: OrderEmailData & { adminUrl: string }) {
  const html = layout(d.storeName, "New order", `${linesTable(d.lines)}<p><a href="${esc(d.adminUrl)}">Open in admin</a></p>`);
  return {
    subject: `New order ${d.orderNumber} — ${formatINR(d.totalPaise)}`,
    html,
    text: `New order ${d.orderNumber}\n${textLines(d.lines)}\n${d.adminUrl}`,
  };
}
