"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { ADMIN_ONLY } from "@/lib/authz";
import { db } from "@/lib/db";
import { categories, contactMessages, coupons, inventory, productImages, products, productVariants, reviews, users, webhookEvents } from "@/lib/db/schema";
import { adjustStock } from "@/lib/inventory";
import { runJobs } from "@/lib/job-runner";
import { enqueueJob, retryJob } from "@/lib/jobs";
import { cancelOrder, receiveRto, updateReturn } from "@/lib/orders/manage";
import { reconcilePendingPayments, refundOrder } from "@/lib/orders/payments";
import { cancelShipment, markPacked, resetShipmentForRetry, syncShipment } from "@/lib/orders/shipments";
import { rupeesToPaise } from "@/lib/money";
import { getSettings, saveSettings, storeSettingsSchema } from "@/lib/settings";
import { verifyUploadedImage } from "@/lib/uploads/cloudinary";
import { slugify } from "@/lib/utils";
import { processRazorpayEvent, processShiprocketEvent, finishWebhook, type ShiprocketWebhook } from "@/lib/webhooks";
import { adminAction } from "./_lib";

const uuid = z.string().uuid();
const str = (max: number) => z.string().trim().max(max);
const optStr = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const rupees = z.string().trim().transform((v) => rupeesToPaise(v || "0"));
const intField = (min = 0, max = 1_000_000) => z.coerce.number().int().min(min).max(max);
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const fd = (form: FormData) => Object.fromEntries(form);

/** Parses "Label: value" lines into label fields. */
function parseLines(text: string | null | undefined) {
  return (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? { label: l.slice(0, i).trim().slice(0, 80), value: l.slice(i + 1).trim().slice(0, 500) } : { label: l.slice(0, 80), value: "" };
    });
}

/* ------------------------------------------------------------------ orders */
const _markPacked = adminAction("orders", async (form, user) => {
  const d = z
    .object({ orderId: uuid, lengthCm: intField(1, 200).optional(), breadthCm: intField(1, 200).optional(), heightCm: intField(1, 200).optional(), weightGrams: intField(1, 100_000).optional() })
    .parse(fd(form));
  const dims = d.lengthCm && d.breadthCm && d.heightCm && d.weightGrams ? { lengthCm: d.lengthCm, breadthCm: d.breadthCm, heightCm: d.heightCm, weightGrams: d.weightGrams } : undefined;
  await markPacked(d.orderId, user.id, dims);
  await runJobs({ types: ["create_shipment"], limit: 5 });
  return "Marked packed — shipment creation queued";
});
export async function markPackedAction(form: FormData) { return _markPacked(form); }

const _retryShipment = adminAction("orders", async (form, user) => {
  const orderId = uuid.parse(form.get("orderId"));
  await resetShipmentForRetry(orderId, user.id);
  await runJobs({ types: ["create_shipment"], limit: 5 });
  return "Shipment retry queued";
});
export async function retryShipmentAction(form: FormData) { return _retryShipment(form); }

const _resumeShipment = adminAction("orders", async (form, user) => {
  const orderId = uuid.parse(form.get("orderId"));
  await enqueueJob(db(), "create_shipment", { orderId }, { dedupeKey: `ship:resume:${orderId}:${Date.now()}` });
  await audit({ action: "shipment.resume", entityType: "order", entityId: orderId, actorUserId: user.id });
  const r = await runJobs({ types: ["create_shipment"], limit: 5 });
  return r.failed ? "Shipment step failed — see last error" : "Shipment steps resumed";
});
export async function resumeShipmentAction(form: FormData) { return _resumeShipment(form); }

const _cancelShipment = adminAction("orders", async (form, user) => {
  await cancelShipment(uuid.parse(form.get("orderId")), user.id);
  return "Shipment cancelled";
});
export async function cancelShipmentAction(form: FormData) { return _cancelShipment(form); }

const _syncShipment = adminAction("orders", async (form) => {
  await syncShipment({ orderId: uuid.parse(form.get("orderId")) });
  return "Tracking synced";
});
export async function syncShipmentAction(form: FormData) { return _syncShipment(form); }

