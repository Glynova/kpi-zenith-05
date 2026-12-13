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
} from "lucide-react";
import { toast } from "sonner";

import { csvTextCell } from "@/lib/csv-escape";
import { ImageUpload } from "@/components/image-upload";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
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
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/lib/business-context";
import { db } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/permissions";
import { useShopStore, type ShopLanguage } from "@/lib/shop-store";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: SettingsPage,
});

type SettingsSubView =
  "menu" | "shop" | "tax" | "team" | "printer" | "account" | "password" | "language" | "backup";

function SettingsPage() {
  const navigate = useNavigate();
  const { tab } = Route.useSearch();
  const { businessId: ctxBusinessId, role: ctxRole } = useBusiness();
  const {
    state,
    loading,
    saveShopSettings,
    dismissReceiptMigrationNotice,
    syncBusinessLogo,
    signOut,
    refresh,
  } = useShopStore();
  const { theme, toggle: toggleTheme } = useTheme();
  const [sub, setSub] = useState<SettingsSubView>(
    tab === "tax" ? "tax" : tab === "team" ? "team" : "menu",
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
  const canManageBrand = activeRole === "owner" || activeRole === "admin";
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
          showVat: effectiveShowTaxBreakdown,
        })
      : null;

    const showNoticeBanner = state.receiptMigrationNoticePending || showMigrationBanner;

    return (
      <PageStage size="wide">
        <BackHeader
          title="Shop and receipt"
          subtitle="Logo, display name, store address choice & live receipt preview."
          onBack={() => setSub("menu")}
        />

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

        <div className="grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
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
                      <span className="block text-xs text-muted-foreground">
                        {canManageBrand
                          ? "Shown on sidebar, receipts, invoices & store"
                          : "Only owners or admins can update the logo"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canManageBrand || syncingLogo || busy}
                    onClick={async () => {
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
                  disabled={!canManageBrand || busy || syncingLogo}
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
                  value={effectiveShopName}
                  onChange={(e) => setShopNameDraft(e.target.value)}
                  className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
                />
                <span className="mt-1 block text-xs text-muted-foreground">
                  Customer display name · Legal name is set in Tax settings
                </span>
              </div>

              <div className="space-y-3 rounded-2xl border border-border/80 bg-muted/25 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <span className="block text-sm font-bold text-foreground">
                      Use registered business address from Tax settings
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {legalSummary?.requiresRegisteredAddress
                        ? "When off, store address prints first with registered address below."
                        : "Turn off to print a branch or store address instead."}
                    </span>
                  </div>
                  <input
                    type="checkbox"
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
                      value={effectiveStoreAddress}
                      onChange={(e) => setStoreAddress(e.target.value)}
                      placeholder="e.g. Branch 2, Ayala Mall"
                      className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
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
                  value={effectiveFooter}
                  onChange={(e) => setFooterDraft(clampReceiptFooter(e.target.value))}
                  placeholder={DEFAULT_RECEIPT_FOOTER_SUGGESTION}
                  className="mt-1 w-full rounded-2xl border border-border bg-input-bg p-3.5 text-sm text-foreground"
                />
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    Max {RECEIPT_FOOTER_MAX_LENGTH} characters
                  </span>
                  {effectiveFooter !== DEFAULT_RECEIPT_FOOTER_SUGGESTION && (
                    <button
                      type="button"
                      onClick={() => setFooterDraft(DEFAULT_RECEIPT_FOOTER_SUGGESTION)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Use default suggestion
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-border/80 bg-muted/25 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <span className="block text-sm font-bold text-foreground">
                      Show tax breakdown lines on receipt
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Hides VAT breakdown lines while keeping totals and legal tax headers intact.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={effectiveShowTaxBreakdown}
                    onChange={(e) => setShowTaxBreakdownDraft(e.target.checked)}
                    className="size-5 shrink-0 accent-primary"
                  />
                </label>
              </div>
            </GroupCard>

            <GroupCard className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">
                    Legal details on your receipt
                  </h2>
                  <span className="block text-xs text-muted-foreground">
                    {legalSummary ? `${legalSummary.countryName} · ` : ""}Managed in Tax &amp;
                    compliance settings
                  </span>
                </div>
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
                disabled={busy || syncingLogo}
                onClick={async () => {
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

          <div className="lg:sticky lg:top-24">
            <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-foreground">
                    Receipt preview
                  </h2>
                  <span className="block text-xs text-muted-foreground">
                    Live sample sale ({pack.countryName})
                  </span>
                </div>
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
          subtitle="Country tax rules, business profile, overrides, sample preview & audit trail."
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

  /* Team & access management */
  if (sub === "team") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="Team & access"
          subtitle="Invite staff by email, assign workspace roles, and manage pending join links."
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
          subtitle="Pair a Bluetooth or USB receipt printer, or use your device's print dialog."
          onBack={() => setSub("menu")}
          right={
            <button
              type="button"
              onClick={() => setBtPrompt(true)}
              className="whitespace-nowrap rounded-full bg-secondary px-3.5 py-1.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              Scan Bluetooth
            </button>
          }
        />

        <GroupCard>
          {state.printerName ? (
            <ListRow
              leading={
                <IconTile tone="green">
                  <Printer className="size-5" />
                </IconTile>
              }
              title={state.printerName}
              subtitle="Saved receipt printer"
              trailing={
                <button
                  type="button"
                  onClick={async () => {
                    await disconnectThermalPrinterSession();
                    await saveShopSettings({ printerName: null });
                    toast.success("Printer disconnected");
                  }}
                  className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  Forget
                </button>
              }
            />
          ) : (
            <div className="space-y-3 p-6 text-center">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-secondary text-primary">
                <Printer className="size-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-foreground">
                  No thermal printer paired yet
                </h2>
                <span className="block text-xs text-muted-foreground">
                  Pair Bluetooth or USB below, or use browser system print.
                </span>
              </div>
            </div>
          )}

          <ListRow
            onClick={() => setBtPrompt(true)}
            leading={
              <IconTile tone={hasBluetooth ? "blue" : "slate"}>
                <Bluetooth className="size-5" />
              </IconTile>
            }
            title="Pair via Bluetooth"
            subtitle={
              hasBluetooth
                ? "Open browser Bluetooth device chooser"
                : "Not supported in this browser — use system print"
            }
            trailing={
              <StatusPill tone={hasBluetooth ? "blue" : "slate"}>
                {hasBluetooth ? "Scan" : "Unavailable"}
              </StatusPill>
            }
          />
          <ListRow
            onClick={() => void scanUsbPrinter()}
            leading={
              <IconTile tone={hasUsb ? "blue" : "slate"}>
                <Usb className="size-5" />
              </IconTile>
            }
            title="Pair via USB"
            subtitle={
              hasUsb
                ? "Connect a USB thermal receipt printer"
                : "Not supported in this browser — use system print"
            }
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
        <GroupCard className="space-y-4 p-5">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Your name</label>
            <input
              value={effectiveUserName}
              onChange={(e) => setUserName(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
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
              value={effectiveUserPhone}
              onChange={(e) => setUserPhone(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </div>
        </GroupCard>
        <ActionBar>
          <PrimaryButton
            inline
            disabled={busy}
            onClick={async () => {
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
        <BackHeader
          title="Language"
          subtitle="Changes tab names and main headings across the app."
          onBack={() => setSub("menu")}
        />
        <GroupCard>
          {langs.map((l) => {
            const active = state.language === l.id;
            return (
              <ListRow
                key={l.id}
                onClick={async () => {
                  try {
                    await saveShopSettings({ language: l.id });
                    toast.success(`Language changed to ${l.label}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not change language.");
                  }
                }}
                title={l.label}
                subtitle={l.sub}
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
        <BackHeader
          title="Back up and export"
          subtitle="Download your items, sales, and cash records for Excel."
          backTo="/more"
          onBack={() => setSub("menu")}
        />
        <GroupCard>
          <ListRow
            onClick={() => downloadCsvBackup("all")}
            leading={
              <IconTile tone="green">
                <Download className="size-5" />
              </IconTile>
            }
            title="Full shop backup (.csv)"
            subtitle="All items, prices, stock & sales"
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
            subtitle="Open in Excel or Google Sheets"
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
            subtitle="All completed orders"
            trailing={<StatusPill tone="slate">Download</StatusPill>}
          />
        </GroupCard>
      </PageStage>
    );
  }

  /* 14 Settings main list */
  return (
    <PageStage size="balanced">
      <BackHeader title="Settings" backTo="/more" />

      {savedBanner && <ShopBannerToast text="Saved!" />}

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
              subtitle="Country pack, tax codes, overrides & audit trail"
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
              subtitle="Make text bigger or hide extra buttons"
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
              subtitle="Invite staff, assign roles & manage join links"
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
              subtitle="Keep your login safe"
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
              subtitle="Download JSON & Excel / CSV copy"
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
              subtitle="Guides for selling, stock & tax"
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
              subtitle="Plain-language summary & full policy"
              showChevron
            />
          </GroupCard>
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
