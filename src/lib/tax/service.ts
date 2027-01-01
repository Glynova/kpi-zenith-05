/* eslint-disable @typescript-eslint/no-explicit-any */
import { db, type Row } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { getCountryEntry, resolvePackCountryCode } from "@/lib/locale-catalog";
import {
  executeWithMissingColumnFallback,
  isMissingSchemaTableError,
} from "@/lib/schema-cache-fallback";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { uploadToProductImagesBucket } from "@/lib/storage-images";
import {
  assertActiveBusinessSubscription,
  isBusinessSubscriptionWriteAllowed,
} from "@/lib/subscription-guard";
import {
  isLikelyOfflineError,
  isNavigatorOnline,
  loadOfflineTaxWorkspace,
  saveOfflineTaxWorkspace,
  withOfflineTimeout,
} from "@/lib/offline-store";
import { buildTaxPostingArtifacts, formatManilaTimestamp } from "./engine";
import {
  mapInvoiceToEisAdapterPayload,
  type EisMappingInput,
  type EisTransmissionRecord,
} from "./eis";
import { DEFAULT_HOSTED_EIS_FLAG, getHostedEisFlag } from "./hosted-eis.functions";
import {
  appendLocalJournalEntry,
  appendLocalSettingsAuditLog,
  archiveLocalTaxOverride,
  bumpLocalNextSalesSequence,
  closeLocalAccountingPeriod,
  loadLocalTaxWorkspace,
  persistLocalPostedTaxArtifacts,
  recordLocalDocumentVoidLog,
  retryLocalEisTransmission,
  saveLocalBusinessWithholdingAtc,
  saveLocalCustomTaxCode,
  saveLocalCwtCollection,
  saveLocalTaxOverride,
  saveLocalTaxProfile,
  updateLocalCwtCollection2307,
  updateLocalGenericTaxCodeRate,
} from "./local-fallback";
import { migrateLegacyShopFieldsToTaxProfile } from "./receipt-template";
import {
  buildPackTaxCodesForProfile,
  buildPresetBusinessTaxCodes,
  buildSanitizedTaxProfilePayload,
  COUNTRY_PACKS,
  createDefaultBusinessTaxProfile,
  createDefaultOtherSettings,
  createDefaultSgSettings,
  createDefaultUsSettings,
  getCountryPack,
  reconcileTaxStatusWithCompliance,
  sanitizeProfileForSave,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  BusinessWithholdingAtc,
  CountryCode,
  CountryPackConfig,
  CwtCollectionRecord,
  DocumentTaxSnapshot,
  JournalEntryDraft,
  SettingsAuditEntry,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxOverride,
  TaxRegime,
  TaxRule,
  TaxStatus,
  WithholdingCategory,
} from "./types";
import { mergeEffectivePhAtcs } from "./withholding";

export const TAX_TABLES = {
  countryPackConfigs: "country_pack_configs",
  taxRegimes: "tax_regimes",
  taxRules: "tax_rules",
  withholdingCategories: "withholding_tax_categories",
  businessWithholdingAtcs: "business_withholding_atcs",
  withholdingCwtCollections: "withholding_cwt_collections",
  businessTaxProfiles: "business_tax_profiles",
  businessTaxCodes: "business_tax_codes",
  taxOverrides: "tax_overrides",
  documentTaxSnapshots: "document_tax_snapshots",
  settingsAuditLogs: "settings_audit_logs",
  accountingPeriods: "accounting_periods",
  journalEntries: "journal_entries",
  journalLines: "journal_lines",
  documentVoidLogs: "document_void_logs",
  eisTransmissions: "eis_transmissions",
} as const;

export type AccountingPeriod = {
  id: string;
  businessId: string;
  periodStart: string;
  periodEnd: string;
  status: "open" | "closed";
  closedBy?: string | null;
  closedAt?: string | null;
  manilaClosedAt?: string | null;
  notes?: string | null;
};

export type DocumentVoidLog = {
  id: string;
  businessId: string;
  documentType: string;
  documentNumber: string;
  documentId: string;
  voidReason: string;
  reversalDocumentId?: string | null;
  voidedBy?: string | null;
  voidedAt: string;
  manilaVoidedAt: string;
};

export type TaxWorkspaceData = {
  countryPacks: CountryPackConfig[];
  regimes: TaxRegime[];
  rules: TaxRule[];
  withholdingCategories: WithholdingCategory[];
  businessWithholdingAtcs: BusinessWithholdingAtc[];
  cwtCollections: CwtCollectionRecord[];
  profile: BusinessTaxProfile;
  businessTaxCodes: BusinessTaxCode[];
  overrides: TaxOverride[];
  snapshots: DocumentTaxSnapshot[];
  auditLogs: SettingsAuditEntry[];
  periods: AccountingPeriod[];
  voidLogs: DocumentVoidLog[];
  eisTransmissions: EisTransmissionRecord[];
  journalRows: Array<{
    entryNumber: string;
    entryDate: string;
    journalType: string;
    reference: string;
    memo: string;
    accountCode: string;
    accountName: string;
    counterpartyName?: string;
    debit: number;
    credit: number;
    isVoided?: boolean;
  }>;
  hostedEisFlag: {
    hosted_eis_provider_mode: boolean;
    accreditation_status: string;
    compliance_note: string;
  };
  degradedTables?: string[];
  degradedDetails?: TaxDegradedTableDetail[];
};

export type TaxDegradedTableDetail = {
  table: string;
  label: string;
  code: string;
  category: "permission" | "timeout" | "query_error";
  message: string;
};

const TAX_TABLE_LABELS: Record<string, string> = {
  country_pack_configs: "Country Tax Packs",
  tax_regimes: "Tax Regimes",
  tax_rules: "Tax Rules",
  withholding_tax_categories: "Withholding Tax Categories",
  business_withholding_atcs: "Business ATC Codes",
  withholding_cwt_collections: "CWT Collections (2307)",
  business_tax_profiles: "Tax Profile",
  business_tax_codes: "Business Tax Codes",
  tax_overrides: "Tax Overrides & Exemptions",
  document_tax_snapshots: "Tax Snapshots",
  settings_audit_logs: "Settings Audit Log",
  accounting_periods: "Accounting Periods",
  journal_entries: "Journal Entries",
  journal_lines: "Journal Lines",
  document_void_logs: "Void / Reversal Log",
  eis_transmissions: "E-Invoicing Queue",
  business_compliance: "Business Compliance Profile",
  businesses: "Store Record",
  platform_settings: "Hosted E-Invoicing Flag",
  secondary_tax_tables: "Accounting & History Tables",
};

function getFriendlyTaxTableLabel(table: string): string {
  return TAX_TABLE_LABELS[table] ?? table.replace(/_/g, " ");
}

function classifyDegradedError(error: unknown): {
  code: string;
  category: TaxDegradedTableDetail["category"];
  message: string;
} {
  const rec = (error && typeof error === "object" ? error : {}) as Row;
  const rawCode = typeof rec.code === "string" ? rec.code.trim() : "";
  const rawMsg = (error instanceof Error ? error.message : String(rec.message ?? "")).toLowerCase();

  if (
    rawCode === "42501" ||
    rawCode === "PGRST301" ||
    rawMsg.includes("permission denied") ||
    rawMsg.includes("row-level security")
  ) {
    return {
      code: rawCode || "42501",
      category: "permission",
      message: "Access denied by database permissions or row-level security.",
    };
  }
  if (rawMsg.includes("timed out") || rawMsg.includes("timeout")) {
    return {
      code: "TIMEOUT",
      category: "timeout",
      message: "Request timed out before the table responded.",
    };
  }
  const safeCode = /^[A-Z0-9_]{2,16}$/i.test(rawCode) ? rawCode.toUpperCase() : "QUERY_ERROR";
  return {
    code: safeCode,
    category: "query_error",
    message: "Temporary query error while loading this dataset.",
  };
}

function isMissingRelation(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String((error as Row)?.message ?? "");
  return (
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes("Could not find the table")
  );
}

