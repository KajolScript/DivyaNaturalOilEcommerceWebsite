import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "e2e-only-Password-123";

async function addToCart(page: Page, slug = "cold-pressed-groundnut-oil") {
  await page.goto(`/products/${slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /add to cart/i }).click();
  await expect(page.getByRole("button", { name: /added/i })).toBeVisible();
}

async function fillCheckout(page: Page, email: string) {
  await page.goto("/checkout");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Full name").fill("Test Buyer");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("House / flat, street").fill("221 Sample Road, Ward 3");
  await page.getByRole("textbox", { name: "PIN code", exact: true }).fill("302001");
  await page.getByRole("textbox", { name: "City", exact: true }).fill("Jaipur");
  await page.getByRole("combobox", { name: "State", exact: true }).selectOption("Rajasthan");
  await expect(page.getByText(/Includes GST of/)).toBeVisible();
}

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/account/);
}

test("home page renders brand, demo notice and bestsellers", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Divya Naturals home" })).toBeVisible();
  await expect(page.getByText(/Demo catalogue/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bestsellers" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("shop search and product structured data", async ({ page }) => {
  await page.goto("/shop?q=mustard");
  await expect(page.getByRole("link", { name: "Kachi Ghani Mustard Oil" }).first()).toBeVisible();
  await expect(page.getByText(/1 product/)).toBeVisible();
  await page.goto("/products/kachi-ghani-mustard-oil");
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  const data = JSON.parse(ld!);
  expect(data["@type"]).toBe("Product");
  expect(data.offers[0].priceCurrency).toBe("INR");
  expect(data.aggregateRating).toBeUndefined(); // no fabricated ratings
});

test("guest COD checkout reaches a private tracking page", async ({ page }) => {
  await addToCart(page);
  await page.goto("/cart");
  await expect(page.getByRole("link", { name: "Proceed to checkout" })).toBeVisible();
  await fillCheckout(page, "cod-buyer@example.test");
  await page.getByRole("radio", { name: /Cash on delivery/ }).check();
  await page.getByRole("button", { name: /Place order \(COD\)/ }).click();
  await page.waitForURL(/\/track\/[A-Za-z0-9_-]+\?placed=1/);
  await expect(page.getByText(/Thank you! Your order is placed/)).toBeVisible();
  const body = await page.locator("main").innerText();
  for (const pii of ["cod-buyer@example.test", "9876543210", "221 Sample Road", "Test Buyer"]) expect(body).not.toContain(pii);
});

test("online payment: failure then retry succeeds (test-mode gateway)", async ({ page }) => {
  await addToCart(page, "cold-pressed-coconut-oil");
  await fillCheckout(page, "online-buyer@example.test");
  await page.getByRole("button", { name: /Pay securely/ }).click();
  await expect(page.getByRole("heading", { name: "TEST MODE payment" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate failed payment" }).click();
  await expect(page.getByText(/payment was declined/i)).toBeVisible();
  await page.getByRole("button", { name: /Pay securely/ }).click();
  await page.getByRole("button", { name: "Simulate successful payment" }).click();
  await page.waitForURL(/\/track\//);
  await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();
});

test("admin is denied to anonymous users and customers", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin|\/login\?next=\/admin/);
  await login(page, "e2e-customer@example.test");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/access-denied/);
  const res = await page.request.get("/api/admin/orders/export");
  expect(res.status()).toBe(403);
});

test("admin can sign in and see orders", async ({ page }) => {
  await login(page, "e2e-admin@example.test");
  await page.goto("/admin/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^DN/ }).first()).toBeVisible();
});

test("tracking lookup rejects unknown orders", async ({ page }) => {
  await page.goto("/track");
  await page.getByLabel("Order number").fill("DN000000AAAAAA");
  await page.getByLabel("Email used at checkout").fill("nobody@example.test");
  await page.getByRole("button", { name: "Track order" }).click();
  await expect(page.getByText(/couldn't find an order/)).toBeVisible();
  await page.goto("/track/invalid-token-value-123456789");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("mobile navigation menu works", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Recipes" }).click();
  await expect(page.getByRole("heading", { name: "Recipes", level: 1 })).toBeVisible();
});