const _cancelOrder = adminAction("orders", async (form, user) => {
  const d = z.object({ orderId: uuid, reason: str(200).min(3) }).parse(fd(form));
  await cancelOrder(d.orderId, d.reason, user.id);
  return "Order cancelled";
});
export async function cancelOrderAction(form: FormData) { return _cancelOrder(form); }

const _refund = adminAction(ADMIN_ONLY, async (form, user) => {
  const d = z.object({ orderId: uuid, amount: z.string().trim().optional(), reason: str(200).min(3) }).parse(fd(form));
  await refundOrder(d.orderId, d.amount ? rupeesToPaise(d.amount) : null, d.reason, user.id);
  return "Refund initiated";
});
export async function refundAction(form: FormData) { return _refund(form); }

const _receiveRto = adminAction("orders", async (form, user) => {
  const d = z.object({ orderId: uuid, restock: checkbox }).parse(fd(form));
  await receiveRto(d.orderId, user.id, d.restock);
  return "RTO marked received";
});
export async function receiveRtoAction(form: FormData) { return _receiveRto(form); }

const _clearAttention = adminAction("orders", async (form, user) => {
  const orderId = uuid.parse(form.get("orderId"));
  await db().execute(sql`UPDATE orders SET needs_attention = false, attention_reason = NULL WHERE id = ${orderId}`);
  await audit({ action: "order.attention_cleared", entityType: "order", entityId: orderId, actorUserId: user.id });
  return "Flag cleared";
});
export async function clearAttentionAction(form: FormData) { return _clearAttention(form); }

const _updateReturn = adminAction("orders", async (form, user) => {
  const d = z.object({ returnId: uuid, status: z.enum(["approved", "rejected", "received", "refunded", "closed"]), note: optStr(500), restock: checkbox }).parse(fd(form));
  await updateReturn(d.returnId, d.status, user.id, d.note ?? undefined, d.restock);
  return `Return ${d.status}`;
});
export async function updateReturnAction(form: FormData) { return _updateReturn(form); }

/* ------------------------------------------------------------------ catalogue */
const productSchema = z.object({
  name: str(120).min(2),
  slug: str(80).optional(),
  categoryId: z.string().optional().transform((v) => (v ? uuid.parse(v) : null)),
  shortDescription: optStr(300),
  description: optStr(5000),
  ingredients: optStr(1000),
  nutritionBasis: optStr(100),
  nutrition: z.string().optional(),
  labelInfo: z.string().optional(),
  hsnCode: z.string().trim().regex(/^$|^\d{4,8}$/, "HSN must be 4–8 digits").optional().transform((v) => v || null),
  seoTitle: optStr(70),
  seoDescription: optStr(170),
  sortOrder: intField(0, 10_000).default(0),
  isActive: checkbox,
  isFeatured: checkbox,
  isDemo: checkbox,
});

function productValues(d: z.infer<typeof productSchema>) {
  return {
    name: d.name,
    slug: slugify(d.slug || d.name),
    categoryId: d.categoryId,
    shortDescription: d.shortDescription,
    description: d.description,
    ingredients: d.ingredients,
    nutritionBasis: d.nutritionBasis,
    nutrition: parseLines(d.nutrition),
    labelInfo: parseLines(d.labelInfo),
    hsnCode: d.hsnCode,
    seoTitle: d.seoTitle,
    seoDescription: d.seoDescription,
    sortOrder: d.sortOrder,
    isActive: d.isActive,
    isFeatured: d.isFeatured,
    isDemo: d.isDemo,
  };
}

const _createProduct = adminAction("catalog", async (form, user) => {
  const d = productSchema.parse(fd(form));
  const [p] = await db().insert(products).values(productValues(d)).returning({ id: products.id });
  await audit({ action: "product.created", entityType: "product", entityId: p!.id, actorUserId: user.id });
  revalidatePath("/shop");
  return { to: `/admin/products/${p!.id}`, msg: "Product created — now add variants and images" };
}, "/admin/products");
export async function createProductAction(form: FormData) { return _createProduct(form); }

const _updateProduct = adminAction("catalog", async (form, user) => {
  const id = uuid.parse(form.get("id"));
  const d = productSchema.parse(fd(form));
  await db().update(products).set(productValues(d)).where(eq(products.id, id));
  await audit({ action: "product.updated", entityType: "product", entityId: id, actorUserId: user.id });
  revalidatePath("/shop");
  return "Product saved";
});
export async function updateProductAction(form: FormData) { return _updateProduct(form); }

