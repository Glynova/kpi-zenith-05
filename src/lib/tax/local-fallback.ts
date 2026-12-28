import type {
  AttendanceBreakPolicy,
  AttendanceShiftRecord,
  OvertimeRateMode,
  PayslipPeriodAdjustment,
} from "@/lib/employee-id";
import type { PayrollPayoutRecord } from "@/lib/payslip";
import type { StaffStatutoryConfig } from "@/lib/payroll-statutory";
import type { OrderFulfillmentType } from "@/lib/pos-order-details";
import type { XReadingRecord, ZReadingRecord } from "@/lib/pos-readings";
import { getCountryEntry, getCurrencySymbol, resolvePackCountryCode } from "../locale-catalog";
import { buildTaxPostingArtifacts, formatManilaTimestamp } from "./engine";
import {
  mapInvoiceToEisAdapterPayload,
  type EisMappingInput,
  type EisTransmissionRecord,
} from "./eis";
import {
  buildPackTaxCodesForProfile,
  buildPresetBusinessTaxCodes,
  buildSanitizedTaxProfilePayload,
  COUNTRY_PACKS,
  createDefaultBusinessTaxProfile,
  createDefaultOtherSettings,
  getCountryPack,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import type { AccountingPeriod, DocumentVoidLog, TaxWorkspaceData } from "./service";
import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  BusinessWithholdingAtc,
  CountryCode,
  CwtCollectionRecord,
  DocumentTaxSnapshot,
  JournalEntryDraft,
  SettingsAuditEntry,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxOverride,
  TaxStatus,
} from "./types";
import { mergeEffectivePhAtcs } from "./withholding";

export const PREVIEW_AUTH_USER = {
  id: "preview-owner",
  email: "owner@daraven.local",
  name: "Preview Owner",
} as const;

export const PREVIEW_BUSINESS_ID = "preview-shop-1";

const TAX_STORAGE_PREFIX = "daraven:preview:tax:";
const SHOP_STORAGE_KEY = "daraven:preview:shop";
export const PREVIEW_AUTH_STORAGE_KEY = "daraven:preview:auth";
export const PREVIEW_AUTH_CHANGED_EVENT = "daraven:preview-auth-changed";

export type LocalPreviewAuthSession = {
  signedIn: boolean;
  userId: string;
  email: string;
  name: string;
  role?: import("@/lib/permissions").AppRole;
  onboardingCompleted: boolean;
  tourCompleted: boolean;
};

const memoryFallbackStore = new Map<string, string>();

function readStorageItem(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Fallback to memory store
  }
  return memoryFallbackStore.get(key) ?? null;
}

function writeStorageItem(key: string, value: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // Fallback to memory store
  }
  memoryFallbackStore.set(key, value);
}

function emitPreviewAuthChanged(): void {
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(PREVIEW_AUTH_CHANGED_EVENT));
    }
  } catch {
    // ignore
  }
}

export function readStoredPreviewAuthSession(): LocalPreviewAuthSession | null {
  const raw = readStorageItem(PREVIEW_AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LocalPreviewAuthSession>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      signedIn: parsed.signedIn !== false,
      userId:
        typeof parsed.userId === "string" && parsed.userId ? parsed.userId : PREVIEW_AUTH_USER.id,
      email:
        typeof parsed.email === "string" && parsed.email ? parsed.email : PREVIEW_AUTH_USER.email,
      name: typeof parsed.name === "string" && parsed.name ? parsed.name : PREVIEW_AUTH_USER.name,
      role:
        typeof parsed.role === "string" && parsed.role
          ? (parsed.role as LocalPreviewAuthSession["role"])
          : undefined,
      onboardingCompleted: parsed.onboardingCompleted !== false,
      tourCompleted: parsed.tourCompleted !== false,
    };
  } catch {
    return null;
  }
}

export function getLocalPreviewAuthSession(): LocalPreviewAuthSession {
  return (
    readStoredPreviewAuthSession() ?? {
      signedIn: true,
      userId: PREVIEW_AUTH_USER.id,
      email: PREVIEW_AUTH_USER.email,
      name: PREVIEW_AUTH_USER.name,
      onboardingCompleted: true,
      tourCompleted: true,
    }
  );
}

export function getExplicitPreviewSignedInEmail(): string | null {
  const stored = readStoredPreviewAuthSession();
  return stored && stored.signedIn ? stored.email : null;
}

export function isLocalPreviewAuthenticated(): boolean {
  const stored = readStoredPreviewAuthSession();
  return stored ? stored.signedIn : true;
}

export function signUpLocalPreviewUser(input: {
  email: string;
  name?: string;
}): LocalPreviewAuthSession {
  const cleanEmail = input.email.trim().toLowerCase() || PREVIEW_AUTH_USER.email;
  const fallbackName = cleanEmail.split("@")[0] || PREVIEW_AUTH_USER.name;
  const cleanName = input.name?.trim() || fallbackName;
  const next: LocalPreviewAuthSession = {
    signedIn: true,
    userId: PREVIEW_AUTH_USER.id,
    email: cleanEmail,
    name: cleanName,
    onboardingCompleted: false,
    tourCompleted: false,
  };
  writeStorageItem(PREVIEW_AUTH_STORAGE_KEY, JSON.stringify(next));
  emitPreviewAuthChanged();
  return next;
}

export function signInLocalPreviewUser(input?: {
  email?: string;
  name?: string;
  role?: LocalPreviewAuthSession["role"];
  userId?: string;
  forceCompleted?: boolean;
}): LocalPreviewAuthSession {
  const existing = readStoredPreviewAuthSession();
  const cleanEmail = input?.email?.trim().toLowerCase() || "";
  const matchesExisting =
    Boolean(existing) && (!cleanEmail || existing!.email.toLowerCase() === cleanEmail);
  const resolvedEmail = cleanEmail || existing?.email || PREVIEW_AUTH_USER.email;
  const fallbackName = resolvedEmail.split("@")[0] || PREVIEW_AUTH_USER.name;
  const resolvedName =
    input?.name?.trim() || (matchesExisting ? existing?.name : "") || fallbackName;
  const next: LocalPreviewAuthSession = {
    signedIn: true,
    userId: input?.userId || PREVIEW_AUTH_USER.id,
    email: resolvedEmail,
    name: resolvedName,
    role: input?.role ?? "owner",
    onboardingCompleted: input?.forceCompleted
      ? true
      : matchesExisting
        ? existing!.onboardingCompleted
        : true,
    tourCompleted: input?.forceCompleted ? true : matchesExisting ? existing!.tourCompleted : true,
  };
  writeStorageItem(PREVIEW_AUTH_STORAGE_KEY, JSON.stringify(next));
  emitPreviewAuthChanged();
  return next;
}

