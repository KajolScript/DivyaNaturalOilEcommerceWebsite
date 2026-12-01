import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { can } from "@/lib/authz-pure";
import { importProducts, applyBulkEdits, exportProductsCsv, parseProductCsv } from "@/lib/bulk";
import { bannerImage, getContent, publishedRecipes, safeLink, saveContent, defaultContent } from "@/lib/content";
import { parseCsv } from "@/lib/csv";
import type { Database } from "@/lib/db";
import { productVariants, products, users } from "@/lib/db/schema";
import { placeOrder } from "@/lib/orders/checkout";
import { gstSummary, parseRange } from "@/lib/report-math";
import { gstReport, productReport, salesReport } from "@/lib/reports";
import { changeOwnPassword, createStaff, resetStaffPassword, updateStaff } from "@/lib/staff";
import { checkoutInput, freshDb, setStock, stockOf, variantBySku } from "../helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string; sv?: number } } }));
vi.mock("@/lib/auth", () => ({ auth: async () => session.current, signIn: vi.fn(), signOut: vi.fn(), handlers: {} }));

let database: Database;
let adminId: string;
beforeEach(async () => {
  database = await freshDb();
  session.current = null;
  const [a] = await database.insert(users).values({ email: "boss@example.com", role: "admin" }).returning();
  adminId = a!.id;
});

const staffInput = { name: "Packer", email: "packer@example.com", role: "staff" as const, permissions: ["orders" as const], password: "temporary-pass-123" };
const userRow = (id: string) => database.query.users.findFirst({ where: eq(users.id, id) });

describe("team access", () => {
  it("limits staff to granted areas and enforces it on APIs", async () => {
    const id = await createStaff(staffInput, adminId);
    const u = (await userRow(id))!;
    expect(can(u, "orders")).toBe(true);
    expect(can(u, "reports")).toBe(false);
    expect(can({ ...u, role: "customer" }, "orders")).toBe(false);
    session.current = { user: { id, sv: u.sessionVersion } };
    const reports = await import("@/app/api/admin/reports/[kind]/route");
    const catalog = await import("@/app/api/admin/products/export/route");
    const req = new Request("http://localhost/x");
    expect((await reports.GET(req, { params: Promise.resolve({ kind: "sales" }) })).status).toBe(403);
    expect((await catalog.GET()).status).toBe(403);
    await updateStaff(id, { role: "staff", permissions: ["reports", "catalog"], isActive: true }, adminId);
    expect((await reports.GET(req, { params: Promise.resolve({ kind: "gst" }) })).status).toBe(200);
    expect((await catalog.GET()).status).toBe(200);
  });

  it("invalidates old sessions after a password change or reset", async () => {
    const id = await createStaff(staffInput, adminId);
    const { currentUser } = await import("@/lib/authz");
    session.current = { user: { id, sv: (await userRow(id))!.sessionVersion } };
    expect(await currentUser()).not.toBeNull();
    await expect(changeOwnPassword(id, "wrong-password", "a-brand-new-password")).rejects.toThrow(/incorrect/);
    await changeOwnPassword(id, staffInput.password, "a-brand-new-password");
    expect(await currentUser()).toBeNull();
    session.current = { user: { id, sv: (await userRow(id))!.sessionVersion } };
    await resetStaffPassword(id, "another-temp-password", adminId);
    expect(await currentUser()).toBeNull();
  });

  it("protects admins and rejects weak passwords or duplicate team emails", async () => {
    await expect(createStaff({ ...staffInput, password: "short" }, adminId)).rejects.toThrow(/12/);
    await createStaff(staffInput, adminId);
    await expect(createStaff(staffInput, adminId)).rejects.toThrow(/already/);
    await expect(updateStaff(adminId, { role: "staff", permissions: [], isActive: true }, adminId)).rejects.toThrow(/own/);
    const second = await createStaff({ ...staffInput, email: "two@example.com", role: "admin" }, adminId);
    await database.update(users).set({ isActive: false }).where(eq(users.id, adminId));
    await expect(updateStaff(second, { role: "staff", permissions: [], isActive: true }, adminId + "x")).rejects.toThrow(/other active admin/);
  });
});

describe("reports", () => {
  it("counts sales, excludes unpaid orders and balances GST", async () => {
    const v = await variantBySku(database, "DN-GN-5L");
    await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }], { paymentMethod: "cod", couponCode: "DEMO10" }), null);
    await placeOrder(checkoutInput([{ variantId: v.id, quantity: 1 }]), null); // unpaid online
    const r = parseRange();
    const s = await salesReport(r);
    expect(s.totals).toMatchObject({ orders: 1, discount: 10000, gross: v.pricePaise });
    expect(s.series).toHaveLength(30);
    expect((await productReport(r))[0]).toMatchObject({ sku: "DN-GN-5L", units: 1, revenue: v.pricePaise });
    const g = await gstReport(r);
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]!.taxablePaise + g.rows[0]!.taxPaise).toBe(v.pricePaise - 10000);
    expect(g.rows[0]!.supply).toBe("unknown");
  });

  it("splits GST by state and keeps date ranges sane", () => {
    const line = { orderId: "o", hsn: "1508", rateBps: 500, lineTotalPaise: 10500, taxPaise: 501, quantity: 1 };
    const totals = new Map([["o", { subtotalPaise: 10500, discountPaise: 0 }]]);
    expect(gstSummary([{ ...line, shipState: "Rajasthan" }], totals, "rajasthan")[0]).toMatchObject({ supply: "intra", cgstPaise: 250, sgstPaise: 251, igstPaise: 0 });
    expect(gstSummary([{ ...line, shipState: "Delhi" }], totals, "Rajasthan")[0]).toMatchObject({ supply: "inter", igstPaise: 501, cgstPaise: 0 });
    const now = new Date("2026-12-01T20:00:00Z"); // already 2 Dec in India
    expect(parseRange(null, null, now)).toMatchObject({ from: "2026-11-03", to: "2026-12-02" });
    expect(parseRange("2026-12-05", "2026-12-01")).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
    expect(parseRange("2020-01-01", "2026-12-01").from).toBe("2025-12-01");
    expect(parseRange("2026-02-31", "garbage", now).to).toBe("2026-12-02");
  });
});

