# Divya Naturals — D2C edible-oil store

Next.js 16 (App Router) · TypeScript strict · Tailwind 4 · shadcn-style UI · Drizzle + Neon Postgres · Auth.js v5 · Razorpay · Shiprocket · Resend · Zustand · Zod + React Hook Form.

> **Status:** feature-complete and passing lint, typecheck, unit/integration tests, the production build and the Playwright smoke tests, all against **mock adapters and embedded Postgres**. None of the live integrations (Razorpay, Shiprocket, Resend) has been tested with real credentials yet. Treat the store as **not production-ready** until you finish the go-live checklist below.

The catalogue is **demo data** (`is_demo = true`, shown with "Demo" badges and a site banner). Before launch, replace products, prices, pack sizes, nutrition, label details, brand copy (`src/content/brand.ts`), and the business/legal settings.

---

## 1. Local setup

```bash
npm ci
cp .env.example .env.local          # then edit
npm run db:migrate
npm run db:seed                      # demo catalogue + default settings
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-unique-password' npm run admin:create
npm run dev
```

**No Postgres yet?** Set `DATABASE_URL=pglite:./.data/pglite` and `APP_ENV=development`. That uses embedded PGlite, which is for development and tests only and is refused when `APP_ENV=production`. For full local checkout without provider accounts, add:

```
PAYMENTS_MODE=mock   SHIPPING_MODE=mock   EMAIL_MODE=mock
RAZORPAY_WEBHOOK_SECRET=local  SHIPROCKET_WEBHOOK_TOKEN=local
```

Mock payments show a clearly labelled **TEST MODE** panel at checkout instead of the Razorpay popup. The panel produces a signed callback that goes through the real verification code.

## 2. Commands

| Command | What it does |
|---|---|
| `npm run lint` / `npm run typecheck` | ESLint (next core-web-vitals + TS) / `tsc --noEmit` |
| `npm test` | Vitest: unit + integration tests on in-memory PGlite |
| `npm run build` | Production build |
| `npm run test:e2e` | Playwright smoke tests, desktop + mobile (run `npm run build` first; first time also run `npx playwright install chromium`) |
| `npm run check` | lint + typecheck + test + build |
| `npm run db:generate` | New migration from `src/lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations (uses `DIRECT_DATABASE_URL` when set) |
| `npm run db:seed` | Idempotent demo seed |
| `npm run admin:create` | Create or promote an admin/staff user (`ADMIN_ROLE=staff` is optional). There is no public admin signup. |
| `npm run jobs:run` | One maintenance tick from the CLI (same as the cron endpoint) |

## 3. Architecture notes

- **Money** is stored as integer paise. Prices are GST-inclusive, and tax is derived per line after the discount is allocated.
- **Checkout** (`src/lib/orders/checkout.ts`): the server re-prices from the database, validates the coupon, and re-quotes shipping and serviceability for the PIN. Then a single transaction does the following:
  - inserts the order with immutable line snapshots (a DB trigger rejects `UPDATE` on `order_items`)
  - takes an atomic conditional stock reservation (`on_hand - reserved >= qty`), so concurrent buyers cannot oversell
  - consumes a coupon use (conditional on the usage limit)
  - records an audit log entry

  Checkout is idempotent on a client-generated `idempotencyKey`.
- **Online payments** (`src/lib/orders/payments.ts`): the Checkout signature is verified, but an order is marked paid only after the payment is **fetched from Razorpay**, matched to our gateway order, amount and currency, and captured if it was only authorized. Payment is then applied once under a row lock. Webhooks go through the same code path: raw-body HMAC check, dedupe on `x-razorpay-event-id`, tolerant of out-of-order delivery. Unpaid orders keep their stock for `reservationMinutes` (settings). Reconciliation then asks Razorpay about every open order, applies any captures, and only after that expires and releases the order. A payment that arrives after expiry re-acquires stock, or flags the order for refund.
- **COD** is available only when enabled in settings, the courier supports COD for the PIN, and the order is under the COD limit.
- **Shipping** (`src/lib/orders/shipments.ts`): a shipment is created only after the admin marks a *paid / confirmed-COD* order as **packed**. The steps run as a durable job: create order → assign AWB → label → pickup. Each step is persisted, so a retry resumes where it stopped. If a create call times out or returns 5xx, the next attempt first looks the order up by our stable reference (the order number), so retries don't create duplicate shipments. Tracking webhooks and polls are deduplicated per scan and only ever move status forward (or into RTO). Delivered COD orders become `cod_collected`. RTO-delivered orders are flagged for restock.
- **Durable outbox**: the `jobs` table is claimed with `FOR UPDATE SKIP LOCKED` and retried with backoff. Emails and shipment creation are enqueued in the same transaction as the state change. Email failures never touch order state.
- **Tracking privacy**: `/track/<token>` uses an HMAC token (only its hash is stored). The page shows status, items and courier scans, and never name, phone, email or street address. Rotating `AUTH_SECRET` invalidates old tracking links.
- **Security**:
  - Every admin page, action and API re-loads the user and role from the DB (the JWT alone is never trusted).
  - JSON POSTs check that the request comes from the same origin.
  - Server Actions use Next's built-in origin checks.
  - Rate limits are stored in Postgres.
  - Input is validated with Zod.
  - Queries are parameterized (Drizzle).
  - Security headers are set in `next.config.ts`.
  - CSV export guards against formula injection.
  - Secrets are never logged.
- **Fail closed**: with `APP_ENV=production` (or `NODE_ENV=production` when `APP_ENV` is unset), mock modes and PGlite throw, and each live adapter throws if any credential it needs is missing.

## Admin features

- **Reports** (`/admin/reports`): date-range sales, daily chart, best sellers, payment split, GST on goods by HSN and rate; CSV downloads. GST on shipping/COD charges is not included.
- **Website content** and **Recipes**: announcement strip, home banner, brand story, label guide cards, section on/off switches, and recipe create/edit/delete. Plain text only. This replaces editing `src/content/brand.ts`, which now only supplies the defaults.
- **Bulk tools**: product CSV export and import (matched by SKU, "Check file" dry run, all-or-nothing, new products start hidden), a price/MRP/stock grid, and on the Orders page: pack selected, print packing slips, export selected.
- **Team**: admins add staff and grant areas (orders, products, stock, customers, marketing, reports, content). Refunds, settings, team and the activity log are admin-only. Password changes and resets sign out existing sessions. Everyone can change their own password under **My password**.

## 4. Integrations: setup and verification

### Razorpay
1. Dashboard → API Keys: use `rzp_test_…` keys first. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
2. Dashboard → Webhooks: URL `https://<domain>/api/webhooks/razorpay`, with events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`. Set the secret as `RAZORPAY_WEBHOOK_SECRET`.
3. In test mode, verify: a successful payment, a declined payment followed by a retry, closing the popup, and a refund from the admin order page.

