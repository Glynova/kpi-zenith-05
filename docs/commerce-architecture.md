# DARAVEN Commerce — Phase plan (Shopify + CJ first)

## 1. Baseline (verified read-only this turn)
- HEAD `71a991b`. Drizzle stream `drizzle/migrations/0000–0057` (58 entries = hosted id 58). Supabase stream `supabase/migrations/2026110122xxxx–20261129000100`, largely unapplied (per `docs/global-tax-architecture-and-ph-cas-readiness.md`). Note: that doc still says 0000–0056 and must be corrected.
- Tenant pattern: every ERP table has RLS `SELECT is_business_member(business_id)`, `INSERT/UPDATE/DELETE can_write_business(business_id)` (confirmed on sales, products, inventory_movements, inventory_reservations, supplier_products). Capability gating via `capability_enabled` / `business_has_feature`.
- Sales: `sales` already has `channel`, `source`, `status`, `payment_status`, `fulfillment_status`, `delivery_status`, `tracking_number`, `sale_number` (assigned by `assign_sale_number` / `_next_doc`). Posting via `create_complete_pos_sale`, `complete_sale`, `after_sale_posted`, guard triggers (`guard_posted_sale`, `guard_negative_stock`, tax-type guards).
- Stock: single truth = `inventory_movements` → `apply_inventory_movement` → `inventory_balances`; `inventory_reservations` (product/variant/warehouse/sale_id/quantity/status) exists.
- Server: TanStack server functions in `src/lib/*.functions.ts` / `*.server.ts`; only public endpoint today `src/routes/api/public/webhooks/paymongo.ts` (signature-verified pattern to reuse). Workspace pages under `src/routes/_authenticated/_shell/` (no commerce pages).
- No channel/connector/storefront tables exist.

## 2. Architecture
```text
Shopify/TikTok/Shopee/Lazada ──webhook──► /api/public/commerce/<provider>  (verify HMAC, store raw, 200)
                                             │
                                   commerce_webhook_inbox (unique provider+event_id)
                                             │ worker (cron route, retries)
                 ┌───────────────────────────┼─────────────────────────────┐
         order intake RPC              stock push jobs              supplier adapter (CJ)
   external_orders → sales(draft) →   available − buffer per      dropship_orders → tracking
   reservations → complete_sale       allocation → channel API    → sales.fulfillment_status
```
Provider adapters live in `src/lib/commerce/providers/<name>.server.ts` behind one interface (auth, pullOrders, pushInventory, fulfill, verifyWebhook). Core never branches on provider.

### Data model (new tables, all `business_id` + RLS same pattern)
- `commerce_connections`: provider, store_id, status (pending/active/revoked/error), scopes, connected_by, `credential_ref` (pointer only), last_error.
- `commerce_credentials`: token ciphertext (encrypted with server secret `COMMERCE_TOKEN_KEY`), expiry, refresh; **no client grants at all** (service role only).
- `commerce_listings`: connection, external product/variant ids, Daraven product_id + variant_id (required when variants exist), unique (connection, external_variant_id).
- `commerce_allocations`: listing, warehouse, buffer_qty, max_publish, mode (share/fixed).
- `commerce_webhook_inbox`: provider, connection, event_id, topic, payload, signature_ok, status, attempts, unique (provider, event_id).
- `commerce_sync_jobs`: kind, payload, idempotency_key unique, status, attempts, next_run_at, last_error.
- `external_orders`: connection, external_order_id unique per connection, sale_id, status mirror, raw snapshot, tax snapshot.
- `external_fulfillments`, `external_returns` (link to existing return flow / sale).
- `supplier_connections` (CJ), `supplier_catalog_mappings` (supplier_products ↔ external SKU), `dropship_orders` (sale_id, supplier, cost, status, tracking).
- Later phase: `storefronts`, `storefront_domains`, `carts`, `cart_items`, `checkouts` (payments reuse PayMongo).
- Events: reuse `audit_logs` via `_audit`; plus `commerce_events` append-only for sync telemetry.

## 3. Tenant isolation & secrets
- OAuth state = signed, short-lived, bound to business_id + user; only owner/admin may connect (server-side role check).
- Tokens encrypted at rest, decrypted only in `.server.ts`; never in responses, logs, error messages or job payloads (jobs carry connection_id only). Revoke = delete ciphertext + status revoked + provider uninstall webhook handled.
- Webhooks resolve tenant from verified store_id → connection, never from payload claims.

