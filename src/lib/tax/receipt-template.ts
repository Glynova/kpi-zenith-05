import { formatExactReceiptDateTime } from "@/lib/format";
import { getCurrencySymbol } from "../locale-catalog";
import { getOrderFulfillmentLabel, type OrderFulfillmentType } from "@/lib/pos-order-details";
import {
  formatPaymentMethodSummaryLabel,
  type SalePaymentBreakdownEntry,
} from "@/lib/pos-split-payment";
import {
  normalizeReceiptSerialNumbers,
  type ThermalReceiptPayload,
  type ThermalReceiptTaxBreakdownLine,
  type ThermalReceiptTaxIdEntry,
} from "../thermal-printer";
import { getTaxProviderForCountry } from "./provider";
import {
  buildPackTaxCodesForProfile,
  getCountryPack,
  resolveInvoiceTitleForPack,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  CountryCode,
  CountryPackConfig,
  DocumentTaxSnapshot,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxOverride,
  TaxRegime,
  TaxRule,
  WithholdingCategory,
} from "./types";

export const RECEIPT_FOOTER_MAX_LENGTH = 150;
export const DEFAULT_RECEIPT_FOOTER_SUGGESTION = "Thank you, please order again!";
export const SAMPLE_SALE_DEFAULT_UNIT_PRICE = 1120;
export const SAMPLE_SALE_DEFAULT_QTY = 1;
export const SAMPLE_SALE_ITEM_NAME = "Sample Item";
export const SAMPLE_SALE_CUSTOMER_NAME = "Sample Customer";

export type ReceiptPresentationSnapshot = {
  countryCode: CountryCode;
  taxStatus?: string;
  taxStatusLabel?: string;
  currencyCode: string;
  invoiceTitle: string;
  legalWording?: string;
  complianceLines?: string[];
  logoUrl: string | null;
  displayName: string;
  legalEntityName: string;
  useRegisteredAddress: boolean;
  storeAddress: string;
  registeredAddress: string;
  addressLines: string[];
  taxIdLines: ThermalReceiptTaxIdEntry[];
  taxBreakdown: ThermalReceiptTaxBreakdownLine[];
  itemTaxCodes?: string[];
  itemSerialNumbers?: string[][];
  buyerTaxId?: string;
  statutoryBuyerId?: string;
  footerMessage: string;
  showVat: boolean;
};

export type PhPosComplianceFields = {
  posPtuNo?: string | null;
  posPtuDateIssued?: string | null;
  posPtuValidUntil?: string | null;
  machineIdNo?: string | null;
  posSerialNo?: string | null;
  posSupplierName?: string | null;
  posSupplierAddress?: string | null;
  posSupplierTin?: string | null;
  posAccreditationNo?: string | null;
  posAccreditationDateIssued?: string | null;
  posAccreditationValidUntil?: string | null;
};

/**
 * Formats Philippine BIR POS permit, MIN, supplier details, Accreditation No., and validity dates
 * for receipt footers. Empty fields are strictly omitted and never hardcoded.
 */
export function buildPhPosComplianceFooterLines(
  input:
    BusinessTaxProfile | { countryCode?: string | null; fields?: PhPosComplianceFields | null },
): string[] {
  const countryCode = "countryCode" in input ? input.countryCode : undefined;
  if (countryCode && countryCode !== "PH") return [];

  const fields: PhPosComplianceFields | undefined | null =
    "invoiceTemplateConfig" in input ? input.invoiceTemplateConfig : input.fields;
  if (!fields) return [];

  const clean = (value?: string | null) => (value ?? "").trim();
  const lines: string[] = [];

  const supplierName = clean(fields.posSupplierName);
  const supplierAddress = clean(fields.posSupplierAddress);
  const supplierTin = clean(fields.posSupplierTin);
  const accreditationNo = clean(fields.posAccreditationNo);
  const accreditationIssued = clean(fields.posAccreditationDateIssued);
  const accreditationValid = clean(fields.posAccreditationValidUntil);
  const ptuNo = clean(fields.posPtuNo);
  const ptuIssued = clean(fields.posPtuDateIssued);
  const ptuValid = clean(fields.posPtuValidUntil);
  const min = clean(fields.machineIdNo);
  const serialNo = clean(fields.posSerialNo);

  if (supplierName) lines.push(`POS Supplier: ${supplierName}`);
  if (supplierAddress) lines.push(`Supplier Address: ${supplierAddress}`);
  if (supplierTin) lines.push(`Supplier TIN: ${supplierTin}`);
  if (accreditationNo) lines.push(`Accreditation No.: ${accreditationNo}`);
  if (accreditationIssued) lines.push(`Accred. Date Issued: ${accreditationIssued}`);
  if (accreditationValid) lines.push(`Accred. Valid Until: ${accreditationValid}`);
  if (ptuNo) lines.push(`PTU No.: ${ptuNo}`);
  if (ptuIssued) lines.push(`PTU Date Issued: ${ptuIssued}`);
  if (ptuValid) lines.push(`PTU Valid Until: ${ptuValid}`);
  if (min) lines.push(`MIN: ${min}`);
  if (serialNo) lines.push(`S/N: ${serialNo}`);

  return lines;
}

/**
 * Evaluates missing or expired Philippine BIR POS receipt compliance details for non-blocking alerts
 * inside Tax & compliance settings. Never blocks POS checkout.
 */
export function getPhPosComplianceAlert(
  profile: BusinessTaxProfile,
  todayIso: string = new Date().toISOString().slice(0, 10),
): {
  hasAlert: boolean;
  missingFields: string[];
  expiredWarnings: string[];
  bannerMessage: string | null;
} {
  if (profile.countryCode !== "PH") {
    return {
      hasAlert: false,
      missingFields: [],
      expiredWarnings: [],
      bannerMessage: null,
    };
  }

  const inv = profile.invoiceTemplateConfig;
  const missing: string[] = [];
  if (!inv?.posPtuNo?.trim()) missing.push("PTU Number");
  if (!inv?.posPtuDateIssued?.trim()) missing.push("PTU Date Issued");
  if (!inv?.posPtuValidUntil?.trim()) missing.push("PTU Valid Until");
  if (!inv?.machineIdNo?.trim()) missing.push("Machine Identification Number (MIN)");
  if (!inv?.posSupplierName?.trim()) missing.push("POS Supplier Name");
  if (!inv?.posSupplierAddress?.trim()) missing.push("Supplier Address");
  if (!inv?.posSupplierTin?.trim()) missing.push("Supplier TIN");
  if (!inv?.posAccreditationNo?.trim()) missing.push("Accreditation Number");
  if (!inv?.posAccreditationDateIssued?.trim()) missing.push("Accreditation Date Issued");
  if (!inv?.posAccreditationValidUntil?.trim()) missing.push("Accreditation Valid Until");

  const expiredWarnings: string[] = [];
  const ptuValid = inv?.posPtuValidUntil?.trim();
  if (ptuValid && ptuValid < todayIso) {
    expiredWarnings.push(`PTU Valid Until (${ptuValid}) has expired`);
  }
  const accredValid = inv?.posAccreditationValidUntil?.trim();
  if (accredValid && accredValid < todayIso) {
    expiredWarnings.push(`Supplier Accreditation Valid Until (${accredValid}) has expired`);
  }

  const parts: string[] = [];
  if (missing.length > 0) {
    parts.push(
      `Missing for BIR POS receipts: ${missing.join(", ")}. Empty fields are omitted cleanly on printed and emailed receipts.`,
    );
  }
  if (expiredWarnings.length > 0) {
    parts.push(`Expired dates: ${expiredWarnings.join("; ")}.`);
  }

  return {
    hasAlert: missing.length > 0 || expiredWarnings.length > 0,
    missingFields: missing,
    expiredWarnings,
    bannerMessage: parts.length > 0 ? parts.join(" ") : null,
  };
}

