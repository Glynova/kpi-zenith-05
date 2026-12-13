import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ExternalLink,
  History,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerRow, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import { ActionBar, ShopLoadingState } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { canManageTaxSettings } from "@/lib/permissions";
import { useShopStore } from "@/lib/shop-store";
import {
  applyCountryPackSwitch,
  buildPackTaxCodesForProfile,
  COUNTRY_PACKS,
  createDefaultBusinessTaxProfile,
  createDefaultOtherSettings,
  createDefaultSgSettings,
  createDefaultUsSettings,
  defaultRegimeForCountryAndStatus,
  getCountryPack,
  resolveInvoiceTitleForPack,
} from "@/lib/tax/packs";
import { getTaxProviderForCountry } from "@/lib/tax/provider";
import { getPhPosComplianceAlert } from "@/lib/tax/receipt-template";
import {
  archiveTaxOverrideRecord,
  loadBusinessTaxWorkspace,
  saveBusinessTaxProfile,
  saveBusinessWithholdingAtcRecord,
  saveCustomBusinessTaxCode,
  saveTaxOverrideRecord,
  updateGenericTaxCodeRate,
} from "@/lib/tax/service";
import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  CountryCode,
  GenericRateTable,
  StatutoryDiscountType,
  TaxCategory,
  TaxPackFieldDef,
  TaxScope,
  TaxStatus,
  WithholdingCategory,
} from "@/lib/tax/types";
import { isTwaOnlyAtc } from "@/lib/tax/withholding";
import {
  validateBusinessTaxCodeSave,
  validateTaxOverrideSave,
  validateTaxProfileSave,
} from "@/lib/tax/validation";
import { cn } from "@/lib/utils";

type TaxSettingsTab = "profile" | "codes" | "overrides" | "preview" | "audit";

function readProfileField(profile: BusinessTaxProfile, key: string): string {
  switch (key) {
    case "legalEntityName":
      return profile.legalEntityName ?? "";
    case "registeredAddress":
      return profile.registeredAddress ?? "";
    case "statusEffectiveFrom":
      return profile.statusEffectiveFrom ?? "";
    case "tin":
      return profile.tin ?? "";
    case "tinBranchCode":
      return profile.tinBranchCode ?? "";
    case "rdoCode":
      return profile.rdoCode ?? "";
    case "eisConfig.casPermitNumber":
      return profile.eisConfig?.casPermitNumber ?? "";
    case "numberSeriesConfig.salesInvoicePrefix":
      return profile.numberSeriesConfig?.salesInvoicePrefix ?? "";
    case "invoiceTemplateConfig.title":
      return profile.invoiceTemplateConfig?.title ?? "";
    case "invoiceTemplateConfig.legalWording":
      return profile.invoiceTemplateConfig?.legalWording ?? "";
    case "sg.uen":
      return profile.sg?.uen ?? "";
    case "sg.gstRegistrationNumber":
      return profile.sg?.gstRegistrationNumber ?? "";
    case "us.ein":
      return profile.us?.ein ?? "";
    case "us.homeState":
      return profile.us?.homeState ?? "";
    case "other.vatGstNumber":
      return profile.other?.vatGstNumber ?? "";
    case "other.jurisdictionName":
      return profile.other?.jurisdictionName ?? "";
    case "other.optionalEInvoiceId":
      return profile.other?.optionalEInvoiceId ?? "";
    default:
      return "";
  }
}

function readProfileBool(profile: BusinessTaxProfile, key: string): boolean {
  switch (key) {
    case "isWithholdingAgent":
      return !!profile.isWithholdingAgent;
    case "eightPercentIncomeTaxOption":
      return !!profile.eightPercentIncomeTaxOption;
    case "us.calculateTaxByShipTo":
      return !!profile.us?.calculateTaxByShipTo;
    case "us.track1099Vendors":
      return !!profile.us?.track1099Vendors;
    case "other.reverseCharge":
      return !!profile.other?.reverseCharge;
    default:
      return false;
  }
}

function writeProfileField(
  profile: BusinessTaxProfile,
  key: string,
  value: string | boolean,
): BusinessTaxProfile {
  if (key === "legalEntityName") return { ...profile, legalEntityName: String(value) };
  if (key === "registeredAddress") return { ...profile, registeredAddress: String(value) };
  if (key === "statusEffectiveFrom") return { ...profile, statusEffectiveFrom: String(value) };
  if (key === "tin") return { ...profile, tin: String(value) };
  if (key === "tinBranchCode") return { ...profile, tinBranchCode: String(value) };
  if (key === "rdoCode") return { ...profile, rdoCode: String(value) };
  if (key === "isWithholdingAgent") return { ...profile, isWithholdingAgent: Boolean(value) };
  if (key === "eightPercentIncomeTaxOption") {
    return { ...profile, eightPercentIncomeTaxOption: Boolean(value) };
  }

  if (key === "eisConfig.casPermitNumber") {
    return {
      ...profile,
      eisConfig: { ...profile.eisConfig, casPermitNumber: String(value) },
    };
  }
  if (key === "numberSeriesConfig.salesInvoicePrefix") {
    return {
      ...profile,
      numberSeriesConfig: {
        ...profile.numberSeriesConfig,
        salesInvoicePrefix: String(value),
      },
    };
  }
  if (key === "invoiceTemplateConfig.title") {
    return {
      ...profile,
      invoiceTemplateConfig: { ...profile.invoiceTemplateConfig, title: String(value) },
    };
  }
  if (key === "invoiceTemplateConfig.legalWording") {
    return {
      ...profile,
      invoiceTemplateConfig: {
        ...profile.invoiceTemplateConfig,
        legalWording: String(value),
      },
    };
  }

  if (key.startsWith("sg.")) {
    const sg = profile.sg ?? createDefaultSgSettings();
    if (key === "sg.uen") return { ...profile, sg: { ...sg, uen: String(value) } };
    if (key === "sg.gstRegistrationNumber") {
      return { ...profile, sg: { ...sg, gstRegistrationNumber: String(value) } };
    }
  }

  if (key.startsWith("us.")) {
    const us = profile.us ?? createDefaultUsSettings();
    if (key === "us.ein") return { ...profile, us: { ...us, ein: String(value) } };
    if (key === "us.homeState") {
      return { ...profile, us: { ...us, homeState: String(value).toUpperCase() } };
    }
    if (key === "us.calculateTaxByShipTo") {
      return { ...profile, us: { ...us, calculateTaxByShipTo: Boolean(value) } };
    }
    if (key === "us.track1099Vendors") {
      return { ...profile, us: { ...us, track1099Vendors: Boolean(value) } };
    }
  }

  if (key.startsWith("other.")) {
    const other = profile.other ?? createDefaultOtherSettings();
    if (key === "other.vatGstNumber") {
      return { ...profile, other: { ...other, vatGstNumber: String(value) } };
    }
    if (key === "other.jurisdictionName") {
      return { ...profile, other: { ...other, jurisdictionName: String(value) } };
    }
    if (key === "other.reverseCharge") {
      return { ...profile, other: { ...other, reverseCharge: Boolean(value) } };
    }
    if (key === "other.optionalEInvoiceId") {
      return { ...profile, other: { ...other, optionalEInvoiceId: String(value) } };
    }
  }

  return profile;
}

function formatAuditValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "string" || typeof val === "number") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function TaxSettingsPanel() {
  const { state, refresh: refreshShop } = useShopStore();
  const qc = useQueryClient();
  const businessId = state.businessId;
  const canEdit = canManageTaxSettings(state.businessRole);

  const [activeTab, setActiveTab] = useState<TaxSettingsTab>("profile");
  const [busy, setBusy] = useState(false);
  const [confirmPrompt, setConfirmPrompt] = useState<string | null>(null);
  const [pendingCountrySwitch, setPendingCountrySwitch] = useState<{
    from: CountryCode;
    to: CountryCode;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const { data: workspace, isLoading } = useQuery({
    queryKey: ["tax-workspace", businessId],
    enabled: !!businessId,
    queryFn: () => loadBusinessTaxWorkspace(businessId!),
  });

  const [draft, setDraft] = useState<BusinessTaxProfile | null>(null);
  useEffect(() => {
    if (workspace?.profile) {
      setDraft(workspace.profile);
      setFieldErrors({});
      setPendingCountrySwitch(null);
    }
  }, [workspace?.profile]);

  // Custom tax code form state (enabled only when countryPack.codesEditable is true)
  const [newCode, setNewCode] = useState("");
  const [newCodeName, setNewCodeName] = useState("");
  const [newCodeRate, setNewCodeRate] = useState("10");
  const [newCodeCategory, setNewCodeCategory] = useState<TaxCategory>("output_tax");
  const [newCodeScope, setNewCodeScope] = useState<TaxScope>("both");
  const [newCodeValidFrom, setNewCodeValidFrom] = useState(new Date().toISOString().slice(0, 10));

  // Override form state
  const [ovTargetType, setOvTargetType] = useState<"item" | "category" | "customer">("item");
  const [ovTargetId, setOvTargetId] = useState("");
  const [ovTaxCodeId, setOvTaxCodeId] = useState("");
  const [ovCertNo, setOvCertNo] = useState("");
  const [ovCertExpiry, setOvCertExpiry] = useState("");
  const [ovReason, setOvReason] = useState("");
  const [ovValidFrom, setOvValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [ovValidTo, setOvValidTo] = useState("");

  // Sample-sale preview state
  const [simAmount, setSimAmount] = useState("1120");
  const [simQty, setSimQty] = useState("1");
  const [simItemId, setSimItemId] = useState("");
  const [simCustomerId, setSimCustomerId] = useState("");
  const [simDate, setSimDate] = useState(new Date().toISOString().slice(0, 10));
  const [simStatutory, setSimStatutory] = useState<"" | StatutoryDiscountType>("");
  const [simAtcCode, setSimAtcCode] = useState("");

  // Audit filter state
  const [auditActorFilter, setAuditActorFilter] = useState("");
  const [auditFieldFilter, setAuditFieldFilter] = useState("");
  const [auditDateFilter, setAuditDateFilter] = useState("");

  // Editable PH BIR ATC Master Table state
  const [editingAtcCode, setEditingAtcCode] = useState<string | null>(null);
  const [editingAtcName, setEditingAtcName] = useState("");
  const [editingAtcRate, setEditingAtcRate] = useState("");
  const [showAddAtc, setShowAddAtc] = useState(false);
  const [newAtcCode, setNewAtcCode] = useState("");
  const [newAtcName, setNewAtcName] = useState("");
  const [newAtcRate, setNewAtcRate] = useState("2");
  const [newAtcAppliesTo, setNewAtcAppliesTo] =
    useState<WithholdingCategory["appliesTo"]>("services");
  const [newAtcPayeeType, setNewAtcPayeeType] = useState<"individual" | "corporate" | "all">("all");
  const [newAtcTwaOnly, setNewAtcTwaOnly] = useState(false);

  const profile = draft ?? (businessId ? createDefaultBusinessTaxProfile(businessId) : null);

  const countryPack = useMemo(
    () => getCountryPack(profile?.countryCode ?? "PH"),
    [profile?.countryCode],
  );

  const effectiveTaxCodes = useMemo(() => {
    if (!profile) return [];
    const storedForPack =
      workspace?.profile.countryCode === profile.countryCode
        ? (workspace?.businessTaxCodes ?? [])
        : [];
    return buildPackTaxCodesForProfile(
      profile,
      storedForPack,
      workspace?.rules,
      workspace?.regimes,
    );
  }, [
    profile,
    workspace?.profile.countryCode,
    workspace?.businessTaxCodes,
    workspace?.rules,
    workspace?.regimes,
  ]);

  const countryWithholding = useMemo(
    () =>
      (workspace?.withholdingCategories ?? []).filter(
        (w) => w.countryCode === (profile?.countryCode ?? "PH") && !w.isArchived,
      ),
    [workspace?.withholdingCategories, profile?.countryCode],
  );

  const simulationResult = useMemo(() => {
    if (!workspace || !profile || !businessId) return null;
    const provider = getTaxProviderForCountry(profile.countryCode);
    const chosenItem = state.items.find((i) => i.id === simItemId);
    const chosenCust = state.customers.find((c) => c.id === simCustomerId);
    const amount = Math.max(0, Number(simAmount) || 0);
    const qty = Math.max(1, Number(simQty) || 1);

    return provider.calculateTax(
      {
        businessId,
        documentType: "sale",
        documentDate: simDate || new Date().toISOString().slice(0, 10),
        scope: "sales",
        customerId: chosenCust?.id ?? null,
        customerName: chosenCust?.name ?? "Sample Customer",
        statutoryDiscountType: profile.countryCode === "PH" ? simStatutory || null : null,
        profile,
        countryPack,
        regimes: workspace.regimes,
        rules: workspace.rules,
        withholdingCategories: workspace.withholdingCategories,
        businessTaxCodes: effectiveTaxCodes,
        overrides: workspace.overrides,
      },
      [
        {
          lineId: "sample-1",
          productId: chosenItem?.id ?? null,
          categoryId: chosenItem?.categoryId ?? null,
          description: chosenItem?.name ?? "Sample Item",
          quantity: qty,
          unitPrice: amount,
          withholdingAtcCode: profile.countryCode === "PH" ? simAtcCode || null : null,
        },
      ],
    );
  }, [
    workspace,
    profile,
    businessId,
    state.items,
    state.customers,
    simItemId,
    simCustomerId,
    simAmount,
    simQty,
    simDate,
    simStatutory,
    simAtcCode,
    countryPack,
    effectiveTaxCodes,
  ]);

  if (isLoading || !workspace || !profile) {
    return <ShopLoadingState label="Loading tax rules & compliance..." />;
  }

  const latestClosedPeriod = workspace.periods
    .filter((p) => p.status === "closed")
    .sort((a, b) => (b.periodEnd > a.periodEnd ? 1 : -1))[0]?.periodEnd;

  const updateDraftProfile = (
    updater: (prev: BusinessTaxProfile) => BusinessTaxProfile,
    clearKey?: string,
  ) => {
    setDraft((prev) => {
      const base = prev ?? profile;
      return updater(base);
    });
    if (clearKey) {
      setFieldErrors((prev) => {
        if (!prev[clearKey]) return prev;
        const next = { ...prev };
        delete next[clearKey];
        return next;
      });
    }
  };

  function confirmCountrySwitch() {
    if (!pendingCountrySwitch || !workspace) return;
    const switched = applyCountryPackSwitch(profile!, pendingCountrySwitch.to, workspace.regimes);
    setDraft(switched);
    setFieldErrors({});
    setPendingCountrySwitch(null);
    setConfirmPrompt(null);
    setSimStatutory("");
    setSimAtcCode("");
  }

  async function executeSaveProfile(bypassConfirm = false) {
    if (!profile || !workspace || !businessId) return;
    const check = validateTaxProfileSave(profile, workspace.profile, latestClosedPeriod);
    setFieldErrors(check.fieldErrors);
    if (!check.valid) {
      toast.error(check.errors[0]);
      return;
    }
    if (!bypassConfirm && check.requiresConfirmation && check.confirmationPrompt) {
      setConfirmPrompt(check.confirmationPrompt);
      return;
    }
    setConfirmPrompt(null);
    setBusy(true);
    try {
      await saveBusinessTaxProfile(profile, workspace.profile, state.userEmail);
      await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
      setDraft(null);
      refreshShop();
      toast.success("Tax configuration saved forward-effectively.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save tax configuration.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCustomCode() {
    if (!businessId || !countryPack.codesEditable) return;
    const payload = {
      businessId,
      presetRuleId: null,
      code: newCode.trim().toUpperCase(),
      name: newCodeName.trim(),
      rate: Number(newCodeRate || 0),
      customRate: Number(newCodeRate || 0),
      taxCategory: newCodeCategory,
      scope: newCodeScope,
      validFrom: newCodeValidFrom,
      validTo: null,
      isActive: true,
      isDefaultSales: false,
      isDefaultPurchase: false,
    };
    const check = validateBusinessTaxCodeSave(payload);
    if (!check.valid) {
      toast.error(check.errors[0]);
      return;
    }
    setBusy(true);
    try {
      await saveCustomBusinessTaxCode(payload, state.userEmail);
      await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
      setNewCode("");
      setNewCodeName("");
      toast.success(`Custom tax code ${payload.code} added.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add custom tax code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleInlineGenericRateSave(code: BusinessTaxCode, nextRateValue: number) {
    if (!businessId || !countryPack.codesEditable) return;
    const rateKeyMap: Record<string, keyof GenericRateTable> = {
      STD: "standard",
      RED: "reduced",
      ZERO: "zero",
      EXEMPT: "exempt",
    };
    const tableKey = rateKeyMap[code.code.toUpperCase()];
    if (tableKey) {
      const currentOther = profile?.other ?? createDefaultOtherSettings();
      updateDraftProfile(
        (prev) => ({
          ...prev,
          other: {
            ...(prev.other ?? currentOther),
            rateTable: {
              ...(prev.other?.rateTable ?? currentOther.rateTable),
              [tableKey]: nextRateValue,
            },
          },
        }),
        "other.rateTable",
      );
    }
    setBusy(true);
    try {
      await updateGenericTaxCodeRate(businessId, code, nextRateValue, state.userEmail);
      await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
      toast.success(`Updated ${code.code} rate to ${nextRateValue}%.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update tax code rate.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddOverride() {
    if (!businessId) return;
    const payload = {
      businessId,
      targetType: ovTargetType,
      targetId: ovTargetId,
      taxCodeId: ovTaxCodeId,
      exemptionCertificateNumber: ovCertNo.trim() || null,
      exemptionCertificateExpiry: ovCertExpiry || null,
      reason: ovReason.trim(),
      validFrom: ovValidFrom,
      validTo: ovValidTo || null,
    };
    const check = validateTaxOverrideSave(payload);
    if (!check.valid) {
      toast.error(check.errors[0]);
      return;
    }
    setBusy(true);
    try {
      await saveTaxOverrideRecord(payload, state.userEmail);
      await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
      setOvTargetId("");
      setOvCertNo("");
      setOvCertExpiry("");
      setOvReason("");
      toast.success("Tax override saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save tax override.");
    } finally {
      setBusy(false);
    }
  }

  const filteredAudit = workspace.auditLogs.filter((a) => {
    const actorMatch =
      !auditActorFilter ||
      (a.actorEmail ?? "").toLowerCase().includes(auditActorFilter.toLowerCase());
    const fieldMatch =
      !auditFieldFilter ||
      a.fieldName.toLowerCase().includes(auditFieldFilter.toLowerCase()) ||
      a.entityName.toLowerCase().includes(auditFieldFilter.toLowerCase());
    const dateMatch = !auditDateFilter || a.manilaCreatedAt.startsWith(auditDateFilter);
    return actorMatch && fieldMatch && dateMatch;
  });

  const tabs: { id: TaxSettingsTab; label: string }[] = [
    { id: "profile", label: "Tax profile" },
    { id: "codes", label: "Tax codes" },
    { id: "overrides", label: "Overrides & exemptions" },
    { id: "preview", label: "Test a sample sale" },
    { id: "audit", label: "Audit log" },
  ];

  const categories = Array.from(
    new Map(
      state.items.filter((i) => i.categoryId && i.category).map((i) => [i.categoryId!, i.category]),
    ).entries(),
  );

  const visibleFields = countryPack.fields.filter((f) => !f.showWhen || f.showWhen(profile));
  const coreAndPackFields = visibleFields.filter(
    (f) => f.section === "shared" || f.section === "pack",
  );
  const invoiceFields = visibleFields.filter((f) => f.section === "invoice");

  const activeStatusMeta =
    countryPack.statuses.find((s) => s.value === profile.taxStatus) ?? countryPack.statuses[0];

  function renderFieldError(key: string) {
    const err = fieldErrors[key];
    if (!err) return null;
    return (
      <span role="alert" className="mt-1 block text-xs font-semibold text-destructive">
        {err}
      </span>
    );
  }

  function renderPackField(field: TaxPackFieldDef) {
    const isRequired =
      typeof field.required === "function" ? field.required(profile!) : !!field.required;
    const hasErr = !!fieldErrors[field.key];
    const spanClass = field.colSpan === 2 ? "sm:col-span-2" : "";
    const inputBorderClass = hasErr ? "border-destructive" : "border-border";

    if (field.kind === "country_pack") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">
            {field.label}
            {isRequired && <span className="ml-0.5 text-destructive">*</span>}
          </label>
          <select
            disabled={!canEdit || busy}
            value={profile!.countryCode}
            onChange={(e) => {
              const nextCountry = e.target.value as CountryCode;
              if (nextCountry === profile!.countryCode) return;
              setPendingCountrySwitch({ from: profile!.countryCode, to: nextCountry });
            }}
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            {Object.values(COUNTRY_PACKS).map((cp) => (
              <option key={cp.countryCode} value={cp.countryCode}>
                {cp.countryName}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {countryPack.shortWarningNote && (
            <span className="mt-1 block text-[11px] font-medium text-amber-700 dark:text-amber-400">
              {countryPack.shortWarningNote}
            </span>
          )}
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "tax_status") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">
            {field.label}
            {isRequired && <span className="ml-0.5 text-destructive">*</span>}
          </label>
          <select
            disabled={!canEdit || busy}
            value={profile!.taxStatus}
            onChange={(e) => {
              const nextStatus = e.target.value as TaxStatus;
              const matchedRegime = defaultRegimeForCountryAndStatus(
                profile!.countryCode,
                nextStatus,
                workspace?.regimes,
              );
              updateDraftProfile((prev) => {
                const updated: BusinessTaxProfile = {
                  ...prev,
                  taxStatus: nextStatus,
                  eightPercentIncomeTaxOption:
                    nextStatus === "non_vat" ? !!prev.eightPercentIncomeTaxOption : false,
                  regimeId: matchedRegime?.id ?? prev.regimeId,
                };
                return {
                  ...updated,
                  invoiceTemplateConfig: {
                    ...updated.invoiceTemplateConfig,
                    title: resolveInvoiceTitleForPack(updated),
                  },
                };
              }, field.key);
            }}
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            {countryPack.statuses.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            {activeStatusMeta?.helpText ?? field.helpText}
          </span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "pricing_mode") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
          <select
            disabled={!canEdit || busy}
            value={profile!.priceIncludesTax ? "inclusive" : "exclusive"}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => ({ ...prev, priceIncludesTax: e.target.value === "inclusive" }),
                field.key,
              )
            }
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            <option value="inclusive">Tax-inclusive prices</option>
            <option value="exclusive">Tax-exclusive prices</option>
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "rounding_mode") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
          <select
            disabled={!canEdit || busy}
            value={profile!.roundingMode}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => ({
                  ...prev,
                  roundingMode: e.target.value === "document" ? "document" : "line",
                }),
                field.key,
              )
            }
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            <option value="line">Per line</option>
            <option value="document">Per invoice total</option>
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "default_sales_code") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
          <select
            disabled={!canEdit || busy}
            value={profile!.defaultSalesTaxCodeId ?? ""}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => ({ ...prev, defaultSalesTaxCodeId: e.target.value || null }),
                field.key,
              )
            }
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            <option value="">Auto (from tax status)</option>
            {effectiveTaxCodes
              .filter((c) => c.scope !== "purchases" && !c.isArchived)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name} ({c.rate}%)
                </option>
              ))}
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "default_purchase_code") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
          <select
            disabled={!canEdit || busy}
            value={profile!.defaultPurchaseTaxCodeId ?? ""}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => ({ ...prev, defaultPurchaseTaxCodeId: e.target.value || null }),
                field.key,
              )
            }
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          >
            <option value="">Auto (from tax status)</option>
            {effectiveTaxCodes
              .filter((c) => c.scope !== "sales" && !c.isArchived)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name} ({c.rate}%)
                </option>
              ))}
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "invoice_title") {
      const currentTitle = resolveInvoiceTitleForPack(profile!);
      if (countryPack.invoiceTitleMode === "select") {
        return (
          <div key={field.key} className={spanClass}>
            <label className="text-xs font-medium text-muted-foreground">
              {field.label}
              {isRequired && <span className="ml-0.5 text-destructive">*</span>}
            </label>
            <select
              disabled={!canEdit || busy}
              value={currentTitle}
              onChange={(e) =>
                updateDraftProfile(
                  (prev) => writeProfileField(prev, field.key, e.target.value),
                  field.key,
                )
              }
              className={cn(
                "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                inputBorderClass,
              )}
            >
              {countryPack.invoiceTitleOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
            {renderFieldError(field.key)}
          </div>
        );
      }

      if (
        countryPack.invoiceTitleMode === "computed_sg" ||
        countryPack.invoiceTitleMode === "readonly"
      ) {
        return (
          <div key={field.key} className={spanClass}>
            <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
            <input
              readOnly
              disabled
              value={currentTitle}
              className="mt-1 h-10 w-full rounded-lg border border-border bg-muted/40 px-3 text-sm font-medium text-foreground"
            />
            <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          </div>
        );
      }

      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">
            {field.label}
            {isRequired && <span className="ml-0.5 text-destructive">*</span>}
          </label>
          <input
            disabled={!canEdit || busy}
            value={readProfileField(profile!, field.key)}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => writeProfileField(prev, field.key, e.target.value),
                field.key,
              )
            }
            placeholder={field.placeholder ?? "Invoice"}
            className={cn(
              "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "toggle") {
      const checked = readProfileBool(profile!, field.key);
      return (
        <div
          key={field.key}
          className={cn("rounded-lg border border-border bg-card p-3.5", spanClass)}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="block text-sm font-semibold text-foreground">{field.label}</span>
              <span className="block text-xs text-muted-foreground">{field.helpText}</span>
            </div>
            <input
              type="checkbox"
              disabled={!canEdit || busy}
              checked={checked}
              onChange={(e) =>
                updateDraftProfile(
                  (prev) => writeProfileField(prev, field.key, e.target.checked),
                  field.key,
                )
              }
              className="size-4 accent-primary"
            />
          </div>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "ewt_block") {
      const isTwaEnabled = !!profile!.isWithholdingAgent;

      const handleSaveEditedAtc = async (cat: WithholdingCategory) => {
        if (!businessId || !canEdit) return;
        const rateNum = Number(editingAtcRate);
        if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
          toast.error("Enter a valid rate between 0% and 100%.");
          return;
        }
        setBusy(true);
        try {
          await saveBusinessWithholdingAtcRecord(
            {
              businessId,
              presetCategoryId: cat.presetCategoryId ?? cat.id,
              atcCode: cat.atcCode,
              name: editingAtcName.trim() || cat.name,
              rate: rateNum,
              appliesTo: cat.appliesTo,
              payeeType: cat.payeeType ?? "all",
              formCode: cat.formCode || "2307",
              isTwaOnly: cat.isTwaOnly ?? isTwaOnlyAtc(cat.atcCode),
              isActive: cat.isActive !== false,
              issuanceNote: cat.issuanceNote,
            },
            state.userEmail,
          );
          await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
          setEditingAtcCode(null);
          toast.success(`Updated ATC ${cat.atcCode} (${rateNum}%).`);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not update ATC.");
        } finally {
          setBusy(false);
        }
      };

      const handleToggleAtcActive = async (cat: WithholdingCategory, nextActive: boolean) => {
        if (!businessId || !canEdit) return;
        setBusy(true);
        try {
          await saveBusinessWithholdingAtcRecord(
            {
              businessId,
              presetCategoryId: cat.presetCategoryId ?? cat.id,
              atcCode: cat.atcCode,
              name: cat.name,
              rate: cat.rate,
              appliesTo: cat.appliesTo,
              payeeType: cat.payeeType ?? "all",
              formCode: cat.formCode || "2307",
              isTwaOnly: cat.isTwaOnly ?? isTwaOnlyAtc(cat.atcCode),
              isActive: nextActive,
              issuanceNote: cat.issuanceNote,
            },
            state.userEmail,
          );
          await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
          toast.success(
            `${cat.atcCode} ${nextActive ? "enabled" : "disabled"} for new withholding transactions.`,
          );
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not update ATC status.");
        } finally {
          setBusy(false);
        }
      };

      const handleCreateCustomAtc = async () => {
        if (!businessId || !canEdit) return;
        const codeClean = newAtcCode.trim().toUpperCase();
        const nameClean = newAtcName.trim();
        const rateNum = Number(newAtcRate);
        if (!codeClean || !nameClean) {
          toast.error("Enter both an ATC code and description.");
          return;
        }
        if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
          toast.error("Enter a valid rate between 0% and 100%.");
          return;
        }
        setBusy(true);
        try {
          await saveBusinessWithholdingAtcRecord(
            {
              businessId,
              presetCategoryId: null,
              atcCode: codeClean,
              name: nameClean,
              rate: rateNum,
              appliesTo: newAtcAppliesTo,
              payeeType: newAtcPayeeType,
              formCode: "2307",
              isTwaOnly: newAtcTwaOnly || isTwaOnlyAtc(codeClean),
              isActive: true,
              issuanceNote: "Custom business ATC rate",
            },
            state.userEmail,
          );
          await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
          setNewAtcCode("");
          setNewAtcName("");
          setNewAtcRate("2");
          setNewAtcTwaOnly(false);
          setShowAddAtc(false);
          toast.success(`Added BIR ATC ${codeClean} (${rateNum}%).`);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not add ATC.");
        } finally {
          setBusy(false);
        }
      };

      return (
        <div key={field.key} className={cn("border-t border-border pt-4 space-y-3", spanClass)}>
          <div className="rounded-lg border border-border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    Top Withholding Agent (TWA) Status
                  </h3>
                  <InlineStatus tone={isTwaEnabled ? "nominal" : "warning"}>
                    {isTwaEnabled ? "TWA Active (1% & 2% Unlocked)" : "TWA Off (1% & 2% Locked)"}
                  </InlineStatus>
                </div>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Unlocks 1% goods (WC158/WI158) and 2% services (WC160/WI160) EWT on Supplier Bills
                  &amp; Expenses. Rentals (5%) and Professional Fees (5%–15%) always apply.
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  disabled={!canEdit || busy}
                  checked={isTwaEnabled}
                  onChange={(e) =>
                    updateDraftProfile(
                      (prev) => ({ ...prev, isWithholdingAgent: e.target.checked }),
                      field.key,
                    )
                  }
                  className="size-4 accent-primary"
                />
                Top Withholding Agent
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <div>
                <h4 className="text-xs font-semibold text-foreground">
                  Alphanumeric Tax Code (ATC) Master Table — Form 2307 / EWT &amp; CWT
                </h4>
                <span className="block text-[11px] text-muted-foreground">
                  BIR rates on Net-of-VAT base. Rate edits and custom ATCs log to the CAS audit
                  trail.
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowAddAtc((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Plus className="size-3.5" />
                  {showAddAtc ? "Close" : "Add custom ATC"}
                </button>
              )}
            </div>

            {showAddAtc && canEdit && (
              <div className="border-b border-border bg-muted/20 p-3 grid gap-2.5 sm:grid-cols-6">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground">ATC Code</label>
                  <input
                    value={newAtcCode}
                    onChange={(e) => setNewAtcCode(e.target.value.toUpperCase())}
                    placeholder="e.g. WC140"
                    maxLength={12}
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 font-mono text-xs uppercase text-foreground"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Nature of Income Payment
                  </label>
                  <input
                    value={newAtcName}
                    onChange={(e) => setNewAtcName(e.target.value)}
                    placeholder="e.g. Commissions / Broker Fees"
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs text-foreground"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground">Rate (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={newAtcRate}
                    onChange={(e) => setNewAtcRate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 font-mono text-xs tabular-nums text-foreground"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground">Payee</label>
                  <select
                    value={newAtcPayeeType}
                    onChange={(e) =>
                      setNewAtcPayeeType(e.target.value as "individual" | "corporate" | "all")
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2 text-xs text-foreground"
                  >
                    <option value="all">All</option>
                    <option value="corporate">Corporate</option>
                    <option value="individual">Individual</option>
                  </select>
                </div>
                <div className="flex flex-col justify-between">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={newAtcTwaOnly}
                      onChange={(e) => setNewAtcTwaOnly(e.target.checked)}
                      className="accent-primary"
                    />
                    TWA Only
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreateCustomAtc()}
                    className="mt-1 h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-95"
                  >
                    Save ATC
                  </button>
                </div>
                <div className="sm:col-span-6 flex items-center gap-3 text-[11px]">
                  <span className="font-medium text-muted-foreground">Applies to:</span>
                  {(["goods", "services", "rent", "professional", "all"] as const).map((k) => (
                    <label key={k} className="inline-flex items-center gap-1 capitalize">
                      <input
                        type="radio"
                        name="newAtcAppliesTo"
                        checked={newAtcAppliesTo === k}
                        onChange={() => setNewAtcAppliesTo(k)}
                      />
                      {k}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-border bg-muted/20 text-[11px] font-semibold text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">ATC</th>
                    <th className="px-3 py-2 text-left">Nature of Income Payment</th>
                    <th className="px-3 py-2 text-left">Payee</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-center">Status</th>
                    {canEdit && <th className="px-3 py-2 text-right">Edit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {countryWithholding.map((cat) => {
                    const isEditing = editingAtcCode === cat.atcCode;
                    const twaLocked = (cat.isTwaOnly ?? isTwaOnlyAtc(cat.atcCode)) && !isTwaEnabled;
                    const active = cat.isActive !== false;
                    return (
                      <tr key={cat.atcCode} className={!active ? "opacity-55" : undefined}>
                        <td className="px-3 py-2 font-mono font-semibold text-foreground whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{cat.atcCode}</span>
                            {twaLocked && (
                              <span title="Requires Top Withholding Agent (TWA) enabled">
                                <InlineStatus tone="warning" className="text-[10px]">
                                  <Lock className="size-2.5" />
                                  TWA
                                </InlineStatus>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-foreground">
                          {isEditing ? (
                            <input
                              value={editingAtcName}
                              onChange={(e) => setEditingAtcName(e.target.value)}
                              className="h-8 w-full rounded-lg border border-border bg-input-bg px-2 text-xs text-foreground"
                            />
                          ) : (
                            <span>{cat.name}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 capitalize text-muted-foreground whitespace-nowrap">
                          {cat.payeeType || "all"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-foreground whitespace-nowrap">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={editingAtcRate}
                              onChange={(e) => setEditingAtcRate(e.target.value)}
                              className="h-8 w-20 rounded-lg border border-border bg-input-bg px-2 text-right font-mono text-xs text-foreground"
                            />
                          ) : (
                            `${cat.rate}%`
                          )}
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              disabled={!canEdit || busy}
                              checked={active}
                              onChange={(e) => void handleToggleAtcActive(cat, e.target.checked)}
                              className="accent-primary"
                            />
                            <span className="text-[11px] font-medium">
                              {active ? "Active" : "Off"}
                            </span>
                          </label>
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSaveEditedAtc(cat)}
                                  className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setEditingAtcCode(null)}
                                  className="rounded-lg border border-border px-2 py-1 text-[11px] font-medium"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setEditingAtcCode(cat.atcCode);
                                  setEditingAtcName(cat.name);
                                  setEditingAtcRate(String(cat.rate));
                                }}
                                className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/50"
                              >
                                Edit rate
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      );
    }

    if (field.kind === "ph_pos_compliance_block") {
      const inv = profile!.invoiceTemplateConfig;
      const updateInvField = (
        key:
          | "posPtuNo"
          | "posPtuDateIssued"
          | "posPtuValidUntil"
          | "machineIdNo"
          | "posSupplierName"
          | "posSupplierTin"
          | "posSupplierAddress"
          | "posAccreditationNo"
          | "posAccreditationDateIssued"
          | "posAccreditationValidUntil",
        val: string,
      ) => {
        updateDraftProfile(
          (prev) => ({
            ...prev,
            invoiceTemplateConfig: {
              ...prev.invoiceTemplateConfig,
              [key]: val,
            },
          }),
          `invoiceTemplateConfig.${key}`,
        );
      };

      return (
        <div
          key={field.key}
          className={cn("rounded-lg border border-border bg-card p-4 space-y-4", spanClass)}
        >
          <div>
            <h3 className="text-sm font-semibold text-foreground">{field.label}</h3>
            <span className="block text-xs text-muted-foreground">{field.helpText}</span>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Permit to Use (PTU) &amp; Terminal Identification
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">PTU Number</label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.posPtuNo ?? ""}
                  onChange={(e) => updateInvField("posPtuNo", e.target.value)}
                  placeholder="Enter BIR Permit to Use number"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Machine Identification Number (MIN)
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.machineIdNo ?? ""}
                  onChange={(e) => updateInvField("machineIdNo", e.target.value)}
                  placeholder="Enter BIR Machine ID (MIN)"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">PTU Date Issued</label>
                <input
                  type="date"
                  disabled={!canEdit || busy}
                  value={inv?.posPtuDateIssued ?? ""}
                  onChange={(e) => updateInvField("posPtuDateIssued", e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs tabular-nums text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">PTU Valid Until</label>
                <input
                  type="date"
                  disabled={!canEdit || busy}
                  value={inv?.posPtuValidUntil ?? ""}
                  onChange={(e) => updateInvField("posPtuValidUntil", e.target.value)}
                  className={cn(
                    "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-xs tabular-nums text-foreground",
                    fieldErrors["invoiceTemplateConfig.posPtuValidUntil"]
                      ? "border-destructive"
                      : "border-border",
                  )}
                />
                {renderFieldError("invoiceTemplateConfig.posPtuValidUntil")}
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-3.5 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              POS Supplier / System Provider &amp; Accreditation
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Supplier / Provider Name
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={140}
                  value={inv?.posSupplierName ?? ""}
                  onChange={(e) => updateInvField("posSupplierName", e.target.value)}
                  placeholder="Registered name of POS software/hardware provider"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Supplier TIN</label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={32}
                  value={inv?.posSupplierTin ?? ""}
                  onChange={(e) => updateInvField("posSupplierTin", e.target.value)}
                  placeholder="000-000-000-000"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Supplier Registered Address
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={240}
                  value={inv?.posSupplierAddress ?? ""}
                  onChange={(e) => updateInvField("posSupplierAddress", e.target.value)}
                  placeholder="Registered business address of POS supplier"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Supplier Accreditation Number
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.posAccreditationNo ?? ""}
                  onChange={(e) => updateInvField("posAccreditationNo", e.target.value)}
                  placeholder="Enter BIR supplier accreditation number"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div className="grid gap-3 grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Accred. Date Issued
                  </label>
                  <input
                    type="date"
                    disabled={!canEdit || busy}
                    value={inv?.posAccreditationDateIssued ?? ""}
                    onChange={(e) => updateInvField("posAccreditationDateIssued", e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs tabular-nums text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Accred. Valid Until
                  </label>
                  <input
                    type="date"
                    disabled={!canEdit || busy}
                    value={inv?.posAccreditationValidUntil ?? ""}
                    onChange={(e) => updateInvField("posAccreditationValidUntil", e.target.value)}
                    className={cn(
                      "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-xs tabular-nums text-foreground",
                      fieldErrors["invoiceTemplateConfig.posAccreditationValidUntil"]
                        ? "border-destructive"
                        : "border-border",
                    )}
                  />
                </div>
              </div>
            </div>
            {renderFieldError("invoiceTemplateConfig.posAccreditationValidUntil")}
          </div>
        </div>
      );
    }

    if (field.kind === "bir_eis_block") {
      const ruleRef = countryPack.statutoryConfig.eisRuleRef ?? "RMC 98-2026";
      const deadlineLabel = countryPack.statutoryConfig.eisDeadlineLabel ?? "31 Dec 2026";
      return (
        <div
          key={field.key}
          className={cn(
            "rounded-lg border bg-card p-3.5 space-y-2.5",
            fieldErrors.eisConfig || fieldErrors["eisConfig.ptiNumber"]
              ? "border-destructive"
              : "border-border",
            spanClass,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-foreground">
                {field.label} ({ruleRef} deadline: {deadlineLabel})
              </h4>
              <span className="block text-[11px] text-muted-foreground">{field.helpText}</span>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                disabled={!canEdit || busy}
                checked={profile!.eisConfig.enabled}
                onChange={(e) =>
                  updateDraftProfile(
                    (prev) => ({
                      ...prev,
                      eisConfig: { ...prev.eisConfig, enabled: e.target.checked },
                    }),
                    "eisConfig",
                  )
                }
                className="accent-primary"
              />
              Enable EIS queue
            </label>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                disabled={!canEdit || busy}
                checked={profile!.eisConfig.hasPtiPermit}
                onChange={(e) =>
                  updateDraftProfile(
                    (prev) => ({
                      ...prev,
                      eisConfig: { ...prev.eisConfig, hasPtiPermit: e.target.checked },
                    }),
                    "eisConfig",
                  )
                }
                className="accent-primary"
              />
              Has Permit to Issue (PTI)
            </label>
            <input
              disabled={!canEdit || busy}
              value={profile!.eisConfig.ptiNumber}
              onChange={(e) =>
                updateDraftProfile(
                  (prev) => ({
                    ...prev,
                    eisConfig: { ...prev.eisConfig, ptiNumber: e.target.value },
                  }),
                  "eisConfig.ptiNumber",
                )
              }
              placeholder="PTI number"
              className={cn(
                "h-9 rounded-lg border bg-input-bg px-3 font-mono text-xs text-foreground",
                fieldErrors["eisConfig.ptiNumber"] ? "border-destructive" : "border-border",
              )}
            />
            <select
              disabled={!canEdit || busy}
              value={profile!.eisConfig.eisCertificationStatus}
              onChange={(e) =>
                updateDraftProfile((prev) => ({
                  ...prev,
                  eisConfig: {
                    ...prev.eisConfig,
                    eisCertificationStatus: e.target
                      .value as BusinessTaxProfile["eisConfig"]["eisCertificationStatus"],
                  },
                }))
              }
              className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
            >
              <option value="not_applied">EIS cert: Not applied</option>
              <option value="pti_granted">EIS cert: PTI granted</option>
              <option value="certified">EIS cert: Certified</option>
            </select>
          </div>
          {renderFieldError("eisConfig")}
          {renderFieldError("eisConfig.ptiNumber")}
        </div>
      );
    }

    if (field.kind === "sg_invoicenow_block") {
      const sg = profile!.sg ?? createDefaultSgSettings();
      return (
        <div
          key={field.key}
          className={cn("rounded-lg border border-border bg-card p-3.5 space-y-2.5", spanClass)}
        >
          <div>
            <h4 className="text-xs font-semibold text-foreground">{field.label}</h4>
            <span className="block text-[11px] text-muted-foreground">{field.helpText}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">Provider name</label>
              <input
                disabled={!canEdit || busy}
                value={sg.invoiceNow.providerName}
                onChange={(e) =>
                  updateDraftProfile((prev) => {
                    const cur = prev.sg ?? createDefaultSgSettings();
                    return {
                      ...prev,
                      sg: {
                        ...cur,
                        invoiceNow: { ...cur.invoiceNow, providerName: e.target.value },
                      },
                    };
                  })
                }
                placeholder="e.g. Storecove / Xero"
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">Peppol ID</label>
              <input
                disabled={!canEdit || busy}
                value={sg.invoiceNow.peppolId}
                onChange={(e) =>
                  updateDraftProfile((prev) => {
                    const cur = prev.sg ?? createDefaultSgSettings();
                    return {
                      ...prev,
                      sg: {
                        ...cur,
                        invoiceNow: { ...cur.invoiceNow, peppolId: e.target.value },
                      },
                    };
                  })
                }
                placeholder="0195:SGUEN..."
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">Start date</label>
              <input
                type="date"
                disabled={!canEdit || busy}
                value={sg.invoiceNow.startDate}
                onChange={(e) =>
                  updateDraftProfile((prev) => {
                    const cur = prev.sg ?? createDefaultSgSettings();
                    return {
                      ...prev,
                      sg: {
                        ...cur,
                        invoiceNow: { ...cur.invoiceNow, startDate: e.target.value },
                      },
                    };
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">Status</label>
              <select
                disabled={!canEdit || busy}
                value={sg.invoiceNow.status}
                onChange={(e) =>
                  updateDraftProfile((prev) => {
                    const cur = prev.sg ?? createDefaultSgSettings();
                    return {
                      ...prev,
                      sg: {
                        ...cur,
                        invoiceNow: {
                          ...cur.invoiceNow,
                          status: e.target.value as NonNullable<
                            BusinessTaxProfile["sg"]
                          >["invoiceNow"]["status"],
                        },
                      },
                    };
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
              >
                <option value="not_registered">Not registered</option>
                <option value="onboarding">Onboarding</option>
                <option value="active">Active</option>
              </select>
            </div>
          </div>
        </div>
      );
    }

    if (field.kind === "us_permits_list") {
      const us = profile!.us ?? createDefaultUsSettings();
      const permits = us.permits ?? [];
      return (
        <div
          key={field.key}
          className={cn(
            "rounded-lg border bg-card p-3.5 space-y-3",
            hasErr ? "border-destructive" : "border-border",
            spanClass,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-foreground">
                {field.label}
                {isRequired && <span className="ml-0.5 text-destructive">*</span>}
              </h4>
              <span className="block text-[11px] text-muted-foreground">{field.helpText}</span>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  updateDraftProfile((prev) => {
                    const cur = prev.us ?? createDefaultUsSettings();
                    return {
                      ...prev,
                      us: {
                        ...cur,
                        permits: [
                          ...(cur.permits ?? []),
                          {
                            id: `permit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            state: cur.homeState || "",
                            permitNumber: "",
                            effectiveDate: prev.statusEffectiveFrom,
                          },
                        ],
                      },
                    };
                  }, field.key)
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/50"
              >
                <Plus className="size-3.5" />
                Add state permit
              </button>
            )}
          </div>

          {permits.length === 0 ? (
            <span className="block text-xs text-muted-foreground">No state permits added yet.</span>
          ) : (
            <div className="space-y-2">
              {permits.map((permit, idx) => (
                <div
                  key={permit.id}
                  className="grid gap-2 sm:grid-cols-[100px_1fr_160px_auto] items-center"
                >
                  <input
                    disabled={!canEdit || busy}
                    maxLength={2}
                    value={permit.state}
                    onChange={(e) =>
                      updateDraftProfile((prev) => {
                        const cur = prev.us ?? createDefaultUsSettings();
                        const nextPermits = cur.permits.map((p, i) =>
                          i === idx ? { ...p, state: e.target.value.toUpperCase() } : p,
                        );
                        return { ...prev, us: { ...cur, permits: nextPermits } };
                      }, field.key)
                    }
                    placeholder="State (CA)"
                    className="h-9 rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                  />
                  <input
                    disabled={!canEdit || busy}
                    value={permit.permitNumber}
                    onChange={(e) =>
                      updateDraftProfile((prev) => {
                        const cur = prev.us ?? createDefaultUsSettings();
                        const nextPermits = cur.permits.map((p, i) =>
                          i === idx ? { ...p, permitNumber: e.target.value } : p,
                        );
                        return { ...prev, us: { ...cur, permits: nextPermits } };
                      }, field.key)
                    }
                    placeholder="Permit number"
                    className="h-9 rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                  />
                  <input
                    type="date"
                    disabled={!canEdit || busy}
                    value={permit.effectiveDate}
                    onChange={(e) =>
                      updateDraftProfile((prev) => {
                        const cur = prev.us ?? createDefaultUsSettings();
                        const nextPermits = cur.permits.map((p, i) =>
                          i === idx ? { ...p, effectiveDate: e.target.value } : p,
                        );
                        return { ...prev, us: { ...cur, permits: nextPermits } };
                      }, field.key)
                    }
                    className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label="Remove permit"
                      onClick={() =>
                        updateDraftProfile((prev) => {
                          const cur = prev.us ?? createDefaultUsSettings();
                          return {
                            ...prev,
                            us: {
                              ...cur,
                              permits: cur.permits.filter((_, i) => i !== idx),
                            },
                          };
                        }, field.key)
                      }
                      className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "link_to_overrides") {
      return (
        <div
          key={field.key}
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3.5",
            spanClass,
          )}
        >
          <div>
            <h4 className="text-sm font-semibold text-foreground">{field.label}</h4>
            <span className="block text-xs text-muted-foreground">{field.helpText}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setOvTargetType("customer");
              setActiveTab("overrides");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted/50"
          >
            Open Overrides &amp; exemptions
            <ExternalLink className="size-3.5" />
          </button>
        </div>
      );
    }

    if (field.kind === "generic_rate_table") {
      const other = profile!.other ?? createDefaultOtherSettings();
      const rt = other.rateTable;
      const rows: Array<{ key: keyof GenericRateTable; label: string; hint: string }> = [
        { key: "standard", label: "Standard rate (%)", hint: "Main VAT/GST rate" },
        { key: "reduced", label: "Reduced rate (%)", hint: "Essential goods / lower tier" },
        { key: "zero", label: "Zero rate (%)", hint: "Exports & zero-rated items" },
        { key: "exempt", label: "Exempt (%)", hint: "Tax-exempt supplies (usually 0%)" },
      ];
      return (
        <div
          key={field.key}
          className={cn(
            "rounded-lg border bg-card p-3.5 space-y-3",
            hasErr ? "border-destructive" : "border-border",
            spanClass,
          )}
        >
          <div>
            <h4 className="text-xs font-semibold text-foreground">{field.label}</h4>
            <span className="block text-[11px] text-muted-foreground">{field.helpText}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {rows.map((r) => (
              <div key={r.key}>
                <label className="text-[11px] font-medium text-muted-foreground">{r.label}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  disabled={!canEdit || busy}
                  value={rt[r.key]}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    updateDraftProfile((prev) => {
                      const cur = prev.other ?? createDefaultOtherSettings();
                      return {
                        ...prev,
                        other: {
                          ...cur,
                          rateTable: {
                            ...cur.rateTable,
                            [r.key]: Number.isFinite(num) ? num : 0,
                          },
                        },
                      };
                    }, field.key);
                  }}
                  className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <span className="mt-0.5 block text-[10px] text-muted-foreground">{r.hint}</span>
              </div>
            ))}
          </div>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "textarea") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-medium text-muted-foreground">
            {field.label}
            {isRequired && <span className="ml-0.5 text-destructive">*</span>}
          </label>
          <textarea
            rows={2}
            disabled={!canEdit || busy}
            value={readProfileField(profile!, field.key)}
            onChange={(e) =>
              updateDraftProfile(
                (prev) => writeProfileField(prev, field.key, e.target.value),
                field.key,
              )
            }
            placeholder={field.placeholder}
            className={cn(
              "mt-1 w-full rounded-lg border bg-input-bg p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              inputBorderClass,
            )}
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
          {renderFieldError(field.key)}
        </div>
      );
    }

    // Default text or date field
    return (
      <div key={field.key} className={spanClass}>
        <label className="text-xs font-medium text-muted-foreground">
          {field.label}
          {isRequired && <span className="ml-0.5 text-destructive">*</span>}
        </label>
        <input
          type={field.kind === "date" ? "date" : "text"}
          disabled={!canEdit || busy}
          maxLength={field.maxLength}
          value={readProfileField(profile!, field.key)}
          onChange={(e) =>
            updateDraftProfile(
              (prev) => writeProfileField(prev, field.key, e.target.value),
              field.key,
            )
          }
          placeholder={field.placeholder}
          className={cn(
            "mt-1 h-10 w-full rounded-lg border bg-input-bg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            field.mono ? "font-mono" : "font-medium",
            inputBorderClass,
          )}
        />
        <span className="mt-1 block text-[11px] text-muted-foreground">{field.helpText}</span>
        {renderFieldError(field.key)}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SegmentedBar variant="underline" value={activeTab} onChange={setActiveTab} options={tabs} />

      {/* TAB 1: TAX PROFILE (100% rendered from country pack config) */}
      {activeTab === "profile" && (
        <div className="space-y-4">
          {profile.countryCode === "PH" &&
            (() => {
              const phComplianceAlert = getPhPosComplianceAlert(profile);
              if (!phComplianceAlert.hasAlert || !phComplianceAlert.bannerMessage) return null;
              return (
                <LedgerSurface className="border-l-2 border-l-amber-600/80 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-foreground">
                        Philippine BIR POS receipt compliance alert
                      </h3>
                      <span className="block text-xs leading-relaxed text-muted-foreground">
                        {phComplianceAlert.bannerMessage}
                      </span>
                    </div>
                  </div>
                </LedgerSurface>
              );
            })()}

          {pendingCountrySwitch && (
            <LedgerSurface className="border-l-2 border-l-amber-600/80 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Switch country pack?</h3>
                  <span className="block text-xs text-muted-foreground">
                    Switching to {getCountryPack(pendingCountrySwitch.to).countryName} clears fields
                    exclusive to {getCountryPack(pendingCountrySwitch.from).countryName}.
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button onClick={confirmCountrySwitch} disabled={busy}>
                  Continue
                </Button>
                <button
                  type="button"
                  onClick={() => setPendingCountrySwitch(null)}
                  className="h-9 rounded-lg border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted/50"
                >
                  Cancel
                </button>
              </div>
            </LedgerSurface>
          )}

          <LedgerSurface className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {coreAndPackFields.map((field) => renderPackField(field))}
            </div>

            {invoiceFields.length > 0 && (
              <div className="border-t border-border pt-4 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Invoice wording, number series &amp; reporting
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {invoiceFields.map((field) => renderPackField(field))}
                </div>
              </div>
            )}
          </LedgerSurface>

          {confirmPrompt && (
            <LedgerSurface className="border-l-2 border-l-amber-600/80 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Confirm forward-effective tax change
                  </h3>
                  <span className="block text-xs text-muted-foreground">{confirmPrompt}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void executeSaveProfile(true)} disabled={busy}>
                  Confirm &amp; save
                </Button>
                <button
                  type="button"
                  onClick={() => setConfirmPrompt(null)}
                  className="h-9 rounded-lg border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted/50"
                >
                  Cancel
                </button>
              </div>
            </LedgerSurface>
          )}

          {canEdit && (
            <ActionBar>
              <Button disabled={busy} onClick={() => void executeSaveProfile(false)}>
                Save tax configuration
              </Button>
            </ActionBar>
          )}
        </div>
      )}

      {/* TAB 2: TAX CODES */}
      {activeTab === "codes" && (
        <div className="space-y-4">
          {!countryPack.codesEditable && (
            <LedgerSurface className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {countryPack.countryName} tax codes are locked statutory presets. Use Overrides
                  &amp; exemptions for item or customer exceptions.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("overrides")}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted/50"
              >
                Go to Overrides &amp; exemptions
              </button>
            </LedgerSurface>
          )}

          <LedgerSurface divided>
            {effectiveTaxCodes.map((code) => (
              <LedgerRow
                key={code.id}
                leading={
                  code.isLocked ? (
                    <Lock className="size-4 text-muted-foreground" />
                  ) : (
                    <Sparkles className="size-4 text-primary" />
                  )
                }
                title={`${code.code} · ${code.name}`}
                subtitle={`${code.taxCategory.replace(/_/g, " ")} · Effective ${code.validFrom}${code.issuanceNote ? ` · ${code.issuanceNote}` : ""}`}
                trailing={
                  countryPack.codesEditable && canEdit ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        disabled={busy}
                        defaultValue={code.rate}
                        onBlur={(e) => {
                          const next = Number(e.target.value);
                          if (Number.isFinite(next) && next !== code.rate) {
                            void handleInlineGenericRateSave(code, next);
                          }
                        }}
                        aria-label={`Rate for ${code.code}`}
                        className="h-9 w-24 rounded-lg border border-border bg-input-bg px-2.5 text-right font-mono text-xs text-foreground"
                      />
                      <span className="text-xs font-medium text-muted-foreground">%</span>
                    </div>
                  ) : (
                    <InlineStatus tone={code.isLocked ? "muted" : "accent"}>
                      {code.rate}% {code.isLocked ? "Locked preset" : "Custom"}
                    </InlineStatus>
                  )
                }
              />
            ))}
          </LedgerSurface>

          {canEdit && countryPack.codesEditable && (
            <LedgerSurface className="space-y-3 p-5">
              <h3 className="text-sm font-semibold text-foreground">Add custom tax code</h3>
              <span className="block text-xs text-muted-foreground">
                Add extra VAT/GST rates or local surcharges for this country pack.
              </span>
              <div className="grid gap-3 sm:grid-cols-5">
                <input
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Code (e.g. LGU2)"
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <input
                  value={newCodeName}
                  onChange={(e) => setNewCodeName(e.target.value)}
                  placeholder="Description"
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground sm:col-span-2"
                />
                <input
                  type="number"
                  step="0.01"
                  value={newCodeRate}
                  onChange={(e) => setNewCodeRate(e.target.value)}
                  placeholder="Rate %"
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <input
                  type="date"
                  value={newCodeValidFrom}
                  onChange={(e) => setNewCodeValidFrom(e.target.value)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={newCodeCategory}
                  onChange={(e) => setNewCodeCategory(e.target.value as TaxCategory)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="output_tax">Output tax</option>
                  <option value="input_tax">Input tax</option>
                  <option value="exempt">Exempt</option>
                  <option value="zero_rated">Zero-rated</option>
                </select>
                <select
                  value={newCodeScope}
                  onChange={(e) => setNewCodeScope(e.target.value as TaxScope)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="both">Sales &amp; Purchases</option>
                  <option value="sales">Sales only</option>
                  <option value="purchases">Purchases only</option>
                </select>
                <Button disabled={busy} onClick={() => void handleCreateCustomCode()}>
                  <Plus className="size-4" />
                  Add custom code
                </Button>
              </div>
            </LedgerSurface>
          )}
        </div>
      )}

      {/* TAB 3: OVERRIDES & EXEMPTIONS */}
      {activeTab === "overrides" && (
        <div className="space-y-4">
          {canEdit && (
            <LedgerSurface className="space-y-3 p-5">
              <h3 className="text-sm font-semibold text-foreground">
                Add item, category, or customer exemption override
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={ovTargetType}
                  onChange={(e) => {
                    setOvTargetType(e.target.value as "item" | "category" | "customer");
                    setOvTargetId("");
                  }}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                >
                  <option value="item">Item override</option>
                  <option value="category">Category override</option>
                  <option value="customer">Customer / Exemption cert</option>
                </select>

                <select
                  value={ovTargetId}
                  onChange={(e) => setOvTargetId(e.target.value)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="">Select {ovTargetType}...</option>
                  {ovTargetType === "item" &&
                    state.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  {ovTargetType === "category" &&
                    categories.map(([cid, label]) => (
                      <option key={cid} value={cid}>
                        {label}
                      </option>
                    ))}
                  {ovTargetType === "customer" &&
                    state.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>

                <select
                  value={ovTaxCodeId}
                  onChange={(e) => setOvTaxCodeId(e.target.value)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="">Select tax code...</option>
                  {effectiveTaxCodes
                    .filter((c) => !c.isArchived)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.rate}%
                      </option>
                    ))}
                </select>
              </div>

              {ovTargetType === "customer" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={ovCertNo}
                    onChange={(e) => setOvCertNo(e.target.value)}
                    placeholder="Tax exemption certificate number (e.g. Resale Cert / PEZA)"
                    className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                  <input
                    type="date"
                    value={ovCertExpiry}
                    onChange={(e) => setOvCertExpiry(e.target.value)}
                    className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  value={ovReason}
                  onChange={(e) => setOvReason(e.target.value)}
                  placeholder="Mandatory reason (e.g. Resale certificate on file)"
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground sm:col-span-2"
                />
                <input
                  type="date"
                  value={ovValidFrom}
                  onChange={(e) => setOvValidFrom(e.target.value)}
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                />
                <input
                  type="date"
                  value={ovValidTo}
                  onChange={(e) => setOvValidTo(e.target.value)}
                  placeholder="Optional end date"
                  className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>

              <Button disabled={busy} onClick={() => void handleAddOverride()}>
                <ShieldCheck className="size-4" />
                Save override
              </Button>
            </LedgerSurface>
          )}

          <LedgerSurface divided>
            {workspace.overrides.filter((o) => !o.isArchived).length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No active overrides configured yet. Transactions use Business Defaults and Country
                Presets.
              </div>
            ) : (
              workspace.overrides
                .filter((o) => !o.isArchived)
                .map((ov) => {
                  const code =
                    effectiveTaxCodes.find((c) => c.id === ov.taxCodeId) ??
                    workspace.businessTaxCodes.find((c) => c.id === ov.taxCodeId);
                  return (
                    <LedgerRow
                      key={ov.id}
                      title={`${ov.targetType.toUpperCase()} override -> ${code?.code ?? "Tax Code"} (${code?.rate ?? 0}%)`}
                      subtitle={`Reason: ${ov.reason} · Valid ${ov.validFrom}${ov.validTo ? ` to ${ov.validTo}` : ""}${ov.exemptionCertificateNumber ? ` · Cert #${ov.exemptionCertificateNumber}` : ""}`}
                      trailing={
                        canEdit ? (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!businessId) return;
                              await archiveTaxOverrideRecord(businessId, ov.id, state.userEmail);
                              await qc.invalidateQueries({
                                queryKey: ["tax-workspace", businessId],
                              });
                              toast.success("Override archived.");
                            }}
                            className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            aria-label="Archive override"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        ) : undefined
                      }
                    />
                  );
                })
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 4: TEST A SAMPLE SALE PREVIEW */}
      {activeTab === "preview" && (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr] md:items-start">
          <LedgerSurface className="space-y-3 p-5">
            <div className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                Test a sample sale ({countryPack.countryName})
              </h3>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Unit price</label>
                <input
                  type="number"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={simQty}
                  onChange={(e) => setSimQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Item (optional)</label>
                <select
                  value={simItemId}
                  onChange={(e) => setSimItemId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="">Any generic item</option>
                  {state.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Customer (optional)
                </label>
                <select
                  value={simCustomerId}
                  onChange={(e) => setSimCustomerId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="">Walk-in customer</option>
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Document date</label>
                <input
                  type="date"
                  value={simDate}
                  onChange={(e) => setSimDate(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>
              {profile.countryCode === "PH" && (
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Statutory discount
                  </label>
                  <select
                    value={simStatutory}
                    onChange={(e) => setSimStatutory(e.target.value as "" | StatutoryDiscountType)}
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                  >
                    <option value="">None</option>
                    <option value="senior_citizen">Senior Citizen (20% + VAT exempt)</option>
                    <option value="pwd">PWD (20% + VAT exempt)</option>
                  </select>
                </div>
              )}
            </div>
            {profile.countryCode === "PH" && profile.isWithholdingAgent && (
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Expanded Withholding ATC (optional)
                </label>
                <select
                  value={simAtcCode}
                  onChange={(e) => setSimAtcCode(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="">None</option>
                  {countryWithholding.map((w) => (
                    <option key={w.id} value={w.atcCode}>
                      {w.atcCode} — {w.name} ({w.rate}%)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </LedgerSurface>

          <LedgerSurface className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Resolution &amp; breakdown</h3>
            {simulationResult && simulationResult.lines[0] && (
              <>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <InlineStatus tone="accent">
                    Layer: {simulationResult.lines[0].resolutionLayer.replace(/_/g, " ")}
                  </InlineStatus>
                  <span>·</span>
                  <span className="font-mono font-medium text-foreground">
                    Code: {simulationResult.lines[0].taxCode} ({simulationResult.lines[0].rate}%)
                  </span>
                  <span>·</span>
                  <span>Title: {resolveInvoiceTitleForPack(profile)}</span>
                </div>
                <span className="block text-xs text-muted-foreground">
                  <CheckCircle2 className="mr-1 inline size-3.5 text-emerald-700 dark:text-emerald-400" />
                  {simulationResult.lines[0].resolutionReason}
                </span>
                <div className="space-y-1.5 border-t border-border pt-3 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxable Base</span>
                    <span className="font-semibold">
                      {simulationResult.totals.vatableSales.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Tax Amount</span>
                    <span className="font-semibold">
                      {simulationResult.totals.taxAmount.toFixed(2)}
                    </span>
                  </div>
                  {simulationResult.countryCode === "US" &&
                    (simulationResult.totals.stateTaxAmount !== undefined ||
                      simulationResult.totals.localTaxAmount !== undefined) && (
                      <>
                        <div className="flex justify-between pl-3 text-[11px]">
                          <span className="text-muted-foreground">State sales tax</span>
                          <span className="font-medium">
                            {(simulationResult.totals.stateTaxAmount ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between pl-3 text-[11px]">
                          <span className="text-muted-foreground">Local sales tax</span>
                          <span className="font-medium">
                            {(simulationResult.totals.localTaxAmount ?? 0).toFixed(2)}
                          </span>
                        </div>
                      </>
                    )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Exempt / Zero-Rated</span>
                    <span className="font-semibold">
                      {(
                        simulationResult.totals.exemptSales + simulationResult.totals.zeroRatedSales
                      ).toFixed(2)}
                    </span>
                  </div>
                  {simulationResult.totals.statutoryDiscount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Statutory Discount (SC/PWD)</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        -{simulationResult.totals.statutoryDiscount.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {simulationResult.totals.withholdingAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Withholding Tax Deducted</span>
                      <span className="font-semibold">
                        -{simulationResult.totals.withholdingAmount.toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
                    <span>Net Payable</span>
                    <span>{simulationResult.totals.netPayable.toFixed(2)}</span>
                  </div>
                </div>
              </>
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 5: AUDIT LOG */}
      {activeTab === "audit" && (
        <div className="space-y-4">
          <LedgerSurface className="grid gap-3 p-4 sm:grid-cols-3">
            <input
              value={auditActorFilter}
              onChange={(e) => setAuditActorFilter(e.target.value)}
              placeholder="Filter by user email"
              className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
            />
            <input
              value={auditFieldFilter}
              onChange={(e) => setAuditFieldFilter(e.target.value)}
              placeholder="Filter by field or table"
              className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
            />
            <input
              type="date"
              value={auditDateFilter}
              onChange={(e) => setAuditDateFilter(e.target.value)}
              className="h-10 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
            />
          </LedgerSurface>

          <LedgerSurface divided>
            {filteredAudit.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No settings audit entries match your filter yet.
              </div>
            ) : (
              filteredAudit.map((entry) => (
                <LedgerRow
                  key={entry.id}
                  leading={<History className="size-4 text-muted-foreground" />}
                  title={`${entry.entityName} · ${entry.fieldName}`}
                  subtitle={`${entry.actorEmail || "System"} · ${formatAuditValue(entry.oldValue)} → ${formatAuditValue(entry.newValue)} · ${entry.manilaCreatedAt}${entry.reason ? ` · ${entry.reason}` : ""}`}
                  trailing={
                    <InlineStatus tone="muted">{entry.effectiveDate || "Immediate"}</InlineStatus>
                  }
                />
              ))
            )}
          </LedgerSurface>
        </div>
      )}
    </div>
  );
}