function isDeferredOnboardingTaxProfileError(error: unknown): boolean {
  const rec = (error && typeof error === "object" ? error : {}) as Row;
  const code = String(rec.code ?? "");
  const msg = extractErrorMessage(error, "").toLowerCase();
  return (
    code === "23514" ||
    msg.includes("business_tax_profiles_tax_status_check") ||
    msg.includes("valid tin is required")
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  const rec = (error && typeof error === "object" ? error : {}) as Row;
  const code = String(rec.code ?? "");
  const msg = extractErrorMessage(error, "").toLowerCase();
  return code === "23503" || msg.includes("violates foreign key constraint");
}

function isLegacyComplianceInvoiceTitleError(error: unknown): boolean {
  const rec = (error && typeof error === "object" ? error : {}) as Row;
  const code = String(rec.code ?? "");
  const msg = extractErrorMessage(error, "").toLowerCase();
  return (
    (code === "23514" && msg.includes("invoice_title")) ||
    msg.includes("business_compliance_invoice_title_check")
  );
}

function isMissingColumn(error: unknown): boolean {
  const rec = (error && typeof error === "object" ? error : {}) as Row;
  const code = String(rec.code ?? "");
  const msg = error instanceof Error ? error.message : String(rec.message ?? "");
  return (
    code === "42703" ||
    code === "PGRST204" ||
    (/column/i.test(msg) && /does not exist/i.test(msg)) ||
    (/Could not find the/i.test(msg) && /column/i.test(msg))
  );
}

async function safeSelect<T = Row>(
  queryPromise: PromiseLike<{ data: T[] | null; error: any }>,
): Promise<T[]> {
  try {
    const { data, error } = await queryPromise;
    if (error) {
      if (isMissingRelation(error) || isMissingColumn(error)) return [];
      throw error;
    }
    return data ?? [];
  } catch (err) {
    if (isMissingRelation(err) || isMissingColumn(err)) return [];
    throw err;
  }
}

async function safeOptionalSelect<T = Row>(
  label: string,
  queryPromise: PromiseLike<{ data: T[] | null; error: any }>,
  degradedTables: string[],
  degradedDetails: TaxDegradedTableDetail[],
  timeoutMs = 8000,
): Promise<T[]> {
  try {
    const { data, error } = await withOfflineTimeout(
      Promise.resolve(queryPromise),
      timeoutMs,
      `${label} timed out`,
    );
    if (error) {
      if (isMissingRelation(error) || isMissingColumn(error)) return [];
      const info = classifyDegradedError(error);
      degradedTables.push(label);
      degradedDetails.push({ table: label, label: getFriendlyTaxTableLabel(label), ...info });
      console.warn(
        `[tax] Optional table "${label}" failed (${info.code}); using empty fallback.`,
        error,
      );
      return [];
    }
    return data ?? [];
  } catch (err) {
    if (isMissingRelation(err) || isMissingColumn(err)) return [];
    const info = classifyDegradedError(err);
    degradedTables.push(label);
    degradedDetails.push({ table: label, label: getFriendlyTaxTableLabel(label), ...info });
    console.warn(
      `[tax] Optional table "${label}" threw (${info.code}); using empty fallback.`,
      err,
    );
    return [];
  }
}

function mapCountryPack(r: Row): CountryPackConfig {
  const localPack = getCountryPack(r.country_code);
  return {
    ...localPack,
    countryCode: r.country_code,
    countryName: localPack.countryName || r.country_name,
    currencyCode: r.currency_code ?? localPack.currencyCode ?? "PHP",
    timezone: r.timezone ?? localPack.timezone ?? "Asia/Manila",
    defaultRoundingMode: r.default_rounding_mode === "document" ? "document" : "line",
    invoiceRequirements: r.invoice_requirements ?? localPack.invoiceRequirements,
    reportDefinitions: Array.isArray(r.report_definitions)
      ? r.report_definitions
      : localPack.reportDefinitions,
    eisAdapterKey: r.eis_adapter_key ?? localPack.eisAdapterKey ?? "none",
    eisEnabledByDefault: !!r.eis_enabled_by_default,
    verificationDisclaimer: r.verification_disclaimer ?? localPack.verificationDisclaimer ?? "",
    version: Number(r.version ?? localPack.version ?? 1),
  };
}

function mapRegime(r: Row): TaxRegime {
  return {
    id: r.id,
    countryCode: r.country_code,
    code: r.code,
    name: r.name,
    regimeType: r.regime_type,
    isActive: r.is_active !== false,
    version: Number(r.version ?? 1),
    isArchived: !!r.is_archived,
  };
}

function mapRule(r: Row): TaxRule {
  return {
    id: r.id,
    regimeId: r.regime_id,
    ruleGroupKey: r.rule_group_key,
    code: r.code,
    name: r.name,
    rate: Number(r.rate ?? 0),
    taxCategory: r.tax_category,
    scope: r.scope ?? "both",
    appliesTo: r.applies_to ?? "all",
    validFrom: String(r.valid_from ?? "2024-01-01"),
    validTo: r.valid_to ?? null,
    version: Number(r.version ?? 1),
    isLocked: r.is_locked !== false,
    isArchived: !!r.is_archived,
    issuanceNote: r.issuance_note ?? "Verify against current BIR issuances",
  };
}

function mapWithholding(r: Row): WithholdingCategory {
  return {
    id: r.id,
    countryCode: r.country_code,
    atcCode: r.atc_code,
    name: r.name,
    rate: Number(r.rate ?? 0),
    appliesTo: r.applies_to ?? "services",
    formCode: r.form_code ?? "2307",
    validFrom: String(r.valid_from ?? "2024-01-01"),
    validTo: r.valid_to ?? null,
    version: Number(r.version ?? 1),
    isLocked: r.is_locked !== false,
    isArchived: !!r.is_archived,
    issuanceNote: r.issuance_note ?? "",
  };
}

function inferFallbackTaxStatus(countryCode: CountryCode, compRow?: Row | null): TaxStatus {
  const pack = getCountryPack(countryCode);
  if (!compRow) return pack.defaultTaxStatus;
  const vatType = String(compRow.vat_registration_type ?? "").toLowerCase();
  if (vatType === "vat_exempt" || vatType === "exempt") {
    return pack.statuses.some((s) => s.value === "exempt") ? "exempt" : pack.defaultTaxStatus;
  }
  if (vatType === "non_vat" || compRow.is_vat_registered === false) {
    if (countryCode === "PH") return "non_vat";
    if (countryCode === "SG") return "non_gst";
    if (countryCode === "US") return "not_collecting";
    return "not_registered";
  }
  return pack.defaultTaxStatus;
}

export type StoreTaxSetupProfileData = {
  profile: BusinessTaxProfile;
  countryCode: string | null;
  currencyCode: string | null;
  timezone: string | null;
};

function hydrateBusinessTaxProfileFromRows({
  businessId,
  profileRow: pRow,
  complianceRow: compRow,
  businessRow: bizRow,
}: {
  businessId: string;
  profileRow?: Row | null;
  complianceRow?: Row | null;
  businessRow?: Row | null;
}): {
  resolvedCountryCode: CountryCode;
  profile: BusinessTaxProfile;
} {
  const rawJurisdiction = String(
    pRow?.country_code ?? compRow?.jurisdiction ?? bizRow?.country ?? "PH",
  );
  const resolvedCountryCode = resolvePackCountryCode(rawJurisdiction);
  const rawEis = (pRow?.eis_config ?? {}) as Record<string, any>;
  const resolvedTaxStatus = reconcileTaxStatusWithCompliance({
    countryCode: resolvedCountryCode,
    profileRow: pRow,
    complianceRow: compRow,
  });

  const isPh = resolvedCountryCode === "PH";
  const isSg = resolvedCountryCode === "SG";
  const isUs = resolvedCountryCode === "US";
  const isXx = !isPh && !isSg && !isUs;

  const baseProfile = createDefaultBusinessTaxProfile(businessId, {
    countryCode: resolvedCountryCode,
    legalEntityName: pRow?.legal_entity_name ?? compRow?.legal_name ?? "",
    tin: isPh ? (pRow?.tin ?? compRow?.tin ?? "") : "",
    tinBranchCode: isPh ? (pRow?.tin_branch_code ?? compRow?.tin_branch_code ?? "000") : "",
    rdoCode: isPh ? (pRow?.rdo_code ?? compRow?.rdo_code ?? "") : "",
    registeredAddress: pRow?.registered_address ?? compRow?.business_address ?? "",
    taxStatus: resolvedTaxStatus,
  });

  const sgHydrated = isSg
    ? {
        ...createDefaultSgSettings(),
        ...(rawEis.sg ?? {}),
        invoiceNow: {
          ...createDefaultSgSettings().invoiceNow,
          ...(rawEis.sg?.invoiceNow ?? {}),
        },
      }
    : undefined;

  const usHydrated = isUs
    ? {
        ...createDefaultUsSettings(),
        ...(rawEis.us ?? {}),
        permits: Array.isArray(rawEis.us?.permits) ? rawEis.us.permits : [],
      }
    : undefined;

  const xxDefaults = createDefaultOtherSettings();
  const bizCountryName = bizRow?.country
    ? (getCountryEntry(String(bizRow.country))?.name ?? String(bizRow.country))
    : "";
  const otherHydrated = isXx
    ? {
        ...xxDefaults,
        ...(rawEis.other ?? {}),
        jurisdictionName: rawEis.other?.jurisdictionName || bizCountryName || "",
        vatGstNumber: rawEis.other?.vatGstNumber ?? pRow?.tin ?? "",
        rateTable: {
          ...xxDefaults.rateTable,
          ...(rawEis.other?.rateTable ?? {}),
        },
      }
    : undefined;

  const statusMismatchWithDbRow =
    Boolean(pRow?.tax_status) && String(pRow.tax_status).trim() !== resolvedTaxStatus;

  const profile: BusinessTaxProfile = pRow
    ? sanitizeProfileForSave({
        ...baseProfile,
        id: pRow.id,
        regimeId: statusMismatchWithDbRow
          ? baseProfile.regimeId
          : (pRow.regime_id ?? baseProfile.regimeId),
        statusEffectiveFrom: String(pRow.status_effective_from ?? baseProfile.statusEffectiveFrom),
        priceIncludesTax:
          pRow.price_includes_tax !== undefined
            ? pRow.price_includes_tax !== false
            : baseProfile.priceIncludesTax,
        roundingMode: pRow.rounding_mode === "document" ? "document" : "line",
        defaultSalesTaxCodeId: statusMismatchWithDbRow
          ? null
          : (pRow.default_sales_tax_code_id ?? null),
        defaultPurchaseTaxCodeId: pRow.default_purchase_tax_code_id ?? null,
        isWithholdingAgent: isPh ? !!pRow.is_withholding_agent : false,
        eightPercentIncomeTaxOption:
          isPh && resolvedTaxStatus === "non_vat"
            ? !!pRow.statutory_discount_config?.eightPercentIncomeTaxOption
            : false,
        enabledWithholdingCategoryIds:
          isPh && Array.isArray(pRow.enabled_withholding_category_ids)
            ? pRow.enabled_withholding_category_ids
            : [],
        statutoryDiscountConfig: isPh
          ? {
              ...baseProfile.statutoryDiscountConfig,
              ...(pRow.statutory_discount_config ?? {}),
            }
          : {},
        numberSeriesConfig: {
          ...baseProfile.numberSeriesConfig,
          ...(pRow.number_series_config ?? {}),
        },
        invoiceTemplateConfig: {
          ...baseProfile.invoiceTemplateConfig,
          ...(isPh && compRow?.pos_accreditation_no
            ? { posAccreditationNo: String(compRow.pos_accreditation_no) }
            : {}),
          ...(isPh && compRow?.pos_ptu_no ? { posPtuNo: String(compRow.pos_ptu_no) } : {}),
          ...(isPh && compRow?.machine_id_no ? { machineIdNo: String(compRow.machine_id_no) } : {}),
          ...(isPh && compRow?.pos_serial_no ? { posSerialNo: String(compRow.pos_serial_no) } : {}),
          ...(isPh && compRow?.acknowledgement_certificate_no
            ? { acknowledgementCertificateNo: String(compRow.acknowledgement_certificate_no) }
            : {}),
          ...(isPh && compRow?.acknowledgement_certificate_date
            ? {
                acknowledgementCertificateDate: String(compRow.acknowledgement_certificate_date),
              }
            : {}),
          ...(pRow.invoice_template_config ?? {}),
        },
        eisConfig: isPh
          ? {
              ...baseProfile.eisConfig,
              ...rawEis,
            }
          : baseProfile.eisConfig,
        sg: sgHydrated,
        us: usHydrated,
        other: otherHydrated,
        updatedBy: pRow.updated_by ?? null,
        updatedAt: pRow.updated_at ?? undefined,
      })
    : baseProfile;

  return { resolvedCountryCode, profile };
}

/**
 * Lightweight 3-row loader for Settings and Store & Tax Setup.
 * Avoids pulling snapshots, journals, audit logs, void logs, EIS, or static tax catalogs.
 */
export async function loadStoreTaxSetupProfile(
  businessId: string,
  clientOverride?: any,
): Promise<StoreTaxSetupProfileData> {
  const fromLocal = (): StoreTaxSetupProfileData => {
    const ws = loadLocalTaxWorkspace(businessId);
    return {
      profile: ws.profile,
      countryCode: ws.profile.countryCode ?? null,
      currencyCode: ws.profile.invoiceTemplateConfig?.currencyCode ?? null,
      timezone: null,
    };
  };

  if (!clientOverride && !hasConfiguredSupabaseEnv()) {
    return fromLocal();
  }
  if (!clientOverride && !isNavigatorOnline()) {
    const cached = await loadOfflineTaxWorkspace<TaxWorkspaceData>(businessId);
    if (cached?.profile) {
      return {
        profile: cached.profile,
        countryCode: cached.profile.countryCode ?? null,
        currencyCode: cached.profile.invoiceTemplateConfig?.currencyCode ?? null,
        timezone: null,
      };
    }
    return fromLocal();
  }

  const client = clientOverride ?? db;
  let profileRows: Row[];
  let complianceRows: Row[];
  let businessRows: Row[];
  try {
    [profileRows, complianceRows, businessRows] = await withOfflineTimeout(
      Promise.all([
        safeSelect(
          client
            .from(TAX_TABLES.businessTaxProfiles)
            .select("*")
            .eq("business_id", businessId)
            .limit(1),
        ),
        safeSelect(
          client.from("business_compliance").select("*").eq("business_id", businessId).limit(1),
        ),
        safeSelect(
          client
            .from("businesses")
            .select("country, currency, timezone")
            .eq("id", businessId)
            .limit(1),
        ),
      ]),
      5000,
      "Store tax profile fetch timed out",
    );
  } catch (err) {
    if (!clientOverride && isLikelyOfflineError(err)) {
      const cached = await loadOfflineTaxWorkspace<TaxWorkspaceData>(businessId);
      if (cached?.profile) {
        return {
          profile: cached.profile,
          countryCode: cached.profile.countryCode ?? null,
          currencyCode: cached.profile.invoiceTemplateConfig?.currencyCode ?? null,
          timezone: null,
        };
      }
      return fromLocal();
    }
    throw err;
  }

  const pRow = profileRows[0] ?? null;
  const compRow = complianceRows[0] ?? null;
  const bizRow = businessRows[0] ?? null;
  const { profile } = hydrateBusinessTaxProfileFromRows({
    businessId,
    profileRow: pRow,
    complianceRow: compRow,
    businessRow: bizRow,
  });

  return {
    profile,
    countryCode: bizRow?.country ? String(bizRow.country) : null,
    currencyCode:
      (bizRow?.currency ? String(bizRow.currency) : "") ||
      (compRow?.base_currency ? String(compRow.base_currency) : "") ||
      null,
    timezone:
      (bizRow?.timezone ? String(bizRow.timezone) : "") ||
      (compRow?.timezone ? String(compRow.timezone) : "") ||
      null,
  };
}

export async function loadBusinessTaxWorkspace(
  businessId: string,
  clientOverride?: any,
): Promise<TaxWorkspaceData> {
  if (!clientOverride && !hasConfiguredSupabaseEnv()) {
    return loadLocalTaxWorkspace(businessId);
  }
  if (!clientOverride && !isNavigatorOnline()) {
    return (
      (await loadOfflineTaxWorkspace<TaxWorkspaceData>(businessId)) ??
      loadLocalTaxWorkspace(businessId)
    );
  }
  const client = clientOverride ?? db;
  const degradedTables: string[] = [];
  const degradedDetails: TaxDegradedTableDetail[] = [];

  const corePromise = withOfflineTimeout(
    Promise.all([
      safeOptionalSelect(
        TAX_TABLES.countryPackConfigs,
        client.from(TAX_TABLES.countryPackConfigs).select("*").order("country_code"),
        degradedTables,
        degradedDetails,
      ),
      safeOptionalSelect(
        TAX_TABLES.taxRegimes,
        client.from(TAX_TABLES.taxRegimes).select("*").order("country_code"),
        degradedTables,
        degradedDetails,
      ),
      safeOptionalSelect(
        TAX_TABLES.taxRules,
        client.from(TAX_TABLES.taxRules).select("*").order("code"),
        degradedTables,
        degradedDetails,
      ),
      safeOptionalSelect(
        TAX_TABLES.withholdingCategories,
        client.from(TAX_TABLES.withholdingCategories).select("*").order("atc_code"),
        degradedTables,
        degradedDetails,
      ),
      safeSelect(
        client.from(TAX_TABLES.businessTaxProfiles).select("*").eq("business_id", businessId),
      ),
      safeOptionalSelect(
        "business_compliance",
        client.from("business_compliance").select("*").eq("business_id", businessId),
        degradedTables,
        degradedDetails,
      ),
      safeOptionalSelect(
        "businesses",
        client.from("businesses").select("country, currency, timezone").eq("id", businessId),
        degradedTables,
        degradedDetails,
      ),
    ]),
    9000,
    "Tax workspace fetch timed out",
  );

  // On live browser sessions, read ONLY the single non-secret EIS compliance flag via an
  // authenticated server function so `platform_settings` stays locked to `service_role`.
  // When a fake client is injected (unit tests), continue querying through `clientOverride`.
  const hostedEisPromise = clientOverride
    ? safeOptionalSelect(
        "platform_settings",
        client.from("platform_settings").select("*").eq("key", "rmc_110_2026_hosted_eis"),
        degradedTables,
        degradedDetails,
      )
    : withOfflineTimeout(getHostedEisFlag(), 5000, "Hosted EIS flag timed out")
        .then((flag) => [{ value: flag }])
        .catch(() => [{ value: DEFAULT_HOSTED_EIS_FLAG }]);

  const secondaryPromise = Promise.all([
    safeOptionalSelect(
      TAX_TABLES.businessTaxCodes,
      client
        .from(TAX_TABLES.businessTaxCodes)
        .select("*")
        .eq("business_id", businessId)
        .order("code"),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.taxOverrides,
      client
        .from(TAX_TABLES.taxOverrides)
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false }),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.documentTaxSnapshots,
      client
        .from(TAX_TABLES.documentTaxSnapshots)
        .select("*")
        .eq("business_id", businessId)
        .order("computed_at", { ascending: false })
        .limit(1000),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.settingsAuditLogs,
      client
        .from(TAX_TABLES.settingsAuditLogs)
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(200),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.accountingPeriods,
      client
        .from(TAX_TABLES.accountingPeriods)
        .select("*")
        .eq("business_id", businessId)
        .order("period_end", { ascending: false }),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.documentVoidLogs,
      client
        .from(TAX_TABLES.documentVoidLogs)
        .select("*")
        .eq("business_id", businessId)
        .order("voided_at", { ascending: false })
        .limit(200),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.eisTransmissions,
      client
        .from(TAX_TABLES.eisTransmissions)
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(100),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.journalEntries,
      client
        .from(TAX_TABLES.journalEntries)
        .select("*")
        .eq("business_id", businessId)
        .order("entry_date", { ascending: false })
        .limit(200),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.journalLines,
      client.from(TAX_TABLES.journalLines).select("*").eq("business_id", businessId).limit(1000),
      degradedTables,
      degradedDetails,
    ),
    hostedEisPromise,
    safeOptionalSelect(
      TAX_TABLES.businessWithholdingAtcs,
      client
        .from(TAX_TABLES.businessWithholdingAtcs)
        .select("*")
        .eq("business_id", businessId)
        .order("atc_code"),
      degradedTables,
      degradedDetails,
    ),
    safeOptionalSelect(
      TAX_TABLES.withholdingCwtCollections,
      client
        .from(TAX_TABLES.withholdingCwtCollections)
        .select("*")
        .eq("business_id", businessId)
        .order("collection_date", { ascending: false })
        .limit(500),
      degradedTables,
      degradedDetails,
    ),
  ]);

  let coreResults: any[];
  let secondaryResults: any[];
  try {
    [coreResults, secondaryResults] = await Promise.all([corePromise, secondaryPromise]);
  } catch (err) {
    if (!clientOverride && isLikelyOfflineError(err)) {
      return (
        (await loadOfflineTaxWorkspace<TaxWorkspaceData>(businessId)) ??
        loadLocalTaxWorkspace(businessId)
      );
    }
    throw err;
  }

  const [packRows, regimeRows, ruleRows, whtRows, profileRows, complianceRows, businessRows] =
    coreResults;
  const [
    codeRows,
    overrideRows,
    snapshotRows,
    auditRows,
    periodRows,
    voidRows,
    eisRows,
    journalEntryRows,
    journalLineRows,
    hostedEisRows,
    businessAtcRows,
    cwtCollectionRows,
  ] = secondaryResults;

  const rawCountryPacks =
    packRows.length > 0 ? packRows.map(mapCountryPack) : Object.values(COUNTRY_PACKS);
  const regimes = regimeRows.length > 0 ? regimeRows.map(mapRegime) : SEEDED_REGIMES;
  const rules = ruleRows.length > 0 ? ruleRows.map(mapRule) : SEEDED_RULES;
  const dbSeededWht =
    whtRows.length > 0 ? whtRows.map(mapWithholding) : SEEDED_WITHHOLDING_CATEGORIES;
  const seededByCode = new Map<string, WithholdingCategory>();
  for (const cat of SEEDED_WITHHOLDING_CATEGORIES) seededByCode.set(cat.atcCode, cat);
  for (const cat of dbSeededWht) seededByCode.set(cat.atcCode, cat);

  const businessWithholdingAtcs: BusinessWithholdingAtc[] = businessAtcRows.map((a: any) => ({
    id: a.id,
    businessId: a.business_id,
    presetCategoryId: a.preset_category_id ?? null,
    atcCode: String(a.atc_code ?? "").toUpperCase(),
    name: String(a.name ?? ""),
    rate: Number(a.rate ?? 0),
    appliesTo: a.applies_to ?? "services",
    payeeType: a.payee_type ?? "all",
    formCode: a.form_code ?? "2307",
    isTwaOnly: !!a.is_twa_only,
    isActive: a.is_active !== false,
    isArchived: !!a.is_archived,
    issuanceNote: a.issuance_note ?? "",
    updatedAt: a.updated_at ?? undefined,
  }));

  const withholdingCategories = mergeEffectivePhAtcs(
    Array.from(seededByCode.values()),
    businessWithholdingAtcs,
  );

  const cwtCollections: CwtCollectionRecord[] = cwtCollectionRows.map((c: any) => ({
    id: c.id,
    businessId: c.business_id,
    sourceType: c.source_type === "ar_balance" ? "ar_balance" : "invoice",
    invoiceId: c.invoice_id ?? null,
    arId: c.ar_id ?? null,
    customerId: c.customer_id ?? null,
    customerName: c.customer_name ?? "",
    customerTin: c.customer_tin ?? null,
    documentNumber: c.document_number ?? null,
    collectionDate: String(c.collection_date ?? "").slice(0, 10),
    paymentMethod: c.payment_method ?? "Cash",
    grossSettled: Number(c.gross_settled ?? 0),
    cashCollected: Number(c.cash_collected ?? 0),
    taxBaseAmount: Number(c.tax_base_amount ?? 0),
    cwtAtcCode: c.cwt_atc_code ?? null,
    cwtRate: Number(c.cwt_rate ?? 0),
    cwtAmount: Number(c.cwt_amount ?? 0),
    form2307Ref: c.form_2307_ref ?? null,
    attachmentPath: c.attachment_path ?? null,
    certificateStatus: c.certificate_status === "collected" ? "collected" : "pending_2307",
    journalEntryId: c.journal_entry_id ?? null,
    notes: c.notes ?? null,
    createdAt: c.created_at ?? undefined,
    manilaCreatedAt: c.manila_created_at ?? undefined,
  }));

  const pRow = profileRows[0];
  const compRow = complianceRows[0];
  const bizRow = businessRows[0];
  const { resolvedCountryCode, profile } = hydrateBusinessTaxProfileFromRows({
    businessId,
    profileRow: pRow,
    complianceRow: compRow,
    businessRow: bizRow,
  });

  const countryPacks = rawCountryPacks.map((pack: any) => {
    if (pack.countryCode === resolvedCountryCode) {
      return {
        ...pack,
        currencyCode:
          (bizRow?.currency ? String(bizRow.currency) : "") ||
          (compRow?.base_currency ? String(compRow.base_currency) : "") ||
          pack.currencyCode,
        timezone:
          (bizRow?.timezone ? String(bizRow.timezone) : "") ||
          (compRow?.timezone ? String(compRow.timezone) : "") ||
          pack.timezone,
      };
    }
    return pack;
  });

  const ruleMap = new Map<string, any>(rules.map((r: any) => [r.id, r]));
  const rawStoredCodes: BusinessTaxCode[] = codeRows.map((c: any) => {
    const linkedRule = c.preset_rule_id ? ruleMap.get(c.preset_rule_id) : undefined;
    return {
      id: c.id,
      businessId: c.business_id,
      presetRuleId: c.preset_rule_id ?? null,
      code: c.code,
      name: c.name,
      rate: linkedRule ? linkedRule.rate : Number(c.custom_rate ?? 0),
      customRate: c.custom_rate != null ? Number(c.custom_rate) : null,
      taxCategory: c.tax_category,
      scope: c.scope ?? "both",
      validFrom: String(c.valid_from ?? "2024-01-01"),
      validTo: c.valid_to ?? null,
      isActive: c.is_active !== false,
      isDefaultSales: !!c.is_default_sales,
      isDefaultPurchase: !!c.is_default_purchase,
      isLocked: !!c.preset_rule_id,
      isArchived: !!c.is_archived,
      issuanceNote: linkedRule?.issuanceNote,
    };
  });

  const businessTaxCodes = buildPackTaxCodesForProfile(profile, rawStoredCodes, rules, regimes);

  const overrides: TaxOverride[] = overrideRows.map((o: any) => ({
    id: o.id,
    businessId: o.business_id,
    targetType: o.target_type,
    targetId: o.target_id,
    taxCodeId: o.tax_code_id,
    exemptionCertificateNumber: o.exemption_certificate_number ?? null,
    exemptionCertificateExpiry: o.exemption_certificate_expiry ?? null,
    reason: o.reason,
    validFrom: String(o.valid_from ?? "2024-01-01"),
    validTo: o.valid_to ?? null,
    isArchived: !!o.is_archived,
    createdBy: o.created_by ?? null,
    createdAt: o.created_at ?? undefined,
  }));

  const snapshots: DocumentTaxSnapshot[] = snapshotRows.map((s: any) => ({
    id: s.id,
    businessId: s.business_id,
    documentType: s.document_type,
    documentId: s.document_id,
    documentNumber: s.document_number ?? "",
    documentDate: String(s.document_date ?? ""),
    lineId: s.line_id ?? null,
    ruleId: s.rule_id ?? null,
    ruleVersion: Number(s.rule_version ?? 1),
    businessTaxCodeId: s.business_tax_code_id ?? null,
    resolutionLayer: s.resolution_layer,
    taxCode: s.tax_code,
    rate: Number(s.rate ?? 0),
    baseAmount: Number(s.base_amount ?? 0),
    taxAmount: Number(s.tax_amount ?? 0),
    withholdingAmount: Number(s.withholding_amount ?? 0),
    statutoryDiscountAmount: Number(s.statutory_discount_amount ?? 0),
    inputsJson: s.inputs_json ?? {},
    computedAt: s.computed_at,
    manilaComputedAt: s.manila_computed_at ?? formatManilaTimestamp(s.computed_at),
    isVoided: !!s.is_voided,
  }));

  const auditLogs: SettingsAuditEntry[] = auditRows.map((a: any) => ({
    id: a.id,
    businessId: a.business_id ?? null,
    actorUserId: a.actor_user_id ?? null,
    actorEmail: a.actor_email ?? null,
    entityName: a.entity_name,
    entityId: a.entity_id,
    fieldName: a.field_name,
    oldValue: a.old_value,
    newValue: a.new_value,
    effectiveDate: a.effective_date ?? null,
    reason: a.reason ?? null,
    createdAt: a.created_at,
    manilaCreatedAt: a.manila_created_at ?? formatManilaTimestamp(a.created_at),
  }));

  const periods: AccountingPeriod[] = periodRows.map((p: any) => ({
    id: p.id,
    businessId: p.business_id,
    periodStart: String(p.period_start),
    periodEnd: String(p.period_end),
    status: p.status === "closed" ? "closed" : "open",
    closedBy: p.closed_by ?? null,
    closedAt: p.closed_at ?? null,
    manilaClosedAt: p.manila_closed_at ?? null,
    notes: p.notes ?? null,
  }));

  const voidLogs: DocumentVoidLog[] = voidRows.map((v: any) => ({
    id: v.id,
    businessId: v.business_id,
    documentType: v.document_type,
    documentNumber: v.document_number,
    documentId: v.document_id,
    voidReason: v.void_reason,
    reversalDocumentId: v.reversal_document_id ?? null,
    voidedBy: v.voided_by ?? null,
    voidedAt: v.voided_at,
    manilaVoidedAt: v.manila_voided_at ?? formatManilaTimestamp(v.voided_at),
  }));

  const eisTransmissions: EisTransmissionRecord[] = eisRows.map((e: any) => ({
    id: e.id,
    businessId: e.business_id,
    documentType: e.document_type,
    documentId: e.document_id,
    documentNumber: e.document_number,
    adapterKey: e.adapter_key ?? "ph_bir_eis",
    payloadJson: e.payload_json ?? {},
    status: e.status ?? "queued",
    attemptCount: Number(e.attempt_count ?? 0),
    lastError: e.last_error ?? null,
    externalReferenceId: e.external_reference_id ?? null,
    nextRetryAt: e.next_retry_at ?? null,
    createdAt: e.created_at,
    updatedAt: e.updated_at,
  }));

  const entryMap = new Map<string, any>(journalEntryRows.map((j: any) => [j.id, j]));
  const journalRows = journalLineRows.map((jl: any) => {
    const header = entryMap.get(jl.journal_entry_id);
    return {
      entryNumber: header?.entry_number ?? "JRNL",
      entryDate: String(header?.entry_date ?? ""),
      journalType: header?.journal_type ?? "general",
      reference: header?.reference ?? "",
      memo: header?.memo ?? "",
      accountCode: jl.account_code,
      accountName: jl.account_name,
      counterpartyName: jl.counterparty_name ?? undefined,
      debit: Number(jl.debit ?? 0),
      credit: Number(jl.credit ?? 0),
      isVoided: !!header?.is_voided,
    };
  });

  const hostedSetting = hostedEisRows[0]?.value ?? {
    hosted_eis_provider_mode: false,
    accreditation_status: "not_accredited",
    compliance_note:
      "Verify against BIR RMC 110-2026 accreditation requirements before offering hosted e-invoicing.",
  };

  const result: TaxWorkspaceData = {
    countryPacks,
    regimes,
    rules,
    withholdingCategories,
    businessWithholdingAtcs,
    cwtCollections,
    profile,
    businessTaxCodes,
    overrides,
    snapshots,
    auditLogs,
    periods,
    voidLogs,
    eisTransmissions,
    journalRows,
    hostedEisFlag: hostedSetting,
    ...(degradedTables.length > 0 ? { degradedTables, degradedDetails } : {}),
  };
  if (!clientOverride && isNavigatorOnline() && degradedTables.length === 0) {
    void saveOfflineTaxWorkspace(businessId, result);
  }
  return result;
}

