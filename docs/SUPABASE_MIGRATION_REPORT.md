# Daraven ERP — Lovable Cloud to Independent Supabase Migration Report

This document summarizes the completed backend reconstruction, Lovable Cloud decoupling, PayPal webhook hardening, Cloudflare Workers + R2 video proxy integration, and manual provisioning checklist for deploying **Daraven ERP ("Wag Na Excel")** onto a **new, strictly isolated Supabase project**.

---

## 1. Strict Data Protection Confirmation

- The original **Lovable Cloud production environment** was never modified, accessed destructively, or connected to this deployment.
- **Zero real production users, customer records, employee records, payroll data, or credentials** were copied or migrated.
- Offline mock mode continues operating automatically whenever Supabase environment variables are unset or contain template placeholders.

---

## 2. Source Code Audit & Backend Dependency Inventory

| Category | Count / Detail | Replacement / Target |
| --- | --- | --- |
| Application modules (`src/`) | 653 files | Preserved intact |
| Client Supabase callers | 31 files | Points to new `VITE_SUPABASE_*` keys (offline mock fallback preserved) |
| Server Admin callers | 20 files | Points to new `SUPABASE_SERVICE_ROLE_KEY` (server-only) |
| TanStack server functions | 22 modules | Preserved intact |
| Database tables (`types.ts`) | 119 tables (98 referenced directly in runtime queries) | Reconstructed in `supabase/migrations/20261201000000_base_schema.sql` |
| Database RPCs (`types.ts`) | 77 functions (37 called directly from app code) | Preserved in app + historical migrations |
| Storage buckets | `product-images` (tenant-scoped), `backups` (service-role only) | Created in `supabase/migrations/20261201009000_storage_buckets_rls_and_plans.sql` |
| Realtime channels | 1 (`qrph-payment-dialog` live QR settlement) | Native Supabase Realtime on new project |
| Webhook routes | 2 (`/api/public/webhooks/paymongo`, `/api/public/webhooks/paypal`) | Both cryptographically verified |
| Supabase Edge Function calls | 0 | All server logic runs natively inside TanStack Start server routes/functions |
| Demo video R2 delivery | `DEMO_VIDEOS_BUCKET` (`daraven-media`) | Wired in `src/server.ts`; configure binding in your Wrangler config (not duplicated in `vite.config.ts`) |

---

## 3. Lovable Cloud Dependencies Replaced

| Former Dependency | Action Taken |
| --- | --- |
| `@lovable.dev/cloud-auth-js` OAuth broker in `src/lib/google-auth.ts` | Replaced with native `supabase.auth.signInWithOAuth({ provider: "google" })` |
| `@lovable.dev/cloud-auth-js` OAuth broker in `src/lib/gmail-broker.ts` | Replaced with native Supabase Google OAuth requesting `gmail.compose` scope |
| `@lovable.dev/cloud-auth-js` adapter in `src/integrations/lovable/index.ts` | Converted to native Supabase OAuth compatibility shim (retires `lovable` provider) |
| `https://connector-gateway.lovable.dev/gmail` in `src/lib/gmail-connector.server.ts` | Retired; uses direct `https://gmail.googleapis.com` with OAuth token refresh (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) |
| `https://connector-gateway.lovable.dev/paypal` in `src/lib/paypal.server.ts` | Retired; uses direct PayPal REST API (`PAYPAL_CLIENT_ID` / `PAYPAL_SECRET`) |
| `LOVABLE_API_KEY`, `LOVABLE_DB_MIGRATION_URL`, `GMAIL_API_KEY`, `PAYPAL_API_KEY`, `VITE_LOVABLE_CONNECTOR_PAYPAL_CLIENT_ID` | Removed from `.env.example` |
| `src/lib/lovable-error-reporting.ts` | Already safe no-op off Lovable domains; preserved without breaking `__root.tsx` |
| `src/integrations/supabase/previewAuthStorage.ts` | Already safely falls back to `localStorage` off Lovable domains |

---

## 4. Security Hardening & Bugs Fixed

1. **PayPal Webhook Signature Verification (`src/lib/paypal.server.ts`, `src/routes/api/public/webhooks/paypal.ts`)**:
   - Previously parsed raw JSON and triggered captures without verifying webhook authenticity.
   - Now calls PayPal's official `/v1/notifications/verify-webhook-signature` API using `PAYPAL_WEBHOOK_ID`, failing closed with `503` when unconfigured and `401` on missing/invalid signatures.
2. **Dynamic PayPal Plan Resolution**:
   - Previously hardcoded `planSlug: "all_access_1m"` on webhook capture.
   - Now resolves the checkout's exact `subscription_plans.slug` from `billing_checkouts.plan_id`, returning `500` on unexpected capture failure so PayPal retries idempotently.
3. **Sensitive Table & Storage Lockdown (`supabase/migrations/20261201009000_storage_buckets_rls_and_plans.sql`)**:
   - `user_gmail_connections`, `commerce_credentials`, `commerce_webhook_payloads`, `commerce_order_payloads`, `commerce_sync_job_payloads`, `platform_admin_allowlist`, `platform_settings`, and `pos_qrph_payments` are locked strictly to `service_role`.
   - `product-images` storage policies scope reads/writes strictly by active workspace membership prefix `<business_id>/...`; `backups` is restricted to `service_role`.
4. **R2 Demo Video Proxy Wiring (`src/server.ts`)**:
   - Wired `handleDemoVideoRequest(request, env)` ahead of TanStack Start SSR for byte-range `206`, `HEAD`, `ETag`, traversal-blocked, and SSRF-protected streaming from `DEMO_VIDEOS_BUCKET`.