export function signOutLocalPreviewUser(): void {
  const current = getLocalPreviewAuthSession();
  const next: LocalPreviewAuthSession = {
    ...current,
    signedIn: false,
  };
  writeStorageItem(PREVIEW_AUTH_STORAGE_KEY, JSON.stringify(next));
  emitPreviewAuthChanged();
}

export function markLocalPreviewTourCompleted(): LocalPreviewAuthSession {
  const current = getLocalPreviewAuthSession();
  const next: LocalPreviewAuthSession = {
    ...current,
    signedIn: true,
    onboardingCompleted: true,
    tourCompleted: true,
  };
  writeStorageItem(PREVIEW_AUTH_STORAGE_KEY, JSON.stringify(next));
  emitPreviewAuthChanged();
  return next;
}

export function clearLocalPreviewTaxStorage(): void {
  memoryFallbackStore.clear();
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (
          k &&
          (k.startsWith(TAX_STORAGE_PREFIX) ||
            k === SHOP_STORAGE_KEY ||
            k === PREVIEW_AUTH_STORAGE_KEY)
        ) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

type StoredTaxState = {
  profile: BusinessTaxProfile;
  customCodes: BusinessTaxCode[];
  businessWithholdingAtcs?: BusinessWithholdingAtc[];
  cwtCollections?: CwtCollectionRecord[];
  overrides: TaxOverride[];
  snapshots: DocumentTaxSnapshot[];
  auditLogs: SettingsAuditEntry[];
  periods: AccountingPeriod[];
  voidLogs: DocumentVoidLog[];
  eisTransmissions: EisTransmissionRecord[];
  journalRows: TaxWorkspaceData["journalRows"];
};

function createInitialTaxState(businessId: string): StoredTaxState {
  const shop = loadLocalPreviewShop();
  const matchesShop = shop.businessId === businessId;
  const countryCode: CountryCode = matchesShop
    ? (shop.countryCode ?? (shop.countryIso ? resolvePackCountryCode(shop.countryIso) : "PH"))
    : "PH";
  const pack = getCountryPack(countryCode);
  const taxStatus: TaxStatus =
    matchesShop && shop.taxStatus ? shop.taxStatus : pack.defaultTaxStatus;
  const countryName =
    matchesShop && shop.countryIso ? (getCountryEntry(shop.countryIso)?.name ?? "") : "";
  const profile = createDefaultBusinessTaxProfile(businessId, {
    countryCode,
    taxStatus,
    legalEntityName: matchesShop ? shop.shopName : "Daraven Preview Shop",
    tin: countryCode === "PH" ? (matchesShop ? shop.tin || "123-456-789" : "123-456-789") : "",
    tinBranchCode: countryCode === "PH" ? "000" : "",
    rdoCode: countryCode === "PH" ? "044" : "",
    registeredAddress: matchesShop ? shop.address || shop.city || "" : "",
    ...(countryCode === "XX" && countryName
      ? {
          other: {
            ...createDefaultOtherSettings(),
            jurisdictionName: countryName,
          },
        }
      : {}),
  });
  return {
    profile,
    customCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
    overrides: [],
    snapshots: [],
    auditLogs: [],
    periods: [],
    voidLogs: [],
    eisTransmissions: [],
    journalRows: [],
  };
}

function readStoredTaxState(businessId: string): StoredTaxState {
  const raw = readStorageItem(`${TAX_STORAGE_PREFIX}${businessId}`);
  if (!raw) {
    const initial = createInitialTaxState(businessId);
    writeStorageItem(`${TAX_STORAGE_PREFIX}${businessId}`, JSON.stringify(initial));
    return initial;
  }
  try {
    return JSON.parse(raw) as StoredTaxState;
  } catch {
    const initial = createInitialTaxState(businessId);
    writeStorageItem(`${TAX_STORAGE_PREFIX}${businessId}`, JSON.stringify(initial));
    return initial;
  }
}

function writeStoredTaxState(businessId: string, state: StoredTaxState): void {
  writeStorageItem(`${TAX_STORAGE_PREFIX}${businessId}`, JSON.stringify(state));
}

export function loadLocalTaxWorkspace(businessId: string): TaxWorkspaceData {
  const stored = readStoredTaxState(businessId);
  const shop = loadLocalPreviewShop();
  const matchesShop = shop.businessId === businessId;
  const shopIndicatesNonVat =
    matchesShop &&
    (shop.taxStatus === "non_vat" ||
      shop.taxStatus === "exempt" ||
      shop.taxStatus === "non_gst" ||
      shop.taxStatus === "not_collecting" ||
      shop.taxStatus === "not_registered" ||
      shop.vatRegistered === false);
  const reconciledTaxStatus: TaxStatus = shopIndicatesNonVat
    ? shop.taxStatus && shop.taxStatus !== "vat_registered"
      ? shop.taxStatus
      : stored.profile.countryCode === "PH"
        ? "non_vat"
        : stored.profile.countryCode === "SG"
          ? "non_gst"
          : stored.profile.countryCode === "US"
            ? "not_collecting"
            : "not_registered"
    : stored.profile.taxStatus;
  const activeProfile =
    reconciledTaxStatus !== stored.profile.taxStatus
      ? buildSanitizedTaxProfilePayload({
          ...stored.profile,
          taxStatus: reconciledTaxStatus,
          defaultSalesTaxCodeId: null,
          eightPercentIncomeTaxOption:
            stored.profile.countryCode === "PH" && reconciledTaxStatus === "non_vat"
              ? stored.profile.eightPercentIncomeTaxOption
              : false,
        }).sanitized
      : stored.profile;

  const businessTaxCodes = buildPackTaxCodesForProfile(
    activeProfile,
    stored.customCodes,
    SEEDED_RULES,
    SEEDED_REGIMES,
  );
  const countryPacks = Object.values(COUNTRY_PACKS).map((pack) => {
    if (matchesShop && pack.countryCode === activeProfile.countryCode) {
      return {
        ...pack,
        currencyCode: shop.currencyCode || pack.currencyCode,
        timezone: shop.timezone || pack.timezone,
      };
    }
    return pack;
  });
  const businessWithholdingAtcs = stored.businessWithholdingAtcs ?? [];
  const cwtCollections = stored.cwtCollections ?? [];
  const withholdingCategories = mergeEffectivePhAtcs(
    SEEDED_WITHHOLDING_CATEGORIES,
    businessWithholdingAtcs,
  );
  return {
    countryPacks,
    regimes: SEEDED_REGIMES,
    rules: SEEDED_RULES,
    withholdingCategories,
    businessWithholdingAtcs,
    cwtCollections,
    profile: activeProfile,
    businessTaxCodes,
    overrides: stored.overrides,
    snapshots: stored.snapshots,
    auditLogs: stored.auditLogs,
    periods: stored.periods,
    voidLogs: stored.voidLogs,
    eisTransmissions: stored.eisTransmissions,
    journalRows: stored.journalRows,
    hostedEisFlag: {
      hosted_eis_provider_mode: false,
      accreditation_status: "not_accredited",
      compliance_note:
        "Preview local storage fallback active. Connect live Supabase credentials for cloud persistence.",
    },
  };
}

export function appendLocalSettingsAuditLog(input: {
  businessId: string | null;
  actorEmail?: string | null;
  entityName: string;
  entityId: string;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
  effectiveDate?: string | null;
  reason?: string | null;
}): void {
  if (!input.businessId) return;
  const stored = readStoredTaxState(input.businessId);
  const nowIso = new Date().toISOString();
  const entry: SettingsAuditEntry = {
    id: crypto.randomUUID(),
    businessId: input.businessId,
    actorUserId: PREVIEW_AUTH_USER.id,
    actorEmail: input.actorEmail ?? PREVIEW_AUTH_USER.email,
    entityName: input.entityName,
    entityId: input.entityId,
    fieldName: input.fieldName,
    oldValue: input.oldValue ?? null,
    newValue: input.newValue ?? null,
    effectiveDate: input.effectiveDate ?? null,
    reason: input.reason ?? null,
    createdAt: nowIso,
    manilaCreatedAt: formatManilaTimestamp(nowIso),
  };
  stored.auditLogs = [entry, ...stored.auditLogs];
  writeStoredTaxState(input.businessId, stored);
}

export function saveLocalTaxProfile(
  rawProfile: BusinessTaxProfile,
  prevProfile: BusinessTaxProfile | null,
  actorEmail?: string | null,
  options?: { currencyCode?: string; timezone?: string },
): void {
  const { sanitized: profile, pack } = buildSanitizedTaxProfilePayload(rawProfile);
  const stored = readStoredTaxState(profile.businessId);
  const previous = prevProfile ?? stored.profile;

  const packCodes = buildPresetBusinessTaxCodes(
    profile.businessId,
    profile.countryCode,
    SEEDED_RULES,
    SEEDED_REGIMES,
    profile.other?.rateTable,
  );
  const retainedCustomCodes = pack.codesEditable
    ? stored.customCodes.filter((c) => !c.presetRuleId && !c.isArchived)
    : [];

  stored.profile = {
    ...profile,
    id: profile.id ?? `profile-${profile.businessId}`,
    updatedBy: PREVIEW_AUTH_USER.id,
    updatedAt: new Date().toISOString(),
  };
  stored.customCodes = [...packCodes, ...retainedCustomCodes];
  writeStoredTaxState(profile.businessId, stored);

  // Keep preview shop summary aligned while preserving custom XX/account currency and timezone
  const shop = loadLocalPreviewShop();
  const packChanged = !!previous && previous.countryCode !== profile.countryCode;
  const nextCurrencyCode =
    options?.currencyCode ||
    (packChanged && profile.countryCode !== "XX"
      ? pack.currencyCode
      : shop.currencyCode || pack.currencyCode);
  const nextTimezone =
    options?.timezone ||
    (packChanged && profile.countryCode !== "XX" ? pack.timezone : shop.timezone || pack.timezone);

  updateLocalPreviewShop({
    shopName: profile.legalEntityName || shop.shopName,
    countryCode: profile.countryCode,
    taxStatus: profile.taxStatus,
    address: profile.registeredAddress || shop.address,
    tin: profile.countryCode === "PH" ? profile.tin || "" : "",
    vatRegistered: profile.countryCode === "PH" && profile.taxStatus === "vat_registered",
    currencyCode: nextCurrencyCode,
    timezone: nextTimezone,
  });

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
  let auditWritten = 0;
  for (const field of fields) {
    const oldVal = previous?.[field];
    const newVal = profile[field];
    if (JSON.stringify(oldVal ?? null) !== JSON.stringify(newVal ?? null)) {
      appendLocalSettingsAuditLog({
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
      auditWritten += 1;
    }
  }

  if (auditWritten === 0) {
    appendLocalSettingsAuditLog({
      businessId: profile.businessId,
      actorEmail,
      entityName: "business_tax_profiles",
      entityId: profile.businessId,
      fieldName: "tax_configuration_saved",
      oldValue: previous
        ? { countryCode: previous.countryCode, taxStatus: previous.taxStatus }
        : null,
      newValue: { countryCode: profile.countryCode, taxStatus: profile.taxStatus },
      effectiveDate: profile.statusEffectiveFrom,
      reason: `Confirmed ${pack.countryName} tax configuration`,
    });
  }
}

export function updateLocalGenericTaxCodeRate(
  businessId: string,
  code: BusinessTaxCode,
  nextRate: number,
  actorEmail?: string | null,
): void {
  const rateNum = Number(nextRate);
  if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
    throw new Error("Tax rate must be between 0% and 100%.");
  }
  const stored = readStoredTaxState(businessId);
  const existingIdx = stored.customCodes.findIndex(
    (c) => c.id === code.id || c.code.toUpperCase() === code.code.toUpperCase(),
  );
  if (existingIdx >= 0) {
    stored.customCodes[existingIdx] = {
      ...stored.customCodes[existingIdx],
      rate: rateNum,
      customRate: rateNum,
    };
  } else {
    stored.customCodes.push({
      ...code,
      id: `custom-${code.code.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`,
      presetRuleId: null,
      rate: rateNum,
      customRate: rateNum,
      isLocked: false,
    });
  }
  const keyMap: Record<string, "standard" | "reduced" | "zero" | "exempt"> = {
    STD: "standard",
    RED: "reduced",
    ZERO: "zero",
    EXEMPT: "exempt",
  };
  const rtKey = keyMap[code.code.toUpperCase()];
  if (rtKey && stored.profile.other) {
    stored.profile = {
      ...stored.profile,
      other: {
        ...stored.profile.other,
        rateTable: {
          ...stored.profile.other.rateTable,
          [rtKey]: rateNum,
        },
      },
    };
  }
  writeStoredTaxState(businessId, stored);

  appendLocalSettingsAuditLog({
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

export function saveLocalCustomTaxCode(
  input: Omit<BusinessTaxCode, "id" | "isLocked" | "isArchived">,
  actorEmail?: string | null,
): BusinessTaxCode {
  const stored = readStoredTaxState(input.businessId);
  const created: BusinessTaxCode = {
    ...input,
    id: crypto.randomUUID(),
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    customRate: Number(input.customRate ?? input.rate),
    rate: Number(input.customRate ?? input.rate),
    isLocked: false,
    isArchived: false,
  };
  stored.customCodes.push(created);
  writeStoredTaxState(input.businessId, stored);

  appendLocalSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "business_tax_codes",
    entityId: created.id,
    fieldName: "create_custom_code",
    oldValue: null,
    newValue: { code: created.code, rate: created.rate },
    effectiveDate: created.validFrom,
    reason: `Created custom tax code ${created.code}`,
  });

  return created;
}

export function saveLocalTaxOverride(
  input: Omit<TaxOverride, "id" | "isArchived">,
  actorEmail?: string | null,
): TaxOverride {
  const stored = readStoredTaxState(input.businessId);
  const created: TaxOverride = {
    ...input,
    id: crypto.randomUUID(),
    isArchived: false,
    createdBy: PREVIEW_AUTH_USER.id,
    createdAt: new Date().toISOString(),
  };
  stored.overrides = [created, ...stored.overrides];
  writeStoredTaxState(input.businessId, stored);

  appendLocalSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "tax_overrides",
    entityId: created.id,
    fieldName: "create_override",
    oldValue: null,
    newValue: created,
    effectiveDate: input.validFrom,
    reason: input.reason,
  });

  return created;
}

export function archiveLocalTaxOverride(
  businessId: string,
  overrideId: string,
  actorEmail?: string | null,
): void {
  const stored = readStoredTaxState(businessId);
  stored.overrides = stored.overrides.map((o) =>
    o.id === overrideId ? { ...o, isArchived: true } : o,
  );
  writeStoredTaxState(businessId, stored);

  appendLocalSettingsAuditLog({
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

export function closeLocalAccountingPeriod(
  businessId: string,
  periodStart: string,
  periodEnd: string,
  notes: string,
  actorEmail?: string | null,
): void {
  const stored = readStoredTaxState(businessId);
  const nowIso = new Date().toISOString();
  const nextPeriod: AccountingPeriod = {
    id: `${periodStart}_${periodEnd}`,
    businessId,
    periodStart,
    periodEnd,
    status: "closed",
    closedBy: PREVIEW_AUTH_USER.id,
    closedAt: nowIso,
    manilaClosedAt: formatManilaTimestamp(nowIso),
    notes: notes || null,
  };
  const existingIdx = stored.periods.findIndex(
    (p) => p.periodStart === periodStart && p.periodEnd === periodEnd,
  );
  if (existingIdx >= 0) {
    stored.periods[existingIdx] = nextPeriod;
  } else {
    stored.periods = [nextPeriod, ...stored.periods];
  }
  writeStoredTaxState(businessId, stored);

  appendLocalSettingsAuditLog({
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

export function persistLocalPostedTaxArtifacts(input: {
  ctx: TaxCalculationContext;
  lines: TaxCalculationLineInput[];
  calculation: TaxCalculationResult;
  eisInput?: EisMappingInput;
}) {
  const artifacts = buildTaxPostingArtifacts(input.ctx, input.calculation);
  const stored = readStoredTaxState(input.ctx.businessId);

  const newSnaps: DocumentTaxSnapshot[] = artifacts.snapshots.map((s) => ({
    ...s,
    id: crypto.randomUUID(),
  }));
  stored.snapshots = [...newSnaps, ...stored.snapshots];

  if (artifacts.journalEntry.lines.length > 0) {
    const entryNo = `JE-${input.ctx.documentNumber ?? Date.now()}`;
    const newJournalRows = artifacts.journalEntry.lines.map((l) => ({
      entryNumber: entryNo,
      entryDate: artifacts.journalEntry.entryDate,
      journalType: artifacts.journalEntry.journalType,
      reference: artifacts.journalEntry.reference,
      memo: artifacts.journalEntry.memo,
      accountCode: l.accountCode,
      accountName: l.accountName,
      counterpartyName: l.counterpartyName ?? undefined,
      debit: l.debit,
      credit: l.credit,
      isVoided: false,
    }));
    stored.journalRows = [...newJournalRows, ...stored.journalRows];
  }

  if (input.eisInput) {
    const mapped = mapInvoiceToEisAdapterPayload(
      input.ctx.profile.countryCode,
      input.ctx.profile,
      input.eisInput,
    );
    const shouldQueue =
      (input.ctx.profile.countryCode === "PH" &&
        input.ctx.profile.eisConfig.enabled &&
        input.ctx.profile.eisConfig.hasPtiPermit) ||
      (input.ctx.profile.countryCode === "SG" &&
        input.ctx.profile.taxStatus === "gst_registered" &&
        Boolean(input.ctx.profile.sg?.invoiceNow?.peppolId?.trim())) ||
      (input.ctx.profile.countryCode === "XX" &&
        Boolean(input.ctx.profile.other?.optionalEInvoiceId?.trim()));

    const nowIso = new Date().toISOString();
    const record: EisTransmissionRecord = {
      id: crypto.randomUUID(),
      businessId: input.ctx.businessId,
      documentType: input.ctx.documentType,
      documentId: input.eisInput.documentId,
      documentNumber: input.eisInput.documentNumber,
      adapterKey: mapped.adapterKey,
      payloadJson: mapped.payload,
      status: shouldQueue ? "queued" : "disabled",
      attemptCount: 0,
      lastError: null,
      externalReferenceId: null,
      nextRetryAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const existingIdx = stored.eisTransmissions.findIndex(
      (e) => e.documentId === record.documentId && e.adapterKey === record.adapterKey,
    );
    if (existingIdx >= 0) {
      stored.eisTransmissions[existingIdx] = record;
    } else {
      stored.eisTransmissions = [record, ...stored.eisTransmissions];
    }
  }

  writeStoredTaxState(input.ctx.businessId, stored);
  return artifacts;
}

export function recordLocalDocumentVoidLog(input: {
  businessId: string;
  documentType: string;
  documentNumber: string;
  documentId: string;
  reason: string;
}): void {
  const stored = readStoredTaxState(input.businessId);
  const nowIso = new Date().toISOString();
  stored.voidLogs = [
    {
      id: crypto.randomUUID(),
      businessId: input.businessId,
      documentType: input.documentType,
      documentNumber: input.documentNumber,
      documentId: input.documentId,
      voidReason: input.reason,
      reversalDocumentId: null,
      voidedBy: PREVIEW_AUTH_USER.id,
      voidedAt: nowIso,
      manilaVoidedAt: formatManilaTimestamp(nowIso),
    },
    ...stored.voidLogs,
  ];
  stored.snapshots = stored.snapshots.map((s) =>
    s.documentId === input.documentId ? { ...s, isVoided: true } : s,
  );
  writeStoredTaxState(input.businessId, stored);

  const shop = loadLocalPreviewShop();
  updateLocalPreviewShop({
    sales: shop.sales.map((s) => (s.id === input.documentId ? { ...s, status: "Refunded" } : s)),
  });
}

export function retryLocalEisTransmission(businessId: string, transmissionId: string): void {
  const stored = readStoredTaxState(businessId);
  const idx = stored.eisTransmissions.findIndex((t) => t.id === transmissionId);
  if (idx < 0) throw new Error("Transmission record not found.");
  const row = stored.eisTransmissions[idx];
  const isPhEis = row.adapterKey === "ph_bir_eis";
  stored.eisTransmissions[idx] = {
    ...row,
    status: "queued",
    attemptCount: row.attemptCount + 1,
    lastError: isPhEis
      ? "Queued for BIR EIS gateway dispatch (requires live Accredited EIS / API endpoint credentials)."
      : "Queued for e-invoice gateway dispatch (requires live Access Point / API credentials).",
    updatedAt: new Date().toISOString(),
  };
  writeStoredTaxState(businessId, stored);
}

export function bumpLocalNextSalesSequence(
  businessId: string,
  numberSeriesConfig: BusinessTaxProfile["numberSeriesConfig"],
  nextSalesSequence: number,
): void {
  const stored = readStoredTaxState(businessId);
  const currentSeq = Math.max(
    1,
    Math.floor(Number(stored.profile.numberSeriesConfig?.nextSalesSequence) || 1),
  );
  const requestedSeq = Math.max(1, Math.floor(Number(nextSalesSequence) || 1));
  const monotonicSeq = Math.max(currentSeq, requestedSeq);
  stored.profile = {
    ...stored.profile,
    numberSeriesConfig: {
      ...stored.profile.numberSeriesConfig,
      ...numberSeriesConfig,
      nextSalesSequence: monotonicSeq,
    },
  };
  writeStoredTaxState(businessId, stored);
}

export function saveLocalBusinessWithholdingAtc(
  input: Omit<BusinessWithholdingAtc, "id" | "updatedAt" | "isArchived">,
  actorEmail?: string | null,
): BusinessWithholdingAtc {
  const stored = readStoredTaxState(input.businessId);
  const codeUpper = input.atcCode.trim().toUpperCase();
  const list = [...(stored.businessWithholdingAtcs ?? [])];
  const existingIdx = list.findIndex((a) => a.atcCode.toUpperCase() === codeUpper);
  const previous = existingIdx >= 0 ? list[existingIdx] : null;
  const saved: BusinessWithholdingAtc = {
    ...input,
    id: previous?.id ?? crypto.randomUUID(),
    atcCode: codeUpper,
    name: input.name.trim(),
    rate: Number(input.rate),
    isArchived: false,
    updatedAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = saved;
  } else {
    list.push(saved);
  }
  stored.businessWithholdingAtcs = list;
  writeStoredTaxState(input.businessId, stored);

  appendLocalSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "business_withholding_atcs",
    entityId: saved.atcCode,
    fieldName: previous ? "update_atc" : "create_atc",
    oldValue: previous
      ? { rate: previous.rate, isActive: previous.isActive, name: previous.name }
      : null,
    newValue: { rate: saved.rate, isActive: saved.isActive, name: saved.name },
    reason: `${previous ? "Updated" : "Configured"} BIR ATC ${saved.atcCode} (${saved.rate}%)`,
  });

  return saved;
}

export function appendLocalJournalEntry(
  businessId: string,
  entryNumber: string,
  draft: JournalEntryDraft,
): string {
  const stored = readStoredTaxState(businessId);
  const newRows = draft.lines.map((l) => ({
    entryNumber,
    entryDate: draft.entryDate,
    journalType: draft.journalType,
    reference: draft.reference,
    memo: draft.memo,
    accountCode: l.accountCode,
    accountName: l.accountName,
    counterpartyName: l.counterpartyName ?? undefined,
    debit: l.debit,
    credit: l.credit,
    isVoided: false,
  }));
  stored.journalRows = [...newRows, ...stored.journalRows];
  writeStoredTaxState(businessId, stored);
  return crypto.randomUUID();
}

export function saveLocalCwtCollection(
  input: Omit<CwtCollectionRecord, "id" | "createdAt" | "manilaCreatedAt">,
  actorEmail?: string | null,
): CwtCollectionRecord {
  const stored = readStoredTaxState(input.businessId);
  const nowIso = new Date().toISOString();
  const created: CwtCollectionRecord = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: nowIso,
    manilaCreatedAt: formatManilaTimestamp(nowIso),
  };
  stored.cwtCollections = [created, ...(stored.cwtCollections ?? [])];
  writeStoredTaxState(input.businessId, stored);

  appendLocalSettingsAuditLog({
    businessId: input.businessId,
    actorEmail,
    entityName: "withholding_cwt_collections",
    entityId: created.id,
    fieldName: "record_cwt_collection",
    oldValue: null,
    newValue: {
      documentNumber: created.documentNumber,
      atcCode: created.cwtAtcCode,
      cwtAmount: created.cwtAmount,
      certificateStatus: created.certificateStatus,
    },
    effectiveDate: created.collectionDate,
    reason: `Recorded CWT collection (${created.certificateStatus}) for ${created.customerName}`,
  });

  return created;
}

export function updateLocalCwtCollection2307(input: {
  businessId: string;
  collectionId: string;
  form2307Ref: string;
  attachmentPath?: string | null;
  actorEmail?: string | null;
}): CwtCollectionRecord | null {
  const stored = readStoredTaxState(input.businessId);
  const list = [...(stored.cwtCollections ?? [])];
  const idx = list.findIndex((c) => c.id === input.collectionId);
  if (idx < 0) return null;
  const prev = list[idx];
  const updated: CwtCollectionRecord = {
    ...prev,
    form2307Ref: input.form2307Ref.trim(),
    attachmentPath: input.attachmentPath ?? prev.attachmentPath ?? null,
    certificateStatus: "collected",
  };
  list[idx] = updated;
  stored.cwtCollections = list;
  writeStoredTaxState(input.businessId, stored);

  appendLocalSettingsAuditLog({
    businessId: input.businessId,
    actorEmail: input.actorEmail,
    entityName: "withholding_cwt_collections",
    entityId: updated.id,
    fieldName: "attach_form_2307",
    oldValue: {
      form2307Ref: prev.form2307Ref ?? null,
      certificateStatus: prev.certificateStatus,
    },
    newValue: {
      form2307Ref: updated.form2307Ref,
      attachmentPath: updated.attachmentPath,
      certificateStatus: "collected",
    },
    reason: `Attached BIR Form 2307 (${updated.form2307Ref}) for ${updated.customerName}`,
  });

  return updated;
}

export type LocalPreviewSale = {
  id: string;
  receiptNo: string;
  createdAt: string;
  timeLabel: string;
  customerId?: string;
  customerName: string;
  customerEmail?: string;
  cashierName: string;
  method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
  paymentBreakdown?: Array<{
    method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
    amount: number;
    reference?: string;
  }>;
  items: Array<{
    itemId: string;
    name: string;
    qty: number;
    price: number;
    note?: string;
    taxCode?: string;
    serialIds?: string[];
    serialNumbers?: string[];
  }>;
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  buyerTaxId?: string;
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  gcashRef?: string;
  orderType?: OrderFulfillmentType;
  tableLabel?: string;
  fulfillmentNote?: string;
  status: "Paid" | "Pay later" | "Refunded";
  queuedOffline?: boolean;
  receiptSnapshot?: Record<string, unknown> | null;
};

export type LocalPreviewShop = {
  businessId: string;
  shopName: string;
  businessLogoUrl?: string | null;
  businessType?: string;
  countryIso?: string;
  countryCode?: CountryCode;
  taxStatus?: TaxStatus;
  timezone?: string;
  city?: string;
  address: string;
  useRegisteredAddress?: boolean;
  customAddress?: string;
  receiptFooter?: string;
  showVatOnReceipt?: boolean;
  receiptMigrationDone?: boolean;
  receiptMigrationNoticePending?: boolean;
  userPhone: string;
  tin: string;
  vatRegistered: boolean;
  currencyCode: string;
  accountantEmail: string;
  items: Array<{
    id: string;
    name: string;
    category: string;
    categoryId: string;
    sellBy: string;
    price: number;
    cost: number;
    stock: number;
    lowStockAlert: number;
    barcode: string;
    sku: string;
    trackSerials?: boolean;
    trackStock?: boolean;
    expirationDate?: string | null;
    tone: "blue" | "amber" | "green" | "pink" | "violet";
    consumptionMode?: "on_sale" | "on_production";
    hasVariants?: boolean;
    variants?: Array<{
      id: string;
      name: string;
      sku?: string;
      cost: number;
      stock: number;
    }>;
  }>;
  serials?: Array<{
    id: string;
    productId: string;
    serialNumber: string;
    status: "in_stock" | "sold" | "returned" | "defective";
    supplierId?: string | null;
    purchaseDateIso?: string | null;
    warrantyExpiryIso?: string | null;
    notes?: string | null;
    warehouseId?: string | null;
    createdAtIso?: string | null;
  }>;
  batches?: Array<{
    id: string;
    productId: string;
    warehouseId?: string | null;
    batchNumber: string;
    expiryDate: string;
    quantity: number;
    remainingQuantity: number;
    status: string;
  }>;
  recipes?: Array<{
    id: string;
    productId: string;
    name: string;
    sellingPrice: number;
    consumptionMode: "on_sale" | "on_production";
    totalCost: number;
    ingredients: Array<{
      id: string;
      componentProductId: string;
      variantId?: string | null;
      variantName?: string | null;
      name: string;
      qty: string;
      numericQty: number;
      unit: string;
      stockQty: number;
      unitCost: number;
      cost: number;
    }>;
  }>;
  unitConversions?: Array<{
    id?: string;
    product_id: string | null;
    variant_id?: string | null;
    from_unit: string;
    to_unit: string;
    factor: number;
  }>;
  customers: Array<{
    id: string;
    name: string;
    phone: string;
    email: string;
    notes?: string;
    lastVisit: string;
    balanceOwed: number;
    daysOverdue: number;
    tin?: string;
    address?: string;
    isWithholdingAgent?: boolean;
    defaultCwtAtc?: string | null;
  }>;
  suppliers: Array<{
    id: string;
    name: string;
    contact: string;
    phone: string;
    email?: string;
    balanceOwed: number;
    lastOrder: string;
    tin?: string;
    address?: string;
    vatRegistered?: boolean;
    taxpayerClassification?: "individual" | "corporate";
    defaultEwtAtc?: string | null;
  }>;
  purchaseOrders?: Array<{
    id: string;
    poNumber: string;
    supplierId: string;
    supplierName: string;
    date: string;
    rawDate?: string;
    expectedDate?: string | null;
    notes?: string | null;
    total: number;
    rawStatus:
      | "draft"
      | "pending_approval"
      | "approved"
      | "sent"
      | "partially_received"
      | "received"
      | "closed"
      | "cancelled";
    approvedAt?: string | null;
    approvedBy?: string | null;
    sentAt?: string | null;
    closedAt?: string | null;
    cancelReason?: string | null;
    items: Array<{
      poItemId: string;
      itemId: string;
      name: string;
      unit: string;
      stockUnit: string;
      ordered: number;
      stockOrdered: number;
      received: number;
      damaged: number;
      rejected: number;
      unitCost: number;
    }>;
  }>;
  bills?: Array<{
    id: string;
    supplierId?: string;
    supplierName: string;
    supplierTin?: string;
    supplierAddress?: string;
    category: string;
    dueDate: string;
    rawDueDate?: string;
    amount: number;
    status: "Due soon" | "Late" | "Paid";
    subjectToEwt?: boolean;
    vendorVatRegistered?: boolean;
    ewtAtcCode?: string | null;
    ewtRate?: number;
    taxBaseAmount?: number;
    inputVatAmount?: number;
    ewtAmount?: number;
    netPayableAmount?: number;
    form2307Number?: string | null;
    form2307IssuedAt?: string | null;
    paidAt?: string | null;
    paymentMethod?: string | null;
    journalEntryId?: string | null;
  }>;
  expenses?: Array<{
    id: string;
    title: string;
    category: string;
    amount: number;
    paidWith: "Cash" | "GCash" | "Bank" | "Credit card";
    date: string;
    expenseDate?: string;
    createdAt?: string;
    note?: string;
    supplierId?: string | null;
    supplierName?: string | null;
    supplierTin?: string | null;
    supplierAddress?: string | null;
    subjectToEwt?: boolean;
    vendorVatRegistered?: boolean;
    ewtAtcCode?: string | null;
    ewtRate?: number;
    taxBaseAmount?: number;
    inputVatAmount?: number;
    ewtAmount?: number;
    netPayableAmount?: number;
    form2307Number?: string | null;
    form2307IssuedAt?: string | null;
    journalEntryId?: string | null;
  }>;
  customPaymentMethods?: string[];
  invoices?: Array<{
    id: string;
    invoiceNumber: string;
    customerId: string;
    customerName: string;
    customerTin?: string;
    customerAddress?: string;
    issuedDate: string;
    rawIssuedDate?: string;
    dueDate: string;
    amount: number;
    paid?: number;
    status: "Quotation" | "Unpaid" | "Late" | "Paid" | "Void";
    paymentMethod?: string | null;
    paidAt?: string | null;
    voidReason?: string | null;
    voidedAt?: string | null;
    note?: string | null;
    showEstimatedCwt?: boolean;
    estimatedCwtAtc?: string | null;
    estimatedCwtRate?: number;
    estimatedCwtAmount?: number;
    vatRegisteredSnapshot?: boolean;
    items: Array<{
      id?: string;
      productId?: string | null;
      name: string;
      qty: number;
      price: number;
      lineTotal?: number;
      unit?: string;
      sku?: string;
      isCustom?: boolean;
      stockDeducted?: boolean;
    }>;
  }>;
  sales: LocalPreviewSale[];
  stockMovements?: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unit: string;
    enteredQuantity?: number;
    enteredUnit?: string;
    unitCost?: number;
    totalCost?: number;
    rawType: string;
    typeLabel: string;
    direction: "in" | "out" | "adjustment";
    quantity: number;
    signedQuantity: number;
    reason: string;
    reference: string;
    referenceType?: string | null;
    warehouseId?: string | null;
    date: string;
    createdAt: string;
    createdById?: string | null;
    initiatedBy?: string;
  }>;
  staff?: Array<{
    id: string;
    userId?: string | null;
    employeeCode?: string;
    name: string;
    role: "Owner" | "Manager" | "Cashier" | "Stock person" | "Regular";
    phone: string;
    email: string;
    dailyRate: number;
    overtimeMode?: OvertimeRateMode;
    overtimeMultiplier?: number;
    overtimeHourlyRate?: number | null;
    defaultAddition?: number;
    defaultDeduction?: number;
    defaultAdjustmentNote?: string | null;
    clockedInAt?: string;
    status: "On shift" | "Off today";
    hoursThisPeriod: number;
    salesThisPeriod: number;
    invitePending?: boolean;
    avatarUrl?: string | null;
    defaultAvatar?: "unspecified" | "male" | "female";
  }>;
  attendanceLogs?: AttendanceShiftRecord[];
  attendancePolicy?: AttendanceBreakPolicy;
  payslipAdjustments?: Record<string, PayslipPeriodAdjustment>;
  payrollPayouts?: PayrollPayoutRecord[];
  statutoryConfigs?: Record<string, StaffStatutoryConfig>;
  staffPinCredentials?: Array<{
    employeeId: string;
    pinDigest: string;
    updatedAt: string;
  }>;
  staffPinAttempt?: {
    failedAttempts: number;
    lockedUntil: string | null;
  };
  lastGrandTotal?: number;
  xReadings?: XReadingRecord[];
  zReadings?: ZReadingRecord[];
  cashDrawerOpen?: boolean;
  cashDrawerDate?: string;
  openingCash?: number;
  cashAddedToday?: number;
  cashRemovedToday?: number;
};

function createInitialLocalPreviewShop(): LocalPreviewShop {
  return {
    businessId: PREVIEW_BUSINESS_ID,
    shopName: "Daraven Preview Shop",
    businessType: "Store or shop",
    countryIso: "PH",
    countryCode: "PH",
    taxStatus: "vat_registered",
    timezone: "Asia/Manila",
    city: "Makati City",
    address: "Makati City, Metro Manila",
    useRegisteredAddress: true,
    customAddress: "",
    receiptFooter: "Thank you, please order again!",
    showVatOnReceipt: true,
    receiptMigrationDone: false,
    receiptMigrationNoticePending: false,
    businessLogoUrl: null,
    userPhone: "",
    tin: "123-456-789",
    vatRegistered: true,
    currencyCode: "PHP",
    accountantEmail: "",
    items: [
      {
        id: "preview-item-390",
        name: "Roaster Gift Set",
        category: "Coffee",
        categoryId: "preview-cat-1",
        sellBy: "pc",
        price: 390,
        cost: 180,
        stock: 50,
        lowStockAlert: 5,
        barcode: "480000000390",
        sku: "SET-390",
        tone: "blue",
      },
      {
        id: "preview-item-331",
        name: "Specialty Latte & Pastry",
        category: "Cafe",
        categoryId: "preview-cat-2",
        sellBy: "set",
        price: 331,
        cost: 145,
        stock: 50,
        lowStockAlert: 5,
        barcode: "480000000331",
        sku: "CAFE-331",
        tone: "amber",
      },
      {
        id: "preview-item-59",
        name: "Artisan Loaf",
        category: "Bakery",
        categoryId: "preview-cat-3",
        sellBy: "pc",
        price: 59,
        cost: 25,
        stock: 50,
        lowStockAlert: 5,
        barcode: "480000000059",
        sku: "LOAF-059",
        tone: "green",
      },
    ],
    customers: [
      {
        id: "preview-cust-1",
        name: "Northside Trading",
        phone: "",
        email: "billing@northside.example",
        notes: "TIN: 987-654-321 State: TX",
        lastVisit: "Today",
        balanceOwed: 0,
        daysOverdue: 0,
      },
    ],
    suppliers: [
      {
        id: "preview-sup-1",
        name: "Roastworks Supply Co.",
        contact: "W-9 on file · TIN: 444-555-666",
        phone: "",
        balanceOwed: 0,
        lastOrder: "No orders yet",
      },
    ],
    sales: [],
    lastGrandTotal: 0,
    xReadings: [],
    zReadings: [],
    cashDrawerOpen: false,
    openingCash: 0,
    cashAddedToday: 0,
    cashRemovedToday: 0,
  };
}

export function loadLocalPreviewShop(): LocalPreviewShop {
  const raw = readStorageItem(SHOP_STORAGE_KEY);
  if (!raw) {
    const initial = createInitialLocalPreviewShop();
    writeStorageItem(SHOP_STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
  try {
    return JSON.parse(raw) as LocalPreviewShop;
  } catch {
    const initial = createInitialLocalPreviewShop();
    writeStorageItem(SHOP_STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
}

export function updateLocalPreviewShop(patch: Partial<LocalPreviewShop>): LocalPreviewShop {
  const current = loadLocalPreviewShop();
  const next = { ...current, ...patch };
  writeStorageItem(SHOP_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function completeLocalPreviewOnboardingSetup(input: {
  businessType: string;
  shopName: string;
  country: string;
  countryName: string;
  packCountryCode: CountryCode;
  taxStatus: TaxStatus;
  currencyCode: string;
  timezone: string;
  city: string;
  createNew?: boolean;
}): { businessId: string; profile: BusinessTaxProfile } {
  const current = loadLocalPreviewShop();
  const nextBusinessId = input.createNew
    ? `preview-shop-${Date.now().toString(36)}`
    : current.businessId;
  const cleanName = input.shopName.trim();
  const cleanCity = input.city.trim();

  updateLocalPreviewShop({
    businessId: nextBusinessId,
    shopName: cleanName,
    businessType: input.businessType,
    countryIso: input.country.toUpperCase(),
    countryCode: input.packCountryCode,
    taxStatus: input.taxStatus,
    currencyCode: input.currencyCode.toUpperCase(),
    timezone: input.timezone,
    city: cleanCity,
    address: cleanCity || current.address,
    tin: input.packCountryCode === "PH" ? current.tin : "",
    vatRegistered: input.packCountryCode === "PH" && input.taxStatus === "vat_registered",
    ...(input.createNew ? { sales: [] } : {}),
  });

  const defaultProfile = createDefaultBusinessTaxProfile(nextBusinessId, {
    countryCode: input.packCountryCode,
    taxStatus: input.taxStatus,
    legalEntityName: cleanName,
    registeredAddress: cleanCity,
    ...(input.packCountryCode === "XX"
      ? {
          other: {
            ...createDefaultOtherSettings(),
            jurisdictionName: input.countryName,
          },
        }
      : {}),
  });

  saveLocalTaxProfile(defaultProfile, null, PREVIEW_AUTH_USER.email, {
    currencyCode: input.currencyCode.toUpperCase(),
    timezone: input.timezone,
  });

  const existingAuth = readStoredPreviewAuthSession();
  const nextAuth: LocalPreviewAuthSession = {
    signedIn: true,
    userId: existingAuth?.userId ?? PREVIEW_AUTH_USER.id,
    email: existingAuth?.email ?? PREVIEW_AUTH_USER.email,
    name: existingAuth?.name ?? PREVIEW_AUTH_USER.name,
    onboardingCompleted: true,
    tourCompleted: false,
  };
  writeStorageItem(PREVIEW_AUTH_STORAGE_KEY, JSON.stringify(nextAuth));
  emitPreviewAuthChanged();

  const saved = readStoredTaxState(nextBusinessId);
  return { businessId: nextBusinessId, profile: saved.profile };
}

export function getCurrencySymbolForCode(code?: string): string {
  return getCurrencySymbol(code);
}