async function appendSettingsAuditLogsBatchWithClient(
  client: any,
  entries: Array<{
    businessId: string | null;
    actorEmail?: string | null;
    entityName: string;
    entityId: string;
    fieldName: string;
    oldValue: unknown;
    newValue: unknown;
    effectiveDate?: string | null;
    reason?: string | null;
  }>,
) {
  if (entries.length === 0) return;
  try {
    const payload = entries.map((input) => ({
      business_id: input.businessId,
      actor_email: input.actorEmail ?? null,
      entity_name: input.entityName,
      entity_id: input.entityId,
      field_name: input.fieldName,
      old_value: input.oldValue ?? null,
      new_value: input.newValue ?? null,
      effective_date: input.effectiveDate ?? null,
      reason: input.reason ?? null,
    }));
    const { error } = await client.from(TAX_TABLES.settingsAuditLogs).insert(payload);
    if (error && !isMissingRelation(error)) {
      throw error;
    }
  } catch (err) {
    if (!isMissingRelation(err)) {
      // Audit log failures should not block onboarding/settings save if permissions differ
      console.warn("Settings audit log skipped:", extractErrorMessage(err, ""));
    }
  }
}

async function appendSettingsAuditLogWithClient(
  client: any,
  input: {
    businessId: string | null;
    actorEmail?: string | null;
    entityName: string;
    entityId: string;
    fieldName: string;
    oldValue: unknown;
    newValue: unknown;
    effectiveDate?: string | null;
    reason?: string | null;
  },
) {
  await appendSettingsAuditLogsBatchWithClient(client, [input]);
}

