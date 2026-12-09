# Pending Drizzle migrations (review only — NOT applied)

These files are authored for review. They are deliberately kept outside
`drizzle/migrations/` and are not in `meta/_journal.json`, so no migrator run can
apply them by accident. After approval, each file is applied in order, byte-for-byte,
through the Lovable migration tool, which assigns the next journal index (0058+).

Order: 01 → 02 → 03 → 04. Files 01–03 create the commerce schema. File 04 adds the
review-only idempotent ingest function for external orders. Rollback notes are at the
top of each file.

## Phase B.6 repair review

File 04 is fail-closed until the existing reservation, sale, document-number and
line-total prerequisites exist in the target database. It does not duplicate those
objects and must not be copied across both migration streams.

Before application, review and validate:

- all cross-business reservation, line and sale references;
- existing `inventory_reservations` state and active stock;
- existing `create_sale`, `complete_sale`, `next_doc_number` and `sale_line_totals`;
- `business_compliance.base_currency` and jurisdiction data;
- the provider adapter evidence contract.

No migration in this directory is approved or applied until the dependency matrix in
`docs/commerce-architecture.md` is reconciled and PostgreSQL integration tests pass.

## Phase B.8 blocker repairs

1. Reservation recovery verifies exact tracked-line reservations even when
   `pending_payment`; mismatched or partial sets are released only for that external
   order and rebuilt under the order and stock advisory locks.
2. Webhook evidence now requires freshness (maximum 15 minutes plus 5-minute
   clock-skew allowance), a hexadecimal raw-body SHA-256, provider account identity,
   event type and topic equality. Payment, refund, fulfillment and cancellation
   handlers bind the recorded inbox topic to an explicit allowlist.
3. Accounting currency is derived only from `business_compliance.base_currency`.
   Same-currency orders require exchange rate `1`; foreign-currency orders require a
   sourced, positive, recent rate.
4. Financial reconciliation is precision-aware and checks subtotal, discount,
   shipping, tax and total independently. PHP/USD use 2, JPY/KRW use 0, and
   KWD/BHD/OMR use 3 minor units.
5. Live cryptographic webhook verification remains blocked until provider adapters
   and credentials exist. SQL service-role authorization is not HMAC verification.

## Phase B.8.2 integrity review

- Reservation reconciliation counts exact active rows per line and rejects
  duplicate/missing/mismatched/extraneous sets before rebuild.
- Source-currency percentage discounts are quantified before exchange conversion;
  fixed discounts retain source-currency monetary conversion.
- Currency codes outside the deliberately maintained registry fail closed.
