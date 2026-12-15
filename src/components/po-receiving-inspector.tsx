import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, PackageCheck, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  computeReceivingLineInspection,
  computeReceivingSummary,
  poStatusLabel,
  poStatusTone,
  resolveUnitConversionFactor,
  type ReceivingInspectionLineComputed,
  type ReceivingInspectionLineInput,
  type ReceivingQualityStatus,
} from "@/lib/po-workflow";
import { roundMoney2, roundQty4 } from "@/lib/recipes-bom";
import type { ShopPurchaseOrder } from "@/lib/shop-store";
import { unitsFor, type UnitConversionRule } from "@/lib/units";
import { cn } from "@/lib/utils";

function formatSignedVariance(value: number, formatter: (v: number) => string): string {
  if (Math.abs(value) < 0.01) return formatter(0);
  const sign = value > 0 ? "+" : "-";
  return `${sign}${formatter(Math.abs(value))}`;
}

function formatSignedQty(value: number, unit: string): string {
  if (Math.abs(value) < 0.0001) return `0 ${unit}`;
  const sign = value > 0 ? "+" : "-";
  return `${sign}${roundQty4(Math.abs(value))} ${unit}`;
}

function buildInitialInspectionLines(
  po: ShopPurchaseOrder,
  unitConversions: UnitConversionRule[],
): ReceivingInspectionLineInput[] {
  return po.items.map((line) => {
    const expectedFactor =
      resolveUnitConversionFactor(line.unit, line.stockUnit, unitConversions, line.itemId) ?? 1;
    const processedStock = roundQty4(line.received + line.damaged + line.rejected);
    const remainingStock = Math.max(0, roundQty4(line.stockOrdered - processedStock));
    const remainingOrdered =
      expectedFactor > 0 ? roundQty4(remainingStock / expectedFactor) : remainingStock;
    const processedOrdered =
      expectedFactor > 0 ? roundQty4(processedStock / expectedFactor) : processedStock;

    return {
      poItemId: line.poItemId,
      itemId: line.itemId,
      name: line.name,
      stockUnit: line.stockUnit,
      orderedQty: line.ordered,
      previouslyProcessedQty: processedOrdered,
      remainingExpectedQty: remainingOrdered,
      expectedUnit: line.unit,
      expectedUnitCost: line.unitCost,
      actualDeliveredQty: remainingOrdered,
      actualRejectedQty: 0,
      actualUnit: line.unit,
      actualUnitCost: line.unitCost,
      qualityStatus: "passed",
      qualityNotes: "",
    };
  });
}