export async function appendSettingsAuditLog(input: {
  businessId: string | null;
  actorEmail?: string | null;
  entityName: string;
  entityId: string;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
  effectiveDate?: string | null;
  reason?: string | null;
}) {
  if (!hasConfiguredSupabaseEnv()) {
    appendLocalSettingsAuditLog(input);
    return;
  }
  await appendSettingsAuditLogWithClient(db, input);
}

export { buildSanitizedTaxProfilePayload };

async function upsertTaxProfileResilient(
  client: any,
  dbPayload: Record<string, any>,
  taxStatus: TaxStatus,
) {
  const attempt = async (payload: Record<string, any>) =>
    client.from(TAX_TABLES.businessTaxProfiles).upsert(payload, { onConflict: "business_id" });

  let { error } = await attempt(dbPayload);
  if (!error || isMissingRelation(error)) return;

  if (isDeferredOnboardingTaxProfileError(error)) {
    const compatPayload = {
      ...dbPayload,
      tax_status: "other",
      eis_config: {
        ...((dbPayload.eis_config as Record<string, any>) ?? {}),
        pendingOnboardingTaxStatus: taxStatus,
      },
    };
    const retryCompat = await attempt(compatPayload);
    error = retryCompat.error;
    if (!error || isMissingRelation(error)) return;
  }

  if (isForeignKeyViolation(error)) {
    const noRegimePayload = { ...dbPayload, regime_id: null };
    let retryFk = await attempt(noRegimePayload);
    if (retryFk.error && isDeferredOnboardingTaxProfileError(retryFk.error)) {
      retryFk = await attempt({
        ...noRegimePayload,
        tax_status: "other",
        eis_config: {
          ...((dbPayload.eis_config as Record<string, any>) ?? {}),
          pendingOnboardingTaxStatus: taxStatus,
        },
      });
    }
    if (
      !retryFk.error ||
      isMissingRelation(retryFk.error) ||
      isForeignKeyViolation(retryFk.error)
    ) {
      return;
    }
    throw new Error(extractErrorMessage(retryFk.error, "Could not save tax profile."));
  }

  throw new Error(extractErrorMessage(error, "Could not save tax profile."));
}

