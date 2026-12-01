import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const timestamps = {
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/* ----------------------------------------------------------------------------------------------
 * Enums
 * --------------------------------------------------------------------------------------------*/
export const userRole = pgEnum("user_role", ["customer", "staff", "admin"]);
export const orderStatus = pgEnum("order_status", [
  "pending_payment",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "payment_failed",
  "rto",
  "returned",
]);
export const paymentMethod = pgEnum("payment_method", ["online", "cod"]);
export const paymentStatus = pgEnum("order_payment_status", [
  "pending",
  "paid",
  "failed",
  "cod_pending",
  "cod_collected",
  "refunded",
  "partially_refunded",
]);
export const paymentRecordStatus = pgEnum("payment_record_status", [
  "created",
  "authorized",
  "captured",
  "failed",
  "refunded",
]);
export const refundStatus = pgEnum("refund_status", ["pending", "processed", "failed"]);
export const shipmentStatus = pgEnum("shipment_status", [
  "pending",
  "creating",
  "created",
  "awb_assigned",
  "pickup_scheduled",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "undelivered",
  "cancelled",
  "rto_initiated",
  "rto_delivered",
  "lost",
  "failed",
]);
export const movementReason = pgEnum("inventory_movement_reason", [
  "restock",
  "adjustment",
  "reservation",
  "reservation_release",
  "sale",
  "cancellation_restock",
  "return_restock",
  "rto_restock",
]);
export const couponType = pgEnum("coupon_type", ["percent", "flat"]);
export const reviewStatus = pgEnum("review_status", ["pending", "approved", "rejected"]);
export const returnStatus = pgEnum("return_status", [
  "requested",
  "approved",
  "rejected",
  "received",
  "refunded",
  "closed",
]);
export const jobStatus = pgEnum("job_status", ["pending", "running", "done", "dead"]);
export const webhookStatus = pgEnum("webhook_status", ["received", "processed", "ignored", "failed"]);

/* ----------------------------------------------------------------------------------------------
 * Auth (Auth.js Drizzle adapter compatible)
 * --------------------------------------------------------------------------------------------*/
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: ts("email_verified"),
    image: text("image"),
    passwordHash: text("password_hash"),
    phone: text("phone"),
    role: userRole("role").notNull().default("customer"),
    isActive: boolean("is_active").notNull().default(true),
    /** Areas a "staff" user may use (see lib/authz-pure.ts). Admins have everything. */
    permissions: jsonb("permissions").$type<string[]>(),
    /** Bumped on password change / reset so existing sessions stop working. */
    sessionVersion: integer("session_version").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`)],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] }), index("accounts_user_idx").on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: ts("expires").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: ts("expires").notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

export const addresses = pgTable(
  "addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label"),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2"),
    landmark: text("landmark"),
    city: text("city").notNull(),
    state: text("state").notNull(),
    pincode: text("pincode").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("addresses_user_idx").on(t.userId), check("addresses_pincode_chk", sql`${t.pincode} ~ '^[1-9][0-9]{5}$'`)],
);

/* ----------------------------------------------------------------------------------------------
 * Catalog & inventory
 * --------------------------------------------------------------------------------------------*/
export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  imageUrl: text("image_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});

export type LabelField = { label: string; value: string };

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    shortDescription: text("short_description"),
    description: text("description"),
    ingredients: text("ingredients"),
    /** Nutrition rows exactly as printed on the pack label, e.g. [{label:"Energy", value:"..."}]. */
    nutrition: jsonb("nutrition").$type<LabelField[]>().notNull().default([]),
    nutritionBasis: text("nutrition_basis"),
    /** Other statutory label fields (manufacturer, FSSAI licence no., storage, best before...). */
    labelInfo: jsonb("label_info").$type<LabelField[]>().notNull().default([]),
    hsnCode: text("hsn_code"),
    isActive: boolean("is_active").notNull().default(true),
    isFeatured: boolean("is_featured").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    ...timestamps,
  },
  (t) => [index("products_category_idx").on(t.categoryId), index("products_active_idx").on(t.isActive)],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    name: text("name").notNull(),
    pricePaise: integer("price_paise").notNull(),
    mrpPaise: integer("mrp_paise").notNull(),
    /** GST rate in basis points (500 = 5%). Prices are GST-inclusive. */
    taxRateBps: integer("tax_rate_bps").notNull().default(500),
    weightGrams: integer("weight_grams").notNull(),
    lengthCm: integer("length_cm").notNull(),
    breadthCm: integer("breadth_cm").notNull(),
    heightCm: integer("height_cm").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("variants_product_idx").on(t.productId),
    check("variants_price_chk", sql`${t.pricePaise} > 0 AND ${t.pricePaise} <= ${t.mrpPaise}`),
    check("variants_tax_chk", sql`${t.taxRateBps} >= 0 AND ${t.taxRateBps} <= 2800`),
    check(
      "variants_dims_chk",
      sql`${t.weightGrams} > 0 AND ${t.lengthCm} > 0 AND ${t.breadthCm} > 0 AND ${t.heightCm} > 0`,
    ),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    publicId: text("public_id"),
    alt: text("alt").notNull(),
    width: integer("width"),
    height: integer("height"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("images_product_idx").on(t.productId)],
);

export const inventory = pgTable(
  "inventory",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    onHand: integer("on_hand").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
    updatedAt: ts("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check("inventory_non_negative_chk", sql`${t.onHand} >= 0 AND ${t.reserved} >= 0`),
    check("inventory_reserved_chk", sql`${t.reserved} <= ${t.onHand}`),
  ],
);

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    reason: movementReason("reason").notNull(),
    onHandDelta: integer("on_hand_delta").notNull().default(0),
    reservedDelta: integer("reserved_delta").notNull().default(0),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("movements_variant_idx").on(t.variantId), index("movements_order_idx").on(t.orderId)],
);

/* ----------------------------------------------------------------------------------------------
 * Orders
 * --------------------------------------------------------------------------------------------*/
export type AddressSnapshot = {
  name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
};

export type ShippingQuoteSnapshot = {
  provider: string;
  courierId?: number | null;
  courierName?: string | null;
  etd?: string | null;
  estimatedDays?: number | null;
  providerRatePaise?: number | null;
  chargedPaise: number;
  weightGrams: number;
  quotedAt: string;
};

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    description: text("description"),
    type: couponType("type").notNull(),
    /** percent: whole percent (1-100); flat: paise */
    value: integer("value").notNull(),
    minSubtotalPaise: integer("min_subtotal_paise").notNull().default(0),
    maxDiscountPaise: integer("max_discount_paise"),
    startsAt: ts("starts_at"),
    endsAt: ts("ends_at"),
    usageLimit: integer("usage_limit"),
    usedCount: integer("used_count").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check("coupons_value_chk", sql`${t.value} > 0 AND (${t.type} <> 'percent' OR ${t.value} <= 100)`),
    check("coupons_usage_chk", sql`${t.usageLimit} IS NULL OR ${t.usedCount} <= ${t.usageLimit}`),
    check("coupons_code_chk", sql`${t.code} = upper(${t.code})`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderNumber: text("order_number").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    customerName: text("customer_name").notNull(),
    status: orderStatus("status").notNull(),
    paymentMethod: paymentMethod("payment_method").notNull(),
    paymentStatus: paymentStatus("payment_status").notNull(),
    subtotalPaise: integer("subtotal_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    shippingPaise: integer("shipping_paise").notNull().default(0),
    codFeePaise: integer("cod_fee_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    couponCode: text("coupon_code"),
    shippingAddress: jsonb("shipping_address").$type<AddressSnapshot>().notNull(),
    billingAddress: jsonb("billing_address").$type<AddressSnapshot>().notNull(),
    shippingQuote: jsonb("shipping_quote").$type<ShippingQuoteSnapshot>().notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    trackingTokenHash: text("tracking_token_hash").notNull().unique(),
    reservationExpiresAt: ts("reservation_expires_at"),
    reservationReleasedAt: ts("reservation_released_at"),
    stockCommittedAt: ts("stock_committed_at"),
    needsAttention: boolean("needs_attention").notNull().default(false),
    attentionReason: text("attention_reason"),
    customerNote: text("customer_note"),
    placedAt: ts("placed_at").notNull().defaultNow(),
    paidAt: ts("paid_at"),
    cancelledAt: ts("cancelled_at"),
    deliveredAt: ts("delivered_at"),
    ...timestamps,
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status),
    index("orders_placed_idx").on(t.placedAt),
    index("orders_reservation_idx").on(t.reservationExpiresAt),
    check(
      "orders_amounts_chk",
      sql`${t.subtotalPaise} >= 0 AND ${t.discountPaise} >= 0 AND ${t.shippingPaise} >= 0 AND ${t.codFeePaise} >= 0 AND ${t.taxPaise} >= 0 AND ${t.totalPaise} >= 0`,
    ),
    check(
      "orders_total_chk",
      sql`${t.totalPaise} = ${t.subtotalPaise} - ${t.discountPaise} + ${t.shippingPaise} + ${t.codFeePaise}`,
    ),
  ],
);

/** Immutable line snapshots. A DB trigger (see migrations) rejects UPDATEs. */
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    productName: text("product_name").notNull(),
    variantName: text("variant_name").notNull(),
    sku: text("sku").notNull(),
    hsnCode: text("hsn_code"),
    unitPricePaise: integer("unit_price_paise").notNull(),
    mrpPaise: integer("mrp_paise").notNull(),
    taxRateBps: integer("tax_rate_bps").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalPaise: integer("line_total_paise").notNull(),
    taxPaise: integer("tax_paise").notNull(),
    weightGrams: integer("weight_grams").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    check("order_items_qty_chk", sql`${t.quantity} > 0 AND ${t.quantity} <= 50`),
    check("order_items_total_chk", sql`${t.lineTotalPaise} = ${t.unitPricePaise} * ${t.quantity}`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    providerOrderId: text("provider_order_id").unique(),
    providerPaymentId: text("provider_payment_id").unique(),
    amountPaise: integer("amount_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    status: paymentRecordStatus("status").notNull().default("created"),
    method: text("method"),
    errorCode: text("error_code"),
    errorDescription: text("error_description"),
    capturedAt: ts("captured_at"),
    ...timestamps,
  },
  (t) => [index("payments_order_idx").on(t.orderId)],
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "restrict" }),
    providerRefundId: text("provider_refund_id").unique(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    amountPaise: integer("amount_paise").notNull(),
    status: refundStatus("status").notNull().default("pending"),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("refunds_order_idx").on(t.orderId), check("refunds_amount_chk", sql`${t.amountPaise} > 0`)],
);

export const shipments = pgTable(
  "shipments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    /** Stable reference sent to the provider (our order number); used to reconcile retries. */
    externalReference: text("external_reference").notNull().unique(),
    providerOrderId: text("provider_order_id").unique(),
    providerShipmentId: text("provider_shipment_id").unique(),
    awb: text("awb").unique(),
    courierId: integer("courier_id"),
    courierName: text("courier_name"),
    labelUrl: text("label_url"),
    pickupScheduledAt: ts("pickup_scheduled_at"),
    status: shipmentStatus("status").notNull().default("pending"),
    providerStatus: text("provider_status"),
    etd: text("etd"),
    lastError: text("last_error"),
    lastEventAt: ts("last_event_at"),
    ...timestamps,
  },
  (t) => [index("shipments_status_idx").on(t.status)],
);

export const shipmentEvents = pgTable(
  "shipment_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "cascade" }),
    /** Hash of provider fields used to deduplicate repeated webhook deliveries. */
    eventKey: text("event_key").notNull().unique(),
    status: shipmentStatus("status"),
    providerStatus: text("provider_status").notNull(),
    location: text("location"),
    occurredAt: ts("occurred_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("shipment_events_shipment_idx").on(t.shipmentId, t.occurredAt)],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verifiedPurchase: boolean("verified_purchase").notNull().default(false),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body").notNull(),
    status: reviewStatus("status").notNull().default("pending"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("reviews_product_user_unique").on(t.productId, t.userId),
    index("reviews_product_status_idx").on(t.productId, t.status),
    check("reviews_rating_chk", sql`${t.rating} BETWEEN 1 AND 5`),
  ],
);

export const returns = pgTable(
  "returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: returnStatus("status").notNull().default("requested"),
    restocked: boolean("restocked").notNull().default(false),
    adminNote: text("admin_note"),
    refundId: uuid("refund_id").references(() => refunds.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("returns_order_idx").on(t.orderId), index("returns_status_idx").on(t.status)],
);

/* ----------------------------------------------------------------------------------------------
 * Operations
 * --------------------------------------------------------------------------------------------*/
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: webhookStatus("status").notNull().default("received"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [uniqueIndex("webhook_events_provider_event_unique").on(t.provider, t.eventId)],
);

/** Durable outbox / job queue. Workers claim rows with FOR UPDATE SKIP LOCKED. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: jobStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    runAfter: ts("run_after").notNull().defaultNow(),
    lockedAt: ts("locked_at"),
    lockedBy: text("locked_by"),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key").unique(),
    completedAt: ts("completed_at"),
    ...timestamps,
  },
  (t) => [index("jobs_pick_idx").on(t.status, t.runAfter)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type").notNull().default("user"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_created_idx").on(t.createdAt)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
});

export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  message: text("message").notNull(),
  handled: boolean("handled").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const recipes = pgTable("recipes", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  oil: text("oil").notNull(),
  productSlug: text("product_slug"),
  time: text("cook_time").notNull(),
  serves: text("serves").notNull(),
  intro: text("intro").notNull(),
  ingredients: jsonb("ingredients").$type<string[]>().notNull(),
  steps: jsonb("steps").$type<string[]>().notNull(),
  isPublished: boolean("is_published").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

export type RecipeRow = typeof recipes.$inferSelect;

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => Buffer.from(v),
});

/** Uploaded photos, stored in Postgres (no external file service). Served by /media/[id]. */
export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentType: text("content_type").notNull(),
    data: bytea("data").notNull(),
    size: integer("size").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [check("media_size_chk", sql`${t.size} > 0 AND ${t.size} <= 2097152`)],
);
export type User = typeof users.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type Shipment = typeof shipments.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type Job = typeof jobs.$inferSelect;
