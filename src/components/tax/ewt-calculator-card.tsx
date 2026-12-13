import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock, Scale } from "lucide-react";

import { InlineStatus } from "@/components/financial-ui";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { SEEDED_WITHHOLDING_CATEGORIES } from "@/lib/tax/packs";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import type { PhWithholdingBreakdown, WithholdingCategory } from "@/lib/tax/types";
import {
  calculatePhWithholdingBreakdown,
  isTwaLockedAtc,
  mergeEffectivePhAtcs,
} from "@/lib/tax/withholding";
import { cn } from "@/lib/utils";

export function usePhTaxConfig(businessId: string | null, stateCountry?: string) {
  const { data: taxWorkspace, isLoading } = useQuery({
    queryKey: ["tax-workspace", businessId],
    enabled: !!businessId,
    queryFn: () => loadBusinessTaxWorkspace(businessId!),
  });

  const resolvedCountry = useMemo(() => {
    if (taxWorkspace?.profile?.countryCode) {
      return taxWorkspace.profile.countryCode;
    }
    return stateCountry ? resolvePackCountryCode(stateCountry) : "XX";
  }, [taxWorkspace?.profile?.countryCode, stateCountry]);

  const isPhilippines = resolvedCountry === "PH";
  const profile = taxWorkspace?.profile ?? null;
  const isCompanyVatRegistered = isPhilippines && profile?.taxStatus === "vat_registered";
  const isTwaEnabled = isPhilippines && Boolean(profile?.isWithholdingAgent);

  const atcs = useMemo(
    () =>
      mergeEffectivePhAtcs(
        SEEDED_WITHHOLDING_CATEGORIES,
        taxWorkspace?.businessWithholdingAtcs ?? [],
      ),
    [taxWorkspace?.businessWithholdingAtcs],
  );

  const selectableApAtcs = useMemo(
    () => atcs.filter((a) => a.isActive !== false && !a.isArchived),
    [atcs],
  );

  return {
    taxWorkspace,
    profile,
    isLoading,
    countryCode: resolvedCountry,
    isPhilippines,
    isCompanyVatRegistered,
    isTwaEnabled,
    atcs,
    selectableApAtcs,
  };
}

