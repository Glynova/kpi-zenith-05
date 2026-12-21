import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Printer,
  User,
  Lock,
  Languages,
  Download,
  FileText,
  LogOut,
  Check,
  Bluetooth,
  Usb,
  Sun,
  Moon,
  Type,
  HelpCircle,
  RefreshCw,
  Scale,
  ExternalLink,
  AlertTriangle,
  Users,
  Wifi,
  WifiOff,
  CloudOff,
  CheckCircle2,
  HardDriveDownload,
  Building2,
} from "lucide-react";
import { toast } from "sonner";

import { csvTextCell } from "@/lib/csv-escape";
import { GmailConnectionCard } from "@/components/gmail/gmail-connection-card";
import { ImageUpload } from "@/components/image-upload";
import { ConfirmPayrollCountryBanner } from "@/components/payroll/confirm-payroll-country-banner";
import { LegalEntitiesPanel } from "@/components/payroll/legal-entities-panel";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import { BirSeriesSettingsPanel } from "@/components/bir-series-settings-panel";
import { TaxSettingsPanel } from "@/components/tax/tax-settings-panel";
import { TeamAccess } from "@/components/team-access";
import {
  buildSampleSaleReceiptPayload,
  clampReceiptFooter,
  DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  getLegalDetailsSummaryForPack,
  getMissingRequiredLegalFieldsForPack,
  getPhPosComplianceAlert,
  RECEIPT_FOOTER_MAX_LENGTH,
} from "@/lib/tax/receipt-template";
import { ensureLegacyShopTinAndAddressMigrated, loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { getCountryPack, resolveCountryPackVariant } from "@/lib/tax/packs";
import {
  connectBluetoothThermalPrinter,
  connectUsbThermalPrinter,
  disconnectThermalPrinterSession,
  printThermalReceipt,
} from "@/lib/thermal-printer";
import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PermissionPromptModal,
  PrimaryButton,
  ShopBannerToast,
  ShopLoadingState,
  ShopLogoBadge,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/lib/business-context";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  canConfirmPayrollCountry,
  getUnconfirmedPayrollCountrySummary,
  listLegalEntitiesWithCounts,
  type LegalEntitySummary,
} from "@/lib/payroll";
import { ROLE_LABEL } from "@/lib/permissions";
import { usePWAInstall, usePwa } from "@/lib/pwa";
import { useShopStore, type ShopLanguage } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string; entity?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
    entity: typeof search.entity === "string" ? search.entity : undefined,
  }),
  component: SettingsPage,
});

type SettingsSubView =
  | "menu"
  | "shop"
  | "tax"
  | "bir"
  | "entities"
  | "team"
  | "printer"
  | "account"
  | "password"
  | "language"
  | "backup";