export function resolveTaxStatusLabel(
  countryCode?: CountryCode | string | null,
  taxStatus?: string | null,
): string | undefined {
  const status = taxStatus?.trim();
  if (!status) return undefined;
  const pack = getCountryPack((countryCode || "PH") as CountryCode);
  const found = pack.statuses.find((s) => s.value === status);
  if (found?.label?.trim()) return found.label.trim();
  if (status === "non_gst") return "Non-GST";
  if (status === "non_vat") return "Non-VAT";
  return status
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Gst|Vat|Tin|Ein)\b/g, (m) => m.toUpperCase());
}

function uniqueCodes(codes: Array<string | null | undefined>): string | undefined {
  const uniq = Array.from(new Set(codes.map((c) => (c ?? "").trim()).filter((c) => c.length > 0)));
  return uniq.length > 0 ? uniq.join(", ") : undefined;
}

export function clampReceiptFooter(footer?: string | null): string {
  return (footer ?? "").slice(0, RECEIPT_FOOTER_MAX_LENGTH);
}

/**
 * Resolves the required legal fields missing for the selected country pack & tax status.
 * Used for warning banners in Shop & receipt while keeping POS checkout unblocked.
 */
export function getMissingRequiredLegalFieldsForPack(profile: BusinessTaxProfile): {
  missingFields: string[];
  primaryMissingField: string | null;
  bannerMessage: string | null;
} {
  const pack = getCountryPack(profile.countryCode);
  const missing: string[] = [];

  if (pack.countryCode === "PH") {
    if (!profile.tin?.trim()) {
      missing.push("TIN");
    }
  } else if (pack.countryCode === "SG") {
    if (!profile.sg?.uen?.trim()) {
      missing.push("UEN");
    }
    if (profile.taxStatus === "gst_registered" && !profile.sg?.gstRegistrationNumber?.trim()) {
      missing.push("GST number");
    }
  } else if (pack.countryCode === "US") {
    if (profile.taxStatus === "sales_tax_registered" && !profile.us?.ein?.trim()) {
      missing.push("EIN");
    }
  } else {
    if (profile.taxStatus === "vat_registered" && !profile.other?.vatGstNumber?.trim()) {
      missing.push("VAT/GST number");
    }
  }

  if (pack.invoiceRequirements.requiresRegisteredAddress && !profile.registeredAddress?.trim()) {
    missing.push("registered address");
  }

  if (missing.length === 0) {
    return { missingFields: [], primaryMissingField: null, bannerMessage: null };
  }

  const primary = missing[0];
  const joined =
    missing.length === 1
      ? missing[0]
      : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;

  return {
    missingFields: missing,
    primaryMissingField: primary,
    bannerMessage: `Add your ${joined} in Tax settings before you can post invoices.`,
  };
}

/**
 * Returns formatted tax ID entries appropriate for the active country pack and status.
 */
export function formatTaxIdEntriesForReceipt(
  profile: BusinessTaxProfile,
): ThermalReceiptTaxIdEntry[] {
  const entries: ThermalReceiptTaxIdEntry[] = [];

  if (profile.countryCode === "PH") {
    const tin = profile.tin?.trim() ?? "";
    const branch = profile.tinBranchCode?.trim() ?? "";
    if (tin) {
      const tinLabel =
        profile.taxStatus === "vat_registered"
          ? "VAT Reg TIN"
          : profile.taxStatus === "exempt"
            ? "VAT-Exempt TIN"
            : "Non-VAT TIN";
      entries.push({
        label: tinLabel,
        value: branch ? `${tin}-${branch}` : tin,
      });
    }
    if (profile.eisConfig?.casPermitNumber?.trim()) {
      entries.push({
        label: "CAS / AC No.",
        value: profile.eisConfig.casPermitNumber.trim(),
      });
    }
    return entries;
  }

  if (profile.countryCode === "SG") {
    if (profile.sg?.uen?.trim()) {
      entries.push({ label: "UEN", value: profile.sg.uen.trim() });
    }
    if (profile.taxStatus === "gst_registered" && profile.sg?.gstRegistrationNumber?.trim()) {
      entries.push({ label: "GST Reg No.", value: profile.sg.gstRegistrationNumber.trim() });
    }
    return entries;
  }

  if (profile.countryCode === "US") {
    if (profile.us?.ein?.trim()) {
      entries.push({ label: "EIN", value: profile.us.ein.trim() });
    }
    if (profile.us?.homeState?.trim()) {
      entries.push({ label: "Home state", value: profile.us.homeState.trim().toUpperCase() });
    }
    return entries;
  }

  if (profile.other?.vatGstNumber?.trim()) {
    entries.push({ label: "VAT/GST No.", value: profile.other.vatGstNumber.trim() });
  }
  return entries;
}

export function getLegalDetailsSummaryForPack(profile: BusinessTaxProfile): {
  countryName: string;
  legalEntityName: string;
  registeredAddress: string;
  invoiceTitle: string;
  taxIds: ThermalReceiptTaxIdEntry[];
  requiresRegisteredAddress: boolean;
} {
  const pack = getCountryPack(profile.countryCode);
  return {
    countryName:
      profile.countryCode === "XX" && profile.other?.jurisdictionName?.trim()
        ? profile.other.jurisdictionName.trim()
        : pack.countryName,
    legalEntityName: profile.legalEntityName?.trim() ?? "",
    registeredAddress: profile.registeredAddress?.trim() ?? "",
    invoiceTitle: resolveInvoiceTitleForPack(profile),
    taxIds: formatTaxIdEntriesForReceipt(profile),
    requiresRegisteredAddress: pack.invoiceRequirements.requiresRegisteredAddress,
  };
}

/**
 * Resolves ordered address lines for printed/previewed receipts:
 * - When using registered business address: registered address only.
 * - When using a custom branch/store address: store address at top, and
 *   registered legal address underneath when required by the active pack.
 */
