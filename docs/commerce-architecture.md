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
- P2 Shopify sandbox: OAuth, provider catalog import, order intake, stock push, fulfillment sync. The local Sales Channels workspace already supports admin mapping of available external listings and warehouse allocation rules; it does not connect stores or push data.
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
- P1 (local review only): four SQL files remain in `drizzle/pending/` (not in the journal and NOT applied); provider-neutral types/core logic and contract tests are in `src/lib/commerce/`. The Sales Channels page can read existing commerce records, map imported listings to exact product/variant identities, and configure warehouse buffers/caps. Credentials contain only a secret reference. No provider calls, OAuth setup, catalog import, stock push, or server webhook routes exist.
- Phase B (local review only): pending SQL defines tenant-composite keys, private payload tables, explicit order/payment transitions, serialized reservation/release guards, payment-gated sale posting, and auditable refunds. A preflight requires `inventory_reservations`, `create_sale`, `next_doc_number`, and `sale_line_totals`; the tracked Drizzle history does not define `create_sale` or `sale_line_totals`, and deployed availability was not verified. One sale uses one warehouse, so a multi-warehouse external order fails closed. PostgreSQL concurrency/tax/accounting tests, provider signature-verification code, secret-manager wiring, and live payment flow remain unimplemented.

## 9. Phase B.6 repair status

- Inventory availability locks every matching balance row and sums all applicable batch/location balances. The same advisory key (`business`, `product`, `variant`, `warehouse`) is used for reservation and negative-movement guards.
- Generic SQL no longer accepts a caller-provided `_signature_verified` boolean. It accepts service-only adapter evidence (`signature_algorithm`, `provider_account_id`, `raw_body_sha256`, `verified_at`). Live HMAC implementation remains blocked until a provider adapter and credentials exist.
- External and accounting currency snapshots, exchange-rate source/time, tax jurisdiction and tax breakdown are modeled. The ERP sale uses the business base currency and explicit reconciliation to provider accounting totals.
- Reservation retry releases partial or mismatched active sets and recreates one exact set per order line. `reconcile_external_order_reservations` is service-role-only.
- Composite commerce constraints are repaired with tenant preflight checks and explicit `VALIDATE CONSTRAINT` operations after data is confirmed clean.

## 10. Migration dependency matrix

| Object                           | Drizzle 0000–0057                    | Supabase stream                                     | Pending commerce                              |
| -------------------------------- | ------------------------------------ | --------------------------------------------------- | --------------------------------------------- |
| `inventory_reservations`         | Not defined                          | Existing hosted-era migration                       | Extends with commerce columns/FKs             |
| `inventory_balances`             | Referenced by movement migrations    | Defined in Supabase history                         | Read and locked by reservation RPC            |
| `create_sale(jsonb,jsonb,jsonb)` | Not defined                          | Supabase `20261101220000...` and later tax rewrites | Preflight required, no duplicate definition   |
| `complete_sale(uuid)`            | Defined through migrations 0011–0047 | Supabase hosted migration history                   | Preflight required, used once per transaction |
| `next_doc_number(uuid,text)`     | Not defined                          | Supabase base and later scoped migration            | Preflight required                            |
| `sale_line_totals(...)`          | Not defined                          | Supabase `20261101220000...`                        | Preflight required                            |
| `business_compliance`            | Drizzle 0025                         | Supabase history                                    | Base currency/jurisdiction dependency         |
| Commerce schema                  | Not present                          | Not present                                         | `drizzle/pending/01`–`04`                     |

Safe ordering:

1. Confirm a target database already contains the non-commerce sales, tax, accounting and reservation prerequisites.
2. Apply reconciled Drizzle prerequisites or add a dedicated Drizzle prerequisite migration; do not copy/replace existing functions.
3. Apply pending `01`, `02`, `03`, `04` exactly once after reviewing tenant preflight output.
4. Add provider server routes/adapters before any live webhook or payment activity.

## 11. Phase B.8 migration recovery plan

### Authoritative targets

- `inventory_reservations`: hosted/Supabase reservation definition is the existing
  authority; pending SQL only extends it and must preflight its presence.
- `create_sale` / `sale_line_totals`: current Supabase migration
  `20261101220000_fix_sale_header_totals_trigger.sql` is the only local definition;
  it must not be recreated in Drizzle.
- `complete_sale`: Drizzle migrations 0011–0047 and Supabase history both define
  versions. The deployed result must be compared before choosing the authoritative
  version; pending SQL invokes it and adds no duplicate definition.
- `next_doc_number`: Supabase migration history defines both the scoped and
  backward-compatible signatures. Pending SQL requires the two-argument signature.
