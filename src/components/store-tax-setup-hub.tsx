import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Globe2,
  Hash,
  Receipt,
  RefreshCw,
  Save,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { ImageUpload } from "@/components/image-upload";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import {
  SearchableCombobox,
  type SearchableComboboxOption,
} from "@/components/searchable-combobox";
import { BackHeader, GroupCard, PrimaryButton, ShopLoadingState } from "@/components/shop-ui";
import { AtcAndTaxRatesDrawer } from "@/components/tax/atc-tax-rates-drawer";
import {
  getAllCurrencies,
  getCountryConfig,
  getOrderedCountries,
  inferCountryIsoFromProfile,
  PINNED_COUNTRY_CODES,
} from "@/data/countries";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  formatSequencePreview,
  loadLiveDocumentSequences,
  normalizeSequencePrefix,
  type LiveSequenceRow,
} from "@/lib/live-doc-sequences";
import {
  ensureDefaultLegalEntityFromBusiness,
  sanitizeIsoCountryCode,
} from "@/lib/payroll-entity-autosync";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  getActiveCurrencyCode,
  getActiveRegimeIdForCountry,
  getActiveTaxIdValueForCountry,
  readNestedField,
  resolveCountryCompliance,
  writeNestedField,
  type ComplianceOptionalFieldDef,
} from "@/lib/tax/compliance-packs";
import {
  buildSampleSaleReceiptPayload,
  clampReceiptFooter,
  DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  RECEIPT_FOOTER_MAX_LENGTH,
} from "@/lib/tax/receipt-template";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { UsSalesTaxSetupPanel } from "@/components/tax/us-sales-tax-setup";
import { createDefaultBusinessTaxProfile } from "@/lib/tax/packs";
import { loadBusinessTaxWorkspace, saveBusinessTaxProfile } from "@/lib/tax/service";
import { createBlankUsTaxSettings, type UsTenantTaxSettings } from "@/lib/tax/us-sales-tax";
import { loadUsTenantTaxSettings, saveUsTenantTaxSettings } from "@/lib/tax/us-sales-tax.service";
import { getTaxModule } from "@/lib/tax/gst";
import type { BusinessTaxProfile } from "@/lib/tax/types";
import { listDocumentSeries, upsertDocumentSeries } from "@/lib/unified-sales.service";
import { cn } from "@/lib/utils";

export type StoreTaxSetupTab = "profile" | "receipt" | "compliance";

function normalizeSetupTab(tab?: StoreTaxSetupTab | "numbering"): StoreTaxSetupTab {
  if (tab === "numbering" || tab === "compliance") return "compliance";
  if (tab === "receipt") return "receipt";
  return "profile";
}

function cloneProfileSafe(profile: BusinessTaxProfile): BusinessTaxProfile {
  try {
    return structuredClone(profile);
  } catch {
    return JSON.parse(JSON.stringify(profile)) as BusinessTaxProfile;
  }
}