export function resolveReceiptAddressLines(input: {
  useRegisteredAddress: boolean;
  storeAddress?: string | null;
  registeredAddress?: string | null;
  countryCode?: CountryCode;
  pack?: CountryPackConfig;
}): string[] {
  const pack = input.pack ?? getCountryPack(input.countryCode ?? "PH");
  const registered = (input.registeredAddress ?? "").trim();
  const store = (input.storeAddress ?? "").trim();

  if (input.useRegisteredAddress) {
    return registered ? [registered] : store ? [store] : [];
  }

  const lines: string[] = [];
  if (store) {
    lines.push(store);
  }
  if (pack.invoiceRequirements.requiresRegisteredAddress && registered) {
    if (!store) {
      lines.push(registered);
    } else if (store.toLowerCase() !== registered.toLowerCase()) {
      lines.push(`Registered: ${registered}`);
    }
  }
  return lines;
}

export function buildPackReceiptTaxBreakdown(
  profile: BusinessTaxProfile,
  calc: TaxCalculationResult,
): ThermalReceiptTaxBreakdownLine[] {
  const allCodes = uniqueCodes(calc.lines.map((l) => l.taxCode));
  const vatableCodes =
    uniqueCodes(
      calc.lines
        .filter((l) => l.taxCategory !== "exempt" && l.taxCategory !== "zero_rated")
        .map((l) => l.taxCode),
    ) ?? allCodes;
  const exemptCodes =
    uniqueCodes(calc.lines.filter((l) => l.taxCategory === "exempt").map((l) => l.taxCode)) ??
    allCodes;
  const zeroCodes =
    uniqueCodes(calc.lines.filter((l) => l.taxCategory === "zero_rated").map((l) => l.taxCode)) ??
    allCodes;

  const withCode = (line: ThermalReceiptTaxBreakdownLine, code?: string) =>
    code ? { ...line, taxCode: code } : line;

  if (profile.countryCode === "PH") {
    if (profile.taxStatus === "vat_registered") {
      const lines: ThermalReceiptTaxBreakdownLine[] = [];
      if (
        calc.totals.vatableSales > 0 ||
        (calc.totals.exemptSales === 0 && calc.totals.zeroRatedSales === 0)
      ) {
        lines.push(
          withCode({ label: "VATable sales", amount: calc.totals.vatableSales }, vatableCodes),
        );
      }
      if (calc.totals.exemptSales > 0) {
        lines.push(
          withCode({ label: "VAT-exempt sales", amount: calc.totals.exemptSales }, exemptCodes),
        );
      }
      if (calc.totals.zeroRatedSales > 0) {
        lines.push(
          withCode({ label: "Zero-rated sales", amount: calc.totals.zeroRatedSales }, zeroCodes),
        );
      }
      lines.push(withCode({ label: "12% VAT", amount: calc.totals.taxAmount }, vatableCodes));
      return lines;
    }
    if (profile.taxStatus === "non_vat") {
      if (profile.eightPercentIncomeTaxOption) {
        return [withCode({ label: "Non-VAT sales (8% tax)", amount: calc.totals.total }, allCodes)];
      }
      if (calc.totals.taxAmount > 0) {
        return [
          withCode({ label: "Percentage tax (3%)", amount: calc.totals.taxAmount }, allCodes),
        ];
      }
      return [withCode({ label: "Non-VAT sales", amount: calc.totals.total }, allCodes)];
    }
    return [
      withCode(
        { label: "VAT-exempt sales", amount: calc.totals.exemptSales || calc.totals.total },
        exemptCodes,
      ),
    ];
  }

  if (profile.countryCode === "SG") {
    if (profile.taxStatus === "gst_registered") {
      const lines: ThermalReceiptTaxBreakdownLine[] = [];
      if (calc.totals.vatableSales > 0) {
        lines.push(
          withCode(
            { label: "Standard-rated supplies", amount: calc.totals.vatableSales },
            vatableCodes,
          ),
        );
      }
      if (calc.totals.exemptSales > 0) {
        lines.push(
          withCode({ label: "Exempt supplies", amount: calc.totals.exemptSales }, exemptCodes),
        );
      }
      if (calc.totals.zeroRatedSales > 0) {
        lines.push(
          withCode({ label: "Zero-rated supplies", amount: calc.totals.zeroRatedSales }, zeroCodes),
        );
      }
      lines.push(withCode({ label: "9% GST", amount: calc.totals.taxAmount }, vatableCodes));
      return lines;
    }
    return [withCode({ label: "GST (Not registered)", amount: 0 }, allCodes)];
  }

  if (profile.countryCode === "US") {
    if (profile.taxStatus === "sales_tax_registered") {
      const lines: ThermalReceiptTaxBreakdownLine[] = [];
      const stateTax = calc.totals.stateTaxAmount ?? 0;
      const localTax = calc.totals.localTaxAmount ?? 0;
      if (stateTax > 0 || localTax > 0) {
        if (stateTax > 0) {
          lines.push(withCode({ label: "State sales tax", amount: stateTax }, vatableCodes));
        }
        if (localTax > 0) {
          lines.push(withCode({ label: "Local sales tax", amount: localTax }, vatableCodes));
        }
      } else if (calc.totals.taxAmount > 0) {
        lines.push(withCode({ label: "Sales tax", amount: calc.totals.taxAmount }, vatableCodes));
      }
      return lines;
    }
    return [];
  }

  // XX (Other country generic VAT/GST)
  if (profile.taxStatus === "vat_registered") {
    const rate = calc.lines[0]?.rate ?? profile.other?.rateTable?.standard ?? 10;
    return [
      withCode({ label: "Taxable sales", amount: calc.totals.vatableSales }, vatableCodes),
      withCode({ label: `VAT/GST (${rate}%)`, amount: calc.totals.taxAmount }, vatableCodes),
    ];
  }
  return [];
}