### Shiprocket
1. Settings → API → **Add New API User** (a separate email from your main login). Set `SHIPROCKET_API_EMAIL` and `SHIPROCKET_API_PASSWORD`.
2. Set `SHIPROCKET_PICKUP_LOCATION` to the exact pickup nickname. Set the same PIN in **Admin → Settings → Pickup PIN**.
3. Settings → API → Webhooks: URL `https://<domain>/api/webhooks/courier-tracking`, with a security token equal to `SHIPROCKET_WEBHOOK_TOKEN` (sent as `x-api-key`). Shiprocket rejects URLs containing "shiprocket", "kartrocket", "sr" or "kr", which is why the path is named this way. Make sure **your domain** doesn't contain those either.
4. Endpoint paths were checked against Shiprocket's API docs page (webhook spec) and Shiprocket's official MCP server source, because the endpoint reference itself didn't render for automated fetching. **Before going live**, place one real low-value order and walk it through every step: serviceability, create, AWB, label, pickup, tracking, cancel. Correct any field mappings in `src/lib/shipping/shiprocket.ts` if needed.
5. Shiprocket tokens are cached, encrypted with `AUTH_SECRET`, in the `settings` table for 8 days (the docs say 10).

### Resend
Verify your sending domain, then set `RESEND_API_KEY`, `EMAIL_FROM` (on that domain) and, optionally, `STORE_NOTIFICATION_EMAIL`.

### Product photos
No external service. Photos uploaded in the admin are resized in the browser (max 1600 px, WebP), checked on the server by their file bytes (JPG/PNG/WebP only, 2 MB max), stored in the `media` table and served from `/media/<id>` with long-term caching. Total storage is capped at 300 MB so a free database plan isn't filled. Photos are included in database backups. If the catalogue grows large, move them to object storage.

### Analytics (optional)
GA4 / Meta Pixel IDs go in Admin → Settings or `NEXT_PUBLIC_*`. They load only after the visitor opts in on the consent banner. Purchase events send order number, value and variant ids only, never PII.

## 5. Scheduled reconciliation

`/api/jobs/run` (GET/POST, `Authorization: Bearer $CRON_SECRET`) reconciles pending payments, queues tracking polls for shipments in motion, and drains the job queue.