export async function saveBusinessTaxProfileWithClient(
  client: any,
  rawProfile: BusinessTaxProfile,
  prevProfile: BusinessTaxProfile | null,
  actorEmail?: string | null,
  options?: { currencyCode?: string; timezone?: string },
) {
  const { sanitized: profile, pack, dbPayload } = buildSanitizedTaxProfilePayload(rawProfile);

  const packChanged = !!prevProfile && prevProfile.countryCode !== profile.countryCode;
  const shouldSyncPackCurrency =
    Boolean(options?.currencyCode || options?.timezone) ||
    (packChanged && profile.countryCode !== "XX");

  let nextCurrencyCode = options?.currencyCode || "";
  let nextTimezone = options?.timezone || "";

  if (shouldSyncPackCurrency) {
    nextCurrencyCode = nextCurrencyCode || pack.currencyCode;
    nextTimezone = nextTimezone || pack.timezone;
  } else {
    try {
      const { data: bizRow } = await client
        .from("businesses")
        .select("currency, timezone")
        .eq("id", profile.businessId)
        .maybeSingle();
      nextCurrencyCode = String(bizRow?.currency || pack.currencyCode);
      nextTimezone = String(bizRow?.timezone || pack.timezone);
    } catch {
      nextCurrencyCode = pack.currencyCode;
      nextTimezone = pack.timezone;
    }
  }

  // Sync legacy business_compliance fields so POS & receipts remain aligned with the active pack
  const complianceVatType =
    profile.countryCode === "PH"
      ? profile.taxStatus === "vat_registered"
        ? "vat"
        : profile.taxStatus === "exempt"
          ? "vat_exempt"
          : "non_vat"
      : profile.taxStatus === "exempt"
        ? "vat_exempt"
        : "non_vat";

  const safeInvoiceTitle =
    profile.invoiceTemplateConfig.title?.trim() ||
    (profile.countryCode === "PH" ? "SALES INVOICE" : "Invoice");

  const compliancePayload = {
    business_id: profile.businessId,
    jurisdiction: profile.countryCode,
    legal_name: profile.legalEntityName || null,
    tin: profile.countryCode === "PH" ? profile.tin || null : null,
    tin_branch_code: profile.countryCode === "PH" ? profile.tinBranchCode || null : null,
    rdo_code: profile.countryCode === "PH" ? profile.rdoCode || null : null,
    business_address: profile.registeredAddress || null,
    vat_registration_type: complianceVatType,
    is_vat_registered: profile.countryCode === "PH" && profile.taxStatus === "vat_registered",
    invoice_title: safeInvoiceTitle,
    pos_accreditation_no:
      profile.countryCode === "PH"
        ? profile.invoiceTemplateConfig.posAccreditationNo || null
        : null,
    pos_ptu_no:
      profile.countryCode === "PH" ? profile.invoiceTemplateConfig.posPtuNo || null : null,
    machine_id_no:
      profile.countryCode === "PH" ? profile.invoiceTemplateConfig.machineIdNo || null : null,
    pos_serial_no:
      profile.countryCode === "PH" ? profile.invoiceTemplateConfig.posSerialNo || null : null,
    acknowledgement_certificate_no:
      profile.countryCode === "PH"
        ? profile.invoiceTemplateConfig.acknowledgementCertificateNo || null
        : null,
    acknowledgement_certificate_date:
      profile.countryCode === "PH"
        ? profile.invoiceTemplateConfig.acknowledgementCertificateDate || null
        : null,
    base_currency: nextCurrencyCode,
    timezone: nextTimezone,
  };

  const optionalComplianceColumns = [
    "pos_serial_no",
    "pos_accreditation_no",
    "pos_ptu_no",
    "machine_id_no",
    "acknowledgement_certificate_no",
    "acknowledgement_certificate_date",
  ] as const;

  const upsertCompliance = async () => {
    const attemptUpsert = (payload: Record<string, unknown>) =>
      executeWithMissingColumnFallback(
        payload,
        (nextPayload) =>
          client.from("business_compliance").upsert(nextPayload, { onConflict: "business_id" }),
        { allowedColumnsToStrip: optionalComplianceColumns },
      );

    const firstAttempt = await attemptUpsert(compliancePayload);
    if (!firstAttempt.error) return;
    if (isMissingSchemaTableError(firstAttempt.error, "business_compliance")) {
      return;
    }

    if (
      isLegacyComplianceInvoiceTitleError(firstAttempt.error) &&
      compliancePayload.invoice_title !== "SALES INVOICE"
    ) {
      const retryComp = await attemptUpsert({
        ...compliancePayload,
        invoice_title: "SALES INVOICE",
      });
      if (!retryComp.error) return;
      throw new Error(
        extractErrorMessage(retryComp.error, "Could not save business compliance settings."),
      );
    }

    throw new Error(
      extractErrorMessage(firstAttempt.error, "Could not save business compliance settings."),
    );
  };

  const updateBusinessLocale = async () => {
    if (!shouldSyncPackCurrency) return;
    try {
      await client
        .from("businesses")
        .update({ currency: nextCurrencyCode, timezone: nextTimezone })
        .eq("id", profile.businessId);
    } catch {
      // Non-blocking if column/policy differs
    }
  };

  await Promise.all([
    upsertTaxProfileResilient(client, dbPayload, profile.taxStatus),
    upsertCompliance(),
    updateBusinessLocale(),
  ]);

  // Only materialize/archive business_tax_codes when creating a profile or when tax regime/pack/rates changed
  const taxCodesMayHaveChanged =
    !prevProfile ||
    prevProfile.countryCode !== profile.countryCode ||
    prevProfile.taxStatus !== profile.taxStatus ||
    JSON.stringify(prevProfile.other?.rateTable ?? null) !==
      JSON.stringify(profile.other?.rateTable ?? null);

  // Record granular diffs in settings_audit_logs in a single batched insert
  const fields: Array<keyof BusinessTaxProfile> = [
    "countryCode",
    "taxStatus",
    "legalEntityName",
    "registeredAddress",
    "statusEffectiveFrom",
    "priceIncludesTax",
    "roundingMode",
    "defaultSalesTaxCodeId",
    "defaultPurchaseTaxCodeId",
    "numberSeriesConfig",
    "invoiceTemplateConfig",
    "tin",
    "tinBranchCode",
    "rdoCode",
    "isWithholdingAgent",
    "eightPercentIncomeTaxOption",
    "enabledWithholdingCategoryIds",
    "eisConfig",
    "sg",
    "us",
    "other",
  ];
  const auditEntries: Parameters<typeof appendSettingsAuditLogsBatchWithClient>[1] = [];
  for (const field of fields) {
    const oldVal = prevProfile?.[field];
    const newVal = profile[field];
    if (JSON.stringify(oldVal ?? null) !== JSON.stringify(newVal ?? null)) {
      auditEntries.push({
        businessId: profile.businessId,
        actorEmail,
        entityName: "business_tax_profiles",
        entityId: profile.businessId,
        fieldName: field,
        oldValue: oldVal ?? null,
        newValue: newVal ?? null,
        effectiveDate: profile.statusEffectiveFrom,
        reason: `Updated ${field} (${pack.countryCode})`,
      });
    }
  }
  if (auditEntries.length === 0) {
    auditEntries.push({
      businessId: profile.businessId,
      actorEmail,
      entityName: "business_tax_profiles",
      entityId: profile.businessId,
      fieldName: "tax_configuration_saved",
      oldValue: prevProfile
        ? { countryCode: prevProfile.countryCode, taxStatus: prevProfile.taxStatus }
        : null,
      newValue: { countryCode: profile.countryCode, taxStatus: profile.taxStatus },
      effectiveDate: profile.statusEffectiveFrom,
      reason: `Confirmed ${pack.countryName} tax configuration`,
    });
  }

  const syncTaxCodes = async () => {
    if (!taxCodesMayHaveChanged) return;
    try {
      const [existingCodes, dbRules] = await Promise.all([
        safeSelect(
          client
            .from(TAX_TABLES.businessTaxCodes)
            .select("id, code, valid_from, preset_rule_id, is_archived")
            .eq("business_id", profile.businessId),
        ),
        safeSelect(client.from(TAX_TABLES.taxRules).select("id")),
      ]);
      const validRuleIds = new Set(dbRules.map((r) => r.id));
      const packCodes = buildPresetBusinessTaxCodes(
        profile.businessId,
        profile.countryCode,
        SEEDED_RULES,
        SEEDED_REGIMES,
        profile.other?.rateTable,
      );
      const activeCodeSet = new Set(packCodes.map((c) => c.code.toUpperCase()));

      const toArchiveIds = existingCodes
        .filter((c) => {
          if (c.is_archived) return false;
          const codeUpper = String(c.code ?? "").toUpperCase();
          if (activeCodeSet.has(codeUpper)) return false;
          if (pack.codesEditable && !c.preset_rule_id) return false;
          return true;
        })
        .map((c) => c.id);

      const upsertRows = packCodes.map((c) => {
        const ruleIdOk = c.presetRuleId && validRuleIds.has(c.presetRuleId) ? c.presetRuleId : null;
        return {
          business_id: profile.businessId,
          preset_rule_id: ruleIdOk,
          code: c.code,
          name: c.name,
          custom_rate: ruleIdOk ? null : c.rate,
          tax_category: c.taxCategory,
          scope: c.scope,
          valid_from: c.validFrom,
          is_active: true,
          is_archived: false,
          is_default_sales: c.isDefaultSales,
          is_default_purchase: c.isDefaultPurchase,
        };
      });

      await Promise.all([
        toArchiveIds.length > 0
          ? client
              .from(TAX_TABLES.businessTaxCodes)
              .update({ is_archived: true, is_active: false })
              .in("id", toArchiveIds)
          : Promise.resolve(),
        upsertRows.length > 0
          ? client
              .from(TAX_TABLES.businessTaxCodes)
              .upsert(upsertRows, { onConflict: "business_id,code,valid_from" })
          : Promise.resolve(),
      ]);
    } catch {
      // Ignore if migration not yet applied
    }
  };

  await Promise.all([syncTaxCodes(), appendSettingsAuditLogsBatchWithClient(client, auditEntries)]);
}

