# DARAVEN Commerce — Phase plan (Shopify + CJ first)

## 1. Baseline (verified read-only this turn)
- HEAD at Phase B start: `72dac58c9aa4f8fdcf91abc4dec4db2cecee7162`. Drizzle stream `drizzle/migrations/0000–0057` (58 entries). Supabase stream `supabase/migrations/2026110122xxxx–20261129000100`, largely unapplied (per `docs/global-tax-architecture-and-ph-cas-readiness.md`). Note: that doc still says 0000–0056 and must be corrected.
- Tenant pattern: every ERP table has RLS `SELECT is_business_member(business_id)`, `INSERT/UPDATE/DELETE can_write_business(business_id)` (confirmed on sales, products, inventory_movements, inventory_reservations, supplier_products). Capability gating via `capability_enabled` / `business_has_feature`.
- Sales: `sales` already has `channel`, `source`, `status`, `payment_status`, `fulfillment_status`, `delivery_status`, `tracking_number`, `sale_number` (assigned by `assign_sale_number` / `_next_doc`). Posting via `create_complete_pos_sale`, `complete_sale`, `after_sale_posted`, guard triggers (`guard_posted_sale`, `guard_negative_stock`, tax-type guards).
- Stock: single truth = `inventory_movements` → `apply_inventory_movement` → `inventory_balances`; `inventory_reservations` (product/variant/warehouse/sale_id/quantity/status) exists.
- Server: TanStack server functions in `src/lib/*.functions.ts` / `*.server.ts`; only public endpoint today `src/routes/api/public/webhooks/paymongo.ts` (signature-verified pattern to reuse). Workspace pages under `src/routes/_authenticated/_shell/` (no commerce pages).
- No channel/connector/storefront tables exist.

## 2. Architecture
```text
Shopify/TikTok/Shopee/Lazada ──webhook──► provider adapter (verify signature)
                                             │
                         commerce_webhook_inbox + private payload
                                             │ worker (service-role only)
                 ┌───────────────────────────┼─────────────────────────────┐
         order intake RPC              stock push jobs              supplier adapter (CJ)
   external_orders → reservations →   available − buffer per      dropship_orders → tracking
    payment confirmation → sale       allocation → channel API    → sales.fulfillment_status
```
Provider adapters live in `src/lib/commerce/providers/<name>.server.ts` behind one interface (auth, pullOrders, pushInventory, fulfill, verifyWebhook). Core never branches on provider.

### Data model (new tables, all `business_id` + RLS same pattern)
- `commerce_connections`: provider, store_id, status (pending/active/revoked/error), scopes, connected_by, secret-reference metadata, last_error (not member-readable).
- `commerce_credentials`: secret-manager reference and expiry metadata only; **no token ciphertext or client grants** (service role only).
- `commerce_listings`: connection, external product/variant ids, Daraven product_id + variant_id (required when variants exist), unique (connection, external_variant_id).
- `commerce_allocations`: listing, warehouse, buffer_qty, max_publish, mode (share/fixed).
- `commerce_webhook_inbox`: provider, connection, event_id, topic, signature_verified, processing status, attempts, unique (provider, event_id); raw JSON is in a separate service-only table.
- `commerce_sync_jobs`: kind, idempotency_key unique, status, attempts, next_run_at; diagnostic errors are not member-readable and private job payload is separate.
- `external_orders`: connection, external_order_id unique per connection, payment and lifecycle state, sale_id, amounts/currency, warehouse, expiry; raw snapshots are separate and service-only.
- `external_fulfillments`, `external_returns` (link to existing return flow / sale).
- `supplier_connections` (CJ), `supplier_catalog_mappings` (supplier_products ↔ external SKU), `dropship_orders` (sale_id, supplier, cost, status, tracking).
- Later phase: `storefronts`, `storefront_domains`, `carts`, `cart_items`, `checkouts` (payments reuse PayMongo).
- Events: reuse `audit_logs` via `_audit`; plus `commerce_events` append-only for sync telemetry.

## 3. Tenant isolation & secrets
- OAuth state = signed, short-lived, bound to business_id + user; only owner/admin may connect (server-side role check).
- The database stores a secret-manager reference only. Secret-manager encryption, retrieval in `.server.ts`, OAuth state, and revocation cleanup are not implemented yet; tokens must never enter client responses, logs, or job payloads.
- Webhooks resolve tenant from verified store_id → connection, never from payload claims.

