import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { settings } from "@/lib/db/schema";
import { assertMockAllowed, env, requireVars, type ServerEnv } from "@/lib/env";
import { hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";

/**
 * Shiprocket adapter (https://apiv2.shiprocket.in/v1/external/...).
 * Endpoint paths cross-checked against Shiprocket's API docs page (webhook spec) and Shiprocket's
 * official MCP server source (github.com/bfrs/shiprocket-mcp). Verify with your account's API user
 * in sandbox before going live — see README "Integrations".
 */
export type CourierOption = {
  courierId: number;
  courierName: string;
  ratePaise: number;
  etd: string | null;
  estimatedDays: number | null;
  cod: boolean;
};
export type Serviceability = {
  serviceable: boolean;
  codAvailable: boolean;
  recommended: CourierOption | null;
  options: CourierOption[];
};
export type CreateShipmentInput = {
  reference: string;
  orderDate: Date;
  pickupLocation: string;
  customer: { name: string; email: string; phone: string };
  address: { line1: string; line2?: string | null; city: string; state: string; pincode: string };
  items: { name: string; sku: string; units: number; sellingPricePaise: number; taxRateBps: number; hsn?: string | null }[];
  paymentMethod: "Prepaid" | "COD";
  subTotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
};
export type ProviderOrder = { providerOrderId: string; providerShipmentId: string | null; awb: string | null; courierName: string | null };
export type TrackingSnapshot = { providerStatus: string; providerStatusId: number | null; etd: string | null; events: TrackingEventInput[] };
export type TrackingEventInput = { providerStatus: string; activity?: string | null; location: string | null; occurredAt: Date; srStatusId?: number | null };

export interface ShippingProvider {
  readonly mode: "live" | "mock";
  readonly name: string;
  serviceability(input: { pickupPincode: string; deliveryPincode: string; weightKg: number; cod: boolean; declaredValuePaise: number }): Promise<Serviceability>;
  createOrder(input: CreateShipmentInput): Promise<ProviderOrder>;
  /** Looks up an order by our stable reference; used before retrying an ambiguous create. */
  findOrderByReference(reference: string): Promise<ProviderOrder | null>;
  assignAwb(providerShipmentId: string, courierId?: number | null): Promise<{ awb: string; courierName: string | null; courierId: number | null }>;
  generateLabel(providerShipmentId: string): Promise<string>;
  schedulePickup(providerShipmentId: string): Promise<{ scheduledDate: string | null }>;
  cancel(providerOrderId: string): Promise<void>;
  track(awb: string): Promise<TrackingSnapshot>;
  verifyWebhook(headers: Headers): boolean;
}

export class ShippingError extends Error {
  constructor(message: string, public status?: number, public retryable = false, public ambiguous = false) {
    super(message);
    this.name = "ShippingError";
  }
}

const rupees = (paise: number) => Math.round(paise) / 100;
const toPaise = (r: unknown) => Math.round(Number(r ?? 0) * 100);

/* ---------- token cache (encrypted at rest in the settings table, shared across instances) ---------- */
const TOKEN_KEY = "shiprocket_token_cache";
function cacheKey(secret: string) {
  return createHash("sha256").update(`shiprocket-token:${secret}`).digest();
}
function encrypt(plain: string, secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cacheKey(secret), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
function decrypt(data: string, secret: string) {
  const buf = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", cacheKey(secret), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

let memToken: { token: string; expiresAt: number } | null = null;

class LiveShiprocket implements ShippingProvider {
  readonly mode = "live" as const;
  readonly name = "shiprocket";
  private readonly base = "https://apiv2.shiprocket.in/v1/external";
  constructor(
    private readonly email: string,
    private readonly password: string,
    private readonly webhookToken: string,
    private readonly secret: string,
  ) {}

  private async token(force = false): Promise<string> {
    const now = Date.now();
    if (!force && memToken && memToken.expiresAt > now) return memToken.token;
    if (!force) {
      const row = await db().query.settings.findFirst({ where: eq(settings.key, TOKEN_KEY) });
      const v = row?.value as { data?: string; expiresAt?: number } | undefined;
      if (v?.data && v.expiresAt && v.expiresAt > now) {
        try {
          memToken = { token: decrypt(v.data, this.secret), expiresAt: v.expiresAt };
          return memToken.token;
        } catch {
          /* fall through to re-login */
        }
      }
    }
    const res = await fetch(`${this.base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.email, password: this.password }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) throw new ShippingError(`Shiprocket login failed (${res.status})`, res.status, res.status >= 500);
    const j = (await res.json()) as { token?: string };
    if (!j.token) throw new ShippingError("Shiprocket login returned no token");
    // Tokens are documented as valid for 10 days; refresh well before that.
    const expiresAt = now + 8 * 24 * 3600_000;
    memToken = { token: j.token, expiresAt };
    const value = { data: encrypt(j.token, this.secret), expiresAt };
    await db()
      .insert(settings)
      .values({ key: TOKEN_KEY, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    return j.token;
  }

  private async call<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    const token = await this.token();
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch (err) {
      // Network failure / timeout: the provider may or may not have processed the request.
      throw new ShippingError(`Shiprocket request failed: ${(err as Error).message}`, undefined, true, method !== "GET");
    }
    if (res.status === 401 && !retried) {
      await this.token(true);
      return this.call<T>(method, path, body, true);
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON */
    }
    if (!res.ok) {
      const msg = (json as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
      throw new ShippingError(`Shiprocket ${path.split("?")[0]}: ${msg}`, res.status, res.status >= 500 || res.status === 429, res.status >= 500);
    }
    return json as T;
  }

  async serviceability(input: { pickupPincode: string; deliveryPincode: string; weightKg: number; cod: boolean; declaredValuePaise: number }) {
    const q = new URLSearchParams({
      pickup_postcode: input.pickupPincode,
      delivery_postcode: input.deliveryPincode,
      weight: String(input.weightKg),
      cod: input.cod ? "1" : "0",
      declared_value: String(rupees(input.declaredValuePaise)),
    });
    type Raw = {
      status?: number;
      data?: {
        recommended_courier_company_id?: number;
        available_courier_companies?: {
          courier_company_id: number;
          courier_name: string;
          rate?: number;
          freight_charge?: number;
          etd?: string;
          estimated_delivery_days?: string | number;
          cod?: number;
        }[];
      };
    };
    let raw: Raw;
    try {
      raw = await this.call<Raw>("GET", `/courier/serviceability/?${q}`);
    } catch (err) {
      if (err instanceof ShippingError && (err.status === 404 || err.status === 422)) {
        return { serviceable: false, codAvailable: false, recommended: null, options: [] };
      }
      throw err;
    }
    const options: CourierOption[] = (raw.data?.available_courier_companies ?? []).map((c) => ({
      courierId: c.courier_company_id,
      courierName: c.courier_name,
      ratePaise: toPaise(c.rate ?? c.freight_charge),
      etd: c.etd ?? null,
      estimatedDays: c.estimated_delivery_days ? Number(c.estimated_delivery_days) : null,
      cod: c.cod === 1,
    }));
    const recommended =
      options.find((o) => o.courierId === raw.data?.recommended_courier_company_id) ??
      [...options].sort((a, b) => a.ratePaise - b.ratePaise)[0] ??
      null;
    return { serviceable: options.length > 0, codAvailable: options.some((o) => o.cod), recommended, options };
  }

  async createOrder(i: CreateShipmentInput): Promise<ProviderOrder> {
    const [first, ...rest] = i.customer.name.trim().split(/\s+/);
    const r = await this.call<{ order_id?: number; shipment_id?: number; awb_code?: string; courier_name?: string; message?: string }>(
      "POST",
      "/orders/create/adhoc",
      {
        order_id: i.reference,
        order_date: i.orderDate.toISOString().slice(0, 16).replace("T", " "),
        pickup_location: i.pickupLocation,
        billing_customer_name: first,
        billing_last_name: rest.join(" "),
        billing_address: i.address.line1,
        billing_address_2: i.address.line2 ?? "",
        billing_city: i.address.city,
        billing_pincode: i.address.pincode,
        billing_state: i.address.state,
        billing_country: "India",
        billing_email: i.customer.email,
        billing_phone: i.customer.phone,
        shipping_is_billing: true,
        order_items: i.items.map((it) => ({
          name: it.name,
          sku: it.sku,
          units: it.units,
          selling_price: rupees(it.sellingPricePaise),
          tax: it.taxRateBps / 100,
          hsn: it.hsn ?? "",
        })),
        payment_method: i.paymentMethod,
        shipping_charges: rupees(i.shippingPaise),
        total_discount: rupees(i.discountPaise),
        sub_total: rupees(i.subTotalPaise),
        length: i.lengthCm,
        breadth: i.breadthCm,
        height: i.heightCm,
        weight: i.weightKg,
      },
    );
    if (!r.order_id) throw new ShippingError(`Shiprocket order not created: ${r.message ?? "unknown error"}`);
    return {
      providerOrderId: String(r.order_id),
      providerShipmentId: r.shipment_id ? String(r.shipment_id) : null,
      awb: r.awb_code || null,
      courierName: r.courier_name || null,
    };
  }

  async findOrderByReference(reference: string) {
    const r = await this.call<{ data?: { id: number; channel_order_id: string; shipments?: { id: number; awb?: string; courier?: string }[] }[] }>(
      "GET",
      `/orders?search=${encodeURIComponent(reference)}`,
    );
    const match = r.data?.find((o) => o.channel_order_id === reference);
    if (!match) return null;
    const s = match.shipments?.[0];
    return { providerOrderId: String(match.id), providerShipmentId: s ? String(s.id) : null, awb: s?.awb || null, courierName: s?.courier || null };
  }

  async assignAwb(providerShipmentId: string, courierId?: number | null) {
    const r = await this.call<{ awb_assign_status?: number; response?: { data?: { awb_code?: string; courier_name?: string; courier_company_id?: number } }; message?: string }>(
      "POST",
      "/courier/assign/awb",
      { shipment_id: Number(providerShipmentId), ...(courierId ? { courier_id: courierId } : {}) },
    );
    const d = r.response?.data;
    if (!d?.awb_code) throw new ShippingError(`AWB not assigned: ${r.message ?? "no courier available"}`);
    return { awb: d.awb_code, courierName: d.courier_name ?? null, courierId: d.courier_company_id ?? courierId ?? null };
  }

  async generateLabel(providerShipmentId: string) {
    const r = await this.call<{ label_created?: number; label_url?: string; response?: string }>("POST", "/courier/generate/label", {
      shipment_id: [Number(providerShipmentId)],
    });
    if (!r.label_url) throw new ShippingError(`Label not generated: ${r.response ?? "unknown"}`);
    return r.label_url;
  }

  async schedulePickup(providerShipmentId: string) {
    const r = await this.call<{ pickup_status?: number; response?: { pickup_scheduled_date?: string } }>(
      "POST",
      "/courier/generate/pickup",
      { shipment_id: [Number(providerShipmentId)] },
    );
    return { scheduledDate: r.response?.pickup_scheduled_date ?? null };
  }

  async cancel(providerOrderId: string) {
    await this.call("POST", "/orders/cancel", { ids: [Number(providerOrderId)] });
  }

  async track(awb: string): Promise<TrackingSnapshot> {
    const r = await this.call<{
      tracking_data?: {
        shipment_status?: number;
        etd?: string;
        shipment_track?: { current_status?: string }[];
        shipment_track_activities?: { date: string; activity: string; location?: string; "sr-status"?: string | number; "sr-status-label"?: string }[];
      };
    }>("GET", `/courier/track/awb/${encodeURIComponent(awb)}`);
    const t = r.tracking_data;
    return {
      providerStatus: t?.shipment_track?.[0]?.current_status ?? "UNKNOWN",
      providerStatusId: t?.shipment_status ?? null,
      etd: t?.etd ?? null,
      events: (t?.shipment_track_activities ?? []).map((a) => ({
        providerStatus: a["sr-status-label"] && a["sr-status-label"] !== "NA" ? a["sr-status-label"] : a.activity,
        activity: a.activity,
        location: a.location ?? null,
        occurredAt: parseProviderDate(a.date),
        srStatusId: Number.isFinite(Number(a["sr-status"])) ? Number(a["sr-status"]) : null,
      })),
    };
  }

  /** Shiprocket sends the token configured in Settings → API → Webhooks as the x-api-key header. */
  verifyWebhook(headers: Headers) {
    const got = headers.get("x-api-key");
    return !!got && safeEqual(hmacSha256Hex("wh", got), hmacSha256Hex("wh", this.webhookToken));
  }
}

/** Parses "2023-05-19 11:59:16" or "23 05 2023 11:43:52" as IST. */
export function parseProviderDate(s: string | null | undefined): Date {
  if (!s) return new Date();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+05:30`);
  m = s.match(/^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})/);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}+05:30`);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** Deterministic test double: PIN codes starting with 9 are unserviceable, 8xxxxx is prepaid-only. */
class MockShipping implements ShippingProvider {
  readonly mode = "mock" as const;
  readonly name = "mock-shipping";
  constructor(private readonly webhookToken: string) {}
  async serviceability(input: { deliveryPincode: string; weightKg: number; cod: boolean }) {
    if (input.deliveryPincode.startsWith("9")) return { serviceable: false, codAvailable: false, recommended: null, options: [] };
    const cod = !input.deliveryPincode.startsWith("8");
    const opt: CourierOption = {
      courierId: 1,
      courierName: "Mock Surface",
      ratePaise: 4000 + Math.ceil(input.weightKg) * 1500,
      etd: null,
      estimatedDays: 4,
      cod,
    };
    return { serviceable: true, codAvailable: cod, recommended: opt, options: [opt] };
  }
  async createOrder(i: CreateShipmentInput) {
    return { providerOrderId: `mo_${i.reference}`, providerShipmentId: `ms_${i.reference}`, awb: null, courierName: null };
  }
  async findOrderByReference() {
    return null;
  }
  async assignAwb(providerShipmentId: string, courierId?: number | null) {
    return { awb: `MOCKAWB${providerShipmentId.replace(/\W/g, "").slice(-8)}${randomToken(2).replace(/\W/g, "")}`, courierName: "Mock Surface", courierId: courierId ?? 1 };
  }
  async generateLabel(providerShipmentId: string) {
    return `https://example.invalid/mock-label/${providerShipmentId}.pdf`;
  }
  async schedulePickup() {
    return { scheduledDate: new Date().toISOString().slice(0, 10) };
  }
  async cancel() {}
  async track() {
    return { providerStatus: "PICKUP SCHEDULED", providerStatusId: 4, etd: null, events: [] };
  }
  verifyWebhook(headers: Headers) {
    const got = headers.get("x-api-key");
    return !!got && got === this.webhookToken;
  }
}

export function shippingProvider(e: ServerEnv = env()): ShippingProvider {
  if (e.SHIPPING_MODE === "mock") {
    assertMockAllowed(e, "Shipping");
    return new MockShipping(e.SHIPROCKET_WEBHOOK_TOKEN ?? "mock_webhook_token");
  }
  const c = requireVars(
    e,
    ["SHIPROCKET_API_EMAIL", "SHIPROCKET_API_PASSWORD", "SHIPROCKET_WEBHOOK_TOKEN", "SHIPROCKET_PICKUP_LOCATION", "AUTH_SECRET"],
    "Shiprocket",
  );
  return new LiveShiprocket(c.SHIPROCKET_API_EMAIL, c.SHIPROCKET_API_PASSWORD, c.SHIPROCKET_WEBHOOK_TOKEN, c.AUTH_SECRET);
}

export function pickupLocation(e: ServerEnv = env()) {
  return e.SHIPROCKET_PICKUP_LOCATION ?? (e.SHIPPING_MODE === "mock" ? "Primary" : "");
}