export async function saveBusinessTaxProfile(
  rawProfile: BusinessTaxProfile,
  prevProfile: BusinessTaxProfile | null,
  actorEmail?: string | null,
  options?: { currencyCode?: string; timezone?: string; skipSubscriptionGuard?: boolean },
) {
  if (!options?.skipSubscriptionGuard) {
    await assertActiveBusinessSubscription(rawProfile.businessId);
  }
  if (!hasConfiguredSupabaseEnv()) {
    saveLocalTaxProfile(rawProfile, prevProfile, actorEmail, options);
    return;
  }
  await saveBusinessTaxProfileWithClient(db, rawProfile, prevProfile, actorEmail, options);
}

export async function updateGenericTaxCodeRate(
  businessId: string,
  code: BusinessTaxCode,
  nextRate: number,
  actorEmail?: string | null,
) {
  await assertActiveBusinessSubscription(businessId);
  if (!hasConfiguredSupabaseEnv()) {
    updateLocalGenericTaxCodeRate(businessId, code, nextRate, actorEmail);
    return;
  }
  const rateNum = Number(nextRate);
  if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
    throw new Error("Tax rate must be between 0% and 100%.");
  }

  if (code.id.startsWith("preset-")) {
    await db.from(TAX_TABLES.businessTaxCodes).upsert(
      {
        business_id: businessId,
        preset_rule_id: null,
        code: code.code,
        name: code.name,
        custom_rate: rateNum,
        tax_category: code.taxCategory,
        scope: code.scope,
        valid_from: code.validFrom,
        is_active: true,
        is_archived: false,
        is_default_sales: code.isDefaultSales,
        is_default_purchase: code.isDefaultPurchase,
      },
      { onConflict: "business_id,code,valid_from" },
    );
  } else {
    const { error } = await db
      .from(TAX_TABLES.businessTaxCodes)
      .update({ custom_rate: rateNum })
      .eq("id", code.id)
      .eq("business_id", businessId);
    if (error) throw error;
  }

  await appendSettingsAuditLog({
    businessId,
    actorEmail,
    entityName: "business_tax_codes",
    entityId: code.code,
    fieldName: `rate_${code.code}`,
    oldValue: code.rate,
    newValue: rateNum,
    effectiveDate: code.validFrom,
    reason: `Updated ${code.code} rate to ${rateNum}%`,
  });
}

export async function saveCustomBusinessTaxCode(
  input: Omit<BusinessTaxCode, "id" | "isLocked" | "isArchived">,
  actorEmail?: string | null,
) {
  await assertActiveBusinessSubscription(input.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    return saveLocalCustomTaxCode(input, actorEmail);
  }
  const { data, error } = await db
    .from(TAX_TABLES.businessTaxCodes)
    .insert({
      business_id: input.businessId,
      preset_rule_id: null,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      custom_rate: Number(input.customRate ?? input.rate),
      tax_category: input.taxCategory,
      scope: input.scope,
      valid_from: input.validFrom,
      valid_to: input.validTo || null,
      is_active: input.isActive,
      is_default_sales: input.isDefaultSales,
      is_default_purchase: input.isDefaultPurchase,
    })
    .select("*")
    .single();
  if (error) throw error;

  await appendSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "business_tax_codes",
    entityId: data.id,
    fieldName: "create_custom_code",
    oldValue: null,
    newValue: { code: input.code, rate: input.customRate ?? input.rate },
    effectiveDate: input.validFrom,
    reason: `Created custom tax code ${input.code}`,
  });

  return data;
}

export async function saveTaxOverrideRecord(
  input: Omit<TaxOverride, "id" | "isArchived">,
  actorEmail?: string | null,
) {
  await assertActiveBusinessSubscription(input.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    return saveLocalTaxOverride(input, actorEmail);
  }
  const { data, error } = await db
    .from(TAX_TABLES.taxOverrides)
    .insert({
      business_id: input.businessId,
      target_type: input.targetType,
      target_id: input.targetId,
      tax_code_id: input.taxCodeId,
      exemption_certificate_number: input.exemptionCertificateNumber || null,
      exemption_certificate_expiry: input.exemptionCertificateExpiry || null,
      reason: input.reason.trim(),
      valid_from: input.validFrom,
      valid_to: input.validTo || null,
    })
    .select("*")
    .single();
  if (error) throw error;

  await appendSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "tax_overrides",
    entityId: data.id,
    fieldName: "create_override",
    oldValue: null,
    newValue: input,
    effectiveDate: input.validFrom,
    reason: input.reason,
  });

  return data;
}

export async function archiveTaxOverrideRecord(
  businessId: string,
  overrideId: string,
  actorEmail?: string | null,
) {
  await assertActiveBusinessSubscription(businessId);
  if (!hasConfiguredSupabaseEnv()) {
    archiveLocalTaxOverride(businessId, overrideId, actorEmail);
    return;
  }
  const { error } = await db
    .from(TAX_TABLES.taxOverrides)
    .update({ is_archived: true })
    .eq("id", overrideId)
    .eq("business_id", businessId);
  if (error) throw error;

  await appendSettingsAuditLog({
    businessId,
    actorEmail,
    entityName: "tax_overrides",
    entityId: overrideId,
    fieldName: "is_archived",
    oldValue: false,
    newValue: true,
    reason: "Archived tax override",
  });
}

export async function closeAccountingPeriodRecord(
  businessId: string,
  periodStart: string,
  periodEnd: string,
  notes: string,
  actorEmail?: string | null,
) {
  await assertActiveBusinessSubscription(businessId);
  if (!hasConfiguredSupabaseEnv()) {
    closeLocalAccountingPeriod(businessId, periodStart, periodEnd, notes, actorEmail);
    return;
  }
  const nowIso = new Date().toISOString();
  const { error } = await db.from(TAX_TABLES.accountingPeriods).upsert(
    {
      business_id: businessId,
      period_start: periodStart,
      period_end: periodEnd,
      status: "closed",
      closed_at: nowIso,
      manila_closed_at: formatManilaTimestamp(nowIso),
      notes: notes || null,
    },
    { onConflict: "business_id,period_start,period_end" },
  );
  if (error) throw error;

  await appendSettingsAuditLog({
    businessId,
    actorEmail,
    entityName: "accounting_periods",
    entityId: `${periodStart}_${periodEnd}`,
    fieldName: "status",
    oldValue: "open",
    newValue: "closed",
    effectiveDate: periodEnd,
    reason: notes || "Closed accounting period",
  });
}

