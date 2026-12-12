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

import {
  ActionBar,
  GroupCard,
  ListRow,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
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
} from "@/lib/tax/types";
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
      <p role="alert" className="mt-1 text-xs font-semibold text-destructive">
        {err}
      </p>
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
          <label className="text-xs font-semibold text-muted-foreground">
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
              inputBorderClass,
            )}
          >
            {Object.values(COUNTRY_PACKS).map((cp) => (
              <option key={cp.countryCode} value={cp.countryCode}>
                {cp.countryName}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {countryPack.shortWarningNote && (
            <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {countryPack.shortWarningNote}
            </p>
          )}
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "tax_status") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
              inputBorderClass,
            )}
          >
            {countryPack.statuses.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {activeStatusMeta?.helpText ?? field.helpText}
          </p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "pricing_mode") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">{field.label}</label>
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
              inputBorderClass,
            )}
          >
            <option value="inclusive">Tax-inclusive prices</option>
            <option value="exclusive">Tax-exclusive prices</option>
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "rounding_mode") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">{field.label}</label>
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
              inputBorderClass,
            )}
          >
            <option value="line">Per line</option>
            <option value="document">Per invoice total</option>
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "default_sales_code") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">{field.label}</label>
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm text-foreground",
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
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "default_purchase_code") {
      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">{field.label}</label>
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm text-foreground",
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
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "invoice_title") {
      const currentTitle = resolveInvoiceTitleForPack(profile!);
      if (countryPack.invoiceTitleMode === "select") {
        return (
          <div key={field.key} className={spanClass}>
            <label className="text-xs font-semibold text-muted-foreground">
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
                "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
                inputBorderClass,
              )}
            >
              {countryPack.invoiceTitleOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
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
            <label className="text-xs font-semibold text-muted-foreground">{field.label}</label>
            <input
              readOnly
              disabled
              value={currentTitle}
              className="mt-1 h-11 w-full rounded-2xl border border-border bg-muted/50 px-3.5 text-sm font-semibold text-foreground"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          </div>
        );
      }

      return (
        <div key={field.key} className={spanClass}>
          <label className="text-xs font-semibold text-muted-foreground">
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
              "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm font-semibold text-foreground",
              inputBorderClass,
            )}
          />
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "toggle") {
      const checked = readProfileBool(profile!, field.key);
      return (
        <div
          key={field.key}
          className={cn("rounded-2xl border border-border/80 bg-muted/25 p-3.5", spanClass)}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">{field.label}</p>
              <p className="text-xs text-muted-foreground">{field.helpText}</p>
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
              className="size-5 accent-primary"
            />
          </div>
          {renderFieldError(field.key)}
        </div>
      );
    }

    if (field.kind === "ewt_block") {
      return (
        <div key={field.key} className={cn("border-t border-border/80 pt-4 space-y-3", spanClass)}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">{field.label}</p>
              <p className="text-xs text-muted-foreground">{field.helpText}</p>
            </div>
            <input
              type="checkbox"
              disabled={!canEdit || busy}
              checked={profile!.isWithholdingAgent}
              onChange={(e) =>
                updateDraftProfile(
                  (prev) => ({ ...prev, isWithholdingAgent: e.target.checked }),
                  field.key,
                )
              }
              className="size-5 accent-primary"
            />
          </div>

          {profile!.isWithholdingAgent && countryWithholding.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {countryWithholding.map((cat) => {
                const checked = profile!.enabledWithholdingCategoryIds.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-2.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      disabled={!canEdit || busy}
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...profile!.enabledWithholdingCategoryIds, cat.id]
                          : profile!.enabledWithholdingCategoryIds.filter((x) => x !== cat.id);
                        updateDraftProfile((prev) => ({
                          ...prev,
                          enabledWithholdingCategoryIds: next,
                        }));
                      }}
                      className="mt-0.5 accent-primary"
                    />
                    <span>
                      <strong className="text-foreground">
                        {cat.atcCode} ({cat.rate}%)
                      </strong>{" "}
                      — {cat.name}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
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
          className={cn("rounded-2xl border border-border bg-muted/25 p-4 space-y-4", spanClass)}
        >
          <div>
            <p className="text-sm font-bold text-foreground">{field.label}</p>
            <p className="text-xs text-muted-foreground">{field.helpText}</p>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Permit to Use (PTU) &amp; Terminal Identification
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">PTU Number</label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.posPtuNo ?? ""}
                  onChange={(e) => updateInvField("posPtuNo", e.target.value)}
                  placeholder="Enter BIR Permit to Use number"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Machine Identification Number (MIN)
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.machineIdNo ?? ""}
                  onChange={(e) => updateInvField("machineIdNo", e.target.value)}
                  placeholder="Enter BIR Machine ID (MIN)"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  PTU Date Issued
                </label>
                <input
                  type="date"
                  disabled={!canEdit || busy}
                  value={inv?.posPtuDateIssued ?? ""}
                  onChange={(e) => updateInvField("posPtuDateIssued", e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs tabular-nums text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  PTU Valid Until
                </label>
                <input
                  type="date"
                  disabled={!canEdit || busy}
                  value={inv?.posPtuValidUntil ?? ""}
                  onChange={(e) => updateInvField("posPtuValidUntil", e.target.value)}
                  className={cn(
                    "mt-1 h-10 w-full rounded-xl border bg-input-bg px-3 text-xs tabular-nums text-foreground",
                    fieldErrors["invoiceTemplateConfig.posPtuValidUntil"]
                      ? "border-destructive"
                      : "border-border",
                  )}
                />
                {renderFieldError("invoiceTemplateConfig.posPtuValidUntil")}
              </div>
            </div>
          </div>

          <div className="border-t border-border/70 pt-3.5 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              POS Supplier / System Provider &amp; Accreditation
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Supplier / Provider Name
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={140}
                  value={inv?.posSupplierName ?? ""}
                  onChange={(e) => updateInvField("posSupplierName", e.target.value)}
                  placeholder="Registered name of POS software/hardware provider"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Supplier TIN</label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={32}
                  value={inv?.posSupplierTin ?? ""}
                  onChange={(e) => updateInvField("posSupplierTin", e.target.value)}
                  placeholder="000-000-000-000"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-muted-foreground">
                  Supplier Registered Address
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={240}
                  value={inv?.posSupplierAddress ?? ""}
                  onChange={(e) => updateInvField("posSupplierAddress", e.target.value)}
                  placeholder="Registered business address of POS supplier"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Supplier Accreditation Number
                </label>
                <input
                  disabled={!canEdit || busy}
                  maxLength={80}
                  value={inv?.posAccreditationNo ?? ""}
                  onChange={(e) => updateInvField("posAccreditationNo", e.target.value)}
                  placeholder="Enter BIR supplier accreditation number"
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>
              <div className="grid gap-3 grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Accred. Date Issued
                  </label>
                  <input
                    type="date"
                    disabled={!canEdit || busy}
                    value={inv?.posAccreditationDateIssued ?? ""}
                    onChange={(e) => updateInvField("posAccreditationDateIssued", e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs tabular-nums text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Accred. Valid Until
                  </label>
                  <input
                    type="date"
                    disabled={!canEdit || busy}
                    value={inv?.posAccreditationValidUntil ?? ""}
                    onChange={(e) => updateInvField("posAccreditationValidUntil", e.target.value)}
                    className={cn(
                      "mt-1 h-10 w-full rounded-xl border bg-input-bg px-3 text-xs tabular-nums text-foreground",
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
            "rounded-2xl border bg-muted/25 p-3.5 space-y-2.5",
            fieldErrors.eisConfig || fieldErrors["eisConfig.ptiNumber"]
              ? "border-destructive"
              : "border-border",
            spanClass,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-foreground">
                {field.label} ({ruleRef} deadline: {deadlineLabel})
              </p>
              <p className="text-[11px] text-muted-foreground">{field.helpText}</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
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
                "h-9 rounded-xl border bg-input-bg px-3 font-mono text-xs text-foreground",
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
              className="h-9 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
          className={cn(
            "rounded-2xl border border-border bg-muted/25 p-3.5 space-y-2.5",
            spanClass,
          )}
        >
          <div>
            <p className="text-xs font-bold text-foreground">{field.label}</p>
            <p className="text-[11px] text-muted-foreground">{field.helpText}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground">
                Provider name
              </label>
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
                className="mt-1 h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground">Peppol ID</label>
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
                className="mt-1 h-9 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground">Start date</label>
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
                className="mt-1 h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground">Status</label>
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
                className="mt-1 h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
            "rounded-2xl border bg-muted/25 p-3.5 space-y-3",
            hasErr ? "border-destructive" : "border-border",
            spanClass,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-foreground">
                {field.label}
                {isRequired && <span className="ml-0.5 text-destructive">*</span>}
              </p>
              <p className="text-[11px] text-muted-foreground">{field.helpText}</p>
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
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <Plus className="size-3.5" />
                Add state permit
              </button>
            )}
          </div>

          {permits.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No sales tax permits added yet. Add a state permit if you collect US sales tax.
            </p>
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
                    className="h-9 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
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
                    className="h-9 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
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
                    className="h-9 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                      className="rounded-full p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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
            "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-muted/25 p-3.5",
            spanClass,
          )}
        >
          <div>
            <p className="text-sm font-bold text-foreground">{field.label}</p>
            <p className="text-xs text-muted-foreground">{field.helpText}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOvTargetType("customer");
              setActiveTab("overrides");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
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
            "rounded-2xl border bg-muted/25 p-3.5 space-y-3",
            hasErr ? "border-destructive" : "border-border",
            spanClass,
          )}
        >
          <div>
            <p className="text-xs font-bold text-foreground">{field.label}</p>
            <p className="text-[11px] text-muted-foreground">{field.helpText}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {rows.map((r) => (
              <div key={r.key}>
                <label className="text-[11px] font-semibold text-muted-foreground">{r.label}</label>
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
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <p className="mt-0.5 text-[10px] text-muted-foreground">{r.hint}</p>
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
          <label className="text-xs font-semibold text-muted-foreground">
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
              "mt-1 w-full rounded-2xl border bg-input-bg p-3 text-sm text-foreground",
              inputBorderClass,
            )}
          />
          <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
          {renderFieldError(field.key)}
        </div>
      );
    }

    // Default text or date field
    return (
      <div key={field.key} className={spanClass}>
        <label className="text-xs font-semibold text-muted-foreground">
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
            "mt-1 h-11 w-full rounded-2xl border bg-input-bg px-3.5 text-sm text-foreground",
            field.mono ? "font-mono" : "font-semibold",
            inputBorderClass,
          )}
        />
        <p className="mt-1 text-[11px] text-muted-foreground">{field.helpText}</p>
        {renderFieldError(field.key)}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Navigation Pills */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={cn(
              "h-10 rounded-full px-4 text-xs font-bold transition",
              activeTab === t.id
                ? "bg-pill-active text-pill-active-foreground shadow-sm"
                : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: TAX PROFILE (100% rendered from country pack config) */}
      {activeTab === "profile" && (
        <div className="space-y-4">
          {profile.countryCode === "PH" &&
            (() => {
              const phComplianceAlert = getPhPosComplianceAlert(profile);
              if (!phComplianceAlert.hasAlert || !phComplianceAlert.bannerMessage) return null;
              return (
                <GroupCard className="border-amber-500/40 bg-amber-500/10 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-foreground">
                        Philippine BIR POS receipt compliance alert
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {phComplianceAlert.bannerMessage}
                      </p>
                    </div>
                  </div>
                </GroupCard>
              );
            })()}

          {pendingCountrySwitch && (
            <GroupCard className="border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-sm font-bold text-foreground">Switch country pack?</p>
                  <p className="text-xs text-muted-foreground">
                    Switching to {getCountryPack(pendingCountrySwitch.to).countryName} will hide and
                    clear fields that only apply to{" "}
                    {getCountryPack(pendingCountrySwitch.from).countryName}. Continue?
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <PrimaryButton inline onClick={confirmCountrySwitch} disabled={busy}>
                  Continue
                </PrimaryButton>
                <button
                  type="button"
                  onClick={() => setPendingCountrySwitch(null)}
                  className="h-11 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground"
                >
                  Cancel
                </button>
              </div>
            </GroupCard>
          )}

          <GroupCard className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {coreAndPackFields.map((field) => renderPackField(field))}
            </div>

            {invoiceFields.length > 0 && (
              <div className="border-t border-border/80 pt-4 space-y-3">
                <p className="text-sm font-bold text-foreground">
                  Invoice wording, number series &amp; reporting
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {invoiceFields.map((field) => renderPackField(field))}
                </div>
              </div>
            )}
          </GroupCard>

          {confirmPrompt && (
            <GroupCard className="border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-sm font-bold text-foreground">
                    Confirm forward-effective tax change
                  </p>
                  <p className="text-xs text-muted-foreground">{confirmPrompt}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <PrimaryButton inline onClick={() => void executeSaveProfile(true)} disabled={busy}>
                  Confirm &amp; save
                </PrimaryButton>
                <button
                  type="button"
                  onClick={() => setConfirmPrompt(null)}
                  className="h-11 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground"
                >
                  Cancel
                </button>
              </div>
            </GroupCard>
          )}

          {canEdit && (
            <ActionBar>
              <PrimaryButton inline disabled={busy} onClick={() => void executeSaveProfile(false)}>
                Save tax configuration
              </PrimaryButton>
            </ActionBar>
          )}
        </div>
      )}

      {/* TAB 2: TAX CODES */}
      {activeTab === "codes" && (
        <div className="space-y-4">
          {!countryPack.codesEditable && (
            <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  {countryPack.countryName} tax codes are locked statutory presets.
                  Business-specific exceptions go through the Overrides &amp; exemptions tab.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("overrides")}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Go to Overrides &amp; exemptions
              </button>
            </GroupCard>
          )}

          <GroupCard>
            {effectiveTaxCodes.map((code) => (
              <ListRow
                key={code.id}
                leading={
                  <span
                    className={cn(
                      "grid size-9 place-items-center rounded-xl",
                      code.isLocked
                        ? "bg-muted text-muted-foreground"
                        : "bg-secondary text-primary",
                    )}
                  >
                    {code.isLocked ? <Lock className="size-4" /> : <Sparkles className="size-4" />}
                  </span>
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
                        className="h-9 w-24 rounded-xl border border-border bg-input-bg px-2.5 text-right font-mono text-xs text-foreground"
                      />
                      <span className="text-xs font-semibold text-muted-foreground">%</span>
                    </div>
                  ) : (
                    <StatusPill tone={code.isLocked ? "slate" : "blue"}>
                      {code.rate}% {code.isLocked ? "Locked preset" : "Custom"}
                    </StatusPill>
                  )
                }
              />
            ))}
          </GroupCard>

          {canEdit && countryPack.codesEditable && (
            <GroupCard className="space-y-3 p-5">
              <p className="text-sm font-bold text-foreground">Add custom tax code</p>
              <p className="text-xs text-muted-foreground">
                Add additional VAT/GST rates or local surcharges for your country pack.
              </p>
              <div className="grid gap-3 sm:grid-cols-5">
                <input
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Code (e.g. LGU2)"
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <input
                  value={newCodeName}
                  onChange={(e) => setNewCodeName(e.target.value)}
                  placeholder="Description"
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground sm:col-span-2"
                />
                <input
                  type="number"
                  step="0.01"
                  value={newCodeRate}
                  onChange={(e) => setNewCodeRate(e.target.value)}
                  placeholder="Rate %"
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
                <input
                  type="date"
                  value={newCodeValidFrom}
                  onChange={(e) => setNewCodeValidFrom(e.target.value)}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={newCodeCategory}
                  onChange={(e) => setNewCodeCategory(e.target.value as TaxCategory)}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="output_tax">Output tax</option>
                  <option value="input_tax">Input tax</option>
                  <option value="exempt">Exempt</option>
                  <option value="zero_rated">Zero-rated</option>
                </select>
                <select
                  value={newCodeScope}
                  onChange={(e) => setNewCodeScope(e.target.value as TaxScope)}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                >
                  <option value="both">Sales &amp; Purchases</option>
                  <option value="sales">Sales only</option>
                  <option value="purchases">Purchases only</option>
                </select>
                <PrimaryButton inline disabled={busy} onClick={() => void handleCreateCustomCode()}>
                  <Plus className="size-4" />
                  Add custom code
                </PrimaryButton>
              </div>
            </GroupCard>
          )}
        </div>
      )}

      {/* TAB 3: OVERRIDES & EXEMPTIONS */}
      {activeTab === "overrides" && (
        <div className="space-y-4">
          {canEdit && (
            <GroupCard className="space-y-3 p-5">
              <p className="text-sm font-bold text-foreground">
                Add item, category, or customer exemption override
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={ovTargetType}
                  onChange={(e) => {
                    setOvTargetType(e.target.value as "item" | "category" | "customer");
                    setOvTargetId("");
                  }}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                >
                  <option value="item">Item override</option>
                  <option value="category">Category override</option>
                  <option value="customer">Customer / Exemption cert</option>
                </select>

                <select
                  value={ovTargetId}
                  onChange={(e) => setOvTargetId(e.target.value)}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                    className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                  <input
                    type="date"
                    value={ovCertExpiry}
                    onChange={(e) => setOvCertExpiry(e.target.value)}
                    className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  value={ovReason}
                  onChange={(e) => setOvReason(e.target.value)}
                  placeholder="Mandatory reason (e.g. Resale certificate on file)"
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground sm:col-span-2"
                />
                <input
                  type="date"
                  value={ovValidFrom}
                  onChange={(e) => setOvValidFrom(e.target.value)}
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
                <input
                  type="date"
                  value={ovValidTo}
                  onChange={(e) => setOvValidTo(e.target.value)}
                  placeholder="Optional end date"
                  className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>

              <PrimaryButton inline disabled={busy} onClick={() => void handleAddOverride()}>
                <ShieldCheck className="size-4" />
                Save override
              </PrimaryButton>
            </GroupCard>
          )}

          <GroupCard>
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
                    <ListRow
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
                            className="rounded-full p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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
          </GroupCard>
        </div>
      )}

      {/* TAB 4: TEST A SAMPLE SALE PREVIEW */}
      {activeTab === "preview" && (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr] md:items-start">
          <GroupCard className="space-y-3 p-5">
            <div className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" />
              <p className="text-sm font-bold text-foreground">
                Test a sample sale ({countryPack.countryName})
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Unit price</label>
                <input
                  type="number"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={simQty}
                  onChange={(e) => setSimQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Item (optional)
                </label>
                <select
                  value={simItemId}
                  onChange={(e) => setSimItemId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                <label className="text-xs font-semibold text-muted-foreground">
                  Customer (optional)
                </label>
                <select
                  value={simCustomerId}
                  onChange={(e) => setSimCustomerId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                <label className="text-xs font-semibold text-muted-foreground">Document date</label>
                <input
                  type="date"
                  value={simDate}
                  onChange={(e) => setSimDate(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>
              {profile.countryCode === "PH" && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Statutory discount
                  </label>
                  <select
                    value={simStatutory}
                    onChange={(e) => setSimStatutory(e.target.value as "" | StatutoryDiscountType)}
                    className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
                <label className="text-xs font-semibold text-muted-foreground">
                  Expanded Withholding ATC (optional)
                </label>
                <select
                  value={simAtcCode}
                  onChange={(e) => setSimAtcCode(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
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
          </GroupCard>

          <GroupCard className="p-5 space-y-3">
            <p className="text-sm font-bold text-foreground">Resolution &amp; breakdown</p>
            {simulationResult && simulationResult.lines[0] && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="blue">
                    Layer: {simulationResult.lines[0].resolutionLayer.replace(/_/g, " ")}
                  </StatusPill>
                  <StatusPill tone="navy">
                    Code: {simulationResult.lines[0].taxCode} ({simulationResult.lines[0].rate}%)
                  </StatusPill>
                  <StatusPill tone="slate">Title: {resolveInvoiceTitleForPack(profile)}</StatusPill>
                </div>
                <p className="text-xs text-muted-foreground">
                  <CheckCircle2 className="mr-1 inline size-3.5 text-emerald-600" />
                  {simulationResult.lines[0].resolutionReason}
                </p>
                <div className="space-y-1.5 border-t border-border pt-3 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxable Base</span>
                    <span className="font-bold">
                      {simulationResult.totals.vatableSales.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Tax Amount</span>
                    <span className="font-bold">
                      {simulationResult.totals.taxAmount.toFixed(2)}
                    </span>
                  </div>
                  {simulationResult.countryCode === "US" &&
                    (simulationResult.totals.stateTaxAmount !== undefined ||
                      simulationResult.totals.localTaxAmount !== undefined) && (
                      <>
                        <div className="flex justify-between pl-3 text-[11px]">
                          <span className="text-muted-foreground">State sales tax</span>
                          <span className="font-semibold">
                            {(simulationResult.totals.stateTaxAmount ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between pl-3 text-[11px]">
                          <span className="text-muted-foreground">Local sales tax</span>
                          <span className="font-semibold">
                            {(simulationResult.totals.localTaxAmount ?? 0).toFixed(2)}
                          </span>
                        </div>
                      </>
                    )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Exempt / Zero-Rated</span>
                    <span className="font-bold">
                      {(
                        simulationResult.totals.exemptSales + simulationResult.totals.zeroRatedSales
                      ).toFixed(2)}
                    </span>
                  </div>
                  {simulationResult.totals.statutoryDiscount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Statutory Discount (SC/PWD)</span>
                      <span className="font-bold text-emerald-600">
                        -{simulationResult.totals.statutoryDiscount.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {simulationResult.totals.withholdingAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Withholding Tax Deducted</span>
                      <span className="font-bold">
                        -{simulationResult.totals.withholdingAmount.toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
                    <span>Net Payable</span>
                    <span>{simulationResult.totals.netPayable.toFixed(2)}</span>
                  </div>
                </div>
              </>
            )}
          </GroupCard>
        </div>
      )}

      {/* TAB 5: AUDIT LOG */}
      {activeTab === "audit" && (
        <div className="space-y-4">
          <GroupCard className="grid gap-3 p-4 sm:grid-cols-3">
            <input
              value={auditActorFilter}
              onChange={(e) => setAuditActorFilter(e.target.value)}
              placeholder="Filter by user email"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            />
            <input
              value={auditFieldFilter}
              onChange={(e) => setAuditFieldFilter(e.target.value)}
              placeholder="Filter by field or table"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            />
            <input
              type="date"
              value={auditDateFilter}
              onChange={(e) => setAuditDateFilter(e.target.value)}
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            />
          </GroupCard>

          <GroupCard>
            {filteredAudit.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No settings audit entries match your filter yet.
              </div>
            ) : (
              filteredAudit.map((entry) => (
                <ListRow
                  key={entry.id}
                  leading={
                    <span className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground">
                      <History className="size-4" />
                    </span>
                  }
                  title={`${entry.entityName} · ${entry.fieldName}`}
                  subtitle={`${entry.actorEmail || "System"} · ${formatAuditValue(entry.oldValue)} → ${formatAuditValue(entry.newValue)} · ${entry.manilaCreatedAt}${entry.reason ? ` · ${entry.reason}` : ""}`}
                  trailing={
                    <StatusPill tone="slate">{entry.effectiveDate || "Immediate"}</StatusPill>
                  }
                />
              ))
            )}
          </GroupCard>
        </div>
      )}
    </div>
  );
}