export function buildReceiptPresentationSnapshot(input: {
  profile: BusinessTaxProfile;
  displayName: string;
  logoUrl?: string | null;
  useRegisteredAddress: boolean;
  storeAddress?: string | null;
  footerMessage?: string | null;
  currencyCode?: string;
  calculation: TaxCalculationResult;
  itemSerialNumbers?: Array<readonly string[] | undefined>;
  buyerTaxId?: string | null;
  statutoryBuyerId?: string | null;
  showVat?: boolean;
}): ReceiptPresentationSnapshot {
  const pack = getCountryPack(input.profile.countryCode);
  const currencyCode = (input.currencyCode || pack.currencyCode || "PHP").toUpperCase();
  const registeredAddress = input.profile.registeredAddress?.trim() ?? "";
  const storeAddress = (input.storeAddress ?? "").trim();
  const addressLines = resolveReceiptAddressLines({
    useRegisteredAddress: input.useRegisteredAddress,
    storeAddress,
    registeredAddress,
    pack,
  });
  const taxBreakdown = buildPackReceiptTaxBreakdown(input.profile, input.calculation);
  const showVat = input.showVat !== undefined ? input.showVat : taxBreakdown.length > 0;

  const itemTaxCodes = input.calculation.lines.map((l) => (l.taxCode ?? "").trim());
  const hasItemTaxCodes = itemTaxCodes.some(Boolean);
  const normalizedItemSerialNumbers = (input.itemSerialNumbers ?? []).map((entry) =>
    normalizeReceiptSerialNumbers(entry),
  );
  const hasItemSerialNumbers = normalizedItemSerialNumbers.some((entry) => entry.length > 0);
  const legalWording = input.profile.invoiceTemplateConfig?.legalWording?.trim() || undefined;
  const complianceLines = buildPhPosComplianceFooterLines(input.profile);
  const buyerTaxId = input.buyerTaxId?.trim() || undefined;
  const statutoryBuyerId = input.statutoryBuyerId?.trim() || undefined;

  return {
    countryCode: input.profile.countryCode,
    taxStatus: input.profile.taxStatus,
    taxStatusLabel: resolveTaxStatusLabel(input.profile.countryCode, input.profile.taxStatus),
    currencyCode,
    invoiceTitle: resolveInvoiceTitleForPack(input.profile),
    ...(legalWording ? { legalWording } : {}),
    ...(complianceLines.length > 0 ? { complianceLines } : {}),
    logoUrl: input.logoUrl ?? null,
    displayName: input.displayName.trim() || input.profile.legalEntityName.trim() || "My Shop",
    legalEntityName: input.profile.legalEntityName.trim(),
    useRegisteredAddress: input.useRegisteredAddress,
    storeAddress,
    registeredAddress,
    addressLines,
    taxIdLines: formatTaxIdEntriesForReceipt(input.profile),
    taxBreakdown,
    ...(hasItemTaxCodes ? { itemTaxCodes } : {}),
    ...(hasItemSerialNumbers ? { itemSerialNumbers: normalizedItemSerialNumbers } : {}),
    ...(buyerTaxId ? { buyerTaxId } : {}),
    ...(statutoryBuyerId ? { statutoryBuyerId } : {}),
    footerMessage: clampReceiptFooter(input.footerMessage),
    showVat,
  };
}

export function parseReceiptPresentationSnapshot(raw: unknown): ReceiptPresentationSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.displayName !== "string" && typeof obj.invoiceTitle !== "string") {
    return null;
  }
  const taxIdLines: ThermalReceiptTaxIdEntry[] = Array.isArray(obj.taxIdLines)
    ? obj.taxIdLines
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => ({
          label: String(e.label ?? "").trim(),
          value: String(e.value ?? "").trim(),
        }))
        .filter((e) => e.label && e.value)
    : [];
  const taxBreakdown: ThermalReceiptTaxBreakdownLine[] = Array.isArray(obj.taxBreakdown)
    ? obj.taxBreakdown
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => {
          const code = typeof e.taxCode === "string" && e.taxCode.trim() ? e.taxCode.trim() : "";
          return {
            label: String(e.label ?? "").trim(),
            amount: Number(e.amount ?? 0),
            ...(code ? { taxCode: code } : {}),
            ...(e.emphasis ? { emphasis: true } : {}),
          };
        })
        .filter((e) => e.label)
    : [];

  const parsedCountry = (String(obj.countryCode || "PH") as CountryCode) || "PH";
  const parsedTaxStatus =
    typeof obj.taxStatus === "string" && obj.taxStatus.trim() ? obj.taxStatus.trim() : undefined;
  const parsedTaxStatusLabel =
    typeof obj.taxStatusLabel === "string" && obj.taxStatusLabel.trim()
      ? obj.taxStatusLabel.trim()
      : resolveTaxStatusLabel(parsedCountry, parsedTaxStatus);
  const parsedItemTaxCodes = Array.isArray(obj.itemTaxCodes)
    ? obj.itemTaxCodes.map((c) => String(c ?? "").trim())
    : undefined;
  const parsedItemSerialNumbers = Array.isArray(obj.itemSerialNumbers)
    ? obj.itemSerialNumbers.map((entry) =>
        Array.isArray(entry)
          ? normalizeReceiptSerialNumbers(entry.map((s) => String(s ?? "")))
          : [],
      )
    : undefined;
  const parsedLegalWording =
    typeof obj.legalWording === "string" && obj.legalWording.trim()
      ? obj.legalWording.trim()
      : undefined;
  const parsedComplianceLines = Array.isArray(obj.complianceLines)
    ? obj.complianceLines.map((l) => String(l ?? "").trim()).filter(Boolean)
    : [];
  const parsedBuyerTaxId =
    typeof obj.buyerTaxId === "string" && obj.buyerTaxId.trim() ? obj.buyerTaxId.trim() : undefined;
  const parsedStatutoryBuyerId =
    typeof obj.statutoryBuyerId === "string" && obj.statutoryBuyerId.trim()
      ? obj.statutoryBuyerId.trim()
      : undefined;

  return {
    countryCode: parsedCountry,
    ...(parsedTaxStatus ? { taxStatus: parsedTaxStatus } : {}),
    ...(parsedTaxStatusLabel ? { taxStatusLabel: parsedTaxStatusLabel } : {}),
    currencyCode: String(obj.currencyCode || "PHP").toUpperCase(),
    invoiceTitle: String(obj.invoiceTitle || "Invoice"),
    ...(parsedLegalWording ? { legalWording: parsedLegalWording } : {}),
    ...(parsedComplianceLines.length > 0 ? { complianceLines: parsedComplianceLines } : {}),
    logoUrl: typeof obj.logoUrl === "string" && obj.logoUrl.trim() ? obj.logoUrl : null,
    displayName: String(obj.displayName || "My Shop"),
    legalEntityName: String(obj.legalEntityName || ""),
    useRegisteredAddress: obj.useRegisteredAddress !== false,
    storeAddress: String(obj.storeAddress || ""),
    registeredAddress: String(obj.registeredAddress || ""),
    addressLines: Array.isArray(obj.addressLines)
      ? obj.addressLines.map((l) => String(l ?? "").trim()).filter(Boolean)
      : [],
    taxIdLines,
    taxBreakdown,
    ...(parsedItemTaxCodes && parsedItemTaxCodes.some(Boolean)
      ? { itemTaxCodes: parsedItemTaxCodes }
      : {}),
    ...(parsedItemSerialNumbers && parsedItemSerialNumbers.some((entry) => entry.length > 0)
      ? { itemSerialNumbers: parsedItemSerialNumbers }
      : {}),
    ...(parsedBuyerTaxId ? { buyerTaxId: parsedBuyerTaxId } : {}),
    ...(parsedStatutoryBuyerId ? { statutoryBuyerId: parsedStatutoryBuyerId } : {}),
    footerMessage: clampReceiptFooter(
      typeof obj.footerMessage === "string" ? obj.footerMessage : "",
    ),
    showVat: obj.showVat !== false,
  };
}