export async function persistPostedTaxArtifacts(input: {
  ctx: TaxCalculationContext;
  lines: TaxCalculationLineInput[];
  calculation: TaxCalculationResult;
  eisInput?: EisMappingInput;
}) {
  await assertActiveBusinessSubscription(input.ctx.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    return persistLocalPostedTaxArtifacts(input);
  }
  const artifacts = buildTaxPostingArtifacts(input.ctx, input.calculation);

  // 1) Immutable Document Tax Snapshots
  try {
    await db.from(TAX_TABLES.documentTaxSnapshots).insert(
      artifacts.snapshots.map((s) => ({
        business_id: s.businessId,
        document_type: s.documentType,
        document_id: s.documentId,
        document_number: s.documentNumber,
        document_date: s.documentDate,
        line_id: s.lineId,
        rule_id: s.ruleId,
        rule_version: s.ruleVersion,
        business_tax_code_id:
          s.businessTaxCodeId && !s.businessTaxCodeId.startsWith("preset-")
            ? s.businessTaxCodeId
            : null,
        resolution_layer: s.resolutionLayer,
        tax_code: s.taxCode,
        rate: s.rate,
        base_amount: s.baseAmount,
        tax_amount: s.taxAmount,
        withholding_amount: s.withholdingAmount,
        statutory_discount_amount: s.statutoryDiscountAmount,
        inputs_json: s.inputsJson,
        computed_at: s.computedAt,
        manila_computed_at: s.manilaComputedAt,
      })),
    );
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
  }

  // 2) Balanced Journal Entry + Lines
  if (artifacts.journalEntry.lines.length > 0) {
    try {
      const entryNo = `JE-${input.ctx.documentNumber ?? Date.now()}`;
      const { data: je } = await db
        .from(TAX_TABLES.journalEntries)
        .insert({
          business_id: input.ctx.businessId,
          entry_number: entryNo,
          journal_type: artifacts.journalEntry.journalType,
          entry_date: artifacts.journalEntry.entryDate,
          source_document_type: artifacts.journalEntry.sourceDocumentType,
          source_document_id: artifacts.journalEntry.sourceDocumentId,
          reference: artifacts.journalEntry.reference,
          memo: artifacts.journalEntry.memo,
        })
        .select("id")
        .maybeSingle();

      if (je?.id) {
        await db.from(TAX_TABLES.journalLines).insert(
          artifacts.journalEntry.lines.map((l) => ({
            business_id: input.ctx.businessId,
            journal_entry_id: je.id,
            account_code: l.accountCode,
            account_name: l.accountName,
            counterparty_type: l.counterpartyType ?? "other",
            counterparty_id: l.counterpartyId ?? null,
            counterparty_name: l.counterpartyName ?? null,
            debit: l.debit,
            credit: l.credit,
          })),
        );
      }
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
    }
  }

  // 3) EIS E-Invoicing Queue (feature-flagged)
  if (input.eisInput) {
    const mapped = mapInvoiceToEisAdapterPayload(
      input.ctx.profile.countryCode,
      input.ctx.profile,
      input.eisInput,
    );
    const shouldQueue =
      input.ctx.profile.eisConfig.enabled && input.ctx.profile.eisConfig.hasPtiPermit;
    try {
      await db.from(TAX_TABLES.eisTransmissions).upsert(
        {
          business_id: input.ctx.businessId,
          document_type: input.ctx.documentType,
          document_id: input.eisInput.documentId,
          document_number: input.eisInput.documentNumber,
          adapter_key: mapped.adapterKey,
          payload_json: mapped.payload,
          status: shouldQueue ? "queued" : "disabled",
          attempt_count: 0,
        },
        { onConflict: "business_id,document_type,document_id,adapter_key" },
      );
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
    }
  }

  return artifacts;
}

export async function recordDocumentVoidLog(input: {
  businessId: string;
  documentType: string;
  documentNumber: string;
  documentId: string;
  reason: string;
}) {
  await assertActiveBusinessSubscription(input.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    recordLocalDocumentVoidLog(input);
    return;
  }
  try {
    await db.from(TAX_TABLES.documentVoidLogs).insert({
      business_id: input.businessId,
      document_type: input.documentType,
      document_number: input.documentNumber,
      document_id: input.documentId,
      void_reason: input.reason,
    });
    await db
      .from(TAX_TABLES.documentTaxSnapshots)
      .update({ is_voided: true })
      .eq("business_id", input.businessId)
      .eq("document_id", input.documentId);
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
  }
}

export async function retryEisTransmissionRecord(businessId: string, transmissionId: string) {
  await assertActiveBusinessSubscription(businessId);
  if (!hasConfiguredSupabaseEnv()) {
    retryLocalEisTransmission(businessId, transmissionId);
    return;
  }
  const { data: row, error } = await db
    .from(TAX_TABLES.eisTransmissions)
    .select("*")
    .eq("id", transmissionId)
    .eq("business_id", businessId)
    .single();
  if (error) throw error;

  const attempts = Number(row.attempt_count ?? 0) + 1;
  const isPhEis = row.adapter_key === "ph_bir_eis";
  const { error: updErr } = await db
    .from(TAX_TABLES.eisTransmissions)
    .update({
      status: "queued",
      attempt_count: attempts,
      last_error: isPhEis
        ? "Queued for BIR EIS gateway dispatch (requires live Accredited EIS / API endpoint credentials)."
        : "Queued for e-invoice gateway dispatch (requires live Access Point / API credentials).",
      updated_at: new Date().toISOString(),
    })
    .eq("id", transmissionId)
    .eq("business_id", businessId);
  if (updErr) throw updErr;
}

export async function bumpNextSalesSequence(
  businessId: string,
  numberSeriesConfig: BusinessTaxProfile["numberSeriesConfig"],
  nextSalesSequence: number,
) {
  await assertActiveBusinessSubscription(businessId);
  const requestedSeq = Math.max(1, Math.floor(Number(nextSalesSequence) || 1));
  const configSeq = Math.max(1, Math.floor(Number(numberSeriesConfig?.nextSalesSequence) || 1));
  if (!hasConfiguredSupabaseEnv()) {
    bumpLocalNextSalesSequence(businessId, numberSeriesConfig, Math.max(configSeq, requestedSeq));
    return;
  }
  try {
    const existingRes = await db
      .from(TAX_TABLES.businessTaxProfiles)
      .select("number_series_config")
      .eq("business_id", businessId)
      .maybeSingle();
    const existingCfg = ((
      existingRes.data as { number_series_config?: Record<string, unknown> } | null
    )?.number_series_config ?? {}) as BusinessTaxProfile["numberSeriesConfig"];
    const existingSeq = Math.max(1, Math.floor(Number(existingCfg?.nextSalesSequence) || 1));
    const monotonicSeq = Math.max(existingSeq, configSeq, requestedSeq);
    await db
      .from(TAX_TABLES.businessTaxProfiles)
      .update({
        number_series_config: {
          ...existingCfg,
          ...numberSeriesConfig,
          nextSalesSequence: monotonicSeq,
        },
      })
      .eq("business_id", businessId);
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
  }
}

export async function ensureLegacyShopTinAndAddressMigrated(input: {
  profile: BusinessTaxProfile;
  legacyTin?: string | null;
  legacyAddress?: string | null;
  actorEmail?: string | null;
}): Promise<{ migrated: boolean; profile: BusinessTaxProfile }> {
  const result = migrateLegacyShopFieldsToTaxProfile(input.profile, {
    tin: input.legacyTin,
    address: input.legacyAddress,
  });
  if (!result.migrated) {
    return { migrated: false, profile: input.profile };
  }
  const allowed = await isBusinessSubscriptionWriteAllowed(input.profile.businessId);
  if (!allowed) {
    return { migrated: false, profile: input.profile };
  }
  await saveBusinessTaxProfile(result.nextProfile, input.profile, input.actorEmail ?? null);
  return { migrated: true, profile: result.nextProfile };
}

export async function saveBusinessWithholdingAtcRecord(
  input: Omit<BusinessWithholdingAtc, "id" | "updatedAt" | "isArchived">,
  actorEmail?: string | null,
): Promise<BusinessWithholdingAtc> {
  await assertActiveBusinessSubscription(input.businessId);
  const rateNum = Number(input.rate);
  if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
    throw new Error("Withholding tax rate must be between 0% and 100%.");
  }
  const codeUpper = input.atcCode.trim().toUpperCase();
  if (!codeUpper) throw new Error("ATC code is required.");

  if (!hasConfiguredSupabaseEnv()) {
    return saveLocalBusinessWithholdingAtc(input, actorEmail);
  }

  const existingRes = await safeSelect(
    db
      .from(TAX_TABLES.businessWithholdingAtcs)
      .select("*")
      .eq("business_id", input.businessId)
      .eq("atc_code", codeUpper),
  );
  const previous = existingRes[0] ?? null;

  const { data, error } = await db
    .from(TAX_TABLES.businessWithholdingAtcs)
    .upsert(
      {
        business_id: input.businessId,
        preset_category_id: input.presetCategoryId ?? null,
        atc_code: codeUpper,
        name: input.name.trim(),
        rate: rateNum,
        applies_to: input.appliesTo,
        payee_type: input.payeeType,
        form_code: input.formCode || "2307",
        is_twa_only: !!input.isTwaOnly,
        is_active: input.isActive !== false,
        is_archived: false,
        issuance_note: input.issuanceNote || "",
      },
      { onConflict: "business_id,atc_code" },
    )
    .select("*")
    .single();
  if (error) throw new Error(extractErrorMessage(error, "Could not save ATC setting."));

  await appendSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "business_withholding_atcs",
    entityId: codeUpper,
    fieldName: previous ? "update_atc" : "create_atc",
    oldValue: previous
      ? { rate: Number(previous.rate), isActive: previous.is_active, name: previous.name }
      : null,
    newValue: { rate: rateNum, isActive: input.isActive !== false, name: input.name.trim() },
    reason: `${previous ? "Updated" : "Configured"} BIR ATC ${codeUpper} (${rateNum}%)`,
  });

  return {
    id: data.id,
    businessId: data.business_id,
    presetCategoryId: data.preset_category_id ?? null,
    atcCode: data.atc_code,
    name: data.name,
    rate: Number(data.rate),
    appliesTo: data.applies_to,
    payeeType: data.payee_type,
    formCode: data.form_code,
    isTwaOnly: !!data.is_twa_only,
    isActive: data.is_active !== false,
    isArchived: !!data.is_archived,
    issuanceNote: data.issuance_note ?? "",
    updatedAt: data.updated_at,
  };
}

export async function postPhWithholdingJournalEntry(input: {
  businessId: string;
  draft: JournalEntryDraft;
  entryNumberPrefix?: string;
  actorEmail?: string | null;
  auditReason?: string;
}): Promise<string | null> {
  if (!input.draft.lines.length) return null;
  await assertActiveBusinessSubscription(input.businessId);
  const debitSum = input.draft.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const creditSum = input.draft.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  if (Math.abs(debitSum - creditSum) > 0.02) {
    throw new Error("Journal entry is unbalanced; debits must equal credits.");
  }

  const entryNumber = `${input.entryNumberPrefix || "JE-WHT"}-${Date.now().toString(36).toUpperCase()}`;

  if (!hasConfiguredSupabaseEnv()) {
    const id = appendLocalJournalEntry(input.businessId, entryNumber, input.draft);
    if (input.auditReason) {
      appendLocalSettingsAuditLog({
        businessId: input.businessId,
        actorEmail: input.actorEmail,
        entityName: "journal_entries",
        entityId: input.draft.sourceDocumentId,
        fieldName: "withholding_gl_posted",
        oldValue: null,
        newValue: {
          entryNumber,
          reference: input.draft.reference,
          total: debitSum,
        },
        effectiveDate: input.draft.entryDate,
        reason: input.auditReason,
      });
    }
    return id;
  }

  try {
    const { data: je, error } = await db
      .from(TAX_TABLES.journalEntries)
      .insert({
        business_id: input.businessId,
        entry_number: entryNumber,
        journal_type: input.draft.journalType,
        entry_date: input.draft.entryDate,
        source_document_type: input.draft.sourceDocumentType,
        source_document_id: input.draft.sourceDocumentId,
        reference: input.draft.reference,
        memo: input.draft.memo,
      })
      .select("id")
      .maybeSingle();
    if (error) {
      if (isMissingRelation(error)) return null;
      throw error;
    }

    if (je?.id) {
      await db.from(TAX_TABLES.journalLines).insert(
        input.draft.lines.map((l) => ({
          business_id: input.businessId,
          journal_entry_id: je.id,
          account_code: l.accountCode,
          account_name: l.accountName,
          counterparty_type: l.counterpartyType ?? "other",
          counterparty_id: l.counterpartyId ?? null,
          counterparty_name: l.counterpartyName ?? null,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
        })),
      );
      if (input.auditReason) {
        await appendSettingsAuditLog({
          businessId: input.businessId,
          actorEmail: input.actorEmail,
          entityName: "journal_entries",
          entityId: input.draft.sourceDocumentId,
          fieldName: "withholding_gl_posted",
          oldValue: null,
          newValue: {
            entryNumber,
            reference: input.draft.reference,
            total: debitSum,
          },
          effectiveDate: input.draft.entryDate,
          reason: input.auditReason,
        });
      }
      return je.id;
    }
  } catch (err) {
    if (!isMissingRelation(err)) {
      console.warn("Withholding GL post warning:", extractErrorMessage(err, ""));
    }
  }
  return null;
}

