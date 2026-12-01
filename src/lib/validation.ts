import { z } from "zod";

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

const trimmed = (min: number, max: number, msg?: string) => z.string().trim().min(min, msg).max(max);

export const pincodeSchema = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit PIN code");
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=[6-9]\d{9}$)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"));
export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email").max(254);

export const addressSchema = z.object({
  name: trimmed(2, 80, "Enter the recipient's name"),
  phone: phoneSchema,
  line1: trimmed(5, 160, "Enter house / street"),
  line2: z.string().trim().max(160).optional().or(z.literal("")),
  landmark: z.string().trim().max(120).optional().or(z.literal("")),
  city: trimmed(2, 60, "Enter city"),
  state: z.enum(INDIAN_STATES, { message: "Choose a state" }),
  pincode: pincodeSchema,
});
export type AddressInput = z.infer<typeof addressSchema>;

export const cartItemsSchema = z
  .array(z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(50) }))
  .min(1, "Your cart is empty")
  .max(30);

export const checkoutSchema = z.object({
  idempotencyKey: z.string().uuid(),
  items: cartItemsSchema,
  email: emailSchema,
  address: addressSchema,
  paymentMethod: z.enum(["online", "cod"]),
  couponCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(40)
    .optional()
    .transform((v) => (v ? v : undefined)),
  note: z.string().trim().max(500).optional(),
  saveAddress: z.boolean().optional(),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const quoteSchema = z.object({
  items: cartItemsSchema,
  pincode: pincodeSchema,
  paymentMethod: z.enum(["online", "cod"]).default("online"),
  couponCode: z.string().trim().toUpperCase().max(40).optional(),
});

export const registerSchema = z.object({
  name: trimmed(2, 80, "Enter your name"),
  email: emailSchema,
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });

export const contactSchema = z.object({
  name: trimmed(2, 80, "Enter your name"),
  email: emailSchema,
  phone: z.string().trim().max(20).optional(),
  message: trimmed(10, 2000, "Message must be at least 10 characters"),
});

export const reviewSchema = z.object({
  productId: z.string().uuid(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(100).optional(),
  body: trimmed(10, 2000, "Review must be at least 10 characters"),
});
