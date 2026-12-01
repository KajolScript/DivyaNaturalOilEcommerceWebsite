import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx } from "@/lib/db";
import { settings } from "@/lib/db/schema";

/**
 * Business configuration editable from /admin/settings. Defaults are deliberately empty for
 * legal/business identity so nothing is invented; the storefront hides unset fields.
 */
export const storeSettingsSchema = z.object({
  storeName: z.string().min(1).max(80).default("Divya Naturals"),
  tagline: z.string().max(160).default(""),
  legalName: z.string().max(160).default(""),
  gstin: z
    .string()
    .max(15)
    .regex(/^$|^[0-9]{2}[A-Z0-9]{13}$/, "GSTIN must be 15 characters")
    .default(""),
  fssaiLicense: z.string().max(20).default(""),
  registeredAddress: z.string().max(400).default(""),
  stateName: z.string().max(60).default(""),
  stateCode: z
    .string()
    .regex(/^$|^[0-9]{2}$/, "Two-digit GST state code")
    .default(""),
  supportEmail: z.union([z.literal(""), z.string().email()]).default(""),
  supportPhone: z.string().max(20).default(""),
  whatsappNumber: z
    .string()
    .regex(/^$|^[1-9][0-9]{9,14}$/, "Digits only, with country code, e.g. 9198xxxxxxxx")
    .default(""),
  supportHours: z.string().max(120).default(""),
  pickupPincode: z
    .string()
    .regex(/^$|^[1-9][0-9]{5}$/, "Six-digit PIN")
    .default(""),
  shippingFlatPaise: z.number().int().min(0).default(6000),
  freeShippingThresholdPaise: z.number().int().min(0).default(99900),
  codEnabled: z.boolean().default(false),
  codFeePaise: z.number().int().min(0).default(4000),
  codMaxOrderPaise: z.number().int().min(0).default(300000),
  reservationMinutes: z.number().int().min(5).max(120).default(20),
  packagingWeightGrams: z.number().int().min(0).default(150),
  invoicePrefix: z.string().max(12).default("DN"),
  returnWindowDays: z.number().int().min(0).max(60).default(7),
  policiesReviewed: z.boolean().default(false),
  policies: z
    .object({
      privacy: z.string().max(20000).default(""),
      terms: z.string().max(20000).default(""),
      shipping: z.string().max(20000).default(""),
      refund: z.string().max(20000).default(""),
    })
    .default({ privacy: "", terms: "", shipping: "", refund: "" }),
  analytics: z
    .object({ ga4Id: z.string().max(20).default(""), metaPixelId: z.string().max(20).default("") })
    .default({ ga4Id: "", metaPixelId: "" }),
});

export type StoreSettings = z.infer<typeof storeSettingsSchema>;
const KEY = "store";

export function defaultSettings(): StoreSettings {
  return storeSettingsSchema.parse({});
}

export async function getSettings(tx: DbOrTx = db()): Promise<StoreSettings> {
  const row = await tx.query.settings.findFirst({ where: eq(settings.key, KEY) });
  const parsed = storeSettingsSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : defaultSettings();
}

export async function saveSettings(value: StoreSettings, actorUserId: string | null, tx: DbOrTx = db()) {
  const data = storeSettingsSchema.parse(value);
  await tx
    .insert(settings)
    .values({ key: KEY, value: data, updatedBy: actorUserId })
    .onConflictDoUpdate({ target: settings.key, set: { value: data, updatedBy: actorUserId, updatedAt: new Date() } });
  return data;
}

export function whatsappLink(s: StoreSettings, text?: string) {
  if (!s.whatsappNumber) return null;
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${s.whatsappNumber}${q}`;
}