export async function recordForm2307Issuance(input: {
  businessId: string;
  sourceType: "ap_bill" | "expense";
  sourceId: string;
  certificateNumber: string;
  payorName: string;
  payorTin: string;
  payorAddress: string;
  payeeName: string;
  payeeTin: string;
  payeeAddress: string;
  periodFrom: string;
  periodTo: string;
  atcCode: string;
  rate: number;
  taxBaseAmount: number;
  withholdingAmount: number;
  incomeDescription: string;
  reference: string;
  actorEmail?: string | null;
}): Promise<{ certificateNumber: string; issuedAt: string }> {
  await assertActiveBusinessSubscription(input.businessId);
  const issuedAt = new Date().toISOString();

  if (!hasConfiguredSupabaseEnv()) {
    appendLocalSettingsAuditLog({
      businessId: input.businessId,
      actorEmail: input.actorEmail,
      entityName: "withholding_certificates",
      entityId: input.sourceId,
      fieldName: "issue_form_2307",
      oldValue: null,
      newValue: {
        certificateNumber: input.certificateNumber,
        atcCode: input.atcCode,
        taxBaseAmount: input.taxBaseAmount,
        withholdingAmount: input.withholdingAmount,
        payeeName: input.payeeName,
      },
      effectiveDate: input.periodTo,
      reason: `Issued BIR Form 2307 (${input.certificateNumber}) for ${input.reference}`,
    });
    return { certificateNumber: input.certificateNumber, issuedAt };
  }

  try {
    await db.from("withholding_certificates").insert({
      business_id: input.businessId,
      certificate_number: input.certificateNumber,
      direction: "issued",
      form_code: "2307",
      atc: input.atcCode,
      rate: input.rate,
      taxable_amount: input.taxBaseAmount,
      withholding_amount: input.withholdingAmount,
      income_description: input.incomeDescription,
      payer_name: input.payorName,
      payer_tin: input.payorTin || null,
      payer_address: input.payorAddress || null,
      payee_name: input.payeeName,
      payee_tin: input.payeeTin || null,
      payee_address: input.payeeAddress || null,
      period_from: input.periodFrom,
      period_to: input.periodTo,
      reference: input.reference,
      reference_type: input.sourceType,
      reference_id: input.sourceId,
      status: "issued",
    });

    const tableName = input.sourceType === "ap_bill" ? "accounts_payable" : "expenses";
    await db
      .from(tableName)
      .update({
        form_2307_number: input.certificateNumber,
        form_2307_issued_at: issuedAt,
      })
      .eq("id", input.sourceId)
      .eq("business_id", input.businessId);
  } catch (err) {
    if (!isMissingRelation(err)) {
      console.warn("Form 2307 record warning:", extractErrorMessage(err, ""));
    }
  }

  await appendSettingsAuditLog({
    businessId: input.businessId,
    actorEmail: input.actorEmail,
    entityName: "withholding_certificates",
    entityId: input.sourceId,
    fieldName: "issue_form_2307",
    oldValue: null,
    newValue: {
      certificateNumber: input.certificateNumber,
      atcCode: input.atcCode,
      taxBaseAmount: input.taxBaseAmount,
      withholdingAmount: input.withholdingAmount,
      payeeName: input.payeeName,
    },
    effectiveDate: input.periodTo,
    reason: `Issued BIR Form 2307 (${input.certificateNumber}) for ${input.reference}`,
  });

  return { certificateNumber: input.certificateNumber, issuedAt };
}

export async function saveCwtCollectionRecord(
  input: Omit<CwtCollectionRecord, "id" | "createdAt" | "manilaCreatedAt">,
  actorEmail?: string | null,
): Promise<CwtCollectionRecord> {
  await assertActiveBusinessSubscription(input.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    return saveLocalCwtCollection(input, actorEmail);
  }

  try {
    const { data, error } = await db
      .from(TAX_TABLES.withholdingCwtCollections)
      .insert({
        business_id: input.businessId,
        source_type: input.sourceType,
        invoice_id: input.invoiceId ?? null,
        ar_id: input.arId ?? null,
        customer_id: input.customerId ?? null,
        customer_name: input.customerName,
        customer_tin: input.customerTin ?? null,
        document_number: input.documentNumber ?? null,
        collection_date: input.collectionDate,
        payment_method: input.paymentMethod,
        gross_settled: input.grossSettled,
        cash_collected: input.cashCollected,
        tax_base_amount: input.taxBaseAmount,
        cwt_atc_code: input.cwtAtcCode ?? null,
        cwt_rate: input.cwtRate,
        cwt_amount: input.cwtAmount,
        form_2307_ref: input.form2307Ref || null,
        attachment_path: input.attachmentPath || null,
        certificate_status: input.certificateStatus,
        journal_entry_id: input.journalEntryId ?? null,
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) {
      if (isMissingRelation(error)) {
        return saveLocalCwtCollection(input, actorEmail);
      }
      throw error;
    }

    await appendSettingsAuditLog({
      businessId: input.businessId,
      actorEmail,
      entityName: "withholding_cwt_collections",
      entityId: data.id,
      fieldName: "record_cwt_collection",
      oldValue: null,
      newValue: {
        documentNumber: input.documentNumber,
        atcCode: input.cwtAtcCode,
        cwtAmount: input.cwtAmount,
        certificateStatus: input.certificateStatus,
      },
      effectiveDate: input.collectionDate,
      reason: `Recorded CWT collection (${input.certificateStatus}) for ${input.customerName}`,
    });

    return {
      ...input,
      id: data.id,
      createdAt: data.created_at,
      manilaCreatedAt: data.manila_created_at,
    };
  } catch (err) {
    if (isMissingRelation(err)) {
      return saveLocalCwtCollection(input, actorEmail);
    }
    throw err;
  }
}

export async function attachCwtForm2307Record(input: {
  businessId: string;
  collectionId: string;
  form2307Ref: string;
  attachmentPath?: string | null;
  actorEmail?: string | null;
}): Promise<CwtCollectionRecord | null> {
  await assertActiveBusinessSubscription(input.businessId);
  if (!hasConfiguredSupabaseEnv()) {
    return updateLocalCwtCollection2307(input);
  }
  try {
    const { data, error } = await db
      .from(TAX_TABLES.withholdingCwtCollections)
      .update({
        form_2307_ref: input.form2307Ref.trim(),
        attachment_path: input.attachmentPath ?? null,
        certificate_status: "collected",
      })
      .eq("id", input.collectionId)
      .eq("business_id", input.businessId)
      .select("*")
      .single();
    if (error) {
      if (isMissingRelation(error)) return updateLocalCwtCollection2307(input);
      throw error;
    }

    await appendSettingsAuditLog({
      businessId: input.businessId,
      actorEmail: input.actorEmail,
      entityName: "withholding_cwt_collections",
      entityId: input.collectionId,
      fieldName: "attach_form_2307",
      oldValue: { certificateStatus: "pending_2307" },
      newValue: {
        form2307Ref: input.form2307Ref.trim(),
        attachmentPath: input.attachmentPath ?? null,
        certificateStatus: "collected",
      },
      reason: `Attached BIR Form 2307 (${input.form2307Ref.trim()})`,
    });

    return {
      id: data.id,
      businessId: data.business_id,
      sourceType: data.source_type,
      invoiceId: data.invoice_id,
      arId: data.ar_id,
      customerId: data.customer_id,
      customerName: data.customer_name,
      customerTin: data.customer_tin,
      documentNumber: data.document_number,
      collectionDate: data.collection_date,
      paymentMethod: data.payment_method,
      grossSettled: Number(data.gross_settled),
      cashCollected: Number(data.cash_collected),
      taxBaseAmount: Number(data.tax_base_amount),
      cwtAtcCode: data.cwt_atc_code,
      cwtRate: Number(data.cwt_rate),
      cwtAmount: Number(data.cwt_amount),
      form2307Ref: data.form_2307_ref,
      attachmentPath: data.attachment_path,
      certificateStatus: data.certificate_status,
      journalEntryId: data.journal_entry_id,
      notes: data.notes,
      createdAt: data.created_at,
      manilaCreatedAt: data.manila_created_at,
    };
  } catch (err) {
    if (isMissingRelation(err)) return updateLocalCwtCollection2307(input);
    throw err;
  }
}

export async function uploadForm2307File(
  businessId: string,
  file: File,
  refSlug = "2307",
): Promise<string> {
  await assertActiveBusinessSubscription(businessId);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const objectPath = `${businessId}/tax-2307/${Date.now()}-${refSlug.replace(/[^a-zA-Z0-9_-]/g, "")}-${safeName}`;

  if (hasConfiguredSupabaseEnv()) {
    try {
      await uploadToProductImagesBucket({
        businessId,
        path: objectPath,
        file,
        cacheControl: "3600",
        upsert: false,
        contentType: file.type || undefined,
      });
      return objectPath;
    } catch {
      // Fallback cleanly to browser preview URL if storage policy/bucket isn't ready
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read uploaded Form 2307 file."));
    reader.readAsDataURL(file);
  });
}