/**
 * Computes a live receipt preview using the exact same sample sale model as Tax settings
 * ("Test a sample sale": 1 × 1,120) and the active country pack's calculation engine.
 */
export function buildSampleSaleReceiptPayload(input: {
  profile: BusinessTaxProfile;
  regimes?: TaxRegime[];
  rules?: TaxRule[];
  withholdingCategories?: WithholdingCategory[];
  businessTaxCodes?: BusinessTaxCode[];
  overrides?: TaxOverride[];
  displayName: string;
  logoUrl?: string | null;
  useRegisteredAddress: boolean;
  storeAddress?: string | null;
  footerMessage?: string | null;
  currencyCode?: string;
  unitPrice?: number;
  quantity?: number;
  itemName?: string;
  customerName?: string;
  receiptNo?: string;
  showVat?: boolean;
  timezone?: string;
}): {
  payload: ThermalReceiptPayload;
  presentation: ReceiptPresentationSnapshot;
  calculation: TaxCalculationResult;
} {
  const pack = getCountryPack(input.profile.countryCode);
  const rules = input.rules ?? SEEDED_RULES;
  const regimes = input.regimes ?? SEEDED_REGIMES;
  const withholdingCategories = input.withholdingCategories ?? SEEDED_WITHHOLDING_CATEGORIES;
  const businessTaxCodes =
    input.businessTaxCodes && input.businessTaxCodes.length > 0
      ? input.businessTaxCodes
      : buildPackTaxCodesForProfile(input.profile, [], rules, regimes);

  const qty = Math.max(1, Number(input.quantity ?? SAMPLE_SALE_DEFAULT_QTY) || 1);
  const unitPrice = Math.max(0, Number(input.unitPrice ?? SAMPLE_SALE_DEFAULT_UNIT_PRICE) || 0);
  const itemName = input.itemName?.trim() || SAMPLE_SALE_ITEM_NAME;

  const ctx: TaxCalculationContext = {
    businessId: input.profile.businessId,
    documentType: "pos_sale",
    documentDate: new Date().toISOString().slice(0, 10),
    scope: "sales",
    customerName: input.customerName ?? SAMPLE_SALE_CUSTOMER_NAME,
    shipToState: input.profile.us?.homeState ?? null,
    profile: input.profile,
    countryPack: pack,
    regimes,
    rules,
    withholdingCategories,
    businessTaxCodes,
    overrides: input.overrides ?? [],
  };

  const lines: TaxCalculationLineInput[] = [
    {
      lineId: "sample-1",
      description: itemName,
      quantity: qty,
      unitPrice,
    },
  ];

  const provider = getTaxProviderForCountry(input.profile.countryCode);
  const calculation = provider.calculateTax(ctx, lines);
  const currencyCode = (input.currencyCode || pack.currencyCode || "PHP").toUpperCase();

  const presentation = buildReceiptPresentationSnapshot({
    profile: input.profile,
    displayName: input.displayName,
    logoUrl: input.logoUrl,
    useRegisteredAddress: input.useRegisteredAddress,
    storeAddress: input.storeAddress,
    footerMessage: input.footerMessage,
    currencyCode,
    calculation,
    showVat: input.showVat,
  });

  const prefix = input.profile.numberSeriesConfig?.salesInvoicePrefix || pack.defaultSalesPrefix;
  const normalizedPrefix = /[-/]$/.test(prefix) ? prefix : `${prefix}-`;
  const receiptNo = input.receiptNo || `${normalizedPrefix}000001`;

  const payload: ThermalReceiptPayload = {
    receiptNo,
    countryCode: presentation.countryCode,
    taxStatus: presentation.taxStatus,
    taxStatusLabel: presentation.taxStatusLabel,
    isVatRegistered:
      presentation.countryCode === "PH" || presentation.countryCode === "XX"
        ? presentation.taxStatus === "vat_registered"
        : undefined,
    invoiceTitle: presentation.invoiceTitle,
    legalWording: presentation.legalWording,
    complianceLines: presentation.complianceLines,
    shopName: presentation.displayName,
    legalEntityName: presentation.legalEntityName || undefined,
    shopAddress: presentation.addressLines[0],
    addressLines: presentation.addressLines,
    tin: presentation.taxIdLines[0]?.value,
    taxIdLines: presentation.taxIdLines,
    taxBreakdown: presentation.showVat ? presentation.taxBreakdown : [],
    logoUrl: presentation.logoUrl,
    createdAt: new Date().toISOString(),
    timezone: input.timezone?.trim() || pack.timezone || undefined,
    timeLabel:
      formatExactReceiptDateTime(
        new Date(),
        input.timezone?.trim() || pack.timezone || undefined,
      ) || "Sample preview",
    cashierName: "Cashier",
    customerName: input.customerName ?? SAMPLE_SALE_CUSTOMER_NAME,
    paymentMethod: "Cash",
    items: [
      {
        name: itemName,
        qty,
        price: unitPrice,
        taxCode: calculation.lines[0]?.taxCode?.trim() || undefined,
      },
    ],
    subtotal: calculation.totals.gross,
    discountAmount: calculation.totals.regularDiscount + calculation.totals.statutoryDiscount,
    total: calculation.totals.total,
    currencyCode,
    showVat: presentation.showVat,
    footer: presentation.footerMessage || undefined,
  };

  return { payload, presentation, calculation };
}

