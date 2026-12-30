import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Calculator, RotateCcw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createDefaultPackRegistry,
  formatEntityCurrency,
  resolveStatutoryDialogMeta,
  type EmployeePayrollContext,
} from "@/lib/payroll";
import {
  computePhStatutoryDeductions,
  type EnrichedPayslipRow,
  type StatutoryDeductionMode,
} from "@/lib/payroll-statutory";
import { formatDateRangeLabel } from "@/lib/payslip";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

function parseOptionalAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function PayslipStatutoryDialog({
  open,
  onClose,
  row,
  startDate,
  endDate,
  periodFactor,
  currency,
  fallbackCountryCode,
  payrollContext,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  row: EnrichedPayslipRow | null;
  startDate: string;
  endDate: string;
  periodFactor: number;
  currency: string;
  fallbackCountryCode?: string | null;
  payrollContext?: EmployeePayrollContext | null;
  onSaved?: () => void;
}) {
  const { setPayslipPayAdjustment, saveStaffStatutoryConfig } = useShopStore();
  const packRegistry = useMemo(() => createDefaultPackRegistry(), []);

  const dialogMeta = useMemo(
    () =>
      resolveStatutoryDialogMeta({
        registry: packRegistry,
        workCountry: payrollContext?.employment?.workCountry ?? null,
        taxResidency: payrollContext?.employment?.taxResidency ?? null,
        legalEntityCountryCode: payrollContext?.legalEntity?.countryCode ?? null,
        fallbackCountryCode: fallbackCountryCode ?? null,
        legacySource: payrollContext?.legacySource ?? null,
      }),
    [fallbackCountryCode, packRegistry, payrollContext],
  );

  const entityCurrency = payrollContext?.legalEntity?.currencyCode || currency;
  const entityLocale = payrollContext?.legalEntity?.locale || null;
  const fmt = (amount: number) =>
    formatEntityCurrency(amount, entityCurrency, currency, entityLocale);

  const [basePayOverride, setBasePayOverride] = useState("");
  const [addition, setAddition] = useState("");
  const [allowanceLabel, setAllowanceLabel] = useState("Allowance / Additions");
  const [deduction, setDeduction] = useState("");
  const [otherDeductionLabel, setOtherDeductionLabel] = useState("Other Deductions");
  const [note, setNote] = useState("");
  const [saveAsRecurring, setSaveAsRecurring] = useState(false);

  const [mode, setMode] = useState<StatutoryDeductionMode>("off");
  const [taxStatus, setTaxStatus] = useState("Regular");
  const [includeSss, setIncludeSss] = useState(true);
  const [includePhilHealth, setIncludePhilHealth] = useState(true);
  const [includePagIbig, setIncludePagIbig] = useState(true);
  const [includeWithholdingTax, setIncludeWithholdingTax] = useState(true);
  const [manualSss, setManualSss] = useState("");
  const [manualPhilHealth, setManualPhilHealth] = useState("");
  const [manualPagIbig, setManualPagIbig] = useState("");
  const [manualWithholdingTax, setManualWithholdingTax] = useState("");

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !row) return;
    setBasePayOverride(row.basePayOverride !== null ? String(row.basePayOverride) : "");
    setAddition(row.periodAdditionOverride !== null ? String(row.periodAdditionOverride) : "");
    setAllowanceLabel(row.statutoryConfig.allowanceLabel || "Allowance / Additions");
    setDeduction(row.periodDeductionOverride !== null ? String(row.periodDeductionOverride) : "");
    setOtherDeductionLabel(row.statutoryConfig.otherDeductionLabel || "Other Deductions");
    setNote(row.adjustmentNote ?? "");
    setSaveAsRecurring(false);

    const cfg = row.statutoryConfig;
    setMode(cfg.mode);
    setTaxStatus(cfg.taxStatus || "Regular");
    setIncludeSss(cfg.includeSss);
    setIncludePhilHealth(cfg.includePhilHealth);
    setIncludePagIbig(cfg.includePagIbig);
    setIncludeWithholdingTax(cfg.includeWithholdingTax);
    setManualSss(cfg.manualSss !== null ? String(cfg.manualSss) : "");
    setManualPhilHealth(cfg.manualPhilHealth !== null ? String(cfg.manualPhilHealth) : "");
    setManualPagIbig(cfg.manualPagIbig !== null ? String(cfg.manualPagIbig) : "");
    setManualWithholdingTax(
      cfg.manualWithholdingTax !== null ? String(cfg.manualWithholdingTax) : "",
    );
  }, [open, row]);

  const preview = useMemo(() => {
    if (!row) return null;
    const parsedOverride = parseOptionalAmount(basePayOverride);
    const effectiveBasePay = parsedOverride !== null ? parsedOverride : row.calculatedPay;
    const parsedAdd = parseOptionalAmount(addition);
    const effectiveAddition = parsedAdd !== null ? parsedAdd : row.defaultAddition;
    const parsedDed = parseOptionalAmount(deduction);
    const effectiveOtherDed = parsedDed !== null ? parsedDed : row.defaultDeduction;
    const grossEarnings =
      Math.round((effectiveBasePay + effectiveAddition + Number.EPSILON) * 100) / 100;

    const statutory = computePhStatutoryDeductions({
      periodGrossPay: grossEarnings,
      periodFactor,
      config: {
        mode,
        taxStatus,
        includeSss,
        includePhilHealth,
        includePagIbig,
        includeWithholdingTax,
        manualSss: parseOptionalAmount(manualSss),
        manualPhilHealth: parseOptionalAmount(manualPhilHealth),
        manualPagIbig: parseOptionalAmount(manualPagIbig),
        manualWithholdingTax: parseOptionalAmount(manualWithholdingTax),
      },
    });

    const totalDeductions =
      Math.round((statutory.totalEmployeeStatutory + effectiveOtherDed + Number.EPSILON) * 100) /
      100;
    const netTakeHomePay = Math.max(
      0,
      Math.round((grossEarnings - totalDeductions + Number.EPSILON) * 100) / 100,
    );

    return {
      effectiveBasePay,
      effectiveAddition,
      effectiveOtherDed,
      grossEarnings,
      statutory,
      totalDeductions,
      netTakeHomePay,
    };
  }, [
    row,
    basePayOverride,
    addition,
    deduction,
    periodFactor,
    mode,
    taxStatus,
    includeSss,
    includePhilHealth,
    includePagIbig,
    includeWithholdingTax,
    manualSss,
    manualPhilHealth,
    manualPagIbig,
    manualWithholdingTax,
  ]);

  if (!row || !preview) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!row) return;
    if (mode === "auto" && dialogMeta.autoDisabled) {
      toast.error(
        dialogMeta.autoDisabledReason ||
          "Automatic statutory calculation is unavailable. Switch to Manual or Off, or confirm the legal entity's payroll country.",
      );
      return;
    }
    setBusy(true);
    try {
      await setPayslipPayAdjustment({
        staffId: row.staffId,
        startDate,
        endDate,
        overrideBasePay: parseOptionalAmount(basePayOverride),
        addition: parseOptionalAmount(addition),
        deduction: parseOptionalAmount(deduction),
        note: note.trim() || null,
        saveAsRecurringDefault: saveAsRecurring,
      });
      await saveStaffStatutoryConfig(row.staffId, {
        mode,
        taxStatus: taxStatus.trim() || "Regular",
        includeSss,
        includePhilHealth,
        includePagIbig,
        includeWithholdingTax,
        manualSss: parseOptionalAmount(manualSss),
        manualPhilHealth: parseOptionalAmount(manualPhilHealth),
        manualPagIbig: parseOptionalAmount(manualPagIbig),
        manualWithholdingTax: parseOptionalAmount(manualWithholdingTax),
        allowanceLabel: allowanceLabel.trim() || null,
        otherDeductionLabel: otherDeductionLabel.trim() || null,
      });
      toast.success(`Updated payslip settings for ${row.name}.`);
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save payslip settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearPeriodOverrides() {
    if (!row) return;
    setBusy(true);
    try {
      await setPayslipPayAdjustment({
        staffId: row.staffId,
        startDate,
        endDate,
        overrideBasePay: null,
        addition: null,
        deduction: null,
        note: null,
        saveAsRecurringDefault: false,
      });
      toast.success(`Cleared period overrides for ${row.name}.`);
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear period overrides.");
    } finally {
      setBusy(false);
    }
  }

  const periodLabel = formatDateRangeLabel(startDate, endDate);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Calculator className="size-4 text-primary" />
            Edit Pay & Statutory Deductions
          </DialogTitle>
          <DialogDescription>
            {row.name} · {row.role} · {periodLabel}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-5">
          {/* Earnings & period overrides */}
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Earnings & Adjustments
              </p>
              <span className="text-xs text-muted-foreground tabular-nums">
                Shift-computed: {fmt(row.calculatedPay)}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ps-base-override" className="text-xs">
                  Base Pay Override (optional)
                </Label>
                <Input
                  id="ps-base-override"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={row.calculatedPay.toFixed(2)}
                  value={basePayOverride}
                  onChange={(e) => setBasePayOverride(e.target.value)}
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-tax-status" className="text-xs">
                  Tax Status
                </Label>
                <Select value={taxStatus} onValueChange={setTaxStatus}>
                  <SelectTrigger id="ps-tax-status">
                    <SelectValue placeholder="Select tax status" />
                  </SelectTrigger>
                  <SelectContent>
                    {dialogMeta.taxStatusOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-allowance-label" className="text-xs">
                  Allowance Label
                </Label>
                <Input
                  id="ps-allowance-label"
                  value={allowanceLabel}
                  onChange={(e) => setAllowanceLabel(e.target.value)}
                  placeholder="De Minimis Allowance"
                  maxLength={60}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-allowance" className="text-xs">
                  Allowance / Additions ({entityCurrency})
                </Label>
                <Input
                  id="ps-allowance"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={row.defaultAddition.toFixed(2)}
                  value={addition}
                  onChange={(e) => setAddition(e.target.value)}
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-other-ded-label" className="text-xs">
                  Other Deduction Label
                </Label>
                <Input
                  id="ps-other-ded-label"
                  value={otherDeductionLabel}
                  onChange={(e) => setOtherDeductionLabel(e.target.value)}
                  placeholder="Cash Advance / Loan"
                  maxLength={60}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-other-ded" className="text-xs">
                  Other Deductions ({entityCurrency})
                </Label>
                <Input
                  id="ps-other-ded"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={row.defaultDeduction.toFixed(2)}
                  value={deduction}
                  onChange={(e) => setDeduction(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ps-note" className="text-xs">
                Adjustment Note (optional)
              </Label>
              <Input
                id="ps-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Reason for override, bonus, or deduction"
                maxLength={200}
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={saveAsRecurring}
                onCheckedChange={(v) => setSaveAsRecurring(v === true)}
              />
              Save allowance, other deduction, and note as this employee&apos;s recurring default
            </label>
          </div>

          {/* Data-driven Country Pack Statutory & Withholding Tax */}
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <ShieldCheck className="size-3.5 text-primary" />
                {dialogMeta.sectionTitle}
              </p>
              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                {(
                  [
                    { id: "off", label: "Off", disabled: false },
                    {
                      id: "auto",
                      label: dialogMeta.autoButtonLabel,
                      disabled: dialogMeta.autoDisabled,
                    },
                    { id: "manual", label: "Manual", disabled: false },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    title={item.disabled ? (dialogMeta.autoDisabledReason ?? undefined) : undefined}
                    onClick={() => !item.disabled && setMode(item.id)}
                    className={cn(
                      "rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                      item.disabled && "cursor-not-allowed opacity-50",
                      mode === item.id
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {dialogMeta.warnings.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                {dialogMeta.warnings.map((w) => (
                  <p key={`${w.code}:${w.message}`} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>{w.code}:</strong> {w.message}
                    </span>
                  </p>
                ))}
                {dialogMeta.requiresCountryConfirmation ? (
                  <Link
                    to="/settings"
                    search={{ tab: "entities" }}
                    onClick={onClose}
                    className="inline-block pl-5 font-semibold underline"
                  >
                    Confirm payroll country in Settings → Legal entities
                  </Link>
                ) : null}
              </div>
            ) : null}

            {dialogMeta.autoDisabled && dialogMeta.autoDisabledReason ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                <p>{dialogMeta.autoDisabledReason}</p>
                {dialogMeta.requiresCountryConfirmation ? (
                  <Link
                    to="/settings"
                    search={{ tab: "entities" }}
                    onClick={onClose}
                    className="mt-1 inline-block font-semibold underline"
                  >
                    Go to Settings → Legal entities
                  </Link>
                ) : null}
              </div>
            ) : null}

            {mode === "off" ? (
              <p className="text-xs text-muted-foreground">{dialogMeta.offModeHelpText}</p>
            ) : dialogMeta.components.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {mode === "auto" ? dialogMeta.autoModeHelpText : dialogMeta.manualModeHelpText}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {dialogMeta.components.map((comp) => {
                    const checked =
                      comp.flagKey === "includeSss"
                        ? includeSss
                        : comp.flagKey === "includePhilHealth"
                          ? includePhilHealth
                          : comp.flagKey === "includePagIbig"
                            ? includePagIbig
                            : includeWithholdingTax;
                    const setChecked = (val: boolean) => {
                      if (comp.flagKey === "includeSss") setIncludeSss(val);
                      else if (comp.flagKey === "includePhilHealth") setIncludePhilHealth(val);
                      else if (comp.flagKey === "includePagIbig") setIncludePagIbig(val);
                      else setIncludeWithholdingTax(val);
                    };
                    const manualValue =
                      comp.manualKey === "manualSss"
                        ? manualSss
                        : comp.manualKey === "manualPhilHealth"
                          ? manualPhilHealth
                          : comp.manualKey === "manualPagIbig"
                            ? manualPagIbig
                            : manualWithholdingTax;
                    const setManualValue = (val: string) => {
                      if (comp.manualKey === "manualSss") setManualSss(val);
                      else if (comp.manualKey === "manualPhilHealth") setManualPhilHealth(val);
                      else if (comp.manualKey === "manualPagIbig") setManualPagIbig(val);
                      else setManualWithholdingTax(val);
                    };
                    const previewVal =
                      comp.employeeLineCode === "SSS_EE"
                        ? preview.statutory.sssEmployee
                        : comp.employeeLineCode === "PHILHEALTH_EE"
                          ? preview.statutory.philHealthEmployee
                          : comp.employeeLineCode === "PAGIBIG_EE"
                            ? preview.statutory.pagIbigEmployee
                            : preview.statutory.withholdingTax;
                    const isExempt = Boolean(
                      comp.exemptTaxStatuses?.some(
                        (s) => s.toUpperCase() === taxStatus.toUpperCase(),
                      ),
                    );

                    return (
                      <div
                        key={comp.employeeLineCode}
                        className="space-y-1.5 rounded-lg border border-border/70 p-2.5"
                      >
                        <label className="flex items-center justify-between gap-2 text-xs font-medium">
                          <span className="flex items-center gap-2">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(v) => setChecked(v === true)}
                            />
                            {comp.label}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {comp.isTax ? fmt(previewVal) : `EE: ${fmt(previewVal)}`}
                          </span>
                        </label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!checked}
                          placeholder={
                            mode === "auto"
                              ? isExempt
                                ? comp.exemptPlaceholder || "Exempt"
                                : "Auto-calculated (blank)"
                              : "0.00"
                          }
                          value={manualValue}
                          onChange={(e) => setManualValue(e.target.value)}
                          className="h-8 text-xs tabular-nums"
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {mode === "auto" ? dialogMeta.autoModeHelpText : dialogMeta.manualModeHelpText}
              </p>
            )}
          </div>

          {/* Live Summary Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy px-4 py-3 text-white">
            <div className="space-y-0.5 text-xs text-white/75 tabular-nums">
              <span>Gross {fmt(preview.grossEarnings)}</span>
              <span className="mx-1.5">·</span>
              <span>Deductions {fmt(preview.totalDeductions)}</span>
            </div>
            <div className="text-right">
              <div className="text-xs font-bold uppercase tracking-wider text-white/70">
                Net Take-Home Pay
              </div>
              <div className="text-xl font-extrabold tabular-nums">
                {fmt(preview.netTakeHomePay)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={handleClearPeriodOverrides}
              className="text-muted-foreground"
            >
              <RotateCcw className="mr-1.5 size-3.5" />
              Clear period overrides
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