export function StoreTaxSetupHub({
  initialTab = "profile",
  onBack,
  onTabChange,
}: {
  initialTab?: StoreTaxSetupTab | "numbering";
  onBack: () => void;
  onTabChange?: (next: StoreTaxSetupTab) => void;
}) {
  const qc = useQueryClient();
  const { state, saveShopSettings, syncBusinessLogo } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const resolvedInitialTab = normalizeSetupTab(initialTab);
  const [tab, setTab] = useState<StoreTaxSetupTab>(resolvedInitialTab);
  const [saving, setSaving] = useState(false);
  const [syncingLogo, setSyncingLogo] = useState(false);
  const [complianceOpen, setComplianceOpen] = useState(false);
  const [previewExpandedMobile, setPreviewExpandedMobile] = useState(false);
  const [atcDrawerOpen, setAtcDrawerOpen] = useState(false);
  const [degradedDetailsOpen, setDegradedDetailsOpen] = useState(false);

  // Sync external tab prop changes
  useEffect(() => {
    setTab(normalizeSetupTab(initialTab));
  }, [initialTab]);

  // Reset accordion collapsed state on tab mount
  useEffect(() => {
    if (tab === "compliance") {
      setComplianceOpen(false);
    }
  }, [tab]);

  function selectTab(next: StoreTaxSetupTab) {
    setTab(next);
    onTabChange?.(next);
  }

  const taxQuery = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: Boolean(state.businessId),
    retry: 1,
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  const existingPosNumbers = useMemo(() => state.sales.map((s) => s.receiptNo), [state.sales]);
  const existingInvoiceNumbers = useMemo(
    () => state.invoices.map((i) => i.invoiceNumber).filter((n) => /^(INV|SI)-/i.test(n)),
    [state.invoices],
  );
  const existingQuotationNumbers = useMemo(
    () => state.invoices.map((i) => i.invoiceNumber).filter((n) => /^(QT|QUO)-/i.test(n)),
    [state.invoices],
  );

  const sequencesQuery = useQuery({
    queryKey: [
      "live-doc-sequences",
      state.businessId,
      existingPosNumbers.length,
      existingInvoiceNumbers.length,
      existingQuotationNumbers.length,
    ],
    enabled: Boolean(state.businessId),
    queryFn: () =>
      loadLiveDocumentSequences(state.businessId!, {
        existingPosNumbers,
        existingInvoiceNumbers,
        existingQuotationNumbers,
      }),
  });

  // Draft profile state
  const [profileDraft, setProfileDraft] = useState<BusinessTaxProfile | null>(null);
  const [countryIsoDraft, setCountryIsoDraft] = useState<string>("PH");
  const [pendingCountryIso, setPendingCountryIso] = useState<string | null>(null);
  const [currencyDraft, setCurrencyDraft] = useState<string>("PHP");
  const [shopNameDraft, setShopNameDraft] = useState<string>("");
  const [addressDraft, setAddressDraft] = useState<string>("");
  const [logoUrlDraft, setLogoUrlDraft] = useState<string | null>(null);
  const [taxIdDraft, setTaxIdDraft] = useState<string>("");
  const [branchCodeDraft, setBranchCodeDraft] = useState<string>("000");
  const [footerDraft, setFooterDraft] = useState<string>("");
  const [showTaxLinesDraft, setShowTaxLinesDraft] = useState<boolean>(true);
  const [posPrefixDraft, setPosPrefixDraft] = useState<string>("POS1-");
  const [invPrefixDraft, setInvPrefixDraft] = useState<string>(`INV-${new Date().getFullYear()}-`);
  const [usTaxDraft, setUsTaxDraft] = useState<UsTenantTaxSettings>(() =>
    createBlankUsTaxSettings(""),
  );
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);

  const countryOptions = useMemo<SearchableComboboxOption[]>(() => {
    const pinnedSet = new Set(PINNED_COUNTRY_CODES);
    return getOrderedCountries().map((c) => ({
      value: c.code,
      label: c.name,
      sublabel: `${c.code} · ${c.defaultTaxName}${c.defaultRate > 0 ? ` ${c.defaultRate}%` : ""}`,
      leading: c.flag,
      trailing: c.currencyCode,
      group: pinnedSet.has(c.code) ? "Popular Markets" : "All Countries (A–Z)",
      searchText: [
        c.name,
        c.code,
        c.currencyCode,
        c.currencyName,
        c.currencySymbol,
        c.taxIdLabel,
        c.defaultTaxName,
        ...(c.aliases ?? []),
      ]
        .join(" ")
        .toLowerCase(),
    }));
  }, []);

  const currencyOptions = useMemo<SearchableComboboxOption[]>(
    () =>
      getAllCurrencies().map((cur) => ({
        value: cur.code,
        label: cur.symbol === cur.code ? `${cur.code} — ${cur.name}` : `${cur.code} — ${cur.name}`,
        sublabel: cur.code,
        trailing: cur.symbol === cur.code ? undefined : cur.symbol,
        searchText: cur.searchText,
      })),
    [],
  );

  useEffect(() => {
    if (!state.businessId) return;
    const loadedProfile = taxQuery.data?.profile;
    if (!loadedProfile && !taxQuery.isSuccess) return;
    const profile =
      loadedProfile ??
      createDefaultBusinessTaxProfile(state.businessId, {
        countryCode: resolvePackCountryCode(state.country || "PH"),
        legalEntityName: state.shopName || "",
        tin: state.tin || "",
        registeredAddress: state.address || "",
      });
    const key = `${state.businessId}:${profile.updatedAt ?? "init"}`;
    if (hydratedKey === key) return;

    const resolvedIso = inferCountryIsoFromProfile(profile);
    const country = getCountryConfig(resolvedIso);
    const currency = getActiveCurrencyCode(profile, country.currencyCode);

    setProfileDraft(cloneProfileSafe(profile));
    setCountryIsoDraft(country.code);
    setCurrencyDraft(currency);
    setShopNameDraft(state.shopName || profile.legalEntityName || "");
    setAddressDraft(profile.registeredAddress || state.address || "");
    setLogoUrlDraft(state.businessLogoUrl ?? null);
    setTaxIdDraft(getActiveTaxIdValueForCountry(country, profile) || state.tin || "");
    setBranchCodeDraft(profile.tinBranchCode || "000");
    setFooterDraft(state.receiptFooter ?? "");
    setShowTaxLinesDraft(profile.invoiceTemplateConfig?.showVatBreakdown ?? true);
    if (country.code === "US") {
      const initialUs =
        profile.us?.usTaxConfig ?? createBlankUsTaxSettings(profile.us?.homeState ?? "");
      setUsTaxDraft(initialUs);
      void loadUsTenantTaxSettings(state.businessId, profile.us).then((loaded) => {
        setUsTaxDraft(loaded);
      });
    }
    setHydratedKey(key);
  }, [
    state.businessId,
    state.country,
    state.shopName,
    state.address,
    state.tin,
    state.businessLogoUrl,
    state.receiptFooter,
    taxQuery.data?.profile,
    taxQuery.isSuccess,
    hydratedKey,
  ]);

  useEffect(() => {
    if (!sequencesQuery.data) return;
    const firstPos = sequencesQuery.data.pos[0];
    if (firstPos?.prefix) setPosPrefixDraft(firstPos.prefix);
    if (sequencesQuery.data.invoicing?.prefix) {
      setInvPrefixDraft(sequencesQuery.data.invoicing.prefix);
    }
  }, [sequencesQuery.data]);

  const activeCountry = useMemo(() => getCountryConfig(countryIsoDraft), [countryIsoDraft]);
  const activeCompliance = useMemo(() => resolveCountryCompliance(activeCountry), [activeCountry]);
  const activeTaxIdLabel = activeCompliance.taxIdLabel;
  const activeRegimeId = getActiveRegimeIdForCountry(activeCompliance, profileDraft);
  const pendingCountry = useMemo(
    () => (pendingCountryIso ? getCountryConfig(pendingCountryIso) : null),
    [pendingCountryIso],
  );
  const pendingCompliance = useMemo(
    () => (pendingCountry ? resolveCountryCompliance(pendingCountry) : null),
    [pendingCountry],
  );

  const receiptPreviewPayload = useMemo(() => {
    if (!profileDraft) return null;
    const isPh = activeCountry.code === "PH";
    const isUs = activeCountry.engine === "US_SALES_TAX";
    const isSg = activeCountry.code === "SG";
    const isOther = !isPh && !isUs && !isSg;

    const patchedProfile: BusinessTaxProfile = {
      ...profileDraft,
      countryCode: activeCompliance.engineCountryCode,
      legalEntityName: shopNameDraft.trim() || state.shopName || "My Shop",
      registeredAddress: addressDraft.trim() || state.address || "",
      tin: isPh || activeCompliance.hasBranchCode ? taxIdDraft : profileDraft.tin,
      tinBranchCode: activeCompliance.hasBranchCode
        ? branchCodeDraft || "000"
        : profileDraft.tinBranchCode,
      invoiceTemplateConfig: {
        ...profileDraft.invoiceTemplateConfig,
        showVatBreakdown: showTaxLinesDraft,
        currencyCode: currencyDraft,
        countryIsoCode: activeCountry.code,
        compliancePackCode: activeCompliance.legacyPackCode,
        customTaxIdLabel: activeTaxIdLabel,
      } as BusinessTaxProfile["invoiceTemplateConfig"],
      us: profileDraft.us
        ? { ...profileDraft.us, ein: isUs ? taxIdDraft : profileDraft.us.ein }
        : undefined,
      sg: profileDraft.sg
        ? { ...profileDraft.sg, uen: isSg ? taxIdDraft : profileDraft.sg.uen }
        : undefined,
      other: profileDraft.other
        ? {
            ...profileDraft.other,
            jurisdictionName: isOther ? activeCountry.name : profileDraft.other.jurisdictionName,
            vatGstNumber: isOther ? taxIdDraft : profileDraft.other.vatGstNumber,
          }
        : undefined,
    };

    try {
      const built = buildSampleSaleReceiptPayload({
        profile: patchedProfile,
        regimes: taxQuery.data?.regimes,
        rules: taxQuery.data?.rules,
        withholdingCategories: taxQuery.data?.withholdingCategories,
        businessTaxCodes: taxQuery.data?.businessTaxCodes,
        overrides: taxQuery.data?.overrides,
        displayName: shopNameDraft.trim() || state.shopName || "My Shop",
        logoUrl: logoUrlDraft,
        useRegisteredAddress: true,
        storeAddress: addressDraft.trim() || state.address || "",
        footerMessage: footerDraft,
        currencyCode: currencyDraft,
        timezone: state.timezone,
        showVat: showTaxLinesDraft,
      });

      return {
        ...built.payload,
        currencyCode: currencyDraft,
      };
    } catch (err) {
      console.warn("[store-tax] Could not build live receipt preview.", err);
      return null;
    }
  }, [
    profileDraft,
    taxQuery.data?.regimes,
    taxQuery.data?.rules,
    taxQuery.data?.withholdingCategories,
    taxQuery.data?.businessTaxCodes,
    taxQuery.data?.overrides,
    activeCountry,
    activeCompliance,
    shopNameDraft,
    state.shopName,
    addressDraft,
    state.address,
    state.timezone,
    taxIdDraft,
    branchCodeDraft,
    showTaxLinesDraft,
    currencyDraft,
    activeTaxIdLabel,
    logoUrlDraft,
    footerDraft,
  ]);

  function applyCountryChange(nextIso: string) {
    const nextCountry = getCountryConfig(nextIso);
    const nextCompliance = resolveCountryCompliance(nextCountry);
    setCountryIsoDraft(nextCountry.code);
    setCurrencyDraft(nextCountry.currencyCode);
    setComplianceOpen(false);
    setPendingCountryIso(null);

    const firstRegime = nextCompliance.taxRegimes[0];
    setProfileDraft((prev) => {
      if (!prev) return prev;
      const isPh = nextCountry.code === "PH";
      const isUs = nextCountry.engine === "US_SALES_TAX";
      const isSg = nextCountry.code === "SG";
      const next: BusinessTaxProfile = {
        ...prev,
        countryCode: nextCompliance.engineCountryCode,
        taxStatus: firstRegime?.taxStatus ?? prev.taxStatus,
        priceIncludesTax: firstRegime?.priceIncludesTax ?? nextCompliance.defaultPriceIncludesTax,
        roundingMode: nextCompliance.defaultRoundingMode,
        eightPercentIncomeTaxOption: Boolean(firstRegime?.eightPercentIncomeTaxOption),
      };
      if (!isPh && !isUs && !isSg) {
        next.other = {
          vatGstNumber: prev.other?.vatGstNumber ?? taxIdDraft,
          jurisdictionName: nextCountry.name,
          rateTable: {
            standard: firstRegime?.defaultRatePercent ?? nextCountry.defaultRate,
            reduced: nextCountry.defaultRate >= 10 ? 5 : 0,
            zero: 0,
            exempt: 0,
          },
          reverseCharge: false,
          optionalEInvoiceId: prev.other?.optionalEInvoiceId ?? "",
        };
      }
      return next;
    });

    toast.success(
      `Switched to ${nextCountry.flag} ${nextCountry.name} · ${nextCountry.currencyCode} · ${nextCountry.defaultTaxName}`,
    );
  }

  function handleCountrySelect(nextIso: string) {
    const normalized = getCountryConfig(nextIso).code;
    if (normalized === countryIsoDraft) return;
    if (state.sales.length > 0) {
      setPendingCountryIso(normalized);
      return;
    }
    applyCountryChange(normalized);
  }

  function handleRegimeChange(regimeId: string) {
    const regime = activeCompliance.taxRegimes.find((r) => r.id === regimeId);
    if (!regime) return;
    setProfileDraft((prev) => {
      if (!prev) return prev;
      const next: BusinessTaxProfile = {
        ...prev,
        taxStatus: regime.taxStatus,
        eightPercentIncomeTaxOption: Boolean(regime.eightPercentIncomeTaxOption),
      };
      if (typeof regime.priceIncludesTax === "boolean") {
        next.priceIncludesTax = regime.priceIncludesTax;
      }
      const isOtherEngine =
        activeCountry.code !== "PH" &&
        activeCountry.code !== "SG" &&
        activeCountry.engine !== "US_SALES_TAX";
      if (isOtherEngine) {
        next.other = {
          vatGstNumber: prev.other?.vatGstNumber ?? taxIdDraft,
          jurisdictionName: activeCountry.name,
          rateTable: {
            standard: regime.defaultRatePercent ?? activeCountry.defaultRate,
            reduced: prev.other?.rateTable?.reduced ?? 5,
            zero: 0,
            exempt: 0,
          },
          reverseCharge: regime.id === "vat_reverse_charge",
          optionalEInvoiceId: prev.other?.optionalEInvoiceId ?? "",
        };
      }
      return next;
    });
  }

  function updateOptionalField(key: string, value: unknown) {
    setProfileDraft((prev) => {
      if (!prev) return prev;
      return writeNestedField(
        prev as unknown as Record<string, unknown>,
        key,
        value,
      ) as BusinessTaxProfile;
    });
  }

  async function handleSaveAll() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!state.businessId || !profileDraft) return;
    const trimmedName = shopNameDraft.trim();
    if (!trimmedName) {
      toast.error("Please enter your business name.");
      setTab("profile");
      return;
    }

    setSaving(true);
    try {
      const isPh = activeCountry.code === "PH";
      const isUs = activeCountry.engine === "US_SALES_TAX";
      const isSg = activeCountry.code === "SG";
      const isOther = !isPh && !isUs && !isSg;

      const nextInvoiceConfig: Record<string, unknown> = {
        ...(profileDraft.invoiceTemplateConfig ?? {}),
        showVatBreakdown: showTaxLinesDraft,
        currencyCode: currencyDraft,
        countryIsoCode: activeCountry.code,
        compliancePackCode: activeCompliance.legacyPackCode,
        customTaxIdLabel: activeTaxIdLabel,
      };

      const nextProfile: BusinessTaxProfile = {
        ...profileDraft,
        countryCode: activeCompliance.engineCountryCode,
        legalEntityName: trimmedName,
        registeredAddress: addressDraft.trim(),
        tin: isPh || activeCompliance.hasBranchCode ? taxIdDraft.trim() : profileDraft.tin,
        tinBranchCode: activeCompliance.hasBranchCode
          ? branchCodeDraft.trim() || "000"
          : profileDraft.tinBranchCode,
        invoiceTemplateConfig: nextInvoiceConfig as BusinessTaxProfile["invoiceTemplateConfig"],
        priceIncludesTax: isUs ? false : profileDraft.priceIncludesTax,
        us: isUs
          ? {
              ein: taxIdDraft.trim(),
              homeState: usTaxDraft.stateCode || profileDraft.us?.homeState || "",
              city: usTaxDraft.city || "",
              county: usTaxDraft.county || "",
              postalCode: usTaxDraft.postalCode || "",
              sourcingRule: usTaxDraft.sourcingRule,
              permits: profileDraft.us?.permits ?? [],
              calculateTaxByShipTo: usTaxDraft.sourcingRule === "DESTINATION",
              track1099Vendors: profileDraft.us?.track1099Vendors ?? false,
              usTaxConfig: usTaxDraft,
            }
          : profileDraft.us,
        sg: isSg
          ? {
              uen: taxIdDraft.trim(),
              gstRegistrationNumber: profileDraft.sg?.gstRegistrationNumber ?? "",
              invoiceNow: profileDraft.sg?.invoiceNow ?? {
                providerName: "",
                peppolId: "",
                startDate: "",
                status: "not_registered",
              },
            }
          : profileDraft.sg,
        other: isOther
          ? {
              vatGstNumber: taxIdDraft.trim(),
              jurisdictionName: activeCountry.name,
              rateTable: profileDraft.other?.rateTable ?? {
                standard: activeCountry.defaultRate,
                reduced: activeCountry.defaultRate >= 10 ? 5 : 0,
                zero: 0,
                exempt: 0,
              },
              reverseCharge: profileDraft.other?.reverseCharge ?? false,
              optionalEInvoiceId: profileDraft.other?.optionalEInvoiceId ?? "",
            }
          : profileDraft.other,
        numberSeriesConfig: {
          ...profileDraft.numberSeriesConfig,
          salesInvoicePrefix: normalizeSequencePrefix(
            invPrefixDraft,
            activeCompliance.defaultInvoicePrefix,
          ),
        },
      };

      if (isUs) {
        const savedUs = await saveUsTenantTaxSettings(state.businessId, usTaxDraft);
        setUsTaxDraft(savedUs.settings);
        if (nextProfile.us) {
          nextProfile.us.usTaxConfig = savedUs.settings;
        }
        await qc.invalidateQueries({ queryKey: ["us-tax-settings", state.businessId] });
      }

      await saveBusinessTaxProfile(nextProfile, taxQuery.data?.profile ?? null, state.userEmail, {
        currencyCode: currencyDraft,
        timezone: state.timezone,
      });

      await saveShopSettings({
        shopName: trimmedName,
        address: addressDraft.trim(),
        tin: taxIdDraft.trim() || state.tin,
        vatRegistered:
          nextProfile.taxStatus === "vat_registered" ||
          nextProfile.taxStatus === "gst_registered" ||
          nextProfile.taxStatus === "sales_tax_registered",
        receiptFooter: clampReceiptFooter(footerDraft),
      });

      // Optionally persist custom prefixes to document_series when available
      if (tab === "compliance") {
        try {
          const existingSeries = await listDocumentSeries(state.businessId);
          const posRow = existingSeries.find((r) => r.channel === "POS");
          const invRow = existingSeries.find((r) => r.channel === "INVOICING");
          const posLast = sequencesQuery.data?.pos[0]?.lastNumber ?? 0;
          const invLast = sequencesQuery.data?.invoicing.lastNumber ?? 0;

          if (posPrefixDraft.trim()) {
            await upsertDocumentSeries({
              businessId: state.businessId,
              id: posRow?.id,
              channel: "POS",
              prefix: normalizeSequencePrefix(posPrefixDraft, activeCompliance.defaultPosPrefix),
              currentNumber: Math.max(posRow?.current_number ?? 0, posLast),
              ptuOrCasPermitNo: nextProfile.invoiceTemplateConfig.posPtuNo ?? null,
              dateIssued: nextProfile.invoiceTemplateConfig.posPtuDateIssued ?? null,
              validUntil: nextProfile.invoiceTemplateConfig.posPtuValidUntil ?? null,
            });
          }
          if (invPrefixDraft.trim()) {
            await upsertDocumentSeries({
              businessId: state.businessId,
              id: invRow?.id,
              channel: "INVOICING",
              prefix: normalizeSequencePrefix(
                invPrefixDraft,
                activeCompliance.defaultInvoicePrefix,
              ),
              currentNumber: Math.max(invRow?.current_number ?? 0, invLast),
              ptuOrCasPermitNo: nextProfile.eisConfig.casPermitNumber ?? null,
            });
          }
        } catch {
          // Non-blocking if legacy document_series table is absent; live sequence counters remain untouched.
        }
      }

      if (hasConfiguredSupabaseEnv() && state.businessId) {
        const entityCountry =
          sanitizeIsoCountryCode(activeCountry.code) ?? sanitizeIsoCountryCode(state.country);
        const syncRes = await ensureDefaultLegalEntityFromBusiness(db, {
          businessId: state.businessId,
          legalName: nextProfile.legalEntityName?.trim() || trimmedName,
          countryCode: entityCountry,
          currencyCode: currencyDraft,
        });
        if (syncRes.status === "created" || syncRes.status === "updated") {
          await qc.invalidateQueries({ queryKey: ["legal-entities", state.businessId] });
        }
      }

      await qc.invalidateQueries({ queryKey: ["tax-workspace", state.businessId] });
      await qc.invalidateQueries({ queryKey: ["live-doc-sequences", state.businessId] });
      toast.success("Store & Tax Setup saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  function renderOptionalField(field: ComplianceOptionalFieldDef) {
    if (!profileDraft) return null;
    const rawValue = readNestedField(profileDraft, field.key);

    if (field.kind === "toggle") {
      const checked = Boolean(rawValue);
      const isWithholdingToggle = field.key === "isWithholdingAgent";
      return (
        <div key={field.key} className={cn("space-y-2.5", field.colSpan === 2 && "sm:col-span-2")}>
          <label className="flex min-h-[48px] cursor-pointer items-start justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{field.label}</span>
              {field.helpText && (
                <span className="mt-0.5 block text-xs text-muted-foreground">{field.helpText}</span>
              )}
            </div>
            <input
              type="checkbox"
              checked={checked}
              disabled={isReadOnly}
              onChange={(e) => updateOptionalField(field.key, e.target.checked)}
              className="mt-0.5 size-5 shrink-0 rounded accent-primary"
            />
          </label>
          {isWithholdingToggle && checked && (
            <button
              type="button"
              onClick={() => setAtcDrawerOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-primary transition-colors hover:bg-muted"
            >
              <span>Manage ATC Codes &amp; Custom Tax Rates</span>
              <ArrowRight className="size-3.5" />
            </button>
          )}
        </div>
      );
    }

    if (field.kind === "select") {
      return (
        <label
          key={field.key}
          className={cn("block space-y-1.5", field.colSpan === 2 && "sm:col-span-2")}
        >
          <span className="text-xs font-medium text-muted-foreground">{field.label}</span>
          <select
            value={typeof rawValue === "string" ? rawValue : (field.options?.[0]?.value ?? "")}
            disabled={isReadOnly}
            onChange={(e) => updateOptionalField(field.key, e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      );
    }

    return (
      <label
        key={field.key}
        className={cn("block space-y-1.5", field.colSpan === 2 && "sm:col-span-2")}
      >
        <span className="text-xs font-medium text-muted-foreground">{field.label}</span>
        <input
          type={field.kind === "date" ? "date" : "text"}
          value={typeof rawValue === "string" ? rawValue : ""}
          placeholder={field.placeholder}
          disabled={isReadOnly}
          onChange={(e) => updateOptionalField(field.key, e.target.value)}
          className={cn(
            "min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            field.mono && "font-mono tabular-nums",
          )}
        />
        {field.helpText && (
          <span className="block text-xs text-muted-foreground">{field.helpText}</span>
        )}
      </label>
    );
  }

  function renderSequenceCard(
    row: LiveSequenceRow,
    prefixValue: string,
    onPrefixChange?: (val: string) => void,
  ) {
    const previewNext = formatSequencePreview(
      prefixValue || row.prefix,
      row.lastNumber + 1,
      row.padding,
    );
    return (
      <div key={row.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{row.label}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{row.sourceLabel}</p>
          </div>
          <div className="text-right">
            <span className="block text-xs text-muted-foreground">Next number</span>
            <span className="block font-mono text-sm font-semibold tabular-nums text-primary">
              {previewNext}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Prefix</span>
            <input
              type="text"
              value={prefixValue}
              disabled={isReadOnly || !onPrefixChange}
              onChange={(e) => onPrefixChange?.(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-70"
            />
          </label>
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Last issued counter</span>
            <div className="flex min-h-[44px] items-center justify-between rounded-xl border border-border bg-muted/30 px-3">
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {row.lastNumber > 0 ? row.lastNumber : "None yet"}
              </span>
              <span className="text-xs text-muted-foreground">
                {row.source === "doc_sequences" || row.source === "pos_terminal_sequences"
                  ? "Live DB"
                  : row.lastNumber > 0
                    ? "Synced"
                    : "Ready"}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!state.businessId) {
    return (
      <div className="space-y-4">
        <BackHeader title="Store & Tax Setup" backLabel="Settings" onBack={onBack} />
        <GroupCard className="space-y-3 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <Store className="size-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">No active store selected</h2>
              <p className="text-sm text-muted-foreground">
                Please return to Settings and select a store before editing tax and receipt details.
              </p>
            </div>
          </div>
          <div>
            <PrimaryButton type="button" onClick={onBack} className="min-h-[44px] px-4">
              Back to Settings
            </PrimaryButton>
          </div>
        </GroupCard>
      </div>
    );
  }

  if (taxQuery.isError && !profileDraft) {
    const errorMessage =
      taxQuery.error instanceof Error
        ? taxQuery.error.message
        : "Could not load your store and tax profile right now.";
    return (
      <div className="space-y-4">
        <BackHeader title="Store & Tax Setup" backLabel="Settings" onBack={onBack} />
        <GroupCard className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-semibold text-foreground">
                Could not load Store &amp; Tax Setup
              </h2>
              <p className="text-sm text-muted-foreground">{errorMessage}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <PrimaryButton
              type="button"
              disabled={taxQuery.isFetching}
              onClick={() => void taxQuery.refetch()}
              className="min-h-[44px] px-4"
            >
              <RefreshCw className={cn("size-4", taxQuery.isFetching && "animate-spin")} />
              {taxQuery.isFetching ? "Retrying..." : "Try again"}
            </PrimaryButton>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted"
            >
              Back to Settings
            </button>
          </div>
        </GroupCard>
      </div>
    );
  }

  if (taxQuery.isLoading || !profileDraft) {
    return (
      <div className="space-y-4">
        <BackHeader title="Store & Tax Setup" backLabel="Settings" onBack={onBack} />
        <ShopLoadingState label="Loading store & tax settings..." />
      </div>
    );
  }

  const tabs: Array<{
    id: StoreTaxSetupTab;
    label: string;
    mobileLabel: string;
    icon: typeof Store;
  }> = [
    { id: "profile", label: "Store Profile", mobileLabel: "Store", icon: Store },
    { id: "receipt", label: "Receipt Design", mobileLabel: "Receipt", icon: Receipt },
    {
      id: "compliance",
      label: "Numbering & Local Compliance",
      mobileLabel: "Numbering & Tax",
      icon: Hash,
    },
  ];

  const posSeriesRow = sequencesQuery.data?.pos[0];
  const invSeriesRow = sequencesQuery.data?.invoicing;
  const qtSeriesRow = sequencesQuery.data?.quotation;
  const hasBirPermitDetails = Boolean(
    profileDraft.invoiceTemplateConfig?.posPtuNo?.trim() ||
    profileDraft.invoiceTemplateConfig?.posAccreditationNo?.trim(),
  );

  return (
    <div className="space-y-5">
      <BackHeader
        title="Store & Tax Setup"
        subtitle={`${activeCountry.flag} ${activeCountry.name} · ${currencyDraft} · ${activeTaxIdLabel}`}
        backLabel="Settings"
        onBack={onBack}
        right={
          <PrimaryButton
            type="button"
            disabled={isReadOnly || saving}
            onClick={() => void handleSaveAll()}
            className="hidden min-h-[44px] whitespace-nowrap px-4 sm:inline-flex"
          >
            <Save className="size-4" />
            {saving ? "Saving..." : "Save changes"}
          </PrimaryButton>
        }
      />

      {/* Clean 3-tab switcher */}
      <div
        role="tablist"
        aria-label="Store and Tax Setup sections"
        className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/40 p-1"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(item.id)}
              className={cn(
                "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition-colors sm:gap-2 sm:px-3.5 sm:text-sm",
                active
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0 sm:size-4" />
              <span className="truncate md:hidden">{item.mobileLabel}</span>
              <span className="hidden truncate md:inline">{item.label}</span>
            </button>
          );
        })}
      </div>

      {taxQuery.data?.degradedTables && taxQuery.data.degradedTables.length > 0 && (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-foreground"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 space-y-0.5">
                <span className="block leading-relaxed">
                  Some accounting or history records could not be loaded right now (
                  <span className="font-mono font-semibold tabular-nums">
                    {taxQuery.data.degradedTables.length}
                  </span>{" "}
                  affected). You can still view and update your Store Profile.
                </span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-expanded={degradedDetailsOpen}
                onClick={() => setDegradedDetailsOpen((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-500/30 bg-card/80 px-3 text-xs font-medium text-foreground hover:bg-card"
              >
                {degradedDetailsOpen ? (
                  <>
                    Hide details
                    <ChevronUp className="size-3.5" />
                  </>
                ) : (
                  <>
                    Show details
                    <ChevronDown className="size-3.5" />
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={taxQuery.isFetching}
                onClick={() => void taxQuery.refetch()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                <RefreshCw className={cn("size-3.5", taxQuery.isFetching && "animate-spin")} />
                Retry
              </button>
            </div>
          </div>

          {degradedDetailsOpen && (
            <div className="space-y-1.5 border-t border-amber-500/20 pt-2.5">
              {(taxQuery.data.degradedDetails && taxQuery.data.degradedDetails.length > 0
                ? taxQuery.data.degradedDetails
                : taxQuery.data.degradedTables.map((table) => ({
                    table,
                    label: table.replace(/_/g, " "),
                    code: "UNAVAILABLE",
                    category: "query_error" as const,
                    message: "This dataset could not be loaded.",
                  }))
              ).map((item) => (
                <div
                  key={item.table}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/80 px-3 py-2"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">{item.label}</span>{" "}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      ({item.table})
                    </span>
                    <p className="text-[11px] text-muted-foreground">{item.message}</p>
                  </div>
                  <span className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">
                    {item.code}
                  </span>
                </div>
              ))}
              <p className="pt-1 text-[11px] text-muted-foreground">
                If you see <span className="font-mono font-semibold">42501</span> on live Supabase,
                verify table SELECT grants and RLS policies in your Supabase SQL Editor.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: STORE PROFILE */}
      {tab === "profile" && (
        <GroupCard className="space-y-5 p-4 sm:p-6">
          <div className="space-y-1 border-b border-border pb-3">
            <h2 className="text-base font-semibold text-foreground">Store Profile</h2>
            <p className="text-xs text-muted-foreground">
              Add your shop details and country — currency and tax rules update automatically.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Store Logo
              </span>
              <ImageUpload
                pathPrefix="logo"
                value={logoUrlDraft}
                disabled={isReadOnly || syncingLogo}
                onChange={async (nextUrl) => {
                  setLogoUrlDraft(nextUrl);
                  if (!isReadOnly) {
                    setSyncingLogo(true);
                    try {
                      await syncBusinessLogo();
                      toast.success(nextUrl ? "Logo updated." : "Logo removed.");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not update logo.");
                    } finally {
                      setSyncingLogo(false);
                    }
                  }
                }}
              />
            </div>

            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">Business Name</span>
              <input
                type="text"
                value={shopNameDraft}
                disabled={isReadOnly}
                onChange={(e) => setShopNameDraft(e.target.value)}
                placeholder="e.g. Harbor Street Bakery"
                className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">Store Address</span>
              <textarea
                rows={2}
                value={addressDraft}
                disabled={isReadOnly}
                onChange={(e) => setAddressDraft(e.target.value)}
                placeholder="Street, city, state or province, ZIP"
                className="w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            {/* Country Picker */}
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Globe2 className="size-3.5" />
                Country
              </span>
              <SearchableCombobox
                value={countryIsoDraft}
                options={countryOptions}
                disabled={isReadOnly}
                onSelect={handleCountrySelect}
                placeholder="Select country"
                searchPlaceholder="Search country or currency..."
                sheetTitle="Select Country"
                emptyLabel="No matching countries found."
                ariaLabel="Country"
                testId="country-picker"
              />
              <span className="block text-xs text-muted-foreground">
                Sets your default currency and tax options automatically.
              </span>
            </div>

            {/* Currency Picker */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">Currency</span>
              <SearchableCombobox
                value={currencyDraft}
                options={currencyOptions}
                disabled={isReadOnly}
                onSelect={setCurrencyDraft}
                placeholder="Select currency"
                searchPlaceholder="Search currency (e.g. USD, PHP, EUR)..."
                sheetTitle="Select Currency"
                emptyLabel="No matching currencies found."
                ariaLabel="Currency"
                testId="currency-picker"
              />
              <span className="block text-xs text-muted-foreground">
                Default: {activeCountry.currencyCode} ({activeCountry.currencyName}). Change
                anytime.
              </span>
            </div>

            {/* Tax ID Field */}
            <label
              className={cn(
                "block space-y-1.5",
                !activeCompliance.hasBranchCode && "sm:col-span-2",
              )}
            >
              <span className="text-xs font-medium text-muted-foreground">
                {activeTaxIdLabel} (optional)
              </span>
              <input
                type="text"
                value={taxIdDraft}
                disabled={isReadOnly}
                onChange={(e) => setTaxIdDraft(e.target.value)}
                placeholder={activeCompliance.taxIdPlaceholder}
                className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            {/* Conditional Branch Code (PH, TH, TW) */}
            {activeCompliance.hasBranchCode && (
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  {activeCompliance.branchCodeLabel}
                </span>
                <input
                  type="text"
                  value={branchCodeDraft}
                  maxLength={5}
                  disabled={isReadOnly}
                  onChange={(e) => setBranchCodeDraft(e.target.value)}
                  placeholder={activeCompliance.branchCodePlaceholder}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
            )}

            {/* Plain-English Tax Setup Selector */}
            <div className="space-y-2.5 sm:col-span-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  How do you charge tax?
                </span>
                <select
                  value={activeRegimeId}
                  disabled={isReadOnly}
                  onChange={(e) => handleRegimeChange(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {activeCompliance.taxRegimes.map((regime) => (
                    <option key={regime.id} value={regime.id}>
                      {regime.label}
                    </option>
                  ))}
                </select>
                <span className="block text-xs text-muted-foreground">
                  {activeCompliance.taxRegimes.find((r) => r.id === activeRegimeId)?.description}
                </span>
              </label>

              {activeCompliance.statutorySummary && activeCountry.code !== "US" && (
                <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground tabular-nums">
                  <span className="font-semibold text-foreground">
                    {activeCountry.code} Tax Rules:
                  </span>{" "}
                  {activeCompliance.statutorySummary}
                </div>
              )}

              {activeCountry.code !== "US" &&
                (() => {
                  const mod = getTaxModule(activeCountry.code);
                  if (!mod) return null;
                  const d = mod.definition;
                  return (
                    <div className="rounded-xl border border-border bg-card p-3.5 text-xs leading-relaxed">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Globe2 className="size-3.5 text-primary" />
                          <span>
                            {d.flag} {d.countryName}: {d.configurationTitle}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-primary">
                          {d.isGstPrimary ? "Global GST Registry" : d.primaryRegime.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        <strong className="text-foreground">{d.officialTaxTerminology}</strong> ·{" "}
                        {d.taxAuthority.name} ({d.taxAuthority.acronym}) · Invoice:{" "}
                        {d.invoiceRequirements.documentTitle}
                      </p>
                      <p className="mt-1 text-muted-foreground">{d.registrationThresholdNote}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <a
                          href={d.taxAuthority.officialUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          Official source ({d.taxAuthority.lastVerifiedAt})
                        </a>
                        <a
                          href="/tax"
                          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                        >
                          Open Global Tax Engine
                          <ArrowRight className="size-3" />
                        </a>
                      </div>
                    </div>
                  );
                })()}

              {activeCountry.code === "US" && (
                <UsSalesTaxSetupPanel
                  value={usTaxDraft}
                  onChange={setUsTaxDraft}
                  disabled={isReadOnly}
                />
              )}
            </div>
          </div>
        </GroupCard>
      )}

      {/* TAB 2: RECEIPT DESIGN */}
      {tab === "receipt" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <GroupCard className="space-y-5 p-4 sm:p-6 lg:col-span-7">
            <div className="space-y-1 border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">Receipt Design</h2>
              <p className="text-xs text-muted-foreground">
                Customize what customers see on printed and shared receipts using {currencyDraft}{" "}
                and {activeCompliance.taxLabelShort} labels.
              </p>
            </div>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Receipt Footer Message
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {footerDraft.length}/{RECEIPT_FOOTER_MAX_LENGTH}
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={RECEIPT_FOOTER_MAX_LENGTH}
                value={footerDraft}
                disabled={isReadOnly}
                onChange={(e) => setFooterDraft(clampReceiptFooter(e.target.value))}
                placeholder={DEFAULT_RECEIPT_FOOTER_SUGGESTION}
                className="w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <div className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Show {activeCompliance.taxLabelShort} breakdown lines on receipts
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Display subtotal, taxable base, and {activeCompliance.taxLabelShort} amounts
                  separately.
                </span>
              </div>
              <input
                type="checkbox"
                checked={showTaxLinesDraft}
                disabled={isReadOnly}
                onChange={(e) => setShowTaxLinesDraft(e.target.checked)}
                className="size-5 shrink-0 rounded accent-primary"
              />
            </label>

            {/* Mobile collapsible preview toggle */}
            <button
              type="button"
              onClick={() => setPreviewExpandedMobile((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/40 lg:hidden"
            >
              <span className="inline-flex items-center gap-2">
                {previewExpandedMobile ? (
                  <EyeOff className="size-4 text-muted-foreground" />
                ) : (
                  <Eye className="size-4 text-muted-foreground" />
                )}
                {previewExpandedMobile ? "Hide live receipt preview" : "Show live receipt preview"}
              </span>
              {previewExpandedMobile ? (
                <ChevronUp className="size-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-4 text-muted-foreground" />
              )}
            </button>
          </GroupCard>

          <div className={cn("lg:col-span-5", previewExpandedMobile ? "block" : "hidden lg:block")}>
            <GroupCard className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Live Receipt Preview</h3>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {activeCountry.flag} {activeCountry.code} · {currencyDraft}
                </span>
              </div>
              {receiptPreviewPayload && (
                <div className="flex justify-center overflow-hidden rounded-xl bg-muted/30 p-3">
                  <ReceiptPaperPreview payload={receiptPreviewPayload} paperWidth="80mm" />
                </div>
              )}
            </GroupCard>
          </div>
        </div>
      )}

      {/* TAB 3: NUMBERING & LOCAL COMPLIANCE */}
      {tab === "compliance" && (
        <div className="space-y-5">
          {/* Universal Section */}
          <GroupCard className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Document Numbering</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Live sequential counters for POS receipts and back-office invoices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void sequencesQuery.refetch()}
                disabled={sequencesQuery.isFetching}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                <RefreshCw
                  className={cn("size-3.5", sequencesQuery.isFetching && "animate-spin")}
                />
                Refresh counters
              </button>
            </div>

            {sequencesQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="h-32 animate-pulse rounded-xl bg-muted/40" />
                <div className="h-32 animate-pulse rounded-xl bg-muted/40" />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {posSeriesRow &&
                  renderSequenceCard(posSeriesRow, posPrefixDraft, setPosPrefixDraft)}
                {invSeriesRow &&
                  renderSequenceCard(invSeriesRow, invPrefixDraft, setInvPrefixDraft)}
                {qtSeriesRow && (
                  <div className="md:col-span-2">
                    {renderSequenceCard(qtSeriesRow, qtSeriesRow.prefix)}
                  </div>
                )}
              </div>
            )}
          </GroupCard>

          {/* Dynamic Engine + Country Extras Accordion (Collapsed by Default; hidden for NO_INDIRECT_TAX) */}
          {activeCompliance.complianceDrawerTitle && activeCompliance.optionalFields.length > 0 && (
            <GroupCard className="overflow-hidden">
              <button
                type="button"
                aria-expanded={complianceOpen}
                onClick={() => setComplianceOpen((v) => !v)}
                className="flex min-h-[56px] w-full items-start justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/30 sm:items-center sm:px-6"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {activeCompliance.complianceDrawerTitle}
                    </span>
                    {activeCountry.code === "PH" && (
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
                          hasBirPermitDetails
                            ? "border border-border bg-muted text-foreground"
                            : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                        )}
                      >
                        {hasBirPermitDetails
                          ? "Permit Details Added"
                          : "Basic Mode Active — Tap to add BIR permit details"}
                      </span>
                    )}
                  </div>
                  {activeCompliance.complianceDrawerHint && (
                    <span className="block text-xs text-muted-foreground">
                      {activeCompliance.complianceDrawerHint}
                    </span>
                  )}
                </div>
                {complianceOpen ? (
                  <ChevronUp className="mt-0.5 size-5 shrink-0 text-muted-foreground sm:mt-0" />
                ) : (
                  <ChevronDown className="mt-0.5 size-5 shrink-0 text-muted-foreground sm:mt-0" />
                )}
              </button>

              {complianceOpen && (
                <div className="space-y-4 border-t border-border p-4 sm:p-6">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {activeCompliance.optionalFields.map((field) => renderOptionalField(field))}
                  </div>
                </div>
              )}
            </GroupCard>
          )}
        </div>
      )}

      {/* Sticky mobile bottom save bar */}
      <div className="sticky bottom-2 z-20 sm:hidden">
        <PrimaryButton
          type="button"
          disabled={isReadOnly || saving}
          onClick={() => void handleSaveAll()}
          className="min-h-[48px] w-full shadow-lg"
        >
          <Save className="size-4" />
          {saving ? "Saving..." : "Save changes"}
        </PrimaryButton>
      </div>

      {/* Confirmation Warning Modal when Switching Country with Existing Sales */}
      {pendingCountry && pendingCompliance && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm country change"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setPendingCountryIso(null)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-t-3xl border border-border bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-foreground">Switch store country?</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    This store already has{" "}
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {state.sales.length}
                    </span>{" "}
                    recorded sale{state.sales.length === 1 ? "" : "s"}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close warning"
                onClick={() => setPendingCountryIso(null)}
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/30 p-3 text-xs">
              <div className="space-y-0.5">
                <span className="block text-xs text-muted-foreground">Current</span>
                <span className="block font-semibold text-foreground">
                  {activeCountry.flag} {activeCountry.name}
                </span>
                <span className="block font-mono tabular-nums text-muted-foreground">
                  {currencyDraft} · {activeCompliance.engineLabel}
                </span>
              </div>
              <div className="space-y-0.5 border-l border-border pl-2.5">
                <span className="block text-xs text-muted-foreground">New</span>
                <span className="block font-semibold text-foreground">
                  {pendingCountry.flag} {pendingCountry.name}
                </span>
                <span className="block font-mono tabular-nums text-muted-foreground">
                  {pendingCountry.currencyCode} · {pendingCompliance.engineLabel}
                </span>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              Switching updates your default currency, Tax ID label ({pendingCompliance.taxIdLabel}
              ), tax regime options, and optional compliance fields for future setup. Existing
              historical sales and receipts remain unchanged.
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPendingCountryIso(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted"
              >
                Keep {activeCountry.code}
              </button>
              <PrimaryButton
                type="button"
                onClick={() => applyCountryChange(pendingCountry.code)}
                className="min-h-[44px] w-full"
              >
                Switch to {pendingCountry.code}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      <AtcAndTaxRatesDrawer open={atcDrawerOpen} onClose={() => setAtcDrawerOpen(false)} />
    </div>
  );
}
