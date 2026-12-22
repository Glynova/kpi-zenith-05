import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { ShopLoadingState } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  archiveTaxOverrideRecord,
  loadBusinessTaxWorkspace,
  saveBusinessWithholdingAtcRecord,
  saveCustomBusinessTaxCode,
  saveTaxOverrideRecord,
} from "@/lib/tax/service";
import type { TaxCategory, TaxScope } from "@/lib/tax/types";
import { cn } from "@/lib/utils";

type DrawerTab = "atc" | "codes" | "overrides";

export function AtcAndTaxRatesDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { state } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const businessId = state.businessId;

  const [tab, setTab] = useState<DrawerTab>("atc");
  const [busy, setBusy] = useState(false);

  // ATC form state
  const [atcCode, setAtcCode] = useState("");
  const [atcName, setAtcName] = useState("");
  const [atcRate, setAtcRate] = useState("1");
  const [atcAppliesTo, setAtcAppliesTo] = useState<
    "goods" | "services" | "rent" | "professional" | "all"
  >("services");
  const [atcTwaOnly, setAtcTwaOnly] = useState(false);

  // Custom tax code form state
  const [taxCode, setTaxCode] = useState("");
  const [taxName, setTaxName] = useState("");
  const [taxRate, setTaxRate] = useState("12");
  const [taxCategory, setTaxCategory] = useState<TaxCategory>("output_tax");
  const [taxScope, setTaxScope] = useState<TaxScope>("both");

  // Override form state
  const [ovTargetType, setOvTargetType] = useState<"customer" | "item" | "category">("customer");
  const [ovTargetId, setOvTargetId] = useState("");
  const [ovTaxCodeId, setOvTaxCodeId] = useState("");
  const [ovCertNo, setOvCertNo] = useState("");
  const [ovReason, setOvReason] = useState("");

  const workspaceQuery = useQuery({
    queryKey: ["tax-workspace", businessId],
    enabled: open && Boolean(businessId),
    queryFn: () => loadBusinessTaxWorkspace(businessId!),
  });

  if (!open) return null;

  const workspace = workspaceQuery.data;
  const atcRows = workspace?.withholdingCategories ?? [];
  const taxCodes = workspace?.businessTaxCodes ?? [];
  const overrides = (workspace?.overrides ?? []).filter((o) => !o.isArchived);

  const today = new Date().toISOString().slice(0, 10);

  async function refreshWorkspace() {
    await qc.invalidateQueries({ queryKey: ["tax-workspace", businessId] });
  }

  async function handleAddAtc() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!businessId) return;
    if (!atcCode.trim() || !atcName.trim()) {
      toast.error("Enter both an ATC code and description.");
      return;
    }
    setBusy(true);
    try {
      await saveBusinessWithholdingAtcRecord(
        {
          businessId,
          presetCategoryId: null,
          atcCode: atcCode.trim().toUpperCase(),
          name: atcName.trim(),
          rate: Number(atcRate) || 0,
          appliesTo: atcAppliesTo,
          payeeType: "all",
          formCode: "2307",
          isTwaOnly: atcTwaOnly,
          isActive: true,
          issuanceNote: "",
        },
        state.userEmail,
      );
      setAtcCode("");
      setAtcName("");
      setAtcRate("1");
      setAtcTwaOnly(false);
      await refreshWorkspace();
      toast.success("ATC code saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save ATC code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTaxCode() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!businessId) return;
    if (!taxCode.trim() || !taxName.trim()) {
      toast.error("Enter both a code and name.");
      return;
    }
    setBusy(true);
    try {
      const rateNum = Number(taxRate);
      await saveCustomBusinessTaxCode(
        {
          businessId,
          presetRuleId: null,
          code: taxCode.trim().toUpperCase(),
          name: taxName.trim(),
          rate: Number.isFinite(rateNum) ? rateNum : 0,
          customRate: Number.isFinite(rateNum) ? rateNum : 0,
          taxCategory,
          scope: taxScope,
          validFrom: today,
          validTo: null,
          isActive: true,
          isDefaultSales: false,
          isDefaultPurchase: false,
          issuanceNote: "",
        },
        state.userEmail,
      );
      setTaxCode("");
      setTaxName("");
      setTaxRate("12");
      await refreshWorkspace();
      toast.success("Custom tax code added.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save tax code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddOverride() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!businessId) return;
    if (!ovTargetId.trim() || !ovTaxCodeId || !ovReason.trim()) {
      toast.error("Select a target, tax code, and reason.");
      return;
    }
    setBusy(true);
    try {
      await saveTaxOverrideRecord(
        {
          businessId,
          targetType: ovTargetType,
          targetId: ovTargetId.trim(),
          taxCodeId: ovTaxCodeId,
          exemptionCertificateNumber: ovCertNo.trim() || null,
          exemptionCertificateExpiry: null,
          reason: ovReason.trim(),
          validFrom: today,
          validTo: null,
        },
        state.userEmail,
      );
      setOvTargetId("");
      setOvCertNo("");
      setOvReason("");
      await refreshWorkspace();
      toast.success("Tax override added.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save override.");
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveOverride(overrideId: string) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!businessId) return;
    setBusy(true);
    try {
      await archiveTaxOverrideRecord(businessId, overrideId, state.userEmail);
      await refreshWorkspace();
      toast.success("Override removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove override.");
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: DrawerTab; label: string }> = [
    { id: "atc", label: "ATC Codes" },
    { id: "codes", label: "Custom Tax Rates" },
    { id: "overrides", label: "Overrides" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage ATC Codes and Custom Tax Rates"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-border bg-card shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border p-4 sm:p-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Manage ATC Codes &amp; Custom Tax Rates
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Configure withholding ATC codes, custom rates, and customer or item overrides.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={onClose}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="border-b border-border px-4 py-2.5 sm:px-5">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/50 p-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "min-h-[40px] whitespace-nowrap rounded-lg px-2 text-xs font-medium transition-colors sm:text-sm",
                  tab === item.id
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {workspaceQuery.isLoading ? (
            <ShopLoadingState />
          ) : tab === "atc" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={atcCode}
                  onChange={(e) => setAtcCode(e.target.value)}
                  placeholder="ATC code (e.g. WC158)"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={atcRate}
                  onChange={(e) => setAtcRate(e.target.value)}
                  placeholder="Rate %"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm tabular-nums text-foreground"
                />
                <input
                  type="text"
                  value={atcName}
                  onChange={(e) => setAtcName(e.target.value)}
                  placeholder="Description (e.g. Purchase of goods)"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground sm:col-span-2"
                />
                <select
                  value={atcAppliesTo}
                  onChange={(e) => setAtcAppliesTo(e.target.value as typeof atcAppliesTo)}
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="goods">Goods</option>
                  <option value="services">Services</option>
                  <option value="rent">Rent</option>
                  <option value="professional">Professional fees</option>
                  <option value="all">All</option>
                </select>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={atcTwaOnly}
                    onChange={(e) => setAtcTwaOnly(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Top Withholding Agent (TWA) only
                </label>
                <Button
                  type="button"
                  disabled={busy || isReadOnly}
                  onClick={() => void handleAddAtc()}
                  className="min-h-[44px] rounded-lg sm:col-span-2"
                >
                  <Plus className="mr-1.5 size-4" />
                  Save ATC Code
                </Button>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border">
                {atcRows.length === 0 ? (
                  <p className="p-5 text-center text-xs text-muted-foreground">
                    No ATC codes loaded yet.
                  </p>
                ) : (
                  atcRows.map((row) => (
                    <div key={row.id} className="flex items-start justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-foreground">
                            {row.atcCode}
                          </span>
                          {row.isTwaOnly && (
                            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                              TWA only
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{row.name}</p>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {row.rate}%
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : tab === "codes" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder="Code (e.g. LOCAL5)"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.25"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  placeholder="Rate %"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm tabular-nums text-foreground"
                />
                <input
                  type="text"
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                  placeholder="Name (e.g. Special service tax)"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground sm:col-span-2"
                />
                <select
                  value={taxCategory}
                  onChange={(e) => setTaxCategory(e.target.value as TaxCategory)}
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="output_tax">Output tax (sales)</option>
                  <option value="input_tax">Input tax (purchases)</option>
                  <option value="zero_rated">Zero-rated</option>
                  <option value="exempt">Exempt</option>
                </select>
                <select
                  value={taxScope}
                  onChange={(e) => setTaxScope(e.target.value as TaxScope)}
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="both">Sales &amp; purchases</option>
                  <option value="sales">Sales only</option>
                  <option value="purchases">Purchases only</option>
                </select>
                <Button
                  type="button"
                  disabled={busy || isReadOnly}
                  onClick={() => void handleAddTaxCode()}
                  className="min-h-[44px] rounded-lg sm:col-span-2"
                >
                  <Plus className="mr-1.5 size-4" />
                  Add Custom Tax Rate
                </Button>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border">
                {taxCodes.map((code) => (
                  <div key={code.id} className="flex items-center justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {code.code}
                      </span>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {code.name} · {code.scope}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {code.customRate ?? code.rate}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
                <select
                  value={ovTargetType}
                  onChange={(e) => setOvTargetType(e.target.value as typeof ovTargetType)}
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="customer">Customer</option>
                  <option value="item">Item</option>
                  <option value="category">Category</option>
                </select>
                <select
                  value={ovTaxCodeId}
                  onChange={(e) => setOvTaxCodeId(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="">Select tax code...</option>
                  {taxCodes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({c.customRate ?? c.rate}%)
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={ovTargetId}
                  onChange={(e) => setOvTargetId(e.target.value)}
                  placeholder="Customer / item ID or name"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
                <input
                  type="text"
                  value={ovCertNo}
                  onChange={(e) => setOvCertNo(e.target.value)}
                  placeholder="Certificate no. (optional)"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm text-foreground"
                />
                <input
                  type="text"
                  value={ovReason}
                  onChange={(e) => setOvReason(e.target.value)}
                  placeholder="Reason for override"
                  className="min-h-[44px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground sm:col-span-2"
                />
                <Button
                  type="button"
                  disabled={busy || isReadOnly}
                  onClick={() => void handleAddOverride()}
                  className="min-h-[44px] rounded-lg sm:col-span-2"
                >
                  <Plus className="mr-1.5 size-4" />
                  Add Override
                </Button>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border">
                {overrides.length === 0 ? (
                  <p className="p-5 text-center text-xs text-muted-foreground">
                    No active overrides configured.
                  </p>
                ) : (
                  overrides.map((ov) => {
                    const matched = taxCodes.find((c) => c.id === ov.taxCodeId);
                    return (
                      <div key={ov.id} className="flex items-start justify-between gap-3 p-3.5">
                        <div className="min-w-0">
                          <span className="block text-sm font-medium text-foreground">
                            {ov.targetType}: {ov.targetLabel || ov.targetId}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {matched ? `${matched.code} (${matched.rate}%)` : ov.taxCodeId} ·{" "}
                            {ov.reason}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label="Remove override"
                          disabled={busy || isReadOnly}
                          onClick={() => void handleArchiveOverride(ov.id)}
                          className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