- `business_compliance`: Drizzle migration 0025 is the tracked-source definition;
  Supabase history must be reconciled before applying commerce.

### Starting schema

The target must already contain `inventory_reservations`, `sales`,
`sale_items`, `sale_payments`, `inventory_balances`, `inventory_movements`,
`business_compliance`, `create_sale`, `complete_sale`, `next_doc_number`,
and `sale_line_totals`. A successful preflight check is mandatory.

### Partial-execution recovery

Do not rerun files with blind `IF NOT EXISTS` wrappers.

- File `01`: inspect missing tables, policies, triggers and grants individually;
  retain existing rows and repair only the named object.
- File `02`: create unique indexes only after confirming no duplicate listing or
  allocation mappings; repair duplicates explicitly before retry.
- File `03`: inspect webhook payload isolation, order-line columns and composite
  foreign keys individually; do not bypass tenant mismatches.
- File `04`: if it fails after adding columns or constraints, repair the tenant
  preflight failures, rerun the tenant audit, then validate constraints explicitly.
  Do not recreate existing sale or tax functions.

## 12. Phase B.8.2 integrity repairs

- Exact reservation recovery requires a count of exactly one matching active row for
  every tracked order line and separately detects duplicate line reservations,
  mismatched rows and unexpected rows before rebuilding.
- Percentage discounts are calculated in source-currency units on the source
  subtotal, rounded to the source currency, then converted to the accounting
  currency using the validated exchange rate. Fixed discounts remain source-currency
  monetary amounts and are converted directly.
- Currency precision is a deliberately maintained registry for JPY, KRW, PHP, USD,
  EUR, KWD, BHD and OMR. Unknown codes are rejected rather than silently rounded to
  two decimal places. This registry is not a claim of complete ISO 4217 coverage.
- Webhook cryptographic verification remains outside SQL and provider-neutral SQL
  evidence alone is not proof of authenticity. Raw provider bytes, HMAC/signature
  parsing and server-generated timestamps require a provider-specific adapter and
  server route before live use.

## 13. Phase B.8.3 financial boundary

- The provider-facing authoritative representation is decimal strings plus explicit
  currency, not JavaScript `number` values.
- Internal calculations use `bigint` minor units. The legacy `number` snapshot
  interfaces and helpers remain for compatibility, are explicitly deprecated, and
  are not the JSON authority. Strict parsing/conversion/reconciliation does not call
  those legacy number-based helpers.
- Fixed source-currency discounts must be non-negative and cannot exceed the
  source-currency subtotal. Shipping and tax remain outside the discount base.
- Percentage discounts are calculated against the source-currency subtotal, rounded
  to source precision, then converted using the validated exchange rate.
- Fixed discounts are rounded in source currency, validated against subtotal, then
  converted using the validated exchange rate.
- Unknown currencies fail closed. The maintained registry is not a claim of complete
  ISO 4217 coverage.

## 14. Phase B.8.3.2 strict numeric limits

- Existing ERP sale header and sale-item monetary columns are `numeric(14,2)`;
  the maximum persisted two-decimal amount is `999999999999.99` (12 integer digits).
  Strict decimal amounts therefore allow at most 12 integer digits and up to the
  registered currency scale (0, 2 or 3 digits); minor-unit values are bounded to
  the equivalent maximum for that currency. No input is rounded or truncated to
  fit these limits.
- `external_orders` monetary columns, `external_order_lines` price/discount columns,
  and `external_orders.exchange_rate` are declared as unconstrained PostgreSQL
  `numeric` in pending SQL. The database does not define a precision or scale limit
  for those fields. Strict TypeScript imposes a separate application bound on rates:
  at most 12 integer and 12 fractional digits (a maximum of
  `999999999999.999999999999`). The fractional cap is an API/resource bound, not a
  precision declared by PostgreSQL.
- FX and percentage multiplication use bounded `bigint` operands and reject any
  rounded result exceeding the same 12-integer-digit amount bound. BigInt helpers
  are private; exported conversion helpers and snapshots use decimal strings or
  integer minor-unit strings, so supported payloads are JSON-safe without custom
  BigInt serialization.
- The ERP schema's `numeric(14,2)` columns do not preserve a three-decimal accounting
  currency. Strict conversion retains its 3-digit minor-unit output, but posting
  such an accounting currency is blocked until the persistence schema and accounting
  path are deliberately widened. This TypeScript-only bound does not constrain calls
  made directly to the pending SQL RPC, and no PostgreSQL runtime/parity test has
  been run. Strict decimal APIs also have no production RPC caller yet.