const variantSchema = z.object({
  productId: uuid,
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, "SKU: 3–40 letters, digits or dashes"),
  name: str(40).min(1),
  price: rupees,
  mrp: rupees,
  taxRateBps: z.coerce.number().int().refine((v) => [0, 500, 1200, 1800, 2800].includes(v), "Choose a GST slab"),
  weightGrams: intField(1, 100_000),
  lengthCm: intField(1, 200),
  breadthCm: intField(1, 200),
  heightCm: intField(1, 200),
  sortOrder: intField(0, 1000).default(0),
  isActive: checkbox,
});

const _saveVariant = adminAction("catalog", async (form, user) => {
  const variantId = form.get("variantId");
  const d = variantSchema.parse(fd(form));
  if (d.price <= 0 || d.price > d.mrp) throw new z.ZodError([{ code: "custom", path: ["price"], message: "Price must be > 0 and ≤ MRP", input: d.price }]);
  const values = { productId: d.productId, sku: d.sku, name: d.name, pricePaise: d.price, mrpPaise: d.mrp, taxRateBps: d.taxRateBps, weightGrams: d.weightGrams, lengthCm: d.lengthCm, breadthCm: d.breadthCm, heightCm: d.heightCm, sortOrder: d.sortOrder, isActive: d.isActive };
  if (typeof variantId === "string" && variantId) {
    await db().update(productVariants).set(values).where(and(eq(productVariants.id, uuid.parse(variantId)), eq(productVariants.productId, d.productId)));
  } else {
    await db().transaction(async (tx) => {
      const [v] = await tx.insert(productVariants).values(values).returning({ id: productVariants.id });
      await tx.insert(inventory).values({ variantId: v!.id, onHand: 0 });
    });
  }
  await audit({ action: "variant.saved", entityType: "product", entityId: d.productId, actorUserId: user.id, data: { sku: d.sku } });
  revalidatePath("/shop");
  return "Variant saved";
});
export async function saveVariantAction(form: FormData) { return _saveVariant(form); }

const _addImage = adminAction("catalog", async (form, user) => {
  const d = z.object({ productId: uuid, publicId: z.string().max(300).optional(), url: z.string().max(500).optional(), alt: str(160).min(3, "Add alt text describing the image") }).parse(fd(form));
  let url: string;
  let publicId: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  if (d.publicId) {
    const r = await verifyUploadedImage(d.publicId);
    url = r.secure_url;
    publicId = r.public_id;
    width = r.width;
    height = r.height;
  } else if (d.url && /^\/(demo|brand|images)\/[\w\-./]+\.(svg|png|jpe?g|webp|avif)$/.test(d.url) && !d.url.includes("..")) {
    url = d.url; // bundled static asset
  } else {
    throw new Error("Upload an image, or reference a bundled /images/... file");
  }
  const count = await db().$count(productImages, eq(productImages.productId, d.productId));
  await db().insert(productImages).values({ productId: d.productId, url, publicId, alt: d.alt, width, height, sortOrder: count });
  await audit({ action: "image.added", entityType: "product", entityId: d.productId, actorUserId: user.id });
  return "Image added";
});
export async function addImageAction(form: FormData) { return _addImage(form); }

const _deleteImage = adminAction("catalog", async (form, user) => {
  const id = uuid.parse(form.get("imageId"));
  const [img] = await db().delete(productImages).where(eq(productImages.id, id)).returning();
  if (img) await audit({ action: "image.removed", entityType: "product", entityId: img.productId, actorUserId: user.id });
  return "Image removed";
});
export async function deleteImageAction(form: FormData) { return _deleteImage(form); }

const _saveCategory = adminAction("catalog", async (form) => {
  const d = z.object({ id: z.string().optional(), name: str(80).min(2), slug: str(80).optional(), description: optStr(300), sortOrder: intField(0, 1000).default(0), isActive: checkbox }).parse(fd(form));
  const values = { name: d.name, slug: slugify(d.slug || d.name), description: d.description, sortOrder: d.sortOrder, isActive: d.isActive };
  if (d.id) await db().update(categories).set(values).where(eq(categories.id, uuid.parse(d.id)));
  else await db().insert(categories).values(values);
  revalidatePath("/shop");
  return "Category saved";
}, "/admin/categories");
export async function saveCategoryAction(form: FormData) { return _saveCategory(form); }

