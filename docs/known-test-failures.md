# Known Non-Payroll Test Failures (Pre-Phase-2 Baseline)

Recorded during Phase 1 verification so Phase 2 and later phases can enforce a strict rule: **zero new failures**.

Last verified: 2026-12-20 via `npx vitest run src/` (`Test Files 5 failed | 95 passed (100)`, `Tests 2 failed | 703 passed (705)`).

## 1. Vitest Assertion Failures (2 pre-existing, unrelated to payroll)

| File | Test | Failure Summary |
|---|---|---|
| `src/lib/new-user-flow.test.ts` | `postAuthDestination > falls back to getSession when getUser transiently returns null` | `AssertionError: expected '/onboarding' to be '/dashboard'` |
| `src/lib/schema-parity.test.ts` | `Supabase schema parity > includes every table and RPC literal referenced across src/ in generated Database types` | Missing table literals (12 refs): `src/lib/commerce/shopify.server.ts -> commerce_external_orders`, `src/lib/manual-payments.server.ts -> business_tax_profiles`, `src/lib/manual-payments.server.ts -> manual_payment_requests` (10 refs) |

## 2. `node:test` Suites Not Collected by Vitest (3 files)

These files use Node's built-in `node:test` runner and report `Error: No test suite found in file` when Vitest scans `src/`. They are **not** broken tests and must be run with `npx tsx --test`:

- `src/lib/offline-resilience.test.ts`
- `src/lib/payroll-statutory.test.ts` (frozen legacy payroll suite — verified via `npm run payroll:verify` -> `npx tsx --test src/lib/payroll-statutory.test.ts`, 6/6 pass)
- `src/lib/seo.test.ts`

## Gate Rule for Phase 2+

- All files in `docs/phase-manifest.sha256` must pass `npm run payroll:verify` unless updated intentionally with user approval.
- No test file outside this list may fail.
- No new failing assertions may be added to either file above.