export type ReceiptSaleSource = {
  id: string;
  receiptNo: string;
  createdAt: string;
  timezone?: string;
  timeLabel?: string;
  cashierName?: string;
  customerName?: string;
  buyerTaxId?: string;
  method: string;
  paymentBreakdown?: Array<{ method: string; amount: number; reference?: string }>;
  items: Array<{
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
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  gcashRef?: string;
  walletAccountName?: string;
  orderType?: OrderFulfillmentType;
  orderTypeLabel?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
  tax?: number;
  vatableAmount?: number;
  vatAmount?: number;
  vatExemptAmount?: number;
  zeroRatedAmount?: number;
  nonVatAmount?: number;
  receiptSnapshot?: ReceiptPresentationSnapshot | null;
};

export type ReceiptShopFallback = {
  shopName: string;
  logoUrl?: string | null;
  address?: string;
  useRegisteredAddress?: boolean;
  customAddress?: string;
  tin?: string;
  phone?: string;
  email?: string;
  footer?: string;
  currencyCode?: string;
  timezone?: string;
  showVat?: boolean;
  countryCode?: CountryCode;
  taxStatus?: string;
  vatRegistered?: boolean;
  eightPercentIncomeTaxOption?: boolean;
};

function resolveReceiptItemSerialNumbers(
  item: ReceiptSaleSource["items"][number],
  frozenSerials: readonly string[] | undefined,
  serialLookupById?: ReadonlyMap<string, string> | Record<string, string>,
): string[] | undefined {
  const explicit = normalizeReceiptSerialNumbers(item.serialNumbers);
  if (explicit.length > 0) return explicit;
  const fromFrozen = normalizeReceiptSerialNumbers(frozenSerials);
  if (fromFrozen.length > 0) return fromFrozen;
  if (Array.isArray(item.serialIds) && item.serialIds.length > 0 && serialLookupById) {
    const resolved = item.serialIds
      .map((id) =>
        serialLookupById instanceof Map ||
        ("get" in serialLookupById && typeof serialLookupById.get === "function")
          ? (serialLookupById as ReadonlyMap<string, string>).get(id)
          : (serialLookupById as Record<string, string>)[id],
      )
      .filter((sn): sn is string => typeof sn === "string" && sn.trim().length > 0);
    const normalized = normalizeReceiptSerialNumbers(resolved);
    if (normalized.length > 0) return normalized;
  }
  return undefined;
}

/**
 * Builds a ThermalReceiptPayload for printing, email, POS view, or historical reprints.
 * Always prefers the frozen ReceiptPresentationSnapshot stored at posting time so later edits
 * to Shop or Tax settings never mutate past receipts.
 */
export function buildThermalReceiptPayloadFromSaleAndSnapshots(input: {
  sale: ReceiptSaleSource;
  snapshot?: {
    receiptPresentation?: unknown;
    invoiceTitle?: string;
    countryCode?: CountryCode;
    currencyCode?: string;
    vatableSales?: number;
    vatExemptSales?: number;
    zeroRatedSales?: number;
    outputVat?: number;
    percentageTax3?: number;
    stateTax?: number;
    localTax?: number;
    taxStatus?: string;
    eightPercentIncomeTaxOption?: boolean;
  } | null;
  activeProfile?: BusinessTaxProfile | null;
  shopFallback: ReceiptShopFallback;
  serialLookupById?: ReadonlyMap<string, string> | Record<string, string>;
}): ThermalReceiptPayload {
  const { sale, snapshot, activeProfile, shopFallback, serialLookupById } = input;
  const resolvedTimezone = sale.timezone?.trim() || shopFallback.timezone?.trim() || undefined;
  const exactTimeLabel =
    formatExactReceiptDateTime(sale.createdAt, resolvedTimezone) || sale.timeLabel;
  const frozen =
    sale.receiptSnapshot ?? parseReceiptPresentationSnapshot(snapshot?.receiptPresentation);

  const resolvedOrderTypeLabel =
    sale.orderTypeLabel ??
    getOrderFulfillmentLabel(sale.orderType) ??
    (sale.tableLabel ? "Dine-in" : undefined);

  if (frozen) {
    const frozenTaxStatus = frozen.taxStatus ?? snapshot?.taxStatus ?? undefined;
    const frozenTaxStatusLabel =
      frozen.taxStatusLabel ?? resolveTaxStatusLabel(frozen.countryCode, frozenTaxStatus);
    const frozenHasNonVatSignal =
      /non[\s-]*vat|exempt/i.test(frozenTaxStatusLabel ?? "") ||
      /non[\s-]*vat|exempt/i.test(frozen.invoiceTitle ?? "") ||
      frozen.taxIdLines.some((entry) => /non[\s-]*vat|exempt/i.test(entry.label ?? ""));
    const frozenIsVatRegistered =
      frozen.countryCode === "PH" || frozen.countryCode === "XX"
        ? frozenHasNonVatSignal
          ? false
          : frozenTaxStatus === "vat_registered"
            ? true
            : frozenTaxStatus
              ? false
              : shopFallback.vatRegistered
        : undefined;
    const effectiveShowVat = frozen.showVat;
    return {
      receiptNo: sale.receiptNo,
      countryCode: frozen.countryCode,
      taxStatus: frozenTaxStatus,
      taxStatusLabel: frozenTaxStatusLabel,
      isVatRegistered: frozenIsVatRegistered,
      invoiceTitle: frozen.invoiceTitle,
      legalWording: frozen.legalWording || undefined,
      complianceLines: frozen.complianceLines?.length ? frozen.complianceLines : undefined,
      shopName: frozen.displayName,
      legalEntityName: frozen.legalEntityName || undefined,
      shopAddress: frozen.addressLines[0],
      addressLines: frozen.addressLines,
      shopPhone: shopFallback.phone || undefined,
      shopEmail: shopFallback.email || undefined,
      tin: frozen.taxIdLines[0]?.value,
      taxIdLines: frozen.taxIdLines,
      taxBreakdown: effectiveShowVat ? frozen.taxBreakdown : [],
      logoUrl: frozen.logoUrl,
      createdAt: sale.createdAt,
      timezone: resolvedTimezone,
      timeLabel: exactTimeLabel,
      cashierName: sale.cashierName,
      customerName: sale.customerName,
      buyerTaxId: sale.buyerTaxId?.trim() || frozen.buyerTaxId || undefined,
      orderTypeLabel: resolvedOrderTypeLabel,
      tableLabel: sale.tableLabel,
      fulfillmentNote: sale.fulfillmentNote,
      paymentMethod: formatPaymentMethodSummaryLabel(
        sale.method,
        sale.paymentBreakdown as SalePaymentBreakdownEntry[] | undefined,
        sale.walletAccountName,
      ),
      ...(sale.paymentBreakdown && sale.paymentBreakdown.length > 0
        ? { paymentBreakdown: sale.paymentBreakdown }
        : {}),
      items: sale.items.map((item, idx) => {
        const serialNumbers = resolveReceiptItemSerialNumbers(
          item,
          frozen.itemSerialNumbers?.[idx],
          serialLookupById,
        );
        return {
          name: item.name,
          qty: item.qty,
          price: item.price,
          note: item.note,
          taxCode: item.taxCode?.trim() || frozen.itemTaxCodes?.[idx]?.trim() || undefined,
          ...(serialNumbers ? { serialNumbers } : {}),
        };
      }),
      subtotal: sale.subtotal,
      discountLabel: sale.discountLabel,
      discountAmount: sale.discountAmount,
      discountIdNumber: sale.discountIdNumber?.trim() || frozen.statutoryBuyerId || undefined,
      total: sale.total,
      cashGiven: sale.cashGiven,
      changeGiven: sale.changeGiven,
      gcashRef: sale.gcashRef,
      currencyCode: frozen.currencyCode || shopFallback.currencyCode || "PHP",
      showVat: effectiveShowVat,
      footer: frozen.footerMessage || undefined,
    };
  }

  // Fallback for older sales recorded before receiptPresentation snapshotting
  const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const profile = activeProfile ?? null;
  const countryCode: CountryCode =
    snapshot?.countryCode ?? profile?.countryCode ?? shopFallback.countryCode ?? "PH";
  const pack = getCountryPack(countryCode);
  const currencyCode =
    snapshot?.currencyCode || shopFallback.currencyCode || pack.currencyCode || "PHP";
  const useRegisteredAddress = shopFallback.useRegisteredAddress !== false;
  const registeredAddress = profile?.registeredAddress || shopFallback.address || "";
  const storeAddress = shopFallback.customAddress || shopFallback.address || "";
  const addressLines = resolveReceiptAddressLines({
    useRegisteredAddress,
    storeAddress,
    registeredAddress,
    pack,
  });

  const cleanFallbackTaxStatus = shopFallback.taxStatus?.trim() || undefined;
  const explicitTaxStatus =
    snapshot?.taxStatus?.trim() || profile?.taxStatus || cleanFallbackTaxStatus;
  const hasExplicitNonVatSaleColumns =
    countryCode === "PH" &&
    Number(sale.nonVatAmount ?? 0) > 0 &&
    Number(sale.vatableAmount ?? 0) === 0 &&
    Number(sale.vatAmount ?? 0) === 0;
  const hasExplicitExemptSaleColumns =
    countryCode === "PH" &&
    Number(sale.vatExemptAmount ?? 0) > 0 &&
    Number(sale.vatableAmount ?? 0) === 0 &&
    Number(sale.vatAmount ?? 0) === 0;
  const inferredFromSaleColumns =
    countryCode === "PH" && !explicitTaxStatus
      ? hasExplicitNonVatSaleColumns
        ? "non_vat"
        : hasExplicitExemptSaleColumns
          ? "exempt"
          : undefined
      : undefined;
  const inferredFromShopFlag =
    !explicitTaxStatus && !inferredFromSaleColumns && shopFallback.vatRegistered !== undefined
      ? shopFallback.vatRegistered
        ? countryCode === "SG"
          ? "gst_registered"
          : countryCode === "US"
            ? "sales_tax_registered"
            : "vat_registered"
        : countryCode === "PH"
          ? "non_vat"
          : countryCode === "SG"
            ? "non_gst"
            : countryCode === "US"
              ? "not_collecting"
              : "not_registered"
      : undefined;
  const fallbackTaxStatus = explicitTaxStatus ?? inferredFromSaleColumns ?? inferredFromShopFlag;
  const fallbackTaxStatusLabel = resolveTaxStatusLabel(countryCode, fallbackTaxStatus);
  const fallbackIsVatRegistered =
    countryCode === "PH" || countryCode === "XX"
      ? fallbackTaxStatus === "vat_registered"
        ? true
        : fallbackTaxStatus
          ? false
          : shopFallback.vatRegistered
      : undefined;

  const fallbackTinLabel =
    countryCode === "PH"
      ? fallbackTaxStatus === "non_vat" || shopFallback.vatRegistered === false
        ? "Non-VAT TIN"
        : fallbackTaxStatus === "exempt"
          ? "VAT-Exempt TIN"
          : fallbackTaxStatus === "vat_registered"
            ? "VAT Reg TIN"
            : "TIN"
      : pack.taxIdLabel;
  const taxIdLines = profile
    ? formatTaxIdEntriesForReceipt(profile)
    : shopFallback.tin?.trim()
      ? [{ label: fallbackTinLabel, value: shopFallback.tin.trim() }]
      : [];
  const invoiceTitle =
    snapshot?.invoiceTitle || (profile ? resolveInvoiceTitleForPack(profile) : undefined);

  let taxBreakdown: ThermalReceiptTaxBreakdownLine[] | undefined;
  if (snapshot && snapshot.countryCode) {
    if (snapshot.countryCode === "PH") {
      if (snapshot.taxStatus === "vat_registered") {
        taxBreakdown = [
          { label: "VATable sales", amount: snapshot.vatableSales ?? 0 },
          ...(snapshot.vatExemptSales
            ? [{ label: "VAT-exempt sales", amount: snapshot.vatExemptSales }]
            : []),
          ...(snapshot.zeroRatedSales
            ? [{ label: "Zero-rated sales", amount: snapshot.zeroRatedSales }]
            : []),
          { label: "12% VAT", amount: snapshot.outputVat ?? 0 },
        ];
      } else if (snapshot.taxStatus === "non_vat") {
        const nonVatBase = round2(
          Number(sale.nonVatAmount ?? 0) > 0 ? Number(sale.nonVatAmount) : sale.total,
        );
        taxBreakdown = snapshot.eightPercentIncomeTaxOption
          ? [{ label: "Non-VAT sales (8% tax)", amount: nonVatBase, taxCode: "NVEX" }]
          : snapshot.percentageTax3
            ? [{ label: "Percentage tax (3%)", amount: snapshot.percentageTax3, taxCode: "PT3" }]
            : [{ label: "Non-VAT sales", amount: nonVatBase }];
      } else {
        taxBreakdown = [
          { label: "VAT-exempt sales", amount: snapshot.vatExemptSales ?? sale.total },
        ];
      }
    } else if (snapshot.countryCode === "SG") {
      taxBreakdown =
        snapshot.taxStatus === "gst_registered"
          ? [
              { label: "Standard-rated supplies", amount: snapshot.vatableSales ?? 0 },
              { label: "9% GST", amount: snapshot.outputVat ?? 0 },
            ]
          : [{ label: "GST (Not registered)", amount: 0 }];
    } else if (snapshot.countryCode === "US") {
      taxBreakdown = [
        ...(snapshot.stateTax ? [{ label: "State sales tax", amount: snapshot.stateTax }] : []),
        ...(snapshot.localTax ? [{ label: "Local sales tax", amount: snapshot.localTax }] : []),
      ];
    } else if (snapshot.outputVat) {
      taxBreakdown = [
        { label: "Taxable sales", amount: snapshot.vatableSales ?? 0 },
        { label: "VAT/GST", amount: snapshot.outputVat },
      ];
    }
  } else if (countryCode === "PH") {
    if (fallbackTaxStatus === "non_vat") {
      const useEightPct = Boolean(
        snapshot?.eightPercentIncomeTaxOption ??
        profile?.eightPercentIncomeTaxOption ??
        shopFallback.eightPercentIncomeTaxOption,
      );
      const nonVatBase = round2(
        Number(sale.nonVatAmount ?? 0) > 0 ? Number(sale.nonVatAmount) : sale.total,
      );
      if (useEightPct) {
        taxBreakdown = [{ label: "Non-VAT sales (8% tax)", amount: nonVatBase, taxCode: "NVEX" }];
      } else if (Number(sale.tax ?? 0) > 0) {
        taxBreakdown = [
          { label: "Percentage tax (3%)", amount: round2(Number(sale.tax)), taxCode: "PT3" },
        ];
      } else {
        taxBreakdown = [{ label: "Non-VAT sales", amount: nonVatBase }];
      }
    } else if (fallbackTaxStatus === "exempt") {
      const exemptBase = round2(
        Number(sale.vatExemptAmount ?? 0) > 0 ? Number(sale.vatExemptAmount) : sale.total,
      );
      taxBreakdown = [{ label: "VAT-exempt sales", amount: exemptBase, taxCode: "VATEX" }];
    } else if (
      fallbackTaxStatus === "vat_registered" &&
      fallbackIsVatRegistered === true &&
      !hasExplicitNonVatSaleColumns
    ) {
      const hasSaleVatColumns =
        Number(sale.vatableAmount ?? 0) > 0 ||
        Number(sale.vatAmount ?? 0) > 0 ||
        Number(sale.vatExemptAmount ?? 0) > 0 ||
        Number(sale.zeroRatedAmount ?? 0) > 0;
      if (hasSaleVatColumns) {
        const vatable = round2(Number(sale.vatableAmount ?? 0));
        const exempt = round2(Number(sale.vatExemptAmount ?? 0));
        const zero = round2(Number(sale.zeroRatedAmount ?? 0));
        const vatAmt = round2(Number(sale.vatAmount ?? 0));
        taxBreakdown = [
          ...(vatable > 0 || (exempt === 0 && zero === 0)
            ? [{ label: "VATable sales", amount: vatable }]
            : []),
          ...(exempt > 0 ? [{ label: "VAT-exempt sales", amount: exempt }] : []),
          ...(zero > 0 ? [{ label: "Zero-rated sales", amount: zero }] : []),
          { label: "12% VAT", amount: vatAmt },
        ];
      } else {
        const vatable = round2(sale.total / 1.12);
        const vatAmt = round2(sale.total - vatable);
        taxBreakdown = [
          { label: "VATable sales", amount: vatable },
          { label: "12% VAT", amount: vatAmt },
        ];
      }
    }
  } else if (countryCode === "SG") {
    if (fallbackTaxStatus && fallbackTaxStatus !== "gst_registered") {
      taxBreakdown = [{ label: "GST (Not registered)", amount: 0, taxCode: "OS" }];
    }
  }

  const resolvedShowVat =
    shopFallback.showVat !== undefined
      ? shopFallback.showVat
      : taxBreakdown !== undefined
        ? taxBreakdown.length > 0
        : false;

  const fallbackComplianceLines =
    countryCode === "PH" && profile ? buildPhPosComplianceFooterLines(profile) : [];

  return {
    receiptNo: sale.receiptNo,
    countryCode,
    taxStatus: fallbackTaxStatus,
    taxStatusLabel: fallbackTaxStatusLabel,
    isVatRegistered: fallbackIsVatRegistered,
    invoiceTitle,
    legalWording: profile?.invoiceTemplateConfig?.legalWording?.trim() || undefined,
    ...(fallbackComplianceLines.length > 0 ? { complianceLines: fallbackComplianceLines } : {}),
    shopName: shopFallback.shopName || "My Shop",
    legalEntityName: profile?.legalEntityName?.trim() || undefined,
    shopAddress: addressLines[0],
    addressLines,
    shopPhone: shopFallback.phone || undefined,
    shopEmail: shopFallback.email || undefined,
    tin: taxIdLines[0]?.value || shopFallback.tin || undefined,
    taxIdLines,
    taxBreakdown: resolvedShowVat ? taxBreakdown : [],
    logoUrl: shopFallback.logoUrl,
    createdAt: sale.createdAt,
    timezone: resolvedTimezone,
    timeLabel: exactTimeLabel,
    cashierName: sale.cashierName,
    customerName: sale.customerName,
    buyerTaxId: sale.buyerTaxId?.trim() || undefined,
    orderTypeLabel: resolvedOrderTypeLabel,
    tableLabel: sale.tableLabel,
    fulfillmentNote: sale.fulfillmentNote,
    paymentMethod: formatPaymentMethodSummaryLabel(
      sale.method,
      sale.paymentBreakdown as SalePaymentBreakdownEntry[] | undefined,
      sale.walletAccountName,
    ),
    ...(sale.paymentBreakdown && sale.paymentBreakdown.length > 0
      ? { paymentBreakdown: sale.paymentBreakdown }
      : {}),
    items: sale.items.map((item) => {
      const serialNumbers = resolveReceiptItemSerialNumbers(item, undefined, serialLookupById);
      return {
        name: item.name,
        qty: item.qty,
        price: item.price,
        note: item.note,
        taxCode: item.taxCode?.trim() || undefined,
        ...(serialNumbers ? { serialNumbers } : {}),
      };
    }),
    subtotal: sale.subtotal,
    discountLabel: sale.discountLabel,
    discountAmount: sale.discountAmount,
    discountIdNumber: sale.discountIdNumber,
    total: sale.total,
    cashGiven: sale.cashGiven,
    changeGiven: sale.changeGiven,
    gcashRef: sale.gcashRef,
    currencyCode,
    showVat: resolvedShowVat,
    footer: clampReceiptFooter(shopFallback.footer) || undefined,
  };
}

/**
 * Safely copies legacy Shop & receipt TIN and address into empty Tax profile fields
 * without ever overwriting existing Tax settings values.
 */
export function migrateLegacyShopFieldsToTaxProfile(
  profile: BusinessTaxProfile,
  legacy: { tin?: string | null; address?: string | null },
): {
  migrated: boolean;
  copiedTin: boolean;
  copiedAddress: boolean;
  nextProfile: BusinessTaxProfile;
} {
  const legacyTin = (legacy.tin ?? "").trim();
  const legacyAddr = (legacy.address ?? "").trim();

  const shouldCopyTin = profile.countryCode === "PH" && !profile.tin?.trim() && Boolean(legacyTin);
  const shouldCopyAddress = !profile.registeredAddress?.trim() && Boolean(legacyAddr);

  if (!shouldCopyTin && !shouldCopyAddress) {
    return {
      migrated: false,
      copiedTin: false,
      copiedAddress: false,
      nextProfile: profile,
    };
  }

  return {
    migrated: true,
    copiedTin: shouldCopyTin,
    copiedAddress: shouldCopyAddress,
    nextProfile: {
      ...profile,
      ...(shouldCopyTin ? { tin: legacyTin } : {}),
      ...(shouldCopyAddress ? { registeredAddress: legacyAddr } : {}),
    },
  };
}

export function formatReceiptPaperMoney(amount: number, currencyCode = "PHP"): string {
  const code = (currencyCode || "PHP").toUpperCase();
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sym = getCurrencySymbol(code);
  if (/^[A-Z]{2,}$/.test(sym)) return `${sym} ${formatted}`;
  return `${sym}${formatted}`;
}
