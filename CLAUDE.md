# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Pairo Lifestyle: a Next.js (App Router) e-commerce storefront + admin back-office for a custom-jacket/apparel brand, backed by MongoDB (Mongoose). It includes a customer storefront, an affiliate program, and a full admin CMS (drag-and-drop page builder, promotions engine, RBAC, shipping/tax, blogs, reviews, etc.).

## Important: this is not a stock Next.js version

`node_modules/next` is version 16.2.6 and includes bundled docs at `node_modules/next/dist/docs/` describing this version's actual API, which may differ from your training data (e.g. experimental `cacheComponents` / `unstable_instant` route segment config). Before writing App Router code that touches caching, prefetching, or route segment config, check the relevant doc under `node_modules/next/dist/docs/01-app/` rather than assuming stock Next.js behavior.

## Commands

```bash
npm run dev      # start dev server
npm run build    # production build
npm run start    # start production server
npm run lint     # eslint (flat config, eslint-config-next core-web-vitals)
npx vitest run                        # run all tests
npx vitest run src/__tests__/promotion-engine.test.js   # run a single test file
npx vitest run -t "test name"         # run tests matching a name
```

There is no `test` npm script — invoke `vitest` directly. Tests are integration tests that connect to a **real MongoDB** (`MONGODB_URI` from `.env.local`, falling back to `mongodb://127.0.0.1:27017/pairo`) and create/teardown real documents — there is no mocked DB layer. A local or reachable MongoDB instance is required to run most of `src/__tests__/*.test.js`.

## Architecture

### Multi-role auth (single NextAuth config)
`src/app/api/auth/[...nextauth]/route.js` defines one Credentials provider that tries **Staff → Affiliate → Customer** (in that order, or a single type via `loginType`) against three separate Mongoose models. The JWT callback re-checks the account's status in the DB on every request (so suspending a Staff/Affiliate takes effect immediately, not just at next login), and stores `isStaff` / `isAffiliate` / `role` (populated `Role` doc with `permissions`) on the token/session.

`src/middleware.js` is the perimeter: it protects `/admin/:path*` and `/api/admin/:path*`, redirecting unauthenticated or non-staff users to `/admin-login`, and does coarse-grained route-level permission checks (customers, settings/team, settings/roles) before the page even renders. Fine-grained checks happen in `src/lib/rbac.js`'s `can(staff, "module.action")`, used inside admin pages/API routes. `super-admin` role always bypasses permission checks.

### Single-store data model
This is a single-store deployment with no tenant/multi-store concept — there is no `tenantId` field on any model and no tenant scoping anywhere in the codebase. Do not reintroduce a tenant/store dimension to models or queries.

### CMS page builder (the biggest subsystem)
Pages are stored as documents (`src/models/Page.js`) made of an ordered list of `{ type, config }` sections. Three registries drive this:
- `src/lib/templates.js` — `TEMPLATE_REGISTRY`: per-template `allowedSections` and `defaultSections` (home, about, contact, custom-jacket, gallery, size-chart, default/generic page).
- `src/lib/section-registry.js` — `SECTION_REGISTRY`: maps a section `type` string to a `next/dynamic` React component.
- `src/lib/section-schemas.js` — editable field schemas per section type, used to render the admin builder UI (`src/app/admin/pages/[id]/builder`, `src/components/admin/builder`).

Rendering a page (`src/lib/page-cache.js` → `resolvePageAndTemplate`, `src/lib/page-data-resolver.js` → `resolvePageSections`) resolves each section's `config` against live data (e.g. `product_grid` resolves `productIds`/`collectionId` into real `Product` docs, respecting `isDeleted`/`status`). `src/app/[slug]/page.js` is the catch-all route that serves any non-reserved top-level slug as a CMS page (after checking for a category-slug redirect and reserved routes in `src/lib/routes.js`'s `RESERVED_ROUTES` / `redirect-resolver.js`'s `RESERVED_SLUGS`). Adding a new section type requires updates in all three registries plus the corresponding component under `src/components/home` or `src/components/sections`.

### Promotion/discount engine
`src/lib/promotionEngine/` is a small rule pipeline: `Loader` → `ConditionEvaluator` → `ConflictResolver` → `ActionExecutor` → `Engine` (orchestrator), with `Validator`, `Debugger`, and `HistoryService` (writes `PromotionRevision`/`PromotionAuditLog`) alongside it. Admin promotion UI mirrors this structure under `src/components/admin/promotions/{RuleBuilder,ActionBuilder,History,Simulator}`.

How promotions combine with a coupon (typed code or the site-wide automatic coupon) is one pure, per-line rule in `src/lib/discountStacking.js` (`Discount.combineWithPromotions` AND `Promotion.combineWithCoupons` to stack on a promoted line; min spend measured after promotions). `src/lib/cartDiscounts.js` `resolveCartDiscounts` is the one server path behind `/api/coupons/validate` and `computeAuthoritativeCheckout`; the storefront display (`displayPricing.js`) runs the same function. Used-up promotions/coupons are skipped with a shopper notice, never an error; a lower discount than the shopper was shown returns a `PriceChangedError` ("confirm the new total") instead of charging silently.

Buy X Get Y rules live in one pure module, `src/lib/bogo.js` (`computeBogo`, plus the admin summary / worked example, storefront badge and cart nudge texts); `ActionExecutor.calculateBXGY` only calls it. A unit counts as bought or free, never both (buy 2 get 1 from one pool: 2 → 0 free, 3 → 1, 6 → 2). "Gift product" mode (`bxgyConfig.getMode: 'gift'`): `/api/coupons/validate` returns `bogoOffers` (`src/lib/bogoOffers.js`) and the cart/drawer offer the gift; gift lines carry `giftOf` (their own cart line, removed when the cart stops qualifying) but are priced like any line: never trust a client price.

