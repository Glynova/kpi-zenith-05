import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Globe2,
  History,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, KpiStrip, LedgerRow, LedgerSurface } from "@/components/financial-ui";
import { Button } from "@/components/ui/button";
import {
  approveRateChange,
  buildGstDocumentSnapshot,
  calculateGlobalTax,
  deleteBusinessRegistration,
  formatExactDecimalMoney,
  getTaxModule,
  listApprovedCustomRates,
  listBusinessRegistrations,
  listDocumentSnapshots,
  listEffectiveRateCatalog,
  listGstModules,
  listNonGstGuardrailModules,
  listRateChangeRequests,
  listTaxGovernanceAuditLog,
  rejectRateChange,
  saveBusinessRegistration,
  saveDocumentSnapshot,
  submitRateChangeForReview,
  validateRegistrationIdentifier,
} from "@/lib/tax/gst";
import type {
  PricingMode,
  SupplyClassification,
  SupplyType,
  TransactionDirection,
} from "@/lib/tax/gst";
import { cn } from "@/lib/utils";

type PanelTab = "calculator" | "registrations" | "rates" | "audit";

export interface GlobalGstPanelProps {
  businessId: string;
  initialCountryCode?: string;
  userEmail?: string;
  userRole?: string;
}

export function GlobalGstPanel({
  businessId,
  initialCountryCode = "AU",
  userEmail = "admin@daraven.local",
  userRole = "admin",
}: GlobalGstPanelProps) {
  const gstModules = useMemo(() => listGstModules(), []);
  const guardrailModules = useMemo(() => listNonGstGuardrailModules(), []);

  const defaultCountry = useMemo(() => {
    const upper = initialCountryCode.toUpperCase();
    return getTaxModule(upper) ? upper : "AU";
  }, [initialCountryCode]);

  const [countryCode, setCountryCode] = useState(defaultCountry);
  const [activeTab, setActiveTab] = useState<PanelTab>("calculator");
  const [storeTick, setStoreTick] = useState(0);

  const activeModule = useMemo(
    () => getTaxModule(countryCode) ?? gstModules[0],
    [countryCode, gstModules],
  );
  const def = activeModule.definition;

  // Calculator form state
  const [documentDate, setDocumentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [direction, setDirection] = useState<TransactionDirection>("sales");
  const [pricingMode, setPricingMode] = useState<PricingMode>(def.defaultPricingMode);
  const [supplyType, setSupplyType] = useState<SupplyType>("goods");
  const [originJur, setOriginJur] = useState(def.jurisdictions[0]?.code ?? def.countryCode);
  const [destJur, setDestJur] = useState(def.jurisdictions[0]?.code ?? def.countryCode);
  const [classification, setClassification] = useState<SupplyClassification>("standard_rated");
  const [quantity, setQuantity] = useState("1");
  const [unitAmount, setUnitAmount] = useState("1000.00");
  const [extraDutyRate, setExtraDutyRate] = useState("0");
  const [isExport, setIsExport] = useState(false);
  const [isImport, setIsImport] = useState(false);
  const [isReverseCharge, setIsReverseCharge] = useState(false);
  const [isComposition, setIsComposition] = useState(false);
  const [customerExempt, setCustomerExempt] = useState(false);

  // Registration form state
  const [regKey, setRegKey] = useState(def.registrationIdentifiers[0]?.key ?? "");
  const [regJur, setRegJur] = useState(def.jurisdictions[0]?.code ?? def.countryCode);
  const [regType, setRegType] = useState<
    "primary" | "goods" | "services" | "provincial" | "ovr" | "composition"
  >("primary");
  const [regValue, setRegValue] = useState("");
  const [regLocation, setRegLocation] = useState("HQ");

  // Rate change proposal form state
  const [proposalRateId, setProposalRateId] = useState(def.seedRates[0]?.id ?? "");
  const [proposalPercent, setProposalPercent] = useState(def.seedRates[0]?.ratePercent ?? "10");
  const [proposalEffectiveFrom, setProposalEffectiveFrom] = useState("2026-07-01");
  const [proposalReason, setProposalReason] = useState("");
  const [proposalUrl, setProposalUrl] = useState(def.taxAuthority.officialUrl);
  const [reviewerRole, setReviewerRole] = useState(userRole);

  function handleSelectCountry(next: string) {
    const mod = getTaxModule(next);
    if (!mod) return;
    setCountryCode(next);
    setPricingMode(mod.definition.defaultPricingMode);
    setOriginJur(mod.definition.jurisdictions[0]?.code ?? next);
    setDestJur(mod.definition.jurisdictions[0]?.code ?? next);
    setClassification("standard_rated");
    setIsExport(false);
    setIsImport(false);
    setIsReverseCharge(false);
    setIsComposition(false);
    setCustomerExempt(false);
    setExtraDutyRate("0");
    setRegKey(mod.definition.registrationIdentifiers[0]?.key ?? "");
    setRegJur(mod.definition.jurisdictions[0]?.code ?? next);
    setRegValue("");
    setProposalRateId(mod.definition.seedRates[0]?.id ?? "");
    setProposalPercent(mod.definition.seedRates[0]?.ratePercent ?? "0");
    setProposalUrl(mod.definition.taxAuthority.officialUrl);
  }

  // Re-read preview store reactively when storeTick updates
  const effectiveRates = useMemo(
    () => listEffectiveRateCatalog(def.countryCode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [def.countryCode, storeTick],
  );
  const approvedCustomRates = useMemo(
    () => listApprovedCustomRates(businessId, def.countryCode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessId, def.countryCode, storeTick],
  );
  const registrations = useMemo(
    () => listBusinessRegistrations(businessId, def.countryCode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessId, def.countryCode, storeTick],
  );
  const changeRequests = useMemo(
    () => listRateChangeRequests(businessId).filter((r) => r.countryCode === def.countryCode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessId, def.countryCode, storeTick],
  );
  const snapshots = useMemo(
    () => listDocumentSnapshots(businessId, def.countryCode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessId, def.countryCode, storeTick],
  );
  const auditEntries = useMemo(
    () => listTaxGovernanceAuditLog(businessId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessId, storeTick],
  );

  // Live exact BigInt calculation
  const calcOutcome = useMemo(() => {
    try {
      const safeQty = quantity.trim() || "1";
      const safeAmt = unitAmount.trim() || "0";
      const result = calculateGlobalTax({
        businessId,
        countryCode: def.countryCode,
        documentDate,
        direction,
        pricingMode,
        originJurisdictionCode: originJur,
        destinationJurisdictionCode: destJur,
        destinationCountryCode: isExport ? "US" : def.countryCode,
        counterpartyKind: "b2b",
        customerExempt,
        isExport,
        isImport,
        isReverseCharge,
        isCompositionScheme: isComposition,
        approvedRateVersions: approvedCustomRates,
        lines: [
          {
            lineId: "preview-1",
            description: `${supplyType === "goods" ? "Goods" : "Services"} Preview Line`,
            supplyType,
            quantity: safeQty,
            unitAmount: safeAmt,
            classification,
            cessRate: def.countryCode === "IN" ? extraDutyRate || "0" : undefined,
            supplementaryDutyRate: def.countryCode === "BD" ? extraDutyRate || "0" : undefined,
          },
        ],
      });
      return { result, error: null as string | null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : "Invalid numeric input.",
      };
    }
  }, [
    businessId,
    def.countryCode,
    documentDate,
    direction,
    pricingMode,
    originJur,
    destJur,
    isExport,
    isImport,
    isReverseCharge,
    isComposition,
    customerExempt,
    supplyType,
    quantity,
    unitAmount,
    classification,
    extraDutyRate,
    approvedCustomRates,
  ]);

  const liveRegCheck = useMemo(() => {
    if (!regKey || !regValue.trim()) return null;
    return validateRegistrationIdentifier(def.countryCode, regKey, regValue);
  }, [def.countryCode, regKey, regValue]);

  function handleSaveRegistration() {
    try {
      const jur = def.jurisdictions.find((j) => j.code === regJur);
      saveBusinessRegistration(
        {
          businessId,
          countryCode: def.countryCode,
          jurisdictionCode: regJur,
          locationCode: regLocation.trim() || undefined,
          authorityAcronym: jur?.authorityAcronym ?? def.taxAuthority.acronym,
          registrationType: regType,
          identifierKey: regKey,
          identifierValue: regValue,
          effectiveFrom: documentDate,
          isActive: true,
        },
        userEmail,
      );
      setRegValue("");
      setStoreTick((t) => t + 1);
      toast.success(`Saved ${def.countryCode} tax registration.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save registration.");
    }
  }

  function handleFreezeSnapshot() {
    if (!calcOutcome.result) return;
    try {
      const docNo = `${def.countryCode}-PRV-${String(snapshots.length + 1).padStart(4, "0")}`;
      const snap = buildGstDocumentSnapshot({
        id: `snap-${Date.now().toString(36)}`,
        documentNumber: docNo,
        documentType: direction === "sales" ? "invoice" : "purchase",
        result: calcOutcome.result,
      });
      saveDocumentSnapshot(snap);
      setStoreTick((t) => t + 1);
      toast.success(`Froze immutable tax snapshot ${docNo}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not freeze snapshot.");
    }
  }

  function handleSubmitRateChange() {
    try {
      const baseRate = effectiveRates.find((r) => r.id === proposalRateId) ?? def.seedRates[0];
      if (!baseRate) throw new Error("Select a base rate version.");
      const comps =
        baseRate.components.length === 1
          ? [{ ...baseRate.components[0], ratePercent: proposalPercent }]
          : baseRate.components;
      submitRateChangeForReview({
        businessId,
        rateVersionId: baseRate.id,
        countryCode: def.countryCode,
        jurisdictionCode: baseRate.jurisdictionCode,
        proposedRatePercent: proposalPercent,
        proposedComponents: comps,
        effectiveFrom: proposalEffectiveFrom,
        reason: proposalReason,
        sourceUrl: proposalUrl,
        requestedBy: userEmail,
      });
      setProposalReason("");
      setStoreTick((t) => t + 1);
      toast.success("Rate change submitted for admin review.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit rate change.");
    }
  }

  function handleApprove(requestId: string) {
    try {
      approveRateChange({
        businessId,
        requestId,
        reviewer: userEmail,
        reviewerRole,
        reviewNotes: "Verified against official tax authority source.",
      });
      setStoreTick((t) => t + 1);
      toast.success("Rate change approved and activated forward-only.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Approval denied.");
    }
  }

  function handleReject(requestId: string) {
    try {
      rejectRateChange({
        businessId,
        requestId,
        reviewer: userEmail,
        reviewerRole,
        reviewNotes: "Rejected during admin review.",
      });
      setStoreTick((t) => t + 1);
      toast.success("Rate change request rejected.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rejection denied.");
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Country Selector */}
      <div className="shop-card flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg" aria-hidden="true">
              {def.flag}
            </span>
            <h2 className="font-display text-lg font-bold tracking-tight text-foreground">
              {def.countryName}: {def.configurationTitle}
            </h2>
            <InlineStatus
              tone={
                def.taxAuthority.verificationStatus === "verified_official" ? "nominal" : "warning"
              }
            >
              {def.taxAuthority.verificationStatus === "verified_official"
                ? "Verified Baseline"
                : "Requires Review"}
            </InlineStatus>
            {!def.isGstPrimary && (
              <InlineStatus tone="neutral">
                Non-GST ({def.primaryRegime.toUpperCase()})
              </InlineStatus>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            <strong className="text-foreground">{def.officialTaxTerminology}</strong> · Authority:{" "}
            <a
              href={def.taxAuthority.officialUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {def.taxAuthority.name} ({def.taxAuthority.acronym})
              <ExternalLink className="size-3" />
            </a>{" "}
            · Verified {def.taxAuthority.lastVerifiedAt}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {def.registrationThresholdNote}
          </p>
        </div>

        <label className="w-full shrink-0 space-y-1 sm:w-64">
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Globe2 className="size-3.5" />
            Jurisdiction / Tax Regime
          </span>
          <select
            aria-label="Select Global Tax Jurisdiction"
            value={countryCode}
            onChange={(e) => handleSelectCountry(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <optgroup label="GST & Multi-Level Indirect Tax">
              {gstModules.map((m) => (
                <option key={m.definition.countryCode} value={m.definition.countryCode}>
                  {m.definition.flag} {m.definition.countryName} ({m.definition.currencyCode})
                </option>
              ))}
            </optgroup>
            <optgroup label="Non-GST Guardrails (VAT / SST)">
              {guardrailModules.map((m) => (
                <option key={m.definition.countryCode} value={m.definition.countryCode}>
                  {m.definition.flag} {m.definition.countryName} —{" "}
                  {m.definition.primaryRegime.toUpperCase()}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      </div>

      {/* Sub-navigation Tabs */}
      <div
        role="tablist"
        aria-label="Global GST sections"
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1 sm:grid-cols-4"
      >
        {[
          { id: "calculator" as const, label: "Calculator & GL", icon: Calculator },
          { id: "registrations" as const, label: "Registrations", icon: ShieldCheck },
          { id: "rates" as const, label: "Rates & Review", icon: FileCheck2 },
          { id: "audit" as const, label: "Snapshots & Log", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm",
                active
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: CALCULATOR & DOUBLE-ENTRY PREVIEW */}
      {activeTab === "calculator" && (
        <div className="space-y-4">
          <div className="shop-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Exact BigInt Tax &amp; Journal Preview
                </h3>
                <p className="text-xs text-muted-foreground">
                  Document: {def.invoiceRequirements.documentTitle} · Correction:{" "}
                  {def.invoiceRequirements.correctionDocumentTitle}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={!calcOutcome.result}
                onClick={handleFreezeSnapshot}
                className="min-h-[38px] rounded-xl text-xs font-semibold"
              >
                Freeze Snapshot
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Direction</span>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as TransactionDirection)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="sales">Sales (Output Tax)</option>
                  <option value="purchases">Purchases (Input / ITC)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Pricing Mode</span>
                <select
                  value={pricingMode}
                  onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="exclusive">Tax-Exclusive</option>
                  <option value="inclusive">Tax-Inclusive</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Supply Type</span>
                <select
                  value={supplyType}
                  onChange={(e) => setSupplyType(e.target.value as SupplyType)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="goods">Goods</option>
                  <option value="services">Services</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Document Date</span>
                <input
                  type="date"
                  value={documentDate}
                  onChange={(e) => setDocumentDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>

              {def.jurisdictions.length > 1 && (
                <>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Origin Jurisdiction
                    </span>
                    <select
                      value={originJur}
                      onChange={(e) => setOriginJur(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                    >
                      {def.jurisdictions.map((j) => (
                        <option key={j.code} value={j.code}>
                          {j.code} — {j.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Destination / Place of Supply
                    </span>
                    <select
                      value={destJur}
                      onChange={(e) => setDestJur(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                    >
                      {def.jurisdictions.map((j) => (
                        <option key={j.code} value={j.code}>
                          {j.code} — {j.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Classification</span>
                <select
                  value={classification}
                  onChange={(e) => setClassification(e.target.value as SupplyClassification)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  {def.classifications.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Quantity</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Unit Amount ({def.currencyCode})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={unitAmount}
                  onChange={(e) => setUnitAmount(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums"
                />
              </label>

              {(def.countryCode === "IN" || def.countryCode === "BD") && (
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {def.countryCode === "IN"
                      ? "Compensation Cess (%)"
                      : "Supplementary Duty SD (%)"}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={extraDutyRate}
                    onChange={(e) => setExtraDutyRate(e.target.value)}
                    placeholder="0"
                    className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums"
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={isExport}
                  onChange={(e) => {
                    setIsExport(e.target.checked);
                    if (e.target.checked) setIsImport(false);
                  }}
                />
                Export
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={isImport}
                  onChange={(e) => {
                    setIsImport(e.target.checked);
                    if (e.target.checked) setIsExport(false);
                  }}
                />
                Import
              </label>
              {def.supportsReverseCharge && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={isReverseCharge}
                    onChange={(e) => setIsReverseCharge(e.target.checked)}
                  />
                  Reverse Charge
                </label>
              )}
              {def.supportsCompositionScheme && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={isComposition}
                    onChange={(e) => setIsComposition(e.target.checked)}
                  />
                  {def.countryCode === "BD" ? "Turnover Tax" : "Composition Scheme"}
                </label>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={customerExempt}
                  onChange={(e) => setCustomerExempt(e.target.checked)}
                />
                Customer Exempt
              </label>
            </div>
          </div>

          {calcOutcome.error && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {calcOutcome.error}
            </div>
          )}

          {calcOutcome.result && (
            <>
              <KpiStrip
                columns={4}
                items={[
                  {
                    id: "net",
                    label: "Net Base",
                    value: formatExactDecimalMoney(
                      calcOutcome.result.netTotal,
                      def.currencyCode,
                      def.currencySymbol,
                    ),
                  },
                  {
                    id: "tax",
                    label: "Total Tax",
                    value: formatExactDecimalMoney(
                      calcOutcome.result.taxTotal,
                      def.currencyCode,
                      def.currencySymbol,
                    ),
                    meta: `${calcOutcome.result.lines[0]?.effectiveRatePercent ?? "0"}% eff.`,
                  },
                  {
                    id: "gross",
                    label: "Gross Total",
                    value: formatExactDecimalMoney(
                      calcOutcome.result.grossTotal,
                      def.currencyCode,
                      def.currencySymbol,
                    ),
                  },
                  {
                    id: "itc",
                    label: direction === "purchases" ? "ITC Claimable" : "Non-Creditable",
                    value: formatExactDecimalMoney(
                      direction === "purchases"
                        ? calcOutcome.result.itcTotal
                        : calcOutcome.result.nonCreditableTaxTotal,
                      def.currencyCode,
                      def.currencySymbol,
                    ),
                  },
                ]}
              />

              {/* Component Breakdown */}
              <LedgerSurface divided>
                <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                  Component Breakdown · {calcOutcome.result.lines[0]?.authorityAcronym} (
                  {calcOutcome.result.lines[0]?.jurisdictionCode})
                </div>
                {calcOutcome.result.lines[0]?.components.length === 0 ? (
                  <div className="p-4 text-xs text-muted-foreground">
                    No tax components apply to this classification (
                    {calcOutcome.result.lines[0]?.legalTerm}).
                  </div>
                ) : (
                  calcOutcome.result.lines[0]?.components.map((c) => (
                    <LedgerRow
                      key={c.code}
                      title={`${c.label}${c.isCompound ? " · Compound" : ""}`}
                      subtitle={`Base: ${formatExactDecimalMoney(c.taxableBase, def.currencyCode, def.currencySymbol)} × ${c.ratePercent}% · Output ${c.outputAccountCode}`}
                      trailing={
                        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatExactDecimalMoney(
                            c.taxAmount,
                            def.currencyCode,
                            def.currencySymbol,
                          )}
                        </span>
                      }
                    />
                  ))
                )}
              </LedgerSurface>

              {/* Double-Entry Journal Preview */}
              <LedgerSurface divided>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Double-Entry Accounting Posting Preview
                  </span>
                  <InlineStatus
                    tone={calcOutcome.result.isJournalBalanced ? "nominal" : "critical"}
                  >
                    {calcOutcome.result.isJournalBalanced ? "Balanced" : "Unbalanced"}
                  </InlineStatus>
                </div>
                {calcOutcome.result.journalLines.map((j, idx) => (
                  <LedgerRow
                    key={`${j.accountCode}-${idx}`}
                    title={`${j.accountCode} · ${j.accountName}`}
                    subtitle={j.memo}
                    trailing={
                      <div className="flex gap-4 font-mono text-xs tabular-nums">
                        <span className="w-24 text-right text-foreground">
                          {j.debit !== "0.00" && j.debit !== "0" ? `Dr ${j.debit}` : "—"}
                        </span>
                        <span className="w-24 text-right text-muted-foreground">
                          {j.credit !== "0.00" && j.credit !== "0" ? `Cr ${j.credit}` : "—"}
                        </span>
                      </div>
                    }
                  />
                ))}
              </LedgerSurface>

              {(calcOutcome.result.complianceFlags.length > 0 ||
                calcOutcome.result.warnings.length > 0) && (
                <div className="shop-card space-y-2 p-4 text-xs">
                  {calcOutcome.result.complianceFlags.map((flag, i) => (
                    <div key={`f-${i}`} className="flex items-start gap-2 text-foreground">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                      <span>{flag}</span>
                    </div>
                  ))}
                  {calcOutcome.result.warnings.map((w, i) => (
                    <div
                      key={`w-${i}`}
                      className="flex items-start gap-2 text-amber-700 dark:text-amber-400"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: MULTI-REGISTRATION MANAGER */}
      {activeTab === "registrations" && (
        <div className="space-y-4">
          <div className="shop-card space-y-3 p-5">
            <h3 className="text-sm font-semibold text-foreground">
              Add {def.countryName} Tax Registration
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Identifier Type</span>
                <select
                  value={regKey}
                  onChange={(e) => setRegKey(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  {def.registrationIdentifiers.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Jurisdiction</span>
                <select
                  value={regJur}
                  onChange={(e) => setRegJur(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  {def.jurisdictions.map((j) => (
                    <option key={j.code} value={j.code}>
                      {j.code} — {j.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Registration Scope
                </span>
                <select
                  value={regType}
                  onChange={(e) => setRegType(e.target.value as typeof regType)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="primary">Primary</option>
                  <option value="goods">Goods</option>
                  <option value="services">Services</option>
                  <option value="provincial">Provincial / State</option>
                  <option value="ovr">OVR (Overseas Vendor)</option>
                  <option value="composition">Composition / Turnover</option>
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Registration Number
                </span>
                <input
                  type="text"
                  value={regValue}
                  onChange={(e) => setRegValue(e.target.value)}
                  placeholder={
                    def.registrationIdentifiers.find((r) => r.key === regKey)?.placeholder ?? ""
                  }
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground"
                />
                {liveRegCheck && !liveRegCheck.valid && (
                  <span className="block text-xs text-destructive">{liveRegCheck.message}</span>
                )}
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Branch / Location</span>
                <input
                  type="text"
                  value={regLocation}
                  onChange={(e) => setRegLocation(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleSaveRegistration}
              className="min-h-[40px] rounded-xl text-xs font-semibold"
            >
              <Plus className="mr-1.5 size-4" />
              Save Registration
            </Button>
          </div>

          <LedgerSurface divided>
            <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              Saved Registrations for This Business ({registrations.length})
            </div>
            {registrations.length === 0 ? (
              <div className="p-5 text-center text-xs text-muted-foreground">
                No {def.countryName} tax registrations saved yet.
              </div>
            ) : (
              registrations.map((r) => (
                <LedgerRow
                  key={r.id}
                  title={`${r.authorityAcronym} · ${r.identifierKey.toUpperCase()}: ${r.identifierValue}`}
                  subtitle={`${r.jurisdictionCode} · Scope: ${r.registrationType}${r.locationCode ? ` · Branch: ${r.locationCode}` : ""}`}
                  trailing={
                    <button
                      type="button"
                      aria-label="Delete registration"
                      onClick={() => {
                        deleteBusinessRegistration(businessId, r.id, userEmail);
                        setStoreTick((t) => t + 1);
                        toast.success("Removed registration.");
                      }}
                      className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  }
                />
              ))
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 3: RATE VERSIONS & ADMIN REVIEW GATE */}
      {activeTab === "rates" && (
        <div className="space-y-4">
          <LedgerSurface divided>
            <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              Effective &amp; Historical Rate Catalog ({effectiveRates.length})
            </div>
            {effectiveRates.map((r) => (
              <LedgerRow
                key={r.id}
                title={r.label}
                subtitle={`${r.jurisdictionCode} · ${r.effectiveFrom}${r.effectiveTo ? ` → ${r.effectiveTo}` : " → present"} · v${r.version} · ${r.approvalStatus}`}
                trailing={
                  <div className="flex items-center gap-2">
                    <InlineStatus
                      tone={r.verificationStatus === "verified_official" ? "nominal" : "warning"}
                    >
                      {r.verificationStatus === "verified_official" ? "Verified" : "Review"}
                    </InlineStatus>
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {r.ratePercent}%
                    </span>
                  </div>
                }
              />
            ))}
          </LedgerSurface>

          <div className="shop-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                Submit Draft Rate Change (Admin Review Gate)
              </h3>
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                Reviewer Role:
                <select
                  value={reviewerRole}
                  onChange={(e) => setReviewerRole(e.target.value)}
                  className="rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2 py-1 text-xs text-foreground"
                >
                  <option value="admin">admin</option>
                  <option value="cashier">cashier (blocked)</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">Base Rate Version</span>
                <select
                  value={proposalRateId}
                  onChange={(e) => setProposalRateId(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  {effectiveRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} ({r.ratePercent}%)
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Proposed Rate (%)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={proposalPercent}
                  onChange={(e) => setProposalPercent(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Effective From</span>
                <input
                  type="date"
                  value={proposalEffectiveFrom}
                  onChange={(e) => setProposalEffectiveFrom(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">Reason / Citation</span>
                <input
                  type="text"
                  value={proposalReason}
                  onChange={(e) => setProposalReason(e.target.value)}
                  placeholder="e.g. Budget Act statutory rate revision"
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Official Source URL
                </span>
                <input
                  type="url"
                  value={proposalUrl}
                  onChange={(e) => setProposalUrl(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleSubmitRateChange}
              className="min-h-[40px] rounded-xl text-xs font-semibold"
            >
              Submit for Review
            </Button>
          </div>

          {changeRequests.length > 0 && (
            <LedgerSurface divided>
              <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                Pending &amp; Reviewed Proposals
              </div>
              {changeRequests.map((req) => (
                <LedgerRow
                  key={req.id}
                  title={`${req.jurisdictionCode} → ${req.proposedRatePercent}% (eff. ${req.effectiveFrom})`}
                  subtitle={`${req.reason} · Status: ${req.status}`}
                  trailing={
                    req.status === "pending_review" ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleApprove(req.id)}
                          className="min-h-[34px] rounded-lg px-3 text-xs"
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleReject(req.id)}
                          className="min-h-[34px] rounded-lg px-3 text-xs"
                        >
                          Reject
                        </Button>
                      </div>
                    ) : (
                      <InlineStatus tone={req.status === "approved" ? "nominal" : "critical"}>
                        {req.status}
                      </InlineStatus>
                    )
                  }
                />
              ))}
            </LedgerSurface>
          )}
        </div>
      )}

      {/* TAB 4: IMMUTABLE SNAPSHOTS & AUDIT TRAIL */}
      {activeTab === "audit" && (
        <div className="space-y-4">
          <LedgerSurface divided>
            <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              Frozen Tax Document Snapshots ({snapshots.length})
            </div>
            {snapshots.length === 0 ? (
              <div className="p-5 text-center text-xs text-muted-foreground">
                No frozen snapshots yet. Use &ldquo;Freeze Snapshot&rdquo; in the Calculator tab.
              </div>
            ) : (
              snapshots.map((s) => (
                <LedgerRow
                  key={s.id}
                  title={`${s.documentNumber} · ${s.documentType.toUpperCase()}`}
                  subtitle={`${s.documentDate} · ${s.originJurisdictionCode} → ${s.destinationJurisdictionCode} · v${s.localizationModuleVersion}`}
                  trailing={
                    <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                      Tax {formatExactDecimalMoney(s.taxTotal, s.currencyCode, def.currencySymbol)}
                    </span>
                  }
                />
              ))
            )}
          </LedgerSurface>

          <LedgerSurface divided>
            <div className="px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              Tax Governance Audit Trail ({auditEntries.length})
            </div>
            {auditEntries.length === 0 ? (
              <div className="p-5 text-center text-xs text-muted-foreground">
                No governance events recorded for this business yet.
              </div>
            ) : (
              auditEntries
                .slice(0, 25)
                .map((e) => (
                  <LedgerRow
                    key={e.id}
                    title={e.summary}
                    subtitle={`${e.action} · ${e.actor} (${e.actorRole}) · ${e.timestamp.slice(0, 19).replace("T", " ")}`}
                  />
                ))
            )}
          </LedgerSurface>
        </div>
      )}
    </div>
  );
}
