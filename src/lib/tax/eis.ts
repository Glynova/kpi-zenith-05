import { formatManilaTimestamp, round2 } from "./engine";
import type { BusinessTaxProfile, CountryCode } from "./types";

export type BirEisInvoicePayload = {
  schemaVersion: "BIR-EIS-JSON-v1";
  complianceNotice: string;
  seller: {
    tin: string;
    branchCode: string;
    registeredName: string;
    registeredAddress: string;
    ptiPermitNo: string;
    casPermitNo: string;
  };
  document: {
    documentType: string;
    invoiceNumber: string;
    issueTimestampManila: string;
    currency: string;
  };
  buyer: {
    name: string;
    tin: string | null;
    address: string | null;
    statutoryId: string | null;
  };
  taxSummary: {
    vatableSales: number;
    vatAmount: number;
    vatExemptSales: number;
    zeroRatedSales: number;
    statutoryDiscount: number;
    withholdingTax: number;
    netPayable: number;
  };
  items: Array<{
    lineNumber: number;
    description: string;
    quantity: number;
    unitPrice: number;
    taxCode: string;
    taxRate: number;
    taxAmount: number;
    lineTotal: number;
  }>;
};

export type EisTransmissionRecord = {
  id: string;
  businessId: string;
  documentType: string;
  documentId: string;
  documentNumber: string;
  adapterKey: "ph_bir_eis" | "peppol_stub" | "none";
  payloadJson: Record<string, unknown>;
  status: "queued" | "transmitting" | "accepted" | "rejected" | "failed" | "disabled";
  attemptCount: number;
  lastError?: string | null;
  externalReferenceId?: string | null;
  nextRetryAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EisMappingInput = {
  documentType: string;
  documentId: string;
  documentNumber: string;
  issuedAtIso: string;
  currencyCode: string;
  buyerName: string;
  buyerTin?: string | null;
  buyerAddress?: string | null;
  statutoryId?: string | null;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  statutoryDiscount: number;
  withholdingTax: number;
  total: number;
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    taxCode: string;
    taxRate: number;
    taxAmount: number;
    lineTotal: number;
  }>;
};

export function mapSaleToBirEisJson(
  profile: BusinessTaxProfile,
  input: EisMappingInput,
): BirEisInvoicePayload {
  return {
    schemaVersion: "BIR-EIS-JSON-v1",
    complianceNotice:
      "Draft BIR EIS JSON mapping per RMC 98-2026 (31 Dec 2026 deadline). Requires valid Permit to Issue (PTI) Electronic Invoice and EIS certification prior to live BIR transmission.",
    seller: {
      tin: profile.tin || "",
      branchCode: profile.tinBranchCode || "000",
      registeredName: profile.legalEntityName || "",
      registeredAddress: profile.registeredAddress || "",
      ptiPermitNo: profile.eisConfig.ptiNumber || "",
      casPermitNo: profile.eisConfig.casPermitNumber || "",
    },
    document: {
      documentType: input.documentType,
      invoiceNumber: input.documentNumber,
      issueTimestampManila: formatManilaTimestamp(input.issuedAtIso),
      currency: input.currencyCode || "PHP",
    },
    buyer: {
      name: input.buyerName || "Walk-in",
      tin: input.buyerTin || null,
      address: input.buyerAddress || null,
      statutoryId: input.statutoryId || null,
    },
    taxSummary: {
      vatableSales: round2(input.vatableSales),
      vatAmount: round2(input.vatAmount),
      vatExemptSales: round2(input.vatExemptSales),
      zeroRatedSales: round2(input.zeroRatedSales),
      statutoryDiscount: round2(input.statutoryDiscount),
      withholdingTax: round2(input.withholdingTax),
      netPayable: round2(Math.max(0, input.total - input.withholdingTax)),
    },
    items: input.items.map((item, idx) => ({
      lineNumber: idx + 1,
      description: item.description,
      quantity: item.quantity,
      unitPrice: round2(item.unitPrice),
      taxCode: item.taxCode,
      taxRate: item.taxRate,
      taxAmount: round2(item.taxAmount),
      lineTotal: round2(item.lineTotal),
    })),
  };
}

export function mapInvoiceToEisAdapterPayload(
  countryCode: CountryCode,
  profile: BusinessTaxProfile,
  input: EisMappingInput,
): { adapterKey: "ph_bir_eis" | "peppol_stub" | "none"; payload: Record<string, unknown> } {
  if (countryCode === "PH") {
    return {
      adapterKey: "ph_bir_eis",
      payload: mapSaleToBirEisJson(profile, input) as unknown as Record<string, unknown>,
    };
  }
  if (countryCode === "SG" || countryCode === "XX") {
    return {
      adapterKey: "peppol_stub",
      payload: {
        standard: "UBL-PEPPOL-BIS-3.0-STUB",
        countryCode,
        invoiceNumber: input.documentNumber,
        issueDate: input.issuedAtIso.slice(0, 10),
        currency: input.currencyCode,
        sellerTin:
          profile.tin ||
          profile.sg?.gstRegistrationNumber ||
          profile.sg?.uen ||
          profile.other?.vatGstNumber ||
          "",
        peppolId: profile.sg?.invoiceNow?.peppolId || profile.other?.optionalEInvoiceId || null,
        buyerName: input.buyerName,
        taxTotal: round2(input.vatAmount),
        payableAmount: round2(input.total),
      },
    };
  }
  return {
    adapterKey: "none",
    payload: {
      countryCode,
      invoiceNumber: input.documentNumber,
      note: "No statutory e-invoicing adapter active for this jurisdiction.",
    },
  };
}

export function canTransmitLiveEis(profile: BusinessTaxProfile): {
  ready: boolean;
  reason?: string;
} {
  if (!profile.eisConfig.enabled) {
    return { ready: false, reason: "E-invoicing transmission feature flag is disabled." };
  }
  if (profile.countryCode === "PH" && !profile.eisConfig.hasPtiPermit) {
    return {
      ready: false,
      reason:
        "Permit to Issue (PTI) Electronic Invoice is required before issuing e-invoices; a CAS permit alone does not authorize EIS transmission.",
    };
  }
  return { ready: true };
}