## 4. Order & stock lifecycle
1. Webhook stored idempotently → worker calls one SECURITY DEFINER RPC `ingest_external_order` (transactional, keyed on connection+external_order_id): map lines via listings (unmapped → hold for review, no sale), create `sales` with channel/source, reserve stock in `inventory_reservations`.
2. Paid/ready → existing `complete_sale` posts movements, COGS, tax snapshot, `_next_doc` numbering, audit. Tax uses business jurisdiction (PH adapter), marketplace-collected fees recorded as expenses, not netted.
3. Cancel before posting → release reservation; after posting → existing void/return path (append-only, no deletes).
4. Oversell: published qty = balance − active reservations − buffer, per allocation; push on every movement via job (debounced); guard_negative_stock still final authority.
5. Dropship: CJ order created from posted sale line flagged dropship; no stock movement for drop-shipped lines (cost recorded as AP to supplier).

## 5. Provider gates
- Shopify: feasible (public Admin API, OAuth, HMAC webhooks). Needs Partner app + client id/secret + scopes (read/write_products, orders, inventory, fulfillments).
- CJdropshipping: API exists; needs account API key, sandbox availability to be confirmed.
- TikTok Shop / Shopee / Lazada: require partner/seller app approval per region (PH); not started until approved.
- AliExpress: API access/affiliate vs dropship program availability uncertain — blocked until current access verified.
- Storefront: after channel core is stable.

## 6. Phases
- P0 (docs only): fix migration-stream doc, data-flow spec, threat model.
- P1 core schema (Drizzle, 3 small migrations: connections+credentials; listings+allocations; inbox+jobs+external_orders) + RLS tests.
- P2 Shopify sandbox: OAuth, product mapping UI (Settings → Sales channels), order intake, stock push, fulfillment sync.
- P3 CJ prototype (after key confirmed): catalog mapping, dropship order, tracking.
- P4 returns/refunds sync; P5 storefront; P6 TikTok/Shopee/Lazada each separately.
Each phase: feature flag per business (`business_has_feature('commerce')`), rollback = disable flag + revoke connections; migrations additive only, rollback notes per file.

## 7. Tests / acceptance
- Duplicate webhook → one sale; concurrent duplicate ingest → one sale.
- Unmapped SKU → held, no stock change. Cross-tenant access to any commerce row denied.
- Token never present in any client response/log (test scan).
- Stock push = balance − reservations − buffer; oversell blocked.
- Posted external sale immutable; cancel/return append-only; tax snapshot matches PH adapter.

## 8. Migration strategy
- All new commerce schema in the **Drizzle stream** (it is the applied, tracked stream). Supabase stream untouched; no cross-replay.
- No backfill of existing sales into external_orders.

## Approvals needed before implementation
1. Approve Drizzle as the single stream for commerce schema and applying P1 migrations to the hosted DB.
2. Shopify Partner app credentials + scopes; CJ API key and sandbox confirmation.
3. Creating secret `COMMERCE_TOKEN_KEY` and provider secrets.
4. Decision: dropship lines skip stock movements (recommended) vs. phantom receive/issue.
5. Decision: marketplace fees as expenses (recommended) vs. net revenue.
6. Default buffer and which warehouse feeds each channel.
7. Any publish to production.

## Threat model (P0)
- Forged webhooks → HMAC verify on raw body, timing-safe compare, reject before storing as trusted.
- Replay → unique (provider, event_id) inbox; ingest RPC idempotent on (connection, external_order_id).
- Cross-tenant spoofing → tenant resolved only from verified shop domain/store id mapped to an active connection.
- Token leakage → ciphertext only, service-role-only table, jobs carry ids, logs redact Authorization/token fields.
- Privilege misuse → only owner/admin connect/revoke; checked server-side.
- Oversell → reservations + buffer + guard_negative_stock as final authority.

## Status
- P0 docs: done (2026-12-01). P1+ blocked on approvals listed above. No schema, secrets or connectors created.
- P1 (2026-12-01): three migration files authored for review in `drizzle/pending/` (not in journal, NOT applied); server-side types/core logic in `src/lib/commerce/` (dedupe keys, unmapped-SKU hold, publishable qty, retry backoff); 11 tests pass. Credentials table stores only a secret reference; encryption/secret-manager wiring blocked until a key is approved. No UI, no provider calls, no ingest RPC yet.