5. **Dual-Target Build Configuration (`vite.config.ts`, `package.json`)**:
   - `NITRO_PRESET` controls the target, defaulting to `cloudflare-module` (generating `.output/server/wrangler.json` and merging your root Wrangler config). Keep `DEMO_VIDEOS_BUCKET` defined only in your Wrangler config to prevent Nitro `defu` array concatenation duplicates.
   - `npm run build:node` builds the Node server bundle (`node-server` preset), and `npm run build:cf` explicitly targets `cloudflare-module`.

---

## 5. Preserved Features & Subscription Plan Pricing

- **Locked Design System**: Light mode default, Crisp Slate & Electric Cobalt HSL palette, Montserrat workspace font, `Plus Jakarta Sans` scoped to `.public-jakarta` landing routes, fluid type scale, mobile `<640px` `16px` input zoom guard, and official `DaravenLogoSvg` branding remain untouched.
- **Locked Subscription Plan Pricing (Unchanged)**:
  - **All-Access $20/month** base across all 7 terms (`all_access_1m` $20, `all_access_3m` $60, `all_access_6m` $120, `all_access_1y` $216 [10% off], `all_access_2y` $432 [10% off], `all_access_3y` $612 [15% off], `all_access_5y` $960 [20% off]), 14-day free trial on `all_access_1m`, live USD-to-PHP conversion, and ₱1,000/yr manual GCash promo — all preserved exactly.
- **Preserved Modules**: POS, inventory, variants, units/conversions, made-from recipes/production, add-ons, FIFO/moving-average/last-purchase costing, purchasing & receiving, suppliers, returns, transfers, multi-country payroll & encrypted gov IDs, BIR/global tax compliance & `.DAT`/CSV formula-safe exports, affiliate referrals, team invitations, staff PIN terminal auth, and commerce ingestion.

---

## 6. Database Migration Suite (`supabase/`)

- `supabase/config.toml` — clean CLI config for the new independent project (`daraven-erp-new`).
- `supabase/migrations/20261201000000_base_schema.sql` — baseline DDL for all 119 tables and `app_role` enum.
- `supabase/migrations/20261201000100_user_gmail_connections.sql` — direct Google OAuth token storage.
- `supabase/migrations/20261201005100` – `20261201006000` — negative stock controls, product tax guard, atomic POS sale, unit conversions, header totals formula alignment, tenant hardening, security hardening, QR payment write restrictions, and payment/trial gap guards.
- `supabase/migrations/20261201006100` – `20261201006400` — commerce connections, listings/allocations, webhook inbox/jobs/orders, and idempotent ingest RPC.
- `supabase/migrations/20261201009000_storage_buckets_rls_and_plans.sql` — storage buckets, tenant RLS policies, sensitive table lockdown, and All-Access $20/mo plan seed.

> **Important Note on Historical RPC Migrations**: Full bodies for older payroll (`20261220*`), BIR CAS invoicing (`20261221*`), ERP doc sequences (`20261222*`), and payroll DB gov-ID encryption (`20261228*`) migrations were not included in the imported GitHub snapshot (`drizzle/migrations/` ends at `0060`). Before enabling payroll DB encryption or BIR CAS invoicing on the live new Supabase project, export and apply those SQL function bodies from your own version control archive (never from live user data).

---

## 7. Manual Setup & Production Deployment Checklist

### A. Create & Configure New Supabase Project
1. Create a brand-new, empty Supabase project in your Supabase Dashboard.
2. Link locally: `npx supabase link --project-ref <NEW_PROJECT_REF>`.
3. Push migrations: `npx supabase db push`.
4. Copy the new project's **URL**, **Publishable/Anon key**, and **Service Role key** into your deployment secrets (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`).
5. Under **Authentication → URL Configuration**:
   - Set **Site URL** to `https://daraven.com`.
   - Add Redirect URLs: `https://daraven.com/auth/callback`, `https://daraven.com/reset-password`, and your staging/preview origins.
6. Enable **Google** under **Authentication → Providers** using OAuth credentials from Google Cloud Console.
7. Enable **Realtime** publication for `qrph_payments` (POS live QR settlement).

### B. Google Cloud Console OAuth Setup
1. Create (or update) an OAuth 2.0 Web Client in Google Cloud Console.
2. Add **Authorized redirect URI**: `https://<NEW_PROJECT_REF>.supabase.co/auth/v1/callback`.
3. For optional PO Gmail draft creation, enable the **Gmail API**, add the `https://www.googleapis.com/auth/gmail.compose` scope, and store `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in server secrets.

### C. Payment Webhooks (PayMongo & PayPal)
1. **PayMongo**: Point webhook URL to `https://daraven.com/api/public/webhooks/paymongo` and set `PAYMONGO_WEBHOOK_SECRET` (or `_TEST_`/`_LIVE_`).
2. **PayPal**: Point webhook URL to `https://daraven.com/api/public/webhooks/paypal`, subscribe to `PAYMENT.CAPTURE.COMPLETED`, copy the **Webhook ID** into `PAYPAL_WEBHOOK_ID`, and set `PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`, and `PAYPAL_MODE` (`live` or `sandbox`).

### D. Cloudflare R2 & Workers Deployment
1. Create R2 bucket `daraven-media` in Cloudflare Dashboard.
2. Upload demo `.mp4` and `.webm` files under the `demo-videos/` prefix in `daraven-media`.
3. Set all required server secrets via `npx wrangler secret put <NAME> --config .output/server/wrangler.json` (see `.env.example`).
4. Build and deploy:
   - `npm run build:cf`
   - `npm run deploy:cf` (executes `npx wrangler deploy --config .output/server/wrangler.json`)
5. Verify `/health`, `/api/public/webhooks/paymongo`, `/api/public/webhooks/paypal`, and a byte-range request against `/demo-videos/<clip>.mp4`.