export function PoReceivingInspector({
  po,
  unitConversions,
  formatPhp,
  onBack,
  onConfirm,
}: {
  po: ShopPurchaseOrder;
  unitConversions: UnitConversionRule[];
  formatPhp: (value: number) => string;
  onBack: () => void;
  onConfirm: (
    lines: ReceivingInspectionLineComputed[],
    options: {
      closeShort: boolean;
      receiptNotes: string;
      invoiceRef: string;
    },
  ) => Promise<void>;
}) {
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [rawLines, setRawLines] = useState<ReceivingInspectionLineInput[]>(() =>
    buildInitialInspectionLines(po, unitConversions),
  );
  const [closeShort, setCloseShort] = useState(false);
  const [invoiceRef, setInvoiceRef] = useState("");
  const [receiptNotes, setReceiptNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const computedLines = useMemo(
    () => rawLines.map((line) => computeReceivingLineInspection(line, unitConversions)),
    [rawLines, unitConversions],
  );
  const summary = useMemo(() => computeReceivingSummary(computedLines), [computedLines]);

  function updateLine(index: number, patch: Partial<ReceivingInspectionLineInput>) {
    setRawLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function handleUnitChange(index: number, nextUnit: string) {
    setRawLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const oldFactor =
          resolveUnitConversionFactor(
            line.actualUnit,
            line.stockUnit,
            unitConversions,
            line.itemId,
          ) ?? 1;
        const newFactor =
          resolveUnitConversionFactor(nextUnit, line.stockUnit, unitConversions, line.itemId) ?? 1;
        const ratio = oldFactor > 0 ? newFactor / oldFactor : 1;
        const scaledCost = roundMoney2(Number(line.actualUnitCost || 0) * ratio);
        const scaledDelivered =
          ratio > 0
            ? roundQty4(Number(line.actualDeliveredQty || 0) / ratio)
            : line.actualDeliveredQty;
        const scaledRejected =
          ratio > 0
            ? roundQty4(Number(line.actualRejectedQty || 0) / ratio)
            : line.actualRejectedQty;

        return {
          ...line,
          actualUnit: nextUnit,
          actualUnitCost: scaledCost,
          actualDeliveredQty: scaledDelivered,
          actualRejectedQty: scaledRejected,
        };
      }),
    );
  }

  async function handleSubmit() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (summary.hasErrors) {
      toast.error(summary.firstError || "Fix inspection errors before posting.");
      return;
    }
    if (summary.totalDeliveredUnits <= 0 && !(summary.hasShortDelivery && closeShort)) {
      toast.error("Enter delivered quantities or select Close Short to finalize.");
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(computedLines, {
        closeShort: summary.hasShortDelivery ? closeShort : false,
        receiptNotes: receiptNotes.trim(),
        invoiceRef: invoiceRef.trim(),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not post goods receipt.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Inspect & receive delivery"
        subtitle={`${po.poNumber} · ${po.supplierName} — actual delivered units, cost, and quality are the source of truth`}
        onBack={onBack}
        right={
          <StatusPill tone={poStatusTone(po.rawStatus)}>{poStatusLabel(po.rawStatus)}</StatusPill>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="post goods receipts" />

      <GroupCard className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <div>
          <label className="text-xs font-semibold text-muted-foreground">
            Supplier Delivery Receipt / Invoice #
          </label>
          <input
            value={invoiceRef}
            onChange={(e) => setInvoiceRef(e.target.value)}
            placeholder="Optional DR or supplier invoice ref"
            className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-muted-foreground">
            Inspection / Variance Notes
          </label>
          <input
            value={receiptNotes}
            onChange={(e) => setReceiptNotes(e.target.value)}
            placeholder="Overall delivery condition or variance explanation"
            className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
          />
        </div>
      </GroupCard>

      <div className="space-y-4">
        {computedLines.map((line, idx) => {
          const availableUnits = unitsFor(line.stockUnit, unitConversions, line.itemId);
          return (
            <GroupCard
              key={line.poItemId || `${line.itemId}-${idx}`}
              className="space-y-4 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-foreground">{line.name}</h2>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground tabular-nums">
                    <span>
                      Expected remaining: {line.remainingExpectedInActualUnit} {line.actualUnit}
                    </span>
                    <span>·</span>
                    <span>
                      Expected cost: {formatPhp(line.expectedCostInActualUnit)}/{line.actualUnit}
                    </span>
                    <span>·</span>
                    <span>Stock unit: {line.stockUnit}</span>
                    {line.previouslyProcessedQty > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          Already processed: {line.previouslyProcessedQty} {line.expectedUnit}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-xs font-semibold text-muted-foreground">Actual Payable</div>
                  <div className="font-display text-base font-extrabold text-foreground">
                    {formatPhp(line.actualLineTotal)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Delivered Qty
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={line.actualDeliveredQty}
                    onChange={(e) =>
                      updateLine(idx, {
                        actualDeliveredQty: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Unit</label>
                  <select
                    value={line.actualUnit}
                    onChange={(e) => handleUnitChange(idx, e.target.value)}
                    className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-2.5 text-sm font-semibold text-foreground"
                  >
                    {availableUnits.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Actual Unit Cost
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.actualUnitCost}
                    onChange={(e) =>
                      updateLine(idx, { actualUnitCost: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Damaged / Rejected
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={line.actualRejectedQty}
                    onChange={(e) => {
                      const nextRejected = Math.max(0, Number(e.target.value) || 0);
                      const nextQuality: ReceivingQualityStatus =
                        nextRejected <= 0
                          ? "passed"
                          : nextRejected >= line.actualDeliveredQty
                            ? "rejected"
                            : "partial_issue";
                      updateLine(idx, {
                        actualRejectedQty: nextRejected,
                        qualityStatus: nextQuality,
                      });
                    }}
                    className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label className="text-xs font-semibold text-muted-foreground">Quality</label>
                  <select
                    value={line.qualityStatus}
                    onChange={(e) => {
                      const status = e.target.value as ReceivingQualityStatus;
                      updateLine(idx, {
                        qualityStatus: status,
                        actualRejectedQty:
                          status === "rejected"
                            ? line.actualDeliveredQty
                            : status === "passed"
                              ? 0
                              : line.actualRejectedQty,
                      });
                    }}
                    className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-2.5 text-sm font-semibold text-foreground"
                  >
                    <option value="passed">Passed</option>
                    <option value="partial_issue">Partial issue</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              </div>

              {(line.hasVariance || line.qualityStatus !== "passed" || line.qualityNotes) && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Item Variance / Quality Note
                  </label>
                  <input
                    value={line.qualityNotes}
                    onChange={(e) => updateLine(idx, { qualityNotes: e.target.value })}
                    placeholder="Reason for short delivery, cost change, or damaged units"
                    className="mt-1 h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-muted/40 px-3.5 py-2.5 text-xs tabular-nums">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold">
                  <span className="text-foreground">
                    Accepted to stock:{" "}
                    <strong>
                      +{line.acceptedStockQty} {line.stockUnit}
                    </strong>{" "}
                    ({formatPhp(line.stockUnitCost)}/{line.stockUnit})
                  </span>
                  <span
                    className={cn(
                      Math.abs(line.qtyVariance) > 0.0001
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-muted-foreground",
                    )}
                  >
                    Qty variance: {formatSignedQty(line.qtyVariance, line.actualUnit)}
                  </span>
                  <span
                    className={cn(
                      Math.abs(line.costVariancePerUnit) > 0.009
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-muted-foreground",
                    )}
                  >
                    Cost variance: {formatSignedVariance(line.costVariancePerUnit, formatPhp)}/
                    {line.actualUnit}
                  </span>
                </div>
                <span
                  className={cn(
                    "font-bold",
                    Math.abs(line.totalVariance) > 0.009
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400",
                  )}
                >
                  Line diff: {formatSignedVariance(line.totalVariance, formatPhp)}
                </span>
              </div>

              {line.validationError && (
                <div className="flex items-center gap-2 rounded-[10px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
                  <ShieldAlert className="size-4 shrink-0" />
                  <span>{line.validationError}</span>
                </div>
              )}
            </GroupCard>
          );
        })}
      </div>

      {/* Expected vs Actual Reconciliation Summary */}
      <GroupCard className="space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <PackageCheck className="size-5 text-primary" />
            <h2 className="font-display text-base font-bold text-foreground">
              Expected vs Actual Settlement
            </h2>
          </div>
          {summary.hasAnyVariance ? (
            <StatusPill tone="amber">Variance recorded</StatusPill>
          ) : (
            <StatusPill tone="green">Matches PO</StatusPill>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums sm:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Expected Remaining</dt>
            <dd className="mt-1 font-display text-base font-bold text-foreground">
              {formatPhp(summary.expectedTotal)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Actual Payable (AP)</dt>
            <dd className="mt-1 font-display text-base font-extrabold text-primary">
              {formatPhp(summary.actualTotal)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Net Value Variance</dt>
            <dd
              className={cn(
                "mt-1 font-display text-base font-bold",
                Math.abs(summary.totalVariance) > 0.009
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-emerald-700 dark:text-emerald-400",
              )}
            >
              {formatSignedVariance(summary.totalVariance, formatPhp)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Units Post-Inspection</dt>
            <dd className="mt-1 font-bold text-foreground">
              +{summary.totalAcceptedStockUnits} good
              {summary.totalRejectedUnits > 0 ? ` · ${summary.totalRejectedUnits} rejected` : ""}
            </dd>
          </div>
        </dl>

        {summary.hasShortDelivery && (
          <div className="space-y-2.5 border-t border-border pt-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Delivered quantity is less than ordered — choose how to close this PO</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setCloseShort(false)}
                className={cn(
                  "flex flex-col items-start rounded-[12px] border p-3.5 text-left transition",
                  !closeShort
                    ? "border-primary bg-primary/8 ring-1 ring-primary"
                    : "border-border bg-card hover:bg-muted/50",
                )}
              >
                <span className="text-sm font-bold text-foreground">
                  Keep open for backorder (Partial)
                </span>
                <span className="mt-0.5 text-xs text-muted-foreground">
                  Post accepted stock & bill now; receive remaining units on a later delivery.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCloseShort(true)}
                className={cn(
                  "flex flex-col items-start rounded-[12px] border p-3.5 text-left transition",
                  closeShort
                    ? "border-primary bg-primary/8 ring-1 ring-primary"
                    : "border-border bg-card hover:bg-muted/50",
                )}
              >
                <span className="text-sm font-bold text-foreground">Close Short (Finalize PO)</span>
                <span className="mt-0.5 text-xs text-muted-foreground">
                  Post accepted stock & bill now and close the order at actual delivered amounts.
                </span>
              </button>
            </div>
          </div>
        )}
      </GroupCard>

      <ActionBar>
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
        >
          Back to PO
        </button>
        <PrimaryButton
          inline
          disabled={isReadOnly || submitting || summary.hasErrors}
          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
          onClick={handleSubmit}
        >
          <CheckCircle2 className="size-4 shrink-0" />
          {submitting ? "Posting actuals..." : "Confirm & post actuals"}
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}