### Affiliate program
`src/lib/affiliate/` holds `ClickQueue`, `CommissionEngine`, `rateLimiter`, and `encryption` (for sensitive affiliate data at rest). Affiliates are a distinct auth'd role (see auth section above) with their own dashboard (`src/app/affiliate/dashboard`) and API namespace (`src/app/api/affiliate/*`), separate from the admin-facing `src/app/api/admin/affiliates/*`.

### Shipping & tax
`src/services/shipping/` implements zone-based shipping: `ZoneMatcher` finds the matching `ShippingZone`, `MethodEligibility` filters `ShippingMethod`s, provider strategies (`FlatRateProvider`, `FreeShippingProvider`, `LocalPickupProvider`, registered in `ProviderRegistry`) compute rates via `RateCalculator`/`ShippingService`. `src/services/tax/TaxService.js` is the analogous tax calculator. Both read config seeded by admin UI (`src/app/admin/settings/shipping`, `src/app/admin/settings/tax`).

### Blocked countries
Countries checkout refuses are `SiteConfig.commerce.blockedCountries` (ISO codes; `undefined` = never saved → the default list in `src/lib/restrictedCountries.js`), edited in Settings › Shipping › Blocked countries. Enforced server-side in `checkoutFulfillment.js` (COD + Stripe webhook) and before the card is charged in `create-payment-intent`; the checkout page only mirrors it.

### DHL Express (MyDHL API)
`src/lib/dhl/payload.js` (pure request builders / response readers) and `src/lib/dhl/client.js` (server: settings from `SiteConfig.commerce.dhl` with the password encrypted via `AFFILIATE_ENCRYPTION_KEY`, `DHL_*` env vars as fallback). Settings › Shipping › DHL Express configures it; the Edit order screen's DHL box creates the shipment (`/api/admin/orders/[id]/dhl`), stores label/invoice PDFs in `ShipmentDocument`, and tracks it. Test-environment labels never touch `order.tracking` (not a real parcel); live ones fill it, and emailing the customer stays in the Shipment tracking box. DHL has no pickup status call, so `src/lib/dhl/pickupTracking.js` (scheduler `src/lib/dhlPickupScheduler.js`, also "Refresh tracking") marks a Live pickup collected from its labels' first scan and flags one whose window closed without a scan.

The **undertaking letter** (DHL asks for one for artificial fur, leather, down…): products list their materials in Product › Customs (`customs.materials`, codes in `src/lib/customsMaterials.js`); `src/lib/undertaking.js` (pure) picks the lines that need one, names each as the customs invoice does (`payload.js` `customsName`) and builds the letter; `src/lib/undertakingPdf.js` draws it on the letterhead (default Farman Traders, Tariq Road; logo `src/assets/farman-traders-logo.png`). Settings › Shipping › DHL Express › Undertaking letter (`commerce.dhl.undertaking`, `/api/admin/shipping/dhl/undertaking`); the Edit order screen's Undertaking box uses `/api/admin/orders/[id]/undertaking` (+ `/pdf`).

### Route layout conventions
- `src/app/api/**` mirrors `src/app/**` admin/affiliate/customer areas 1:1 — an admin UI page under `src/app/admin/X` almost always has a matching `src/app/api/admin/X` route.
- `src/app/[slug]/[productSlug]/` is the product detail route nested under a resolved category/collection slug; `src/app/product/[id]/` is a separate direct-by-id product route.
- `src/lib/*-server.js` files (`products-server.js`, `routes-server.js`) contain server-only data-fetching helpers, kept separate from their client-safe counterparts (`routes.js`).

## App UI, not browser UI

Admin, the affiliate area and the storefront use the app's own controls, never the browser's native dialogs, pickers or new tabs. Use:
- **Confirmations**: `confirmDialog({ title, message, confirmLabel, danger })` from `src/components/ui/confirm-dialog.js` (promise → `true`/`false`; no provider needed). Never `window.alert/confirm/prompt`.
- **Messages**: `toast` from `react-hot-toast`.
- **Dropdowns**: `ThemedSelect` (`src/components/ui/ThemedSelect.js`), same props/children as `<select>`.
- **Dates / times / colours**: `DatePicker`, `TimePicker`, `DateTimePicker`, `ColorPicker` in `src/components/ui/`. They emit the native formats (`YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm`, `#rrggbb`) through an event-like `onChange` (`e.target.value`), so handlers stay unchanged.
- **Opening pages and files**: `openPreview({ url, title })` / `<PreviewLink href title>` from `src/components/ui/preview-panel.js` (side panel with an iframe for our own pages and API documents; images/videos shown directly; document files on another host download). `downloadUrl(url, name)` downloads in place, `printUrl(url)` prints from a hidden iframe.
- **Third-party sites that refuse to be framed** (Stripe, Google Maps, share intents, an applicant's website): `<OffsiteLink>` / `openExternal()` from `src/components/ui/OffsiteLink.js`, with a comment saying why. Storefront links to social profiles etc. may keep a plain `target="_blank"`.

`eslint.config.mjs` enforces this: `no-alert` everywhere, and in `src/{app,components}/admin/**` and `src/{app,components}/affiliate/**` it rejects JSX `<select>`, `<input type="date|time|datetime-local|color">`, `target="_blank"` and `window.open`.

## Notable non-obvious things

- `next.config.mjs` disables Next's image optimization (`images.unoptimized: true`) and allows all remote image hosts — do not assume `next/image` optimization is active.
- `db-export.json` at repo root is a large (~3.7MB) data dump of store data; treat it as a data fixture, not something to read wholesale.
- `fix_replica.sh` is a deployment/ops script for enabling MongoDB replica sets on the production host — it is not part of the app runtime.
