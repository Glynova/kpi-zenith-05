import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileCheck2, Printer, Receipt, X } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerRow, LedgerSurface } from "@/components/financial-ui";
import {
  BackHeader,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { PhEwtCalculatorCard, usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import { formatIsoDateDisplay } from "@/lib/payslip";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore, type ExpenseEntry } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { postPhWithholdingJournalEntry, recordForm2307Issuance } from "@/lib/tax/service";
import {
  buildApEwtJournalLines,
  buildForm2307QuarterData,
  calculatePhWithholdingBreakdown,
  formatPhTin,
  isTwaLockedAtc,
  renderForm2307Html,
  type WithholdingPayableDocument,
} from "@/lib/tax/withholding";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/expenses")({
  component: ExpensesPage,
});

const EXPENSE_CATS = ["Supplies", "Packaging", "Rent", "Electricity", "Internet & phone", "Other"];

function ExpensesPage() {
  const { state, loading, createExpense, markExpense2307Issued, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { isPhilippines, isTwaEnabled, atcs, profile } = usePhTaxConfig(
    state.businessId,
    state.country,
  );

  const [openAdd, setOpenAdd] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<ExpenseEntry | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Supplies");
  const [amount, setAmount] = useState("");
  const [paidWith, setPaidWith] = useState<ExpenseEntry["paidWith"]>("Cash");
  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierTin, setSupplierTin] = useState("");
  const [subjectToEwt, setSubjectToEwt] = useState(false);
  const [vendorVatRegistered, setVendorVatRegistered] = useState(true);
  const [atcCode, setAtcCode] = useState("WC100");
  const [busy, setBusy] = useState(false);
  const [issuing2307, setIssuing2307] = useState(false);

  const defaultUnlockedAtc = useMemo(() => {
    const active = atcs.filter((a) => a.isActive !== false && !a.isArchived);
    return (
      active.find((a) => !isTwaLockedAtc(a.atcCode, isTwaEnabled))?.atcCode ??
      active[0]?.atcCode ??
      "WC100"
    );
  }, [atcs, isTwaEnabled]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Expenses" backTo="/money" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const matchedSup = supplierId ? state.suppliers.find((s) => s.id === supplierId) : undefined;

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!title.trim()) {
      toast.error("Please enter what you paid for.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter an amount greater than 0.");
      return;
    }

    let breakdown = calculatePhWithholdingBreakdown({
      grossAmount: amt,
      isVatRegistered: vendorVatRegistered,
      subjectToWithholding: false,
      atcRate: 0,
    });

    if (isPhilippines && subjectToEwt) {
      const chosenCode = atcCode || defaultUnlockedAtc;
      if (isTwaLockedAtc(chosenCode, isTwaEnabled)) {
        toast.error(
          `ATC ${chosenCode} is locked because Top Withholding Agent (TWA) is off in Tax Settings.`,
        );
        return;
      }
      const atcMeta = atcs.find((a) => a.atcCode.toUpperCase() === chosenCode.toUpperCase());
      if (!atcMeta) {
        toast.error("Please choose a valid BIR ATC.");
        return;
      }
      breakdown = calculatePhWithholdingBreakdown({
        grossAmount: amt,
        isVatRegistered: vendorVatRegistered,
        subjectToWithholding: true,
        atcCode: atcMeta.atcCode,
        atcName: atcMeta.name,
        atcRate: atcMeta.rate,
      });
    }

    setBusy(true);
    try {
      const payeeName = supplierName.trim() || matchedSup?.name || null;
      const payeeTin = formatPhTin(supplierTin) || supplierTin.trim() || matchedSup?.tin || null;

      const created = await createExpense({
        title: title.trim(),
        category,
        amount: amt,
        paidWith,
        ...(isPhilippines
          ? {
              supplierId: matchedSup?.id ?? null,
              supplierName: payeeName,
              supplierTin: payeeTin,
              subjectToEwt,
              vendorVatRegistered,
              ewtAtcCode: subjectToEwt ? breakdown.atcCode : null,
              ewtRate: subjectToEwt ? breakdown.withholdingRate : 0,
              taxBaseAmount: subjectToEwt ? breakdown.taxBase : amt,
              inputVatAmount: subjectToEwt ? breakdown.vatAmount : 0,
              ewtAmount: subjectToEwt ? breakdown.withholdingAmount : 0,
              netPayableAmount: subjectToEwt ? breakdown.netCashAmount : amt,
            }
          : {}),
      });

      if (isPhilippines && subjectToEwt && state.businessId && breakdown.withholdingAmount > 0) {
        const lines = buildApEwtJournalLines({
          breakdown,
          supplierId: matchedSup?.id ?? null,
          supplierName: payeeName || title.trim(),
          settlementMode: "cash",
        });
        await postPhWithholdingJournalEntry({
          businessId: state.businessId,
          entryNumberPrefix: "JE-EXP",
          actorEmail: state.userEmail,
          auditReason: `Recorded Expense (${title.trim()}) with EWT ${breakdown.atcCode} (${breakdown.withholdingRate}%)`,
          draft: {
            journalType: "cash_disbursements",
            entryDate: new Date().toISOString().slice(0, 10),
            sourceDocumentType: "expense",
            sourceDocumentId: created?.id ?? `exp-${Date.now()}`,
            reference: `EXP-${(created?.id ?? Date.now().toString()).slice(0, 6).toUpperCase()}`,
            memo: `${title.trim()} (${payeeName || category}) · Less ${breakdown.atcCode}`,
            lines,
          },
        });
      }

      toast.success(
        isPhilippines && subjectToEwt && breakdown.withholdingAmount > 0
          ? `Saved expense · Net paid ${formatPhp(breakdown.netCashAmount)} (EWT ${formatPhp(breakdown.withholdingAmount)}) · GL posted`
          : `Saved expense ${formatPhp(amt)}`,
      );
      setTitle("");
      setAmount("");
      setSupplierId("");
      setSupplierName("");
      setSupplierTin("");
      setSubjectToEwt(false);
      setVendorVatRegistered(true);
      setAtcCode(defaultUnlockedAtc);
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save expense.");
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueExpense2307(exp: ExpenseEntry) {
    if (!exp.form2307Number && isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!state.businessId || !isPhilippines) return;
    const sup = exp.supplierId ? state.suppliers.find((s) => s.id === exp.supplierId) : undefined;
    const refDate = (exp.createdAt || new Date().toISOString()).slice(0, 10);
    const certNumber =
      exp.form2307Number || `2307-${refDate.slice(0, 4)}-${exp.id.slice(0, 6).toUpperCase()}`;

    const payeeName = exp.supplierName || sup?.name || exp.title;
    const payeeTin = exp.supplierTin || sup?.tin || "";
    const payeeAddress = exp.supplierAddress || sup?.address || "Philippines";

    const docs: WithholdingPayableDocument[] = state.expenses
      .filter(
        (item) =>
          item.subjectToEwt &&
          Number(item.ewtAmount ?? 0) > 0 &&
          (item.supplierName || item.title).toLowerCase() === payeeName.toLowerCase(),
      )
      .map((item) => {
        const atcInfo = atcs.find((a) => a.atcCode === item.ewtAtcCode);
        return {
          id: item.id,
          reference: `EXP-${item.id.slice(0, 6).toUpperCase()}`,
          date: (item.createdAt || refDate).slice(0, 10),
          supplierId: item.supplierId ?? null,
          payeeName,
          payeeTin,
          payeeAddress,
          atcCode: item.ewtAtcCode || "",
          natureOfIncomePayment: atcInfo?.name || item.category || item.title,
          taxBaseAmount: Number(item.taxBaseAmount ?? 0),
          rate: Number(item.ewtRate ?? 0),
          withholdingAmount: Number(item.ewtAmount ?? 0),
          grossAmount: Number(item.amount),
          vatAmount: Number(item.inputVatAmount ?? 0),
          netPayableAmount: Number(item.netPayableAmount ?? item.amount),
          form2307Number: item.form2307Number,
          form2307IssuedAt: item.form2307IssuedAt,
          sourceType: "expense",
        };
      });

    const payload = buildForm2307QuarterData({
      certificateNumber: certNumber,
      payorName: profile?.legalEntityName || state.shopName || "Company",
      payorTin: formatPhTin(profile?.tin || state.tin, profile?.tinBranchCode || "000"),
      payorAddress: profile?.registeredAddress || state.address || "Philippines",
      payeeName,
      payeeTin,
      payeeAddress,
      referenceDate: refDate,
      documents: docs,
    });

    setIssuing2307(true);
    try {
      if (!exp.form2307Number) {
        await recordForm2307Issuance({
          businessId: state.businessId,
          sourceType: "expense",
          sourceId: exp.id,
          certificateNumber: certNumber,
          payorName: payload.payorName,
          payorTin: payload.payorTin,
          payorAddress: payload.payorAddress,
          payeeName: payload.payeeName,
          payeeTin: payload.payeeTin,
          payeeAddress: payload.payeeAddress,
          periodFrom: payload.periodFrom,
          periodTo: payload.periodTo,
          atcCode: exp.ewtAtcCode || "",
          rate: Number(exp.ewtRate ?? 0),
          taxBaseAmount: Number(exp.taxBaseAmount ?? 0),
          withholdingAmount: Number(exp.ewtAmount ?? 0),
          incomeDescription: exp.title,
          reference: `EXP-${exp.id.slice(0, 6).toUpperCase()}`,
          actorEmail: state.userEmail,
        });
        await markExpense2307Issued(exp.id, certNumber);
      }
      await printHtmlDocument(renderForm2307Html(payload));
      toast.success(`BIR Form 2307 (${certNumber}) ready to print.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not issue Form 2307.");
    } finally {
      setIssuing2307(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Expenses"
        backTo="/money"
        right={
          <InlineAddButton
            label="Add expense"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => {
              setAtcCode(defaultUnlockedAtc);
              setOpenAdd(true);
            }}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add expenses or issue new 2307 certificates" />

      {state.expenses.length === 0 ? (
        <LedgerSurface className="p-8 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No expenses logged yet
          </h3>
          <div className="mt-5 flex justify-center">
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setOpenAdd(true)}
            >
              Add expense
            </PrimaryButton>
          </div>
        </LedgerSurface>
      ) : (
        <LedgerSurface divided>
          {state.expenses.map((exp) => {
            const hasEwt = isPhilippines && exp.subjectToEwt && Number(exp.ewtAmount ?? 0) > 0;
            const netPaid =
              hasEwt && Number(exp.netPayableAmount ?? 0) > 0
                ? Number(exp.netPayableAmount)
                : exp.amount;
            const subtitleParts = [
              exp.category,
              exp.date,
              exp.supplierName || null,
              hasEwt ? `EWT ${exp.ewtAtcCode} (-${formatPhp(Number(exp.ewtAmount ?? 0))})` : null,
              hasEwt && exp.form2307Number ? `2307: ${exp.form2307Number}` : null,
            ].filter(Boolean);

            return (
              <LedgerRow
                key={exp.id}
                onClick={() => setSelectedExpense(exp)}
                leading={<Receipt className="size-4" />}
                title={exp.title}
                subtitle={subtitleParts.join(" · ")}
                trailing={
                  <div className="text-right">
                    <span className="block text-sm font-semibold tabular-nums text-destructive">
                      -{formatPhp(netPaid)}
                    </span>
                    {hasEwt && (
                      <span className="block text-[11px] tabular-nums text-muted-foreground">
                        Gross {formatPhp(exp.amount)}
                      </span>
                    )}
                    <InlineStatus
                      tone={hasEwt ? (exp.form2307Number ? "nominal" : "warning") : "muted"}
                    >
                      {(() => {
                        const paidLabel = exp.paidWith === "GCash" ? "E-wallet" : exp.paidWith;
                        return hasEwt
                          ? exp.form2307Number
                            ? `${paidLabel} · 2307`
                            : `${paidLabel} · Issue 2307`
                          : paidLabel;
                      })()}
                    </InlineStatus>
                  </div>
                }
                showChevron
              />
            );
          })}
        </LedgerSurface>
      )}

      {/* Add expense sheet */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-foreground">Add expense</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleAddExpense} className="space-y-4">
              <LedgerSurface className="space-y-3.5 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    What was it for?
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Supplies, packaging, delivery, professional fee"
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Gross Amount ({state.currency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="mt-1 h-11 w-full rounded-lg border border-border bg-input-bg px-3.5 font-display text-lg font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>

                {isPhilippines && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Supplier / Payee (optional)
                      </label>
                      {state.suppliers.length > 0 ? (
                        <select
                          value={supplierId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setSupplierId(id);
                            const match = state.suppliers.find((s) => s.id === id);
                            if (match) {
                              setSupplierName(match.name);
                              setSupplierTin(match.tin ?? "");
                              setVendorVatRegistered(match.vatRegistered !== false);
                              if (match.defaultEwtAtc) {
                                setAtcCode(match.defaultEwtAtc);
                                setSubjectToEwt(true);
                              }
                            }
                          }}
                          className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <option value="">Walk-in / Manual payee</option>
                          {state.suppliers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          value={supplierName}
                          onChange={(e) => setSupplierName(e.target.value)}
                          placeholder="Payee name"
                          className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        />
                      )}
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Payee TIN (for Form 2307)
                      </label>
                      <input
                        value={supplierTin}
                        onChange={(e) => setSupplierTin(e.target.value)}
                        placeholder="000-000-000-000"
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Group</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {EXPENSE_CATS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCategory(c)}
                        className={cn(
                          "rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0",
                          category === c
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Paid with</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        { id: "Cash" as const, label: "Cash" },
                        { id: "GCash" as const, label: "E-wallet" },
                        { id: "Bank" as const, label: "Bank" },
                        { id: "Credit card" as const, label: "Credit card" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaidWith(m.id)}
                        className={cn(
                          "h-10 rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap",
                          paidWith === m.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {isPhilippines && (
                  <PhEwtCalculatorCard
                    grossAmount={Number(amount) || 0}
                    subjectToEwt={subjectToEwt}
                    onSubjectToEwtChange={setSubjectToEwt}
                    vendorVatRegistered={vendorVatRegistered}
                    onVendorVatRegisteredChange={setVendorVatRegistered}
                    selectedAtcCode={atcCode}
                    onAtcCodeChange={setAtcCode}
                    isTwaEnabled={isTwaEnabled}
                    atcs={atcs}
                    vendorDefaultAtc={matchedSup?.defaultEwtAtc}
                    formatMoney={formatPhp}
                  />
                )}
              </LedgerSurface>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || busy}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {busy ? "Saving..." : "Save expense"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {/* Expense Detail Modal */}
      {selectedExpense &&
        (() => {
          const selectedHasEwt =
            isPhilippines &&
            Boolean(selectedExpense.subjectToEwt) &&
            Number(selectedExpense.ewtAmount ?? 0) > 0;
          const paidLabel =
            selectedExpense.paidWith === "GCash" ? "E-wallet / GCash" : selectedExpense.paidWith;
          const displayDate = selectedExpense.expenseDate
            ? formatIsoDateDisplay(selectedExpense.expenseDate)
            : selectedExpense.date;

          return (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-6">
              <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
                />
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-semibold text-foreground">
                      {selectedExpense.title}
                    </h2>
                    <span className="block text-xs text-muted-foreground">
                      {selectedExpense.supplierName || selectedExpense.category} · {displayDate}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedExpense(null)}
                    aria-label="Close modal"
                    className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <div className="space-y-4">
                  <LedgerSurface className="space-y-2.5 p-4 text-xs">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        {selectedHasEwt ? "Gross Amount" : "Amount"}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        {formatPhp(selectedExpense.amount)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Category</span>
                      <span className="font-medium text-foreground">
                        {selectedExpense.category}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Paid with</span>
                      <span className="font-medium text-foreground">{paidLabel}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Date</span>
                      <span className="font-mono tabular-nums text-foreground">{displayDate}</span>
                    </div>
                    {selectedExpense.supplierName ? (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">
                          {selectedExpense.category === "Payroll" ? "Payee / Staff" : "Payee"}
                        </span>
                        <span className="text-right font-medium text-foreground">
                          {selectedExpense.supplierName}
                        </span>
                      </div>
                    ) : null}
                    {selectedExpense.note ? (
                      <div className="border-t border-border pt-2.5">
                        <span className="block text-[11px] font-semibold text-muted-foreground">
                          Notes / Details
                        </span>
                        <p className="mt-1 text-xs leading-relaxed text-foreground">
                          {selectedExpense.note}
                        </p>
                      </div>
                    ) : null}

                    {selectedHasEwt ? (
                      <>
                        <div className="flex justify-between border-t border-border pt-2.5">
                          <span className="text-muted-foreground">
                            Tax Base (
                            {selectedExpense.vendorVatRegistered !== false ? "VAT-Ex" : "Non-VAT"})
                          </span>
                          <span className="font-mono tabular-nums text-foreground">
                            {formatPhp(Number(selectedExpense.taxBaseAmount ?? 0))}
                          </span>
                        </div>
                        {Number(selectedExpense.inputVatAmount ?? 0) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Input VAT (12%)</span>
                            <span className="font-mono tabular-nums text-foreground">
                              {formatPhp(Number(selectedExpense.inputVatAmount ?? 0))}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                          <span>
                            Less: EWT ({selectedExpense.ewtAtcCode} - {selectedExpense.ewtRate}%)
                          </span>
                          <span className="font-mono tabular-nums">
                            -{formatPhp(Number(selectedExpense.ewtAmount ?? 0))}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                          <span>Net Cash Disbursed</span>
                          <span className="font-mono tabular-nums text-primary">
                            {formatPhp(
                              Number(selectedExpense.netPayableAmount ?? selectedExpense.amount),
                            )}
                          </span>
                        </div>
                        {selectedExpense.form2307Number && (
                          <div className="flex items-center justify-between border-t border-border pt-2.5">
                            <InlineStatus tone="nominal">
                              <FileCheck2 className="size-3.5" /> BIR Form 2307 Issued
                            </InlineStatus>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              {selectedExpense.form2307Number}
                            </span>
                          </div>
                        )}
                      </>
                    ) : null}
                  </LedgerSurface>

                  {selectedHasEwt ? (
                    <PrimaryButton
                      type="button"
                      disabled={issuing2307 || (!selectedExpense.form2307Number && isReadOnly)}
                      title={
                        !selectedExpense.form2307Number && isReadOnly
                          ? SUBSCRIPTION_READ_ONLY_ERROR
                          : undefined
                      }
                      onClick={() => handleIssueExpense2307(selectedExpense)}
                    >
                      <Printer className="size-4" />
                      {issuing2307
                        ? "Preparing Form 2307..."
                        : selectedExpense.form2307Number
                          ? "Reprint BIR Form 2307"
                          : "Issue BIR Form 2307"}
                    </PrimaryButton>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedExpense(null)}
                      className="h-10 w-full rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
    </PageStage>
  );
}