- `vercel.json` schedules it **once daily**. That works on every Vercel plan, but cron frequency and limits depend on your plan (and change over time). Check the current Vercel docs before relying on a tighter schedule.
- For more frequent runs, use a Pro plan cron, or any external scheduler (e.g. GitHub Actions or an uptime pinger) calling the endpoint with the bearer token.
- Staff can also trigger **Run jobs now** and **Reconcile payments now** from **Admin → Jobs & webhooks**. The same page lets you retry dead jobs and reprocess failed webhooks.
- Checkout and admin actions also process their jobs immediately where possible. The schedule is the safety net.

## 6. Deployment (Vercel + Neon)

1. Create a Neon project. Copy the **pooled** URL into `DATABASE_URL` and the **direct** URL into `DIRECT_DATABASE_URL`.
2. Push to GitHub, then import the repo in Vercel. The functions use the Node.js runtime. **Commercial use requires an eligible paid Vercel plan.** Neon free-tier quotas also change; check them before launch.
3. Set every variable from `.env.example` in Vercel (Production + Preview), with `APP_ENV=production`, the live provider modes, `NEXT_PUBLIC_SITE_URL`/`AUTH_URL` set to your domain, and a strong `AUTH_SECRET` and `CRON_SECRET`.
4. Run migrations against production from a trusted machine: `DIRECT_DATABASE_URL=… npm run db:migrate`. Then create the admin with `npm run admin:create`. Seed the demo catalogue **only** on staging.
5. Configure the provider webhooks (section 4), then do a full test-mode order before switching to live keys.

Nothing has been deployed by this build.

### Staging preview for client review (Vercel + Neon, test mode)

`APP_ENV=staging` is a hosted review copy. It needs real Postgres, allows the mock payment/shipping/email adapters, and shows a "Preview site" banner. No real money moves.

1. Vercel → **Add New → Project** → import the GitHub repo. Leave the framework (Next.js) and build settings at their defaults; the `vercel-build` script is used automatically.
2. Project → **Storage → Create Database → Neon**, and connect it to the project. This adds `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. Project → **Settings → Environment Variables**: add `APP_ENV=staging`, `AUTH_SECRET`, `CRON_SECRET`, `PAYMENTS_MODE=mock`, `RAZORPAY_WEBHOOK_SECRET`, `SHIPPING_MODE=mock`, `SHIPROCKET_WEBHOOK_TOKEN`, `EMAIL_MODE=mock`, `SEED_DEMO=true`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
4. Redeploy. On each build, `scripts/vercel-setup.ts` applies migrations, keeps the demo catalogue in place, and creates the admin if it does not exist. It never overwrites an existing password; to force a reset from `ADMIN_PASSWORD`, set `ADMIN_PASSWORD_RESET=true` for one deploy, then remove it.
5. Share the production URL (`<project>.vercel.app`). Preview-branch URLs are behind Vercel login by default.

Every push to `master` redeploys automatically. Customer data entered by reviewers persists in Neon until you reset that database.

## 7. Backup and recovery

- Neon offers point-in-time restore / branching within your plan's history window. Before every migration, create a branch or snapshot.
- For extra safety, take periodic logical dumps: `pg_dump "$DIRECT_DATABASE_URL" -Fc -f backup-$(date +%F).dump`. Store them encrypted, off-platform.
- To restore: `pg_restore -d "$TARGET_URL" --clean --if-exists backup.dump`, then redeploy. After a restore, run **Reconcile payments now** so Razorpay state is re-applied. Check the Shiprocket panel for shipments created after the backup point.
- Losing `AUTH_SECRET` invalidates sessions, tracking links and the cached Shiprocket token. Keep it in a password manager.

## 8. Go-live checklist (business inputs still needed)

- [ ] Real products, pack sizes, prices/MRP, HSN codes, GST rates, packed weights and dimensions; product photos (uploaded via admin); turn off `Demo data` on every product, or delete the demo ones
- [ ] Lab-tested nutrition values and statutory label details (FSSAI licence no., manufacturer/packer, best-before, storage)
- [ ] Admin → Settings: legal name, GSTIN, registered address and state, FSSAI, support email/phone/WhatsApp, pickup PIN, shipping/COD rules
- [ ] Brand story copy (`src/content/brand.ts`); policies reviewed by a professional, then tick "Policies reviewed"
- [ ] Remove or replace the demo `DEMO10` coupon
- [ ] Live credentials: Neon, Razorpay (KYC complete), Shiprocket API user + pickup, Resend domain
- [ ] End-to-end test in provider sandboxes, then one real low-value order
- [ ] Invoice format confirmed with your accountant (tax treatment of shipping/COD charges)