const _adjustStock = adminAction("inventory", async (form, user) => {
  const d = z.object({ variantId: uuid, delta: z.coerce.number().int().min(-100_000).max(100_000).refine((v) => v !== 0, "Enter a non-zero change"), reason: z.enum(["restock", "adjustment"]), note: optStr(200), lowStockThreshold: intField(0, 10_000).optional() }).parse(fd(form));
  const onHand = await db().transaction((tx) => adjustStock(tx, d.variantId, d.delta, d.reason, user.id, d.note ?? undefined));
  if (d.lowStockThreshold !== undefined) await db().update(inventory).set({ lowStockThreshold: d.lowStockThreshold }).where(eq(inventory.variantId, d.variantId));
  return `Stock updated (on hand: ${onHand})`;
}, "/admin/inventory");
export async function adjustStockAction(form: FormData) { return _adjustStock(form); }

/* ------------------------------------------------------------------ marketing & moderation */
const _saveCoupon = adminAction("marketing", async (form, user) => {
  const d = z
    .object({
      id: z.string().optional(),
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, "Code: 3–20 letters/digits"),
      description: optStr(200),
      type: z.enum(["percent", "flat"]),
      value: z.string().trim(),
      minSubtotal: rupees,
      maxDiscount: z.string().trim().optional(),
      startsAt: z.string().optional(),
      endsAt: z.string().optional(),
      usageLimit: z.string().optional(),
      isActive: checkbox,
    })
    .parse(fd(form));
  const value = d.type === "percent" ? z.coerce.number().int().min(1).max(100).parse(d.value) : rupeesToPaise(d.value);
  const values = {
    code: d.code,
    description: d.description,
    type: d.type,
    value,
    minSubtotalPaise: d.minSubtotal,
    maxDiscountPaise: d.maxDiscount ? rupeesToPaise(d.maxDiscount) : null,
    startsAt: d.startsAt ? new Date(`${d.startsAt}T00:00:00+05:30`) : null,
    endsAt: d.endsAt ? new Date(`${d.endsAt}T23:59:59+05:30`) : null,
    usageLimit: d.usageLimit ? z.coerce.number().int().min(1).parse(d.usageLimit) : null,
    isActive: d.isActive,
  };
  if (d.id) await db().update(coupons).set(values).where(eq(coupons.id, uuid.parse(d.id)));
  else await db().insert(coupons).values(values);
  await audit({ action: "coupon.saved", entityType: "coupon", entityId: d.code, actorUserId: user.id });
  return "Coupon saved";
}, "/admin/coupons");
export async function saveCouponAction(form: FormData) { return _saveCoupon(form); }

const _moderateReview = adminAction("marketing", async (form, user) => {
  const d = z.object({ reviewId: uuid, status: z.enum(["approved", "rejected"]) }).parse(fd(form));
  await db().update(reviews).set({ status: d.status }).where(eq(reviews.id, d.reviewId));
  await audit({ action: `review.${d.status}`, entityType: "review", entityId: d.reviewId, actorUserId: user.id });
  revalidatePath("/products/[slug]", "page");
  return `Review ${d.status}`;
}, "/admin/reviews");
export async function moderateReviewAction(form: FormData) { return _moderateReview(form); }

const _markMessage = adminAction("customers", async (form) => {
  await db().update(contactMessages).set({ handled: true }).where(eq(contactMessages.id, uuid.parse(form.get("id"))));
  return "Marked handled";
}, "/admin/customers");
export async function markMessageHandledAction(form: FormData) { return _markMessage(form); }

const _setUserActive = adminAction(ADMIN_ONLY, async (form, user) => {
  const d = z.object({ userId: uuid, active: checkbox }).parse(fd(form));
  if (d.userId === user.id) throw new Error("You cannot deactivate yourself");
  await db().update(users).set({ isActive: d.active }).where(and(eq(users.id, d.userId), eq(users.role, "customer")));
  await audit({ action: d.active ? "user.activated" : "user.deactivated", entityType: "user", entityId: d.userId, actorUserId: user.id });
  return d.active ? "Customer re-activated" : "Customer deactivated";
}, "/admin/customers");
export async function setUserActiveAction(form: FormData) { return _setUserActive(form); }

