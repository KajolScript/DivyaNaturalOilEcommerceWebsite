# BUILD_STATUS

Resume point for the build. Keep short; tick items as they pass checks.

## Decisions
- Next.js 16 App Router, React 19, TS 5.9 strict, Tailwind 4, hand-written shadcn-style UI (components.json present).
- DB: Drizzle + node-postgres (Neon pooled URL) in prod; PGlite (`DATABASE_URL=pglite:...`) for local demo/tests only (refused when APP_ENV=production).
- Auth.js v5 (next-auth 5.0.0-beta.32) credentials + JWT; roles re-read from DB on every protected request.
- Money = integer paise; GST-inclusive prices; tracking token = HMAC(AUTH_SECRET, orderId), only hash stored.
- Mock adapters only when PAYMENTS_MODE/SHIPPING_MODE/EMAIL_MODE=mock and APP_ENV != production.
- Shiprocket endpoints verified against docs page (webhook spec) + official bfrs/shiprocket-mcp source; Razorpay verified against docs.

## Phases
- [x] 1 Deps, configs, env, schema (26 tables), migrations (+ immutable order_items trigger), seed, admin script
- [x] 2 Storefront, cart (zustand), checkout, account, tracking, policies, recipes, contact, sitemap/robots, JSON-LD
- [x] 3 Razorpay (verify, webhook, reconcile, refunds), Shiprocket (quote, ship state machine, tracking webhook, sync)
- [x] 4 Admin: dashboard, orders, invoice, CSV, products/variants/images, categories, inventory, returns/RTO, customers, coupons, reviews, jobs/webhooks, settings
- [x] 5 Tests: 43 unit/integration (Vitest + PGlite), 15 Playwright smoke (desktop + mobile); README
- [x] Final (2026-11-30): lint ✓ typecheck ✓ test ✓ build ✓ e2e ✓

- [x] Admin upgrades (2026-12-01): reports/GST, content + recipe editor (migrations 0002, 0003), bulk CSV/grid/order actions/packing slips, team permissions, password change, activity log. lint ✓ typecheck ✓ 55 tests ✓ build ✓ 16 e2e ✓.

- [x] Photo uploads stored in Postgres (migration 0004), Cloudinary removed. 58 tests ✓ build ✓ 17 e2e ✓.

## Outstanding (external)
- Live credentials and sandbox verification for Razorpay, Shiprocket, Resend.
- Real catalogue, label data, business/legal settings, reviewed policies. Client preview (staging, mock integrations) is on Vercel + Neon.