export function PhEwtCalculatorCard({
  grossAmount,
  subjectToEwt,
  onSubjectToEwtChange,
  vendorVatRegistered,
  onVendorVatRegisteredChange,
  selectedAtcCode,
  onAtcCodeChange,
  isTwaEnabled,
  atcs,
  vendorDefaultAtc,
  formatMoney,
}: {
  grossAmount: number;
  subjectToEwt: boolean;
  onSubjectToEwtChange: (next: boolean) => void;
  vendorVatRegistered: boolean;
  onVendorVatRegisteredChange: (next: boolean) => void;
  selectedAtcCode: string;
  onAtcCodeChange: (code: string) => void;
  isTwaEnabled: boolean;
  atcs: WithholdingCategory[];
  vendorDefaultAtc?: string | null;
  formatMoney: (value: number) => string;
}) {
  const activeAtcs = useMemo(
    () => atcs.filter((a) => a.isActive !== false && !a.isArchived),
    [atcs],
  );

  const effectiveSelectedCode = useMemo(() => {
    if (selectedAtcCode) return selectedAtcCode.toUpperCase();
    const firstUnlocked = activeAtcs.find((a) => !isTwaLockedAtc(a.atcCode, isTwaEnabled));
    return firstUnlocked?.atcCode ?? activeAtcs[0]?.atcCode ?? "";
  }, [selectedAtcCode, activeAtcs, isTwaEnabled]);

  const selectedAtc = useMemo(
    () =>
      activeAtcs.find((a) => a.atcCode.toUpperCase() === effectiveSelectedCode.toUpperCase()) ??
      null,
    [activeAtcs, effectiveSelectedCode],
  );

  const selectedIsLocked = selectedAtc ? isTwaLockedAtc(selectedAtc.atcCode, isTwaEnabled) : false;

  const breakdown: PhWithholdingBreakdown = useMemo(
    () =>
      calculatePhWithholdingBreakdown({
        grossAmount,
        isVatRegistered: vendorVatRegistered,
        subjectToWithholding: subjectToEwt && !selectedIsLocked && Boolean(selectedAtc),
        atcCode: selectedAtc?.atcCode ?? null,
        atcName: selectedAtc?.name ?? null,
        atcRate: selectedAtc?.rate ?? 0,
      }),
    [grossAmount, vendorVatRegistered, subjectToEwt, selectedIsLocked, selectedAtc],
  );

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="size-4 text-muted-foreground" />
          <div>
            <span className="block text-xs font-semibold text-foreground">
              Subject to Withholding Tax (EWT)
            </span>
            <span className="block text-[11px] text-muted-foreground">
              BIR Form 2307 · Net-of-VAT base calculation
            </span>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={subjectToEwt}
          onClick={() => onSubjectToEwtChange(!subjectToEwt)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-md border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            subjectToEwt ? "border-primary bg-primary" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "inline-block size-4 rounded-sm bg-white transition-transform",
              subjectToEwt ? "translate-x-5.5" : "translate-x-1",
            )}
          />
        </button>
      </div>

      {subjectToEwt && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">
                Vendor VAT Status (Override)
              </label>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onVendorVatRegisteredChange(true)}
                  className={cn(
                    "h-9 rounded-lg border text-[11px] font-semibold transition-colors",
                    vendorVatRegistered
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  VAT-Reg (12%)
                </button>
                <button
                  type="button"
                  onClick={() => onVendorVatRegisteredChange(false)}
                  className={cn(
                    "h-9 rounded-lg border text-[11px] font-semibold transition-colors",
                    !vendorVatRegistered
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  Non-VAT
                </button>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-medium text-muted-foreground">
                BIR ATC Selector
                {vendorDefaultAtc ? ` · Default ${vendorDefaultAtc}` : ""}
              </label>
              <select
                value={effectiveSelectedCode}
                onChange={(e) => onAtcCodeChange(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {activeAtcs.map((atc) => {
                  const locked = isTwaLockedAtc(atc.atcCode, isTwaEnabled);
                  return (
                    <option key={atc.atcCode} value={atc.atcCode} disabled={locked}>
                      {atc.atcCode} ({atc.rate}%) — {atc.name}
                      {locked ? " [Requires TWA]" : ""}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {!isTwaEnabled && (
            <InlineStatus tone="warning" className="whitespace-normal text-[11px] font-medium">
              <Lock className="size-3.5 shrink-0" />
              <span>
                1% Goods (WC158/WI158) &amp; 2% Services (WC160/WI160) require Top Withholding Agent
                (TWA) enabled in Tax Settings.
              </span>
            </InlineStatus>
          )}

          {selectedIsLocked && (
            <div className="border-l-2 border-amber-600/70 pl-3 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              Selected ATC ({selectedAtc?.atcCode}) is locked because Top Withholding Agent (TWA) is
              currently turned off. Enable TWA in Tax Settings or pick a non-TWA ATC.
            </div>
          )}

          <div className="space-y-1.5 border-t border-border pt-2.5 text-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Gross Invoice Amount</span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                {formatMoney(breakdown.grossAmount)}
              </span>
            </div>
            {breakdown.isVatRegistered && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Less: Input VAT (12%)</span>
                <span className="font-mono tabular-nums text-foreground">
                  {formatMoney(breakdown.vatAmount)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Net of VAT (Tax Base)</span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                {formatMoney(breakdown.taxBase)}
              </span>
            </div>
            <div className="flex items-center justify-between font-semibold text-amber-700 dark:text-amber-400">
              <span>
                Less: Withholding Tax ({breakdown.atcCode || "—"} - {breakdown.withholdingRate}%)
              </span>
              <span className="font-mono tabular-nums">
                -{formatMoney(breakdown.withholdingAmount)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-2 font-display text-sm font-semibold text-foreground">
              <span>Net Amount Payable</span>
              <span className="font-mono tabular-nums text-primary">
                {formatMoney(breakdown.netCashAmount)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