/* ------------------------------------------------------------------ settings & operations */
const _saveSettings = adminAction(ADMIN_ONLY, async (form, user) => {
  const current = await getSettings();
  const g = (k: string) => (form.get(k) ?? "").toString().trim();
  const next = storeSettingsSchema.parse({
    ...current,
    storeName: g("storeName"),
    tagline: g("tagline"),
    legalName: g("legalName"),
    gstin: g("gstin").toUpperCase(),
    fssaiLicense: g("fssaiLicense"),
    registeredAddress: g("registeredAddress"),
    stateName: g("stateName"),
    stateCode: g("stateCode"),
    supportEmail: g("supportEmail"),
    supportPhone: g("supportPhone"),
    whatsappNumber: g("whatsappNumber").replace(/\D/g, ""),
    supportHours: g("supportHours"),
    pickupPincode: g("pickupPincode"),
    shippingFlatPaise: rupeesToPaise(g("shippingFlat") || "0"),
    freeShippingThresholdPaise: rupeesToPaise(g("freeShippingThreshold") || "0"),
    codEnabled: form.get("codEnabled") === "on",
    codFeePaise: rupeesToPaise(g("codFee") || "0"),
    codMaxOrderPaise: rupeesToPaise(g("codMaxOrder") || "0"),
    reservationMinutes: Number(g("reservationMinutes") || 20),
    packagingWeightGrams: Number(g("packagingWeightGrams") || 0),
    invoicePrefix: g("invoicePrefix"),
    returnWindowDays: Number(g("returnWindowDays") || 0),
    policiesReviewed: form.get("policiesReviewed") === "on",
    policies: { privacy: g("policy_privacy"), terms: g("policy_terms"), shipping: g("policy_shipping"), refund: g("policy_refund") },
    analytics: { ga4Id: g("ga4Id"), metaPixelId: g("metaPixelId") },
  });
  await saveSettings(next, user.id);
  await audit({ action: "settings.updated", entityType: "settings", entityId: "store", actorUserId: user.id });
  revalidatePath("/", "layout");
  return "Settings saved";
}, "/admin/settings");
export async function saveSettingsAction(form: FormData) { return _saveSettings(form); }

const _runJobsNow = adminAction("orders", async () => {
  const r = await runJobs({ limit: 25 });
  return `Jobs: ${r.done} done, ${r.failed} failed of ${r.claimed}`;
}, "/admin/operations");
export async function runJobsNowAction(form: FormData) { return _runJobsNow(form); }

const _reconcile = adminAction("orders", async () => {
  const r = await reconcilePendingPayments({ olderThanMinutes: 0 });
  return `Checked ${r.checked}: ${r.paid} paid, ${r.expired} expired, ${r.errors} errors`;
}, "/admin/operations");
export async function reconcileNowAction(form: FormData) { return _reconcile(form); }

const _retryJob = adminAction("orders", async (form) => {
  await retryJob(uuid.parse(form.get("jobId")));
  return "Job re-queued";
}, "/admin/operations");
export async function retryJobAction(form: FormData) { return _retryJob(form); }

const _reprocessWebhook = adminAction("orders", async (form) => {
  const id = uuid.parse(form.get("webhookId"));
  const w = await db().query.webhookEvents.findFirst({ where: eq(webhookEvents.id, id) });
  if (!w) throw new Error("Webhook not found");
  try {
    const outcome = w.provider === "razorpay" ? await processRazorpayEvent(w.payload as Parameters<typeof processRazorpayEvent>[0]) : await processShiprocketEvent(w.payload as ShiprocketWebhook);
    await finishWebhook(id, outcome);
    return `Webhook ${outcome}`;
  } catch (e) {
    await finishWebhook(id, "failed", (e as Error).message);
    throw e;
  }
}, "/admin/operations");
export async function reprocessWebhookAction(form: FormData) { return _reprocessWebhook(form); }