## 4. Order & stock lifecycle
1. A provider adapter verifies the raw webhook signature before the server-only `record_commerce_webhook` RPC stores the deduplicated event and private payload. The SQL RPC does not verify provider cryptography itself.
2. `ingest_external_order` records the external order and mapped lines, then atomically locks allocation and stock records, subtracts active reservations and channel buffers, enforces channel caps, and reserves stock. Unmapped lines are held without reservations. A missing allocation, unavailable stock, or unsupported warehouse split fails closed.
3. Received marketplace orders remain `pending_payment`; COD remains `cod_pending`. Neither creates a Daraven sale. `confirm_external_order_payment` requires a verified event, an exact currency/amount match, and reservations matching every stock line; it calls existing `create_sale` and `complete_sale` in one transaction. Tax, costing, inventory movements, COGS, and sale audit remain in the ERP path.
4. Pre-post cancellation, payment failure, expiry, and reconciliation use validated state transitions. Release is idempotent. `inventory_reservations` triggers serialize reservation and issue operations against shared stock, including existing POS holds, using product/variant advisory locks and balance-row locks.
5. Refunds create a unique external refund record and an existing `sale_payments.is_refund` entry, preserving the original sale and payment audit. Refunds never restore inventory; accepted goods must use the existing return workflow.
6. The current sales schema has one `location_id` per sale. Until that architecture changes, one external order is accepted only when all stock lines resolve to one warehouse; multi-warehouse orders are held for reconciliation.
7. Fulfillment updates are separate from the posted Daraven sale. Dropship and marketplace fee accounting are not implemented in this phase.

## 5. Provider gates
- Shopify: feasible (public Admin API, OAuth, HMAC webhooks). Needs Partner app + client id/secret + scopes (read/write_products, orders, inventory, fulfillments).
- CJdropshipping: API exists; needs account API key, sandbox availability to be confirmed.
- TikTok Shop / Shopee / Lazada: require partner/seller app approval per region (PH); not started until approved.
- AliExpress: API access/affiliate vs dropship program availability uncertain — blocked until current access verified.
- Storefront: after channel core is stable.

## 6. Phases
- P0 (docs only): fix migration-stream doc, data-flow spec, threat model.
- P1 core schema (three schema files plus one lifecycle RPC file under `drizzle/pending/`) + RLS/contract tests; apply only after prerequisites are reconciled and approved.
- P2 Shopify sandbox: OAuth, product mapping UI (Settings → Sales channels), order intake, stock push, fulfillment sync.
- P3 CJ prototype (after key confirmed): catalog mapping, dropship order, tracking.
- P4 returns/refunds sync; P5 storefront; P6 TikTok/Shopee/Lazada each separately.
Each phase: feature flag per business (`business_has_feature('commerce')`), rollback = disable flag + revoke connections; migrations additive only, rollback notes per file.

## 7. Tests / acceptance
- Unit/contract tests cover valid lifecycle transitions, reservation arithmetic, tenant constraints, service-role grants, idempotency keys, payment gating, and refund non-restocking.
- PostgreSQL integration tests still need a local test database to prove concurrent reservations, webhook replay, tax/accounting posting, and refund rollback behavior.
- Provider HMAC verification, server webhook routes, and credential encryption/secret-manager wiring remain separate server work; no live provider call is made by these SQL files.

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
- P0 docs: done (2026-12-01). No hosted schema changes, secrets, or connectors were created in this work.
- P1 (local review only): four SQL files remain in `drizzle/pending/` (not in the journal and NOT applied); provider-neutral types/core logic and contract tests are in `src/lib/commerce/`. Credentials contain only a secret reference. No provider calls or server webhook routes exist.
- Phase B (local review only): pending SQL defines tenant-composite keys, private payload tables, explicit order/payment transitions, serialized reservation/release guards, payment-gated sale posting, and auditable refunds. A preflight requires `inventory_reservations`, `create_sale`, `next_doc_number`, and `sale_line_totals`; the tracked Drizzle history does not define `create_sale` or `sale_line_totals`, and deployed availability was not verified. One sale uses one warehouse, so a multi-warehouse external order fails closed. PostgreSQL concurrency/tax/accounting tests, provider signature-verification code, secret-manager wiring, and live payment flow remain unimplemented.