function SettingsPage() {
  const navigate = useNavigate();
  const { tab, entity } = Route.useSearch();
  const { businessId: ctxBusinessId, role: ctxRole } = useBusiness();
  const {
    state,
    loading,
    saveShopSettings,
    dismissReceiptMigrationNotice,
    syncBusinessLogo,
    signOut,
    refresh,
    offlinePendingCount,
    offlineSyncing,
    offlineLastSyncedAt,
  } = useShopStore();
  const { isOnline, offlineReadiness, prepareForOffline } = usePwa();
  const { isStandalone, isIos, hasNativePrompt, promptInstall } = usePWAInstall();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { theme, toggle: toggleTheme } = useTheme();
  const [sub, setSub] = useState<SettingsSubView>(
    tab === "tax"
      ? "tax"
      : tab === "team"
        ? "team"
        : tab === "entities" || entity
          ? "entities"
          : "menu",
  );
  const [savedBanner, setSavedBanner] = useState(false);
  const [btPrompt, setBtPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncingLogo, setSyncingLogo] = useState(false);

  const qc = useQueryClient();
  const { data: taxWorkspace } = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: !!state.businessId && (sub === "menu" || sub === "shop" || sub === "printer"),
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });
  const { data: legalEntities = [] } = useQuery<LegalEntitySummary[]>({
    queryKey: ["legal-entities", state.businessId],
    enabled:
      !!state.businessId && hasConfiguredSupabaseEnv() && (sub === "menu" || sub === "entities"),
    queryFn: () => listLegalEntitiesWithCounts(db as never, state.businessId!).catch(() => []),
  });

  const [showMigrationBanner, setShowMigrationBanner] = useState(false);

  // Shop & Receipt form (Y9)
  const [shopNameDraft, setShopNameDraft] = useState<string | null>(null);
  const [useRegAddr, setUseRegAddr] = useState<boolean | null>(null);
  const [storeAddress, setStoreAddress] = useState<string | null>(null);
  const [footerDraft, setFooterDraft] = useState<string | null>(null);
  const [logoUrlDraft, setLogoUrlDraft] = useState<string | null | undefined>(undefined);
  const [showTaxBreakdownDraft, setShowTaxBreakdownDraft] = useState<boolean | null>(null);

  // Account form (Y11)
  const [userName, setUserName] = useState<string | null>(null);
  const [userPhone, setUserPhone] = useState<string | null>(null);

  // Password form (Y12)
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");

  useEffect(() => {
    if (tab === "tax") setSub("tax");
    else if (tab === "team") setSub("team");
    else if (tab === "entities") setSub("entities");
  }, [tab]);

  useEffect(() => {
    setShopNameDraft(null);
    setUseRegAddr(null);
    setStoreAddress(null);
    setFooterDraft(null);
    setLogoUrlDraft(undefined);
    setShowTaxBreakdownDraft(null);
  }, [state.businessId]);

  useEffect(() => {
    if (
      isReadOnly ||
      !taxWorkspace?.profile ||
      sub !== "shop" ||
      state.receiptMigrationDone ||
      !state.businessId
    ) {
      return;
    }
    let cancelled = false;
    void ensureLegacyShopTinAndAddressMigrated({
      profile: taxWorkspace.profile,
      legacyTin: state.tin,
      legacyAddress: state.address,
      actorEmail: state.userEmail,
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.migrated) {
          setShowMigrationBanner(true);
          await saveShopSettings({
            receiptMigrationDone: true,
            receiptMigrationNoticePending: true,
          });
          void qc.invalidateQueries({ queryKey: ["tax-workspace", state.businessId] });
        } else {
          await saveShopSettings({ receiptMigrationDone: true });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    isReadOnly,
    taxWorkspace?.profile,
    sub,
    state.receiptMigrationDone,
    state.businessId,
    state.tin,
    state.address,
    state.userEmail,
    saveShopSettings,
    qc,
  ]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Settings" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const effectiveShopName = shopNameDraft ?? state.shopName;
  const effectiveUseRegAddr = useRegAddr ?? state.useRegisteredAddress;
  const effectiveStoreAddress = storeAddress ?? state.customAddress ?? "";
  const effectiveFooter = clampReceiptFooter(
    footerDraft ?? (state.receiptFooter || DEFAULT_RECEIPT_FOOTER_SUGGESTION),
  );
  const effectiveLogoUrl = logoUrlDraft === undefined ? state.businessLogoUrl : logoUrlDraft;
  const effectiveShowTaxBreakdown = showTaxBreakdownDraft ?? state.showVatOnReceipt;
  const activeRole = ctxRole ?? state.businessRole;
  const effectiveBusinessId = ctxBusinessId ?? state.businessId ?? "";
  const canManageBrand = canConfirmPayrollCountry(activeRole);
  const effectiveUserName = userName ?? state.userName;
  const effectiveUserPhone = userPhone ?? state.userPhone;

  function downloadCsvBackup(what: "items" | "sales" | "all") {
    const lines: string[] = [];
    if (what === "items" || what === "all") {
      lines.push("SECTION,Name,Category,Price,Cost,Stock");
      for (const it of state.items) {
        lines.push(
          `ITEM,${csvTextCell(it.name)},${csvTextCell(it.category)},${it.price},${it.cost},${it.stock}`,
        );
      }
    }
    if (what === "sales" || what === "all") {
      lines.push("SECTION,Receipt,Time,Customer,Method,Total,Status");
      for (const s of state.sales) {
        lines.push(
          `SALE,${csvTextCell(s.receiptNo)},${csvTextCell(s.timeLabel)},${csvTextCell(s.customerName)},${csvTextCell(s.method)},${s.total},${csvTextCell(s.status)}`,
        );
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `daraven-${state.onlineStoreSlug || "shop"}-${what}-backup.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Backup file downloaded!");
  }

  /* Y9 Shop and receipt */
  if (sub === "shop") {
    const profile = taxWorkspace?.profile;
    const pack = getCountryPack(profile?.countryCode ?? "PH");
    const missingInfo = profile ? getMissingRequiredLegalFieldsForPack(profile) : null;
    const phPosAlert = profile ? getPhPosComplianceAlert(profile) : null;
    const legalSummary = profile ? getLegalDetailsSummaryForPack(profile) : null;
    const livePreview = profile
      ? buildSampleSaleReceiptPayload({
          profile,
          regimes: taxWorkspace?.regimes,
          rules: taxWorkspace?.rules,
          withholdingCategories: taxWorkspace?.withholdingCategories,
          businessTaxCodes: taxWorkspace?.businessTaxCodes,
          overrides: taxWorkspace?.overrides,
          displayName: effectiveShopName || "My Shop",
          logoUrl: effectiveLogoUrl,
          useRegisteredAddress: effectiveUseRegAddr,
          storeAddress: effectiveStoreAddress,
          footerMessage: effectiveFooter,
          currencyCode: state.currencyCode || pack.currencyCode,
          timezone: state.timezone,
          showVat: effectiveShowTaxBreakdown,
        })
      : null;

    const showNoticeBanner = state.receiptMigrationNoticePending || showMigrationBanner;

    return (
      <PageStage size="wide">
        <BackHeader title="Shop and receipt" onBack={() => setSub("menu")} />

        <ReadOnlyUpgradeNotice actionLabel="edit shop and receipt settings" className="mb-4" />

        {savedBanner && <ShopBannerToast text="Saved!" />}

        {showNoticeBanner && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-foreground">
            <div className="flex items-center gap-3">
              <AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>TIN and address moved to Tax settings. Please review.</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowMigrationBanner(false);
                void dismissReceiptMigrationNotice();
              }}
              className="text-xs font-semibold underline text-foreground/80 hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        )}

        {missingInfo?.bannerMessage && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground">
            <div className="flex items-center gap-3">
              <AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{missingInfo.bannerMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSub("tax")}
              className="inline-flex items-center gap-1.5 text-xs font-bold underline text-primary"
            >
              Edit in Tax settings <ExternalLink className="size-3.5" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
          <div className="space-y-6">
            <GroupCard className="space-y-4 p-5">
              <div className="space-y-3 rounded-2xl border border-border/80 bg-muted/25 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <ShopLogoBadge
                      logoUrl={effectiveLogoUrl}
                      name={effectiveShopName || "My Shop"}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-foreground">Shop logo</h2>
                      {!canManageBrand && (
                        <span className="block text-xs text-muted-foreground">
                          Only owners or admins can update the logo
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canManageBrand || syncingLogo || busy || isReadOnly}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={async () => {
                      if (isReadOnly) {
                        toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                        return;
                      }
                      setSyncingLogo(true);
                      try {
                        const synced = await syncBusinessLogo();
                        if (synced) {
                          setLogoUrlDraft(synced);
                          toast.success("Logo synced from Storage!");
                        } else {
                          toast.info("No unclaimed logo image found in Storage for this shop.");
                        }
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not sync logo.");
                      } finally {
                        setSyncingLogo(false);
                      }
                    }}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <RefreshCw className={cn("size-3.5", syncingLogo && "animate-spin")} />
                    {syncingLogo ? "Syncing..." : "Sync from Storage"}
                  </button>
                </div>

                <ImageUpload
                  variant="dropzone"
                  pathPrefix="logo"
                  businessId={state.businessId}
                  value={effectiveLogoUrl}
                  onChange={(val) => setLogoUrlDraft(val)}
                  hint="Upload shop logo"
                  disabled={!canManageBrand || busy || syncingLogo || isReadOnly}
                />
              </div>

              <div>
                <label
                  htmlFor="shop-display-name"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Display name on receipt
                </label>
                <input
                  id="shop-display-name"
                  disabled={isReadOnly}
                  value={effectiveShopName}
                  onChange={(e) => setShopNameDraft(e.target.value)}
                  className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground disabled:opacity-60"
                />
              </div>

              <div className="space-y-3 rounded-2xl border border-border/80 bg-muted/25 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-sm font-bold text-foreground">
                    Use registered business address from Tax settings
                  </span>
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={effectiveUseRegAddr}
                    onChange={(e) => setUseRegAddr(e.target.checked)}
                    className="size-5 shrink-0 accent-primary"
                  />
                </label>
                {!effectiveUseRegAddr && (
                  <div>
                    <label
                      htmlFor="shop-store-address"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Store or branch address on receipt
                    </label>
                    <input
                      id="shop-store-address"
                      disabled={isReadOnly}
                      value={effectiveStoreAddress}
                      onChange={(e) => setStoreAddress(e.target.value)}
                      placeholder="e.g. Branch 2, Ayala Mall"
                      className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground disabled:opacity-60"
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="shop-receipt-footer"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Message at bottom of receipt
                  </label>
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      effectiveFooter.length >= RECEIPT_FOOTER_MAX_LENGTH
                        ? "font-bold text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground",
                    )}
                  >
                    {effectiveFooter.length}/{RECEIPT_FOOTER_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="shop-receipt-footer"
                  rows={2}
                  maxLength={RECEIPT_FOOTER_MAX_LENGTH}
                  disabled={isReadOnly}
                  value={effectiveFooter}
                  onChange={(e) => setFooterDraft(clampReceiptFooter(e.target.value))}
                  placeholder={DEFAULT_RECEIPT_FOOTER_SUGGESTION}
                  className="mt-1 w-full rounded-2xl border border-border bg-input-bg p-3.5 text-sm text-foreground disabled:opacity-60"
                />
                {effectiveFooter !== DEFAULT_RECEIPT_FOOTER_SUGGESTION && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => setFooterDraft(DEFAULT_RECEIPT_FOOTER_SUGGESTION)}
                      className="text-xs font-semibold text-primary hover:underline disabled:opacity-50"
                    >
                      Use default suggestion
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border/80 bg-muted/25 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-sm font-bold text-foreground">
                    Show tax breakdown lines on receipt
                  </span>
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={effectiveShowTaxBreakdown}
                    onChange={(e) => setShowTaxBreakdownDraft(e.target.checked)}
                    className="size-5 shrink-0 accent-primary"
                  />
                </label>
              </div>
            </GroupCard>

            <GroupCard className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-foreground">Legal details on your receipt</h2>
                <button
                  type="button"
                  onClick={() => setSub("tax")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  Edit in Tax &amp; compliance settings <ExternalLink className="size-3.5" />
                </button>
              </div>
              <div className="grid gap-2.5 rounded-2xl border border-border/80 bg-muted/25 p-4 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted-foreground">Legal entity name</span>
                  <strong className="text-right text-foreground">
                    {legalSummary?.legalEntityName || effectiveShopName || "—"}
                  </strong>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted-foreground">Registered address</span>
                  <span className="text-right text-foreground">
                    {legalSummary?.registeredAddress || "—"}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted-foreground">Printed invoice title</span>
                  <span className="font-semibold text-foreground">
                    {legalSummary?.invoiceTitle || "Invoice"}
                  </span>
                </div>
                {legalSummary && legalSummary.taxIds.length > 0 ? (
                  legalSummary.taxIds.map((entry) => (
                    <div key={entry.label} className="flex flex-wrap justify-between gap-2">
                      <span className="text-muted-foreground">{entry.label}</span>
                      <span className="font-mono font-semibold text-foreground">{entry.value}</span>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-muted-foreground">{pack.taxIdLabel}</span>
                    <span className="font-mono text-muted-foreground">Not set</span>
                  </div>
                )}
                {profile?.countryCode === "PH" && (
                  <>
                    <div className="flex flex-wrap justify-between gap-2 border-t border-border/60 pt-2">
                      <span className="text-muted-foreground">PTU No. / MIN</span>
                      <span className="font-mono font-semibold text-foreground">
                        {[
                          profile.invoiceTemplateConfig?.posPtuNo?.trim(),
                          profile.invoiceTemplateConfig?.machineIdNo?.trim(),
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Not set"}
                      </span>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-muted-foreground">Accreditation No.</span>
                      <span className="font-mono font-semibold text-foreground">
                        {profile.invoiceTemplateConfig?.posAccreditationNo?.trim() || "Not set"}
                      </span>
                    </div>
                    {phPosAlert?.hasAlert && (
                      <span className="block text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                        Empty BIR POS permit/supplier fields are omitted on receipts.{" "}
                        <button
                          type="button"
                          onClick={() => setSub("tax")}
                          className="font-semibold underline"
                        >
                          Review in Tax settings
                        </button>
                      </span>
                    )}
                  </>
                )}
              </div>
            </GroupCard>

            <ActionBar align="start">
              <PrimaryButton
                inline
                disabled={busy || syncingLogo || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={async () => {
                  if (isReadOnly) {
                    toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                    return;
                  }
                  setBusy(true);
                  try {
                    await saveShopSettings({
                      shopName: effectiveShopName.trim() || state.shopName,
                      useRegisteredAddress: effectiveUseRegAddr,
                      customAddress: effectiveStoreAddress.trim(),
                      receiptFooter: clampReceiptFooter(effectiveFooter),
                      showVatOnReceipt: effectiveShowTaxBreakdown,
                      ...(logoUrlDraft !== undefined ? { businessLogoUrl: logoUrlDraft } : {}),
                    });
                    setShopNameDraft(null);
                    setUseRegAddr(null);
                    setStoreAddress(null);
                    setFooterDraft(null);
                    setLogoUrlDraft(undefined);
                    setShowTaxBreakdownDraft(null);
                    setSavedBanner(true);
                    toast.success("Saved!");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not save settings.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save changes
              </PrimaryButton>
            </ActionBar>
          </div>

          <div className="w-full lg:sticky lg:top-24">
            <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs overflow-x-auto">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-foreground">
                  Receipt preview · {pack.countryName}
                </h2>
                {profile && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {profile.priceIncludesTax ? "Tax-inclusive" : "Tax-exclusive"}
                  </span>
                )}
              </div>

              {livePreview ? (
                <ReceiptPaperPreview payload={livePreview.payload} compact />
              ) : (
                <div className="rounded-xl border border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
                  Loading country pack preview...
                </div>
              )}
            </div>
          </div>
        </div>
      </PageStage>
    );
  }

  /* Tax & BIR CAS settings */
  if (sub === "tax") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="Tax & compliance settings"
          onBack={() => {
            setSub("menu");
            if (tab === "tax") {
              void navigate({ to: "/settings", search: { tab: undefined } });
            }
          }}
        />
        <TaxSettingsPanel />
      </PageStage>
    );
  }

  /* BIR & Invoice Series settings */
  if (sub === "bir") {
    return (
      <PageStage size="wide">
        <BirSeriesSettingsPanel businessId={state.businessId} onBack={() => setSub("menu")} />
      </PageStage>
    );
  }

  /* Legal entities & payroll country */
  if (sub === "entities") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="Legal entities & payroll country"
          onBack={() => {
            setSub("menu");
            if (tab === "entities" || entity) {
              void navigate({ to: "/settings", search: { tab: undefined, entity: undefined } });
            }
          }}
        />
        <LegalEntitiesPanel
          businessId={effectiveBusinessId || null}
          canManage={canManageBrand && !isReadOnly}
          userRole={ctxRole}
          focusEntityId={entity ?? null}
          fallbackBusinessName={state.shopName}
          fallbackCurrency={state.currency}
          onEntitiesChanged={(rows) => {
            qc.setQueryData(["legal-entities", state.businessId], rows);
          }}
        />
      </PageStage>
    );
  }

  /* Team & access management */
  if (sub === "team") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="Team & access"
          onBack={() => {
            setSub("menu");
            if (tab === "team") {
              void navigate({ to: "/settings", search: { tab: undefined } });
            }
          }}
        />
        <GroupCard className="p-5">
          <TeamAccess businessId={effectiveBusinessId} canManage={canManageBrand} />
        </GroupCard>
      </PageStage>
    );
  }

  /* Y10 Connect a printer */
  if (sub === "printer") {
    const hasBluetooth = typeof navigator !== "undefined" && "bluetooth" in navigator;
    const hasUsb = typeof navigator !== "undefined" && "usb" in navigator;

    async function scanBluetoothPrinter() {
      setBusy(true);
      try {
        const { label } = await connectBluetoothThermalPrinter();
        await saveShopSettings({ printerName: label });
        toast.success(`Paired ${label}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (!msg.toLowerCase().includes("cancel")) {
          toast.error(msg || "Could not scan for Bluetooth printers.");
        }
      } finally {
        setBusy(false);
      }
    }

    async function scanUsbPrinter() {
      setBusy(true);
      try {
        const { label } = await connectUsbThermalPrinter();
        await saveShopSettings({ printerName: label });
        toast.success(`Paired ${label}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (!msg.toLowerCase().includes("cancel") && !msg.toLowerCase().includes("no device")) {
          toast.error(msg || "Could not connect USB printer.");
        }
      } finally {
        setBusy(false);
      }
    }

    return (
      <PageStage size="balanced">
        <BackHeader
          title="Connect a printer"
          onBack={() => setSub("menu")}
          right={
            <button
              type="button"
              disabled={isReadOnly || busy}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setBtPrompt(true)}
              className="whitespace-nowrap rounded-full bg-secondary px-3.5 py-1.5 text-xs font-semibold text-primary disabled:opacity-50 dark:text-blue-300"
            >
              Scan Bluetooth
            </button>
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="pair or forget printers" />

        <GroupCard>
          {state.printerName ? (
            <ListRow
              leading={
                <IconTile tone="green">
                  <Printer className="size-5" />
                </IconTile>
              }
              title={state.printerName}
              trailing={
                <button
                  type="button"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={async () => {
                    if (isReadOnly) {
                      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                      return;
                    }
                    await disconnectThermalPrinterSession();
                    await saveShopSettings({ printerName: null });
                    toast.success("Printer disconnected");
                  }}
                  className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                >
                  Forget
                </button>
              }
            />
          ) : (
            <div className="space-y-2 p-6 text-center">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-secondary text-primary">
                <Printer className="size-6" />
              </div>
              <h2 className="font-display text-base font-bold text-foreground">
                No thermal printer paired yet
              </h2>
            </div>
          )}

          <ListRow
            disabled={isReadOnly || busy}
            onClick={isReadOnly ? undefined : () => setBtPrompt(true)}
            leading={
              <IconTile tone={hasBluetooth ? "blue" : "slate"}>
                <Bluetooth className="size-5" />
              </IconTile>
            }
            title="Pair via Bluetooth"
            subtitle={hasBluetooth ? undefined : "Not supported in this browser"}
            trailing={
              <StatusPill tone={hasBluetooth ? "blue" : "slate"}>
                {hasBluetooth ? "Scan" : "Unavailable"}
              </StatusPill>
            }
          />
          <ListRow
            disabled={isReadOnly || busy}
            onClick={isReadOnly ? undefined : () => void scanUsbPrinter()}
            leading={
              <IconTile tone={hasUsb ? "blue" : "slate"}>
                <Usb className="size-5" />
              </IconTile>
            }
            title="Pair via USB"
            subtitle={hasUsb ? undefined : "Not supported in this browser"}
            trailing={
              <StatusPill tone={hasUsb ? "blue" : "slate"}>
                {hasUsb ? "Connect" : "Unavailable"}
              </StatusPill>
            }
          />
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            variant="white"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const payload = taxWorkspace?.profile
                  ? buildSampleSaleReceiptPayload({
                      profile: taxWorkspace.profile,
                      regimes: taxWorkspace.regimes,
                      rules: taxWorkspace.rules,
                      withholdingCategories: taxWorkspace.withholdingCategories,
                      businessTaxCodes: taxWorkspace.businessTaxCodes,
                      overrides: taxWorkspace.overrides,
                      displayName: state.shopName || "My Shop",
                      logoUrl: state.businessLogoUrl,
                      useRegisteredAddress: state.useRegisteredAddress,
                      storeAddress: state.customAddress,
                      footerMessage:
                        state.receiptFooter ||
                        state.receiptSettings.footer ||
                        DEFAULT_RECEIPT_FOOTER_SUGGESTION,
                      currencyCode: state.currencyCode,
                      timezone: state.timezone,
                      showVat: state.showVatOnReceipt,
                      receiptNo: "#TEST-001",
                      itemName: "Test item",
                      unitPrice: 150,
                      quantity: 1,
                    }).payload
                  : {
                      receiptNo: "#TEST-001",
                      shopName: state.shopName || "My Shop",
                      shopAddress: state.address || undefined,
                      shopPhone: state.userPhone || undefined,
                      tin: state.tin || undefined,
                      logoUrl: state.businessLogoUrl,
                      createdAt: new Date().toISOString(),
                      timezone: state.timezone,
                      cashierName: state.userName || "Cashier",
                      customerName: "Walk-in",
                      paymentMethod: "Cash",
                      items: [
                        { name: "Test item", qty: 1, price: 100 },
                        { name: "Paper roll check", qty: 2, price: 25 },
                      ],
                      subtotal: 150,
                      discountAmount: 0,
                      total: 150,
                      cashGiven: 200,
                      changeGiven: 50,
                      currencyCode: state.currencyCode || "PHP",
                      showVat: state.showVatOnReceipt,
                      footer:
                        state.receiptFooter ||
                        state.receiptSettings.footer ||
                        DEFAULT_RECEIPT_FOOTER_SUGGESTION,
                    };
                const res = await printThermalReceipt(payload, state.receiptSettings);
                toast.success(
                  res.mode === "system"
                    ? "Test receipt opened for printing"
                    : `Test receipt sent to ${res.printerLabel ?? "thermal printer"}`,
                );
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not print test receipt.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Printer className="size-4" />
            Print a test receipt
          </PrimaryButton>
        </ActionBar>

        <PermissionPromptModal
          kind="bluetooth"
          open={btPrompt}
          onClose={() => setBtPrompt(false)}
          onAllow={() => {
            setBtPrompt(false);
            void scanBluetoothPrinter();
          }}
        />
      </PageStage>
    );
  }

  /* Y11 My account */
  if (sub === "account") {
    return (
      <PageStage size="narrow">
        <BackHeader title="My account" onBack={() => setSub("menu")} />
        <ReadOnlyUpgradeNotice actionLabel="save shop profile changes" />
        <GroupCard className="space-y-4 p-5">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Your name</label>
            <input
              disabled={isReadOnly}
              value={effectiveUserName}
              onChange={(e) => setUserName(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground disabled:opacity-60"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Email</label>
            <input
              type="email"
              value={state.userEmail}
              disabled
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-muted px-4 text-sm text-muted-foreground"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Phone</label>
            <input
              disabled={isReadOnly}
              value={effectiveUserPhone}
              onChange={(e) => setUserPhone(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground disabled:opacity-60"
            />
          </div>
        </GroupCard>
        <ActionBar>
          <PrimaryButton
            inline
            disabled={busy || isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={async () => {
              if (isReadOnly) {
                toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                return;
              }
              setBusy(true);
              try {
                if (state.userId) {
                  await db
                    .from("profiles")
                    .update({
                      full_name: effectiveUserName.trim(),
                      phone: effectiveUserPhone.trim() || null,
                    })
                    .eq("id", state.userId);
                }
                await saveShopSettings({ userPhone: effectiveUserPhone.trim() });
                refresh();
                toast.success("Account saved!");
                setSub("menu");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not save profile.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save account
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  /* Y12 Change password */
  if (sub === "password") {
    return (
      <PageStage size="narrow">
        <BackHeader title="Change password" onBack={() => setSub("menu")} />
        <GroupCard className="space-y-3.5 p-5">
          <input
            type="password"
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="New password (min 6 characters)"
            className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
          />
          <input
            type="password"
            value={confirmPass}
            onChange={(e) => setConfirmPass(e.target.value)}
            placeholder="Confirm new password"
            className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
          />
        </GroupCard>
        <ActionBar>
          <PrimaryButton
            inline
            disabled={busy}
            onClick={async () => {
              if (newPass.length < 6) {
                toast.error("Password must be at least 6 characters.");
                return;
              }
              if (newPass !== confirmPass) {
                toast.error("New passwords do not match.");
                return;
              }
              setBusy(true);
              try {
                const { error } = await supabase.auth.updateUser({ password: newPass });
                if (error) throw error;
                toast.success("Password updated!");
                setNewPass("");
                setConfirmPass("");
                setSub("menu");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not update password.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Update password
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  /* Y17 Language */
  if (sub === "language") {
    const langs: { id: ShopLanguage; label: string; sub: string }[] = [
      { id: "en", label: "English", sub: "Simple shopkeeper English" },
      { id: "tl", label: "Filipino (Tagalog)", sub: "Bahay, Paninda, Benta, Pera" },
      { id: "ceb", label: "Bisaya (Cebuano)", sub: "Balay, Baligya, Halina, Kwarta" },
    ];
    return (
      <PageStage size="balanced">
        <BackHeader title="Language" onBack={() => setSub("menu")} />
        <ReadOnlyUpgradeNotice actionLabel="change shop language" />
        <GroupCard>
          {langs.map((l) => {
            const active = state.language === l.id;
            return (
              <ListRow
                key={l.id}
                disabled={isReadOnly}
                onClick={
                  isReadOnly
                    ? undefined
                    : async () => {
                        try {
                          await saveShopSettings({ language: l.id });
                          toast.success(`Language changed to ${l.label}`);
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not change language.",
                          );
                        }
                      }
                }
                title={l.label}
                trailing={
                  active ? (
                    <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-4" />
                    </span>
                  ) : undefined
                }
              />
            );
          })}
        </GroupCard>
      </PageStage>
    );
  }

  /* Y18 Back up and export */
  if (sub === "backup") {
    return (
      <PageStage size="balanced">
        <BackHeader title="Back up and export" backTo="/more" onBack={() => setSub("menu")} />
        <GroupCard>
          <ListRow
            onClick={() => downloadCsvBackup("all")}
            leading={
              <IconTile tone="green">
                <Download className="size-5" />
              </IconTile>
            }
            title="Full shop backup (.csv)"
            trailing={<StatusPill tone="blue">Download</StatusPill>}
          />
          <ListRow
            onClick={() => downloadCsvBackup("items")}
            leading={
              <IconTile tone="blue">
                <Download className="size-5" />
              </IconTile>
            }
            title="Items & stock list (.csv)"
            trailing={<StatusPill tone="slate">Download</StatusPill>}
          />
          <ListRow
            onClick={() => downloadCsvBackup("sales")}
            leading={
              <IconTile tone="amber">
                <Download className="size-5" />
              </IconTile>
            }
            title="Sales & receipts (.csv)"
            trailing={<StatusPill tone="slate">Download</StatusPill>}
          />
        </GroupCard>
      </PageStage>
    );
  }

  /* 14 Settings main list */
  const unconfirmedPayroll = getUnconfirmedPayrollCountrySummary(legalEntities);
  const confirmedCountries = Array.from(
    new Set(
      legalEntities
        .map((e) => e.countryCode?.trim().toUpperCase())
        .filter((c): c is string => Boolean(c)),
    ),
  );

  return (
    <PageStage size="balanced">
      <BackHeader title="Settings" backTo="/more" />

      {savedBanner && <ShopBannerToast text="Saved!" />}

      {unconfirmedPayroll.hasUnconfirmedCountry && (
        <ConfirmPayrollCountryBanner
          unconfirmedCount={unconfirmedPayroll.unconfirmedEntities.length}
          affectedEmployeeCount={unconfirmedPayroll.affectedEmployeeCount}
          canConfirm={canConfirmPayrollCountry(activeRole)}
          onAction={() => setSub("entities")}
          className="mb-4"
        />
      )}

      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Shop &amp; hardware
          </h2>
          <GroupCard>
            <ListRow
              onClick={() => setSub("shop")}
              leading={
                <ShopLogoBadge
                  logoUrl={state.businessLogoUrl}
                  name={state.shopName || "My Shop"}
                  size="md"
                />
              }
              title="Shop and receipt"
              subtitle={(() => {
                const profile = taxWorkspace?.profile;
                if (profile) {
                  const summary = getLegalDetailsSummaryForPack(profile);
                  const firstId = summary.taxIds[0];
                  return `${state.shopName || "My Shop"} · ${
                    firstId
                      ? `${firstId.label} ${firstId.value}`
                      : `${summary.countryName} · Not set`
                  }`;
                }
                return `${state.shopName || "My Shop"} · ${state.tin ? `TIN ${state.tin}` : "Receipt branding & preview"}`;
              })()}
              showChevron
            />
            <ListRow
              onClick={() => setSub("tax")}
              leading={
                <IconTile tone="blue">
                  <Scale className="size-5" />
                </IconTile>
              }
              title="Tax & compliance settings"
              trailing={(() => {
                const profile = taxWorkspace?.profile;
                if (profile) {
                  const variant = resolveCountryPackVariant(
                    profile.countryCode,
                    profile.taxStatus,
                    profile,
                  );
                  const registered =
                    profile.taxStatus === "vat_registered" ||
                    profile.taxStatus === "gst_registered" ||
                    profile.taxStatus === "sales_tax_registered";
                  return (
                    <StatusPill tone={registered ? "green" : "slate"}>
                      {profile.countryCode} · {variant.statusLabel}
                    </StatusPill>
                  );
                }
                return (
                  <StatusPill tone={state.vatRegistered ? "green" : "slate"}>
                    {state.vatRegistered ? "VAT" : "Non-VAT"}
                  </StatusPill>
                );
              })()}
              showChevron
            />
            <ListRow
              onClick={() => setSub("bir")}
              leading={
                <IconTile tone="blue">
                  <FileText className="size-5" />
                </IconTile>
              }
              title="BIR & Invoice Series"
              subtitle="POS/Invoicing prefixes, permits & E-Journal"
              showChevron
            />
            <ListRow
              onClick={() => setSub("entities")}
              leading={
                <IconTile tone="amber">
                  <Building2 className="size-5" />
                </IconTile>
              }
              title="Legal entities & payroll country"
              subtitle={
                legalEntities.length === 0
                  ? "Configure payroll entities & currencies"
                  : `${legalEntities.length} entit${legalEntities.length === 1 ? "y" : "ies"}`
              }
              trailing={
                unconfirmedPayroll.hasUnconfirmedCountry ? (
                  <StatusPill tone="amber">Country unconfirmed</StatusPill>
                ) : confirmedCountries.length > 0 ? (
                  <StatusPill tone="green">{confirmedCountries.join(", ")}</StatusPill>
                ) : (
                  <StatusPill tone="slate">Not set</StatusPill>
                )
              }
              showChevron
            />
            <ListRow
              onClick={() => setSub("printer")}
              leading={
                <IconTile tone="green">
                  <Printer className="size-5" />
                </IconTile>
              }
              title="Connect a printer"
              subtitle={state.printerName ?? "No printer paired"}
              showChevron
            />
            <ListRow
              onClick={toggleTheme}
              leading={
                <IconTile tone={theme === "dark" ? "violet" : "amber"}>
                  {theme === "dark" ? <Moon className="size-5" /> : <Sun className="size-5" />}
                </IconTile>
              }
              title="Appearance"
              subtitle={theme === "dark" ? "Dark mode" : "Light mode"}
              trailing={
                <StatusPill tone={theme === "dark" ? "blue" : "amber"}>
                  {theme === "dark" ? "Dark" : "Light"}
                </StatusPill>
              }
            />
            <ListRow
              onClick={() => navigate({ to: "/text-size" as never })}
              leading={
                <IconTile tone="violet">
                  <Type className="size-5" />
                </IconTile>
              }
              title="Text size & simple mode"
              showChevron
            />
            <ListRow
              onClick={() => setSub("language")}
              leading={
                <IconTile tone="blue">
                  <Languages className="size-5" />
                </IconTile>
              }
              title="Language"
              subtitle={
                state.language === "en"
                  ? "English"
                  : state.language === "tl"
                    ? "Filipino (Tagalog)"
                    : "Bisaya (Cebuano)"
              }
              showChevron
            />
          </GroupCard>
        </section>

        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Account &amp; records
          </h2>
          <GroupCard>
            <ListRow
              onClick={() => setSub("team")}
              leading={
                <IconTile tone="blue">
                  <Users className="size-5" />
                </IconTile>
              }
              title="Team & access"
              trailing={
                activeRole ? (
                  <StatusPill tone={canManageBrand ? "blue" : "slate"}>
                    {ROLE_LABEL[activeRole] ?? activeRole}
                  </StatusPill>
                ) : undefined
              }
              showChevron
            />
            <ListRow
              onClick={() => setSub("account")}
              leading={
                <IconTile tone="violet">
                  <User className="size-5" />
                </IconTile>
              }
              title="My account"
              subtitle={`${state.userName || "Account"} · ${state.userEmail}`}
              showChevron
            />
            <ListRow
              onClick={() => setSub("password")}
              leading={
                <IconTile tone="amber">
                  <Lock className="size-5" />
                </IconTile>
              }
              title="Change password"
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/backup" as never })}
              leading={
                <IconTile tone="green">
                  <Download className="size-5" />
                </IconTile>
              }
              title="Back up and export"
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/help" as never })}
              leading={
                <IconTile tone="blue">
                  <HelpCircle className="size-5" />
                </IconTile>
              }
              title="Help and support"
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/terms" })}
              leading={
                <IconTile tone="slate">
                  <FileText className="size-5" />
                </IconTile>
              }
              title="Terms and privacy"
              showChevron
            />
          </GroupCard>
        </section>

        <section className="space-y-2 md:col-span-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            App &amp; offline
          </h2>
          <GroupCard>
            <ListRow
              onClick={() => navigate({ to: "/offline-queue" as never })}
              leading={
                <IconTile tone={isOnline && offlinePendingCount === 0 ? "green" : "amber"}>
                  {!isOnline ? (
                    <WifiOff className="size-5" />
                  ) : offlinePendingCount > 0 ? (
                    <CloudOff className="size-5" />
                  ) : (
                    <Wifi className="size-5" />
                  )}
                </IconTile>
              }
              title="Offline queue & sync"
              subtitle={
                !isOnline
                  ? `Offline · Saving locally on this device${offlinePendingCount > 0 ? ` (${offlinePendingCount} waiting)` : ""}`
                  : offlineSyncing
                    ? "Syncing saved updates..."
                    : offlinePendingCount > 0
                      ? `${offlinePendingCount} saved update${offlinePendingCount === 1 ? "" : "s"} waiting to send`
                      : offlineLastSyncedAt
                        ? `Online · Last synced ${new Date(offlineLastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : "Online · Ready for offline use"
              }
              trailing={
                <StatusPill
                  tone={
                    offlineSyncing
                      ? "blue"
                      : !isOnline || offlinePendingCount > 0
                        ? "amber"
                        : "green"
                  }
                >
                  {offlineSyncing
                    ? "Syncing"
                    : !isOnline
                      ? "Offline"
                      : offlinePendingCount > 0
                        ? `${offlinePendingCount} waiting`
                        : "Online"}
                </StatusPill>
              }
              showChevron
            />
            <ListRow
              onClick={
                !isOnline || offlineReadiness.isPreparing
                  ? undefined
                  : () => {
                      void prepareForOffline().then((ok) => {
                        if (ok) toast.success("App saved for offline launch.");
                        else toast.error("Could not finish saving offline copy right now.");
                      });
                    }
              }
              leading={
                <IconTile
                  tone={
                    offlineReadiness.status === "ready"
                      ? "green"
                      : offlineReadiness.isPreparing
                        ? "blue"
                        : "amber"
                  }
                >
                  {offlineReadiness.isPreparing ? (
                    <RefreshCw className="size-5 animate-spin" />
                  ) : offlineReadiness.status === "ready" ? (
                    <CheckCircle2 className="size-5" />
                  ) : (
                    <HardDriveDownload className="size-5" />
                  )}
                </IconTile>
              }
              title="Save offline copy"
              subtitle={
                offlineReadiness.isPreparing
                  ? `Saving ${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages for offline launch...`
                  : offlineReadiness.status === "ready"
                    ? `Ready offline · ${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages saved`
                    : `${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages cached · Tap to prepare`
              }
              trailing={
                <StatusPill
                  tone={
                    offlineReadiness.status === "ready"
                      ? "green"
                      : offlineReadiness.isPreparing
                        ? "blue"
                        : "amber"
                  }
                >
                  {offlineReadiness.isPreparing
                    ? "Saving..."
                    : offlineReadiness.status === "ready"
                      ? "Ready"
                      : "Prepare"}
                </StatusPill>
              }
            />
            <ListRow
              onClick={isStandalone ? undefined : () => void promptInstall()}
              leading={
                <IconTile tone="blue">
                  <Download className="size-5" />
                </IconTile>
              }
              title="Install Daraven app"
              subtitle={
                isStandalone
                  ? "Installed on this device"
                  : hasNativePrompt
                    ? "Install on this device for quick offline access"
                    : isIos
                      ? "Add to Home Screen from Safari Share menu"
                      : "Install app for faster launch and offline selling"
              }
              trailing={
                <StatusPill tone={isStandalone ? "green" : "blue"}>
                  {isStandalone ? "Installed" : "Install"}
                </StatusPill>
              }
              showChevron={!isStandalone}
            />
          </GroupCard>
        </section>

        <section className="space-y-2 md:col-span-2">
          <h2 className="px-1 font-display text-sm font-bold text-muted-foreground">
            Email &amp; Gmail
          </h2>
          <GmailConnectionCard />
        </section>
      </div>

      <ActionBar align="start">
        <button
          type="button"
          onClick={async () => {
            await signOut();
            navigate({ to: "/signed-out" });
          }}
          className={cn(
            "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-card px-6 font-display text-[15px] font-semibold text-destructive shadow-xs ring-1 ring-border hover:bg-red-50 dark:hover:bg-red-500/10 sm:w-auto sm:min-w-[200px]",
          )}
        >
          <LogOut className="size-4.5" />
          Sign out
        </button>
      </ActionBar>
    </PageStage>
  );
}
