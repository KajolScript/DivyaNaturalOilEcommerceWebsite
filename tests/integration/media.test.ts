import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/db";
import { media, productImages, products, users } from "@/lib/db/schema";
import { deleteMediaIfUnused, mediaExists, saveMedia, sniffImageType } from "@/lib/media";
import { freshDb } from "../helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: async () => session.current, signIn: vi.fn(), signOut: vi.fn(), handlers: {} }));

const PNG = readFileSync("public/brand/divya-naturals-logo.png");
let database: Database;
beforeEach(async () => {
  database = await freshDb();
  session.current = null;
});

const makeUser = async (role: "admin" | "staff" | "customer", permissions?: string[]) => {
  const [u] = await database.insert(users).values({ email: `${role}-${Math.random()}@example.com`, role, permissions }).returning();
  return u!.id;
};
async function upload(bytes: Buffer, origin = "http://localhost:3000") {
  const { POST } = await import("@/app/api/admin/uploads/route");
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], "x.png", { type: "image/png" }));
  return POST(new Request("http://localhost:3000/api/admin/uploads", { method: "POST", body, headers: { origin, host: "localhost:3000" } }));
}

describe("photo storage", () => {
  it("identifies images by content, not by name", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull();
    expect(sniffImageType(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
  });

  it("allows only permitted team members, same origin and real images", async () => {
    expect((await upload(PNG)).status).toBe(401);
    session.current = { user: { id: await makeUser("customer") } };
    expect((await upload(PNG)).status).toBe(403);
    session.current = { user: { id: await makeUser("staff", ["orders"]) } };
    expect((await upload(PNG)).status).toBe(403);
    session.current = { user: { id: await makeUser("admin") } };
    expect((await upload(PNG, "https://evil.example")).status).toBe(403);
    expect((await upload(Buffer.from("not an image at all, just text"))).status).toBe(422);
    expect((await upload(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]))).status).toBe(413);
    expect(await database.$count(media)).toBe(0);
  });

  it("serves the exact bytes with safe headers and removes unused photos only", async () => {
    session.current = { user: { id: await makeUser("admin") } };
    const res = await upload(PNG);
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    const { GET } = await import("@/app/media/[id]/route");
    const served = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: url.split("/").pop()! }) });
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "nope" }) })).status).toBe(404);

    const p = (await database.select().from(products).limit(1))[0]!;
    await database.insert(productImages).values({ productId: p.id, url, alt: "photo" });
    await deleteMediaIfUnused(url);
    expect(await mediaExists(url)).toBe(true);
    await database.delete(productImages);
    await deleteMediaIfUnused(url);
    expect(await mediaExists(url)).toBe(false);
  });

  it("rejects empty and oversized data", async () => {
    const id = await makeUser("admin");
    await expect(saveMedia(Buffer.alloc(0), id)).rejects.toThrow(/2 MB/);
  });
});
