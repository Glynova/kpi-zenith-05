import { formatManilaTimestamp } from "./engine";
import { TAX_ADVICE_DISCLAIMER } from "./packs";
import type { BusinessTaxProfile, CountryPackConfig } from "./types";

export type CasDocumentPackage = {
  generatedAtManila: string;
  userManualMarkdown: string;
  dataDictionaryMarkdown: string;
  booksAndReportsMarkdown: string;
  systemControlsAndReleaseLogMarkdown: string;
};

export function generateCasDocumentationPack(
  profile: BusinessTaxProfile,
  countryPack: CountryPackConfig,
): CasDocumentPackage {
  const generatedAtManila = formatManilaTimestamp();
  const tinFull = [profile.tin || "Not set", profile.tinBranchCode].filter(Boolean).join("-");

  const userManualMarkdown = `# Daraven ERP — Tax & CAS User Manual
Generated (Asia/Manila): ${generatedAtManila}
Registered Entity: ${profile.legalEntityName || "Not configured"}
TIN: ${tinFull} | RDO: ${profile.rdoCode || "Not set"} | Jurisdiction: ${countryPack.countryName} (${countryPack.countryCode})

## 1. Tax Configuration Workflow
1. Navigate to **Settings > Tax** (accessible to \`owner\`, \`admin\`, and \`accountant\` roles only).
2. Review Layer 1 Country Presets (locked statutory rules) and verify business TIN, tax status (VAT / Non-VAT), effective date, pricing mode (tax-inclusive or exclusive), and rounding mode (per-line or per-document).
3. Add optional tenant custom tax codes, withholding agent ATC categories, customer exemption certificates (with certificate number and expiry), and item/category/customer overrides (each with mandatory reason and validity period).
4. Validate output using the built-in **Test a sample sale** simulator before saving changes forward.

## 2. Invoicing, Voiding & Period Close
- Every completed POS or back-office sale assigns a sequential gap-controlled number and freezes an immutable **Document Tax Snapshot** plus balanced **General Ledger / Journal** lines.
- Posted sales and invoices **cannot be edited or deleted**. Corrections must execute a **Void / Reversal**, preserving the original record visible and recording an entry in the **Void Log**.
- Monthly/quarterly periods can be locked via **Accounting Periods** in the Tax Hub to prevent backdated posting.
`;

  const dataDictionaryMarkdown = `# Data Dictionary — Multi-Country Tax & BIR CAS Tables
Generated (Asia/Manila): ${generatedAtManila}

| Table | Tenant Scope | Mutability / CAS Control | Key Columns |
| --- | --- | --- | --- |
| \`country_pack_configs\` | Platform Global | Platform-admin versioned | \`country_code\`, \`timezone\`, \`default_rounding_mode\`, \`eis_adapter_key\`, \`version\` |
| \`tax_regimes\` | Platform Global | Locked versioned | \`id\`, \`country_code\`, \`code\`, \`regime_type\`, \`version\` |
| \`tax_rules\` | Platform Global | Locked versioned (no hard delete / in-place rate edit) | \`id\`, \`regime_id\`, \`rule_group_key\`, \`code\`, \`rate\`, \`valid_from\`, \`valid_to\`, \`version\` |
| \`withholding_tax_categories\` | Platform Global | Locked versioned | \`id\`, \`atc_code\`, \`rate\`, \`form_code\`, \`valid_from\`, \`version\` |
| \`business_tax_profiles\` | \`business_id\` | Tax-admin RBAC + audit logged | \`business_id\`, \`tin\`, \`tax_status\`, \`status_effective_from\`, \`price_includes_tax\`, \`rounding_mode\`, \`eis_config\` |
| \`business_tax_codes\` | \`business_id\` | Soft-archived only; preset rates locked | \`id\`, \`business_id\`, \`preset_rule_id\`, \`code\`, \`custom_rate\`, \`valid_from\` |
| \`tax_overrides\` | \`business_id\` | Soft-archived only; reason required | \`id\`, \`target_type\`, \`target_id\`, \`tax_code_id\`, \`exemption_certificate_number\`, \`reason\` |
| \`document_tax_snapshots\` | \`business_id\` | Immutable (trigger blocks UPDATE/DELETE) | \`document_type\`, \`document_id\`, \`rule_id\`, \`rule_version\`, \`resolution_layer\`, \`base_amount\`, \`tax_amount\`, \`manila_computed_at\` |
| \`journal_entries\` / \`journal_lines\` | \`business_id\` | Immutable header + reversing entries only | \`entry_number\`, \`journal_type\`, \`entry_date\`, \`account_code\`, \`debit\`, \`credit\` |
| \`document_void_logs\` | \`business_id\` | Append-only | \`document_type\`, \`document_number\`, \`void_reason\`, \`reversal_document_id\`, \`manila_voided_at\` |
| \`settings_audit_logs\` | \`business_id\` | Append-only (trigger blocks UPDATE/DELETE) | \`actor_user_id\`, \`entity_name\`, \`field_name\`, \`old_value\`, \`new_value\`, \`manila_created_at\` |
| \`eis_transmissions\` | \`business_id\` | Queue state machine | \`document_number\`, \`adapter_key\`, \`payload_json\`, \`status\`, \`attempt_count\`, \`last_error\` |
`;

  const booksAndReportsMarkdown = `# Books of Accounts, Tax Reports & Exports
Generated (Asia/Manila): ${generatedAtManila}

1. **Sales Journal** — Chronological invoice list with Customer TIN, VATable, Output VAT, VAT-Exempt, Zero-Rated, and SC/PWD discount columns (CSV / Printable HTML).
2. **Purchase Journal** — Supplier bills and receipts with Input VAT and Expanded Withholding Tax (CSV / Printable HTML).
3. **Cash Receipts Book** — Paid POS and invoice cash/wallet/card collections.
4. **Cash Disbursements Book** — Operating disbursements and supplier remittances with EWT tracking.
5. **General Journal** — Balanced double-entry postings referencing source documents and void reversals.
6. **General Ledger** — Account-level debit, credit, and net balance rollups.
7. **Accounts Receivable Subsidiary Ledger** — Customer balances, TINs, and open receivables.
8. **Accounts Payable Subsidiary Ledger** — Supplier gross billings, EWT withheld, and net payable.
9. **BIR Periodic Return Data & RELIEF Exports** — Summary List of Sales (\`SLS .DAT\`), Summary List of Purchases (\`SLP .DAT\`), Form 2307 EWT certificate schedules, and 2550Q/2551Q data summaries.
`;

  const systemControlsAndReleaseLogMarkdown = `# System Controls, Security & Release Log
Generated (Asia/Manila): ${generatedAtManila}

## Separation of Duties & Tamper Resistance
- **Role-Based Access Control**: Only \`owner\`, \`admin\`, and \`accountant\` roles may update \`business_tax_profiles\`, custom \`business_tax_codes\`, \`tax_overrides\`, or close \`accounting_periods\`. Cashiers, warehouse, and auditors have read-only tax visibility.
- **No Hard Deletes**: Database triggers prevent \`DELETE\` on posted sales, purchase orders, \`document_tax_snapshots\`, \`journal_entries\`, \`settings_audit_logs\`, and \`audit_logs\`.
- **Sequential Numbering & Void Log**: Every document sequence gap or cancellation records an entry in \`document_void_logs\` with user identity and \`Asia/Manila\` timestamp.
- **BIR EIS Readiness (RMC 98-2026 & RMC 110-2026)**: E-invoice transmission is separated behind a feature flag and requires a recorded **Permit to Issue (PTI)** distinct from CAS accreditation, with EIS certification due ~6 months post-PTI and a statutory deadline target of 31 December 2026.

## Release Log
- **v2.0.0 (Multi-Country Tax & CAS Pack)**: Added 3-layer tax engine, immutable document snapshots, PH/SG/US/XX country packs, 8 CAS books, Form 2307/2550Q/2551Q datasets, BIR EIS JSON queue, and Settings Audit Log.

> ${TAX_ADVICE_DISCLAIMER}
`;

  return {
    generatedAtManila,
    userManualMarkdown,
    dataDictionaryMarkdown,
    booksAndReportsMarkdown,
    systemControlsAndReleaseLogMarkdown,
  };
}