describe("bulk tools", () => {
  const edit = (csv: string, sku: string, from: string, to: string) =>
    csv.split("\r\n").map((l) => (l.includes(`"${sku}"`) ? l.replace(from, to) : l)).join("\r\n");

  it("parses quoted CSV", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
    expect(() => parseCsv('a\n"oops')).toThrow(/quote/);
  });

  it("round-trips the export with no changes", async () => {
    const r = await importProducts(await exportProductsCsv(), { actorId: adminId, dryRun: false, canStock: true });
    expect(r).toMatchObject({ ok: true, applied: true, productsCreated: 0, variantsCreated: 0, variantsUpdated: 0, stockChanges: 0 });
  });

  it("dry run changes nothing; import applies price and stock", async () => {
    const v = await variantBySku(database, "DN-GN-1L");
    const csv = edit(await exportProductsCsv(), "DN-GN-1L", '"349.00"', '"329.00"').replace(/(DN-GN-1L.*)"60","yes"/, '$1"75","yes"');
    expect(await importProducts(csv, { actorId: adminId, dryRun: true, canStock: true })).toMatchObject({ ok: true, applied: false, variantsUpdated: 1, stockChanges: 1 });
    expect((await variantBySku(database, "DN-GN-1L")).pricePaise).toBe(34900);
    expect((await stockOf(database, v.id)).onHand).toBe(60);
    await importProducts(csv, { actorId: adminId, dryRun: false, canStock: true });
    expect((await variantBySku(database, "DN-GN-1L")).pricePaise).toBe(32900);
    expect((await stockOf(database, v.id)).onHand).toBe(75);
  });

  it("is all-or-nothing and respects stock permission and reservations", async () => {
    const base = await exportProductsCsv();
    const bad = edit(edit(base, "DN-GN-1L", '"349.00"', '"329.00"'), "DN-MU-1L", '"249.00"', '"999.00"'); // price above MRP
    expect((await importProducts(bad, { actorId: adminId, dryRun: false, canStock: true })).errors[0]).toMatch(/MRP/);
    expect((await variantBySku(database, "DN-GN-1L")).pricePaise).toBe(34900);
    const stock = base.replace(/(DN-GN-1L.*)"60","yes"/, '$1"61","yes"');
    expect((await importProducts(stock, { actorId: adminId, dryRun: false, canStock: false })).errors[0]).toMatch(/permission/);
    const v = await variantBySku(database, "DN-GN-1L");
    await placeOrder(checkoutInput([{ variantId: v.id, quantity: 5 }]), null);
    const low = base.replace(/(DN-GN-1L.*)"60","yes"/, '$1"2","yes"');
    expect((await importProducts(low, { actorId: adminId, dryRun: false, canStock: true })).errors[0]).toMatch(/reserved/);
  });

  it("creates new products hidden and rejects bad files", async () => {
    const header = (await exportProductsCsv()).split("\r\n")[0]!;
    const row = "castor-oil,Castor Oil,,1515,DN-CA-1L,1 L,199,220,5,1000,9,9,28,12,yes";
    expect(await importProducts(`${header}\r\n${row}`, { actorId: adminId, dryRun: false, canStock: true })).toMatchObject({ applied: true, productsCreated: 1, variantsCreated: 1 });
    const p = await database.query.products.findFirst({ where: eq(products.slug, "castor-oil") });
    expect(p?.isActive).toBe(false);
    expect(parseProductCsv("a,b\n1,2").errors[0]).toMatch(/Missing columns/);
    expect(parseProductCsv(`${header}\n${row}\n${row}`).errors[0]).toMatch(/more than once/);
  });

  it("bulk edit applies stock as a change and rolls back on any bad price", async () => {
    const a = await variantBySku(database, "DN-GN-1L");
    const b = await variantBySku(database, "DN-MU-1L");
    await setStock(database, a.id, 50); // someone sold 10 after the grid was loaded at 60
    await applyBulkEdits([{ variantId: a.id, stockDelta: 5 }], adminId, true);
    expect((await stockOf(database, a.id)).onHand).toBe(55);
    await expect(applyBulkEdits([{ variantId: a.id, pricePaise: 30000 }, { variantId: b.id, pricePaise: 9999999 }], adminId, true)).rejects.toThrow(/MRP/);
    const still = await database.query.productVariants.findFirst({ where: eq(productVariants.id, a.id) });
    expect(still?.pricePaise).toBe(34900);
  });
});

describe("website content", () => {
  it("has safe defaults, starter recipes and rejects unsafe links", async () => {
    expect((await getContent()).heroTitle).toBeTruthy();
    expect(await publishedRecipes()).toHaveLength(3);
    await saveContent({ ...defaultContent(), heroTitle: "Fresh headline" }, adminId);
    expect((await getContent()).heroTitle).toBe("Fresh headline");
    for (const bad of ["javascript:alert(1)", "//evil.example", "data:text/html,x"]) expect(safeLink.safeParse(bad).success).toBe(false);
    expect(safeLink.safeParse("/shop").success).toBe(true);
    expect(bannerImage.safeParse("https://evil.example/a.png").success).toBe(false);
    expect(bannerImage.safeParse("/images/../x.png").success).toBe(false);
  });
});
