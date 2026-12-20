import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileCheck2, Printer, Receipt, X } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerRow, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import {
  BackHeader,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { PhEwtCalculatorCard, usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore, type ShopBill } from "@/lib/shop-store";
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

export const Route = createFileRoute("/_authenticated/_shell/payables")({
  component: BillsToPayPage,
});

function BillsToPayPage() {
  const { state, loading, createBill, payBill, markBill2307Issued, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { isPhilippines, isTwaEnabled, atcs, profile } = usePhTaxConfig(
    state.businessId,
    state.country,
  );

  const [filter, setFilter] = useState<"all" | "Due soon" | "Late" | "Paid">("all");
  const [openAdd, setOpenAdd] = useState(false);
  const [selectedBill, setSelectedBill] = useState<ShopBill | null>(null);

  // Add Bill form state
  const [supplierName, setSupplierName] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [category, setCategory] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState("");
  const [subjectToEwt, setSubjectToEwt] = useState(false);
  const [vendorVatRegistered, setVendorVatRegistered] = useState(true);
  const [atcCode, setAtcCode] = useState("WC100");
  const [busy, setBusy] = useState(false);

  // Pay & EWT settlement modal state
  const [payMethod, setPayMethod] = useState<"Cash" | "Bank" | "GCash">("Bank");
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paySubjectToEwt, setPaySubjectToEwt] = useState(false);
  const [payVendorVatReg, setPayVendorVatReg] = useState(true);
  const [payAtcCode, setPayAtcCode] = useState("WC100");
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
        <BackHeader title="Bills to pay" backTo="/money" />
        <ShopLoadingState label="Loading bills..." />
      </PageStage>
    );
  }

  const filtered = state.bills.filter((b) => (filter === "all" ? true : b.status === filter));
  const totalOpen = state.bills
    .filter((b) => b.status !== "Paid")
    .reduce(
      (s, b) => s + (b.subjectToEwt && b.netPayableAmount ? b.netPayableAmount : b.amount),
      0,
    );

  const selectedAddSupplier = supplierId
    ? state.suppliers.find((s) => s.id === supplierId)
    : undefined;

  function openBillDetail(bill: ShopBill) {
    const matchedSup = bill.supplierId
      ? state.suppliers.find((s) => s.id === bill.supplierId)
      : state.suppliers.find((s) => s.name.toLowerCase() === bill.supplierName.toLowerCase());
    setSelectedBill(bill);
    setPayMethod("Bank");
    setPayDate(new Date().toISOString().slice(0, 10));
    setPaySubjectToEwt(Boolean(bill.subjectToEwt));
    setPayVendorVatReg(
      bill.subjectToEwt
        ? bill.vendorVatRegistered !== false
        : matchedSup
          ? matchedSup.vatRegistered !== false
          : true,
    );
    setPayAtcCode(bill.ewtAtcCode || matchedSup?.defaultEwtAtc || defaultUnlockedAtc);
  }

  async function handleAddBill(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const payTo = supplierName.trim() || selectedAddSupplier?.name || "";
    if (!payTo) {
      toast.error("Please enter who to pay.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Please enter a valid bill amount.");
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
      let journalEntryId: string | null = null;
      const created = await createBill({
        supplierId: selectedAddSupplier?.id,
        supplierName: payTo,
        category: category.trim() || "Bill",
        amount: amt,
        dueDate: dueDate || "",
        ...(isPhilippines && subjectToEwt
          ? {
              subjectToEwt: true,
              vendorVatRegistered,
              ewtAtcCode: breakdown.atcCode,
              ewtRate: breakdown.withholdingRate,
              taxBaseAmount: breakdown.taxBase,
              inputVatAmount: breakdown.vatAmount,
              ewtAmount: breakdown.withholdingAmount,
              netPayableAmount: breakdown.netCashAmount,
            }
          : {}),
      });

      if (isPhilippines && subjectToEwt && state.businessId && breakdown.withholdingAmount > 0) {
        const lines = buildApEwtJournalLines({
          breakdown,
          supplierId: selectedAddSupplier?.id ?? null,
          supplierName: payTo,
          settlementMode: "ap",
        });
        journalEntryId = await postPhWithholdingJournalEntry({
          businessId: state.businessId,
          entryNumberPrefix: "JE-AP",
          actorEmail: state.userEmail,
          auditReason: `Recorded AP Bill with EWT (${breakdown.atcCode} ${breakdown.withholdingRate}%) for ${payTo}`,
          draft: {
            journalType: "purchases",
            entryDate: new Date().toISOString().slice(0, 10),
            sourceDocumentType: "ap_bill",
            sourceDocumentId: created?.id ?? `bill-${Date.now()}`,
            reference: `AP-${payTo.slice(0, 12).toUpperCase()}`,
            memo: `Supplier Bill (${payTo}) · ${category.trim() || "Payable"} · Less EWT ${breakdown.atcCode}`,
            lines,
          },
        });
      }

      toast.success(
        isPhilippines && subjectToEwt && breakdown.withholdingAmount > 0
          ? `Added bill for ${payTo} · Net payable ${formatPhp(breakdown.netCashAmount)} (EWT ${formatPhp(breakdown.withholdingAmount)})${journalEntryId ? " · GL posted" : ""}`
          : `Added bill for ${payTo}`,
      );
      setSupplierName("");
      setSupplierId("");
      setCategory("");
      setAmount("");
      setDueDate("");
      setSubjectToEwt(false);
      setVendorVatRegistered(true);
      setAtcCode(defaultUnlockedAtc);
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save bill.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPayBill(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selectedBill || !state.businessId) return;
    const gross = selectedBill.grossAmount ?? selectedBill.amount;
    const matchedSup = selectedBill.supplierId
      ? state.suppliers.find((s) => s.id === selectedBill.supplierId)
      : state.suppliers.find(
          (s) => s.name.toLowerCase() === selectedBill.supplierName.toLowerCase(),
        );

    let breakdown = calculatePhWithholdingBreakdown({
      grossAmount: gross,
      isVatRegistered: payVendorVatReg,
      subjectToWithholding: false,
      atcRate: 0,
    });

    if (isPhilippines && paySubjectToEwt) {
      const chosenCode = payAtcCode || defaultUnlockedAtc;
      if (isTwaLockedAtc(chosenCode, isTwaEnabled)) {
        toast.error(
          `ATC ${chosenCode} is locked because Top Withholding Agent (TWA) is off in Tax Settings.`,
        );
        return;
      }
      const atcMeta = atcs.find((a) => a.atcCode.toUpperCase() === chosenCode.toUpperCase());
      if (!atcMeta) {
        toast.error("Please select a valid BIR ATC.");
        return;
      }
      breakdown = calculatePhWithholdingBreakdown({
        grossAmount: gross,
        isVatRegistered: payVendorVatReg,
        subjectToWithholding: true,
        atcCode: atcMeta.atcCode,
        atcName: atcMeta.name,
        atcRate: atcMeta.rate,
      });
    }

    setBusy(true);
    try {
      let journalEntryId: string | null = null;
      if (isPhilippines && paySubjectToEwt && breakdown.withholdingAmount > 0) {
        const lines = buildApEwtJournalLines({
          breakdown,
          supplierId: matchedSup?.id ?? selectedBill.supplierId ?? null,
          supplierName: selectedBill.supplierName,
          settlementMode: "cash",
        });
        journalEntryId = await postPhWithholdingJournalEntry({
          businessId: state.businessId,
          entryNumberPrefix: "JE-CD",
          actorEmail: state.userEmail,
          auditReason: `Paid AP Bill (${selectedBill.supplierName}) with EWT ${breakdown.atcCode} (${breakdown.withholdingRate}%)`,
          draft: {
            journalType: "cash_disbursements",
            entryDate: payDate,
            sourceDocumentType: "ap_bill_payment",
            sourceDocumentId: selectedBill.id,
            reference: `AP-${selectedBill.id.slice(0, 8).toUpperCase()}`,
            memo: `Disbursement ${selectedBill.supplierName} · Less ${breakdown.atcCode} (${breakdown.withholdingRate}%)`,
            lines,
          },
        });
      }

      await payBill(selectedBill.id, {
        paymentMethod: payMethod,
        paidAt: new Date(payDate).toISOString(),
        supplierId: matchedSup?.id ?? selectedBill.supplierId ?? null,
        journalEntryId,
        ...(isPhilippines ? { breakdown } : {}),
      });

      toast.success(
        isPhilippines && paySubjectToEwt
          ? `Paid ${selectedBill.supplierName} · Net cash ${formatPhp(breakdown.netCashAmount)} (EWT ${formatPhp(breakdown.withholdingAmount)})`
          : `Paid ${selectedBill.supplierName}`,
      );
      setSelectedBill(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record bill payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueForm2307(bill: ShopBill) {
    if (!bill.form2307Number && isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!state.businessId || !isPhilippines) return;
    const matchedSup = bill.supplierId
      ? state.suppliers.find((s) => s.id === bill.supplierId)
      : state.suppliers.find((s) => s.name.toLowerCase() === bill.supplierName.toLowerCase());

    const refDate = (bill.paidAt || bill.rawDueDate || new Date().toISOString()).slice(0, 10);
    const certNumber =
      bill.form2307Number || `2307-${refDate.slice(0, 4)}-${bill.id.slice(0, 6).toUpperCase()}`;

    const payeeName = bill.supplierName;
    const payeeTin = bill.supplierTin || matchedSup?.tin || "";
    const payeeAddress = bill.supplierAddress || matchedSup?.address || "Philippines";

    const docs: WithholdingPayableDocument[] = [
      ...state.bills
        .filter(
          (b) =>
            b.status === "Paid" &&
            b.subjectToEwt &&
            Number(b.ewtAmount ?? 0) > 0 &&
            b.supplierName.toLowerCase() === payeeName.toLowerCase(),
        )
        .map((b) => {
          const atcInfo = atcs.find((a) => a.atcCode === b.ewtAtcCode);
          return {
            id: b.id,
            reference: `AP-${b.id.slice(0, 6).toUpperCase()}`,
            date: (b.paidAt || b.rawDueDate || refDate).slice(0, 10),
            supplierId: b.supplierId ?? null,
            payeeName: b.supplierName,
            payeeTin,
            payeeAddress,
            atcCode: b.ewtAtcCode || "",
            natureOfIncomePayment: atcInfo?.name || b.category || "Supplier Payment",
            taxBaseAmount: Number(b.taxBaseAmount ?? 0),
            rate: Number(b.ewtRate ?? 0),
            withholdingAmount: Number(b.ewtAmount ?? 0),
            grossAmount: Number(b.grossAmount ?? b.amount),
            vatAmount: Number(b.inputVatAmount ?? 0),
            netPayableAmount: Number(b.netPayableAmount ?? b.amount),
            form2307Number: b.form2307Number,
            form2307IssuedAt: b.form2307IssuedAt,
            sourceType: "ap_bill" as const,
          };
        }),
      ...state.expenses
        .filter(
          (ex) =>
            ex.subjectToEwt &&
            Number(ex.ewtAmount ?? 0) > 0 &&
            (ex.supplierName || ex.title).toLowerCase() === payeeName.toLowerCase(),
        )
        .map((ex) => {
          const atcInfo = atcs.find((a) => a.atcCode === ex.ewtAtcCode);
          return {
            id: ex.id,
            reference: `EXP-${ex.id.slice(0, 6).toUpperCase()}`,
            date: (ex.createdAt || refDate).slice(0, 10),
            supplierId: ex.supplierId ?? null,
            payeeName: ex.supplierName || ex.title,
            payeeTin: ex.supplierTin ?? payeeTin,
            payeeAddress: ex.supplierAddress ?? payeeAddress,
            atcCode: ex.ewtAtcCode || "",
            natureOfIncomePayment: atcInfo?.name || ex.category || ex.title,
            taxBaseAmount: Number(ex.taxBaseAmount ?? 0),
            rate: Number(ex.ewtRate ?? 0),
            withholdingAmount: Number(ex.ewtAmount ?? 0),
            grossAmount: Number(ex.amount),
            vatAmount: Number(ex.inputVatAmount ?? 0),
            netPayableAmount: Number(ex.netPayableAmount ?? ex.amount),
            form2307Number: ex.form2307Number,
            form2307IssuedAt: ex.form2307IssuedAt,
            sourceType: "expense" as const,
          };
        }),
    ];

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
      if (!bill.form2307Number) {
        await recordForm2307Issuance({
          businessId: state.businessId,
          sourceType: "ap_bill",
          sourceId: bill.id,
          certificateNumber: certNumber,
          payorName: payload.payorName,
          payorTin: payload.payorTin,
          payorAddress: payload.payorAddress,
          payeeName: payload.payeeName,
          payeeTin: payload.payeeTin,
          payeeAddress: payload.payeeAddress,
          periodFrom: payload.periodFrom,
          periodTo: payload.periodTo,
          atcCode: bill.ewtAtcCode || "",
          rate: Number(bill.ewtRate ?? 0),
          taxBaseAmount: Number(bill.taxBaseAmount ?? 0),
          withholdingAmount: Number(bill.ewtAmount ?? 0),
          incomeDescription: bill.category,
          reference: `AP-${bill.id.slice(0, 6).toUpperCase()}`,
          actorEmail: state.userEmail,
        });
        await markBill2307Issued(bill.id, certNumber);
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
        title="Bills to pay"
        backTo="/money"
        right={
          <div className="flex items-center gap-3">
            <InlineStatus tone={totalOpen > 0 ? "danger" : "muted"}>
              {formatPhp(totalOpen)} due
            </InlineStatus>
            <InlineAddButton
              label="Add a bill"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                setAtcCode(defaultUnlockedAtc);
                setOpenAdd(true);
              }}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add bills, record payments, or issue new 2307 certificates" />

      <SegmentedBar
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.bills.length}` },
          { id: "Due soon", label: "Due soon" },
          { id: "Late", label: "Late" },
          { id: "Paid", label: "Paid" },
        ]}
      />

      {filtered.length === 0 ? (
        <LedgerSurface className="space-y-4 p-8 text-center">
          <div className="mx-auto grid size-10 place-items-center text-muted-foreground">
            <Receipt className="size-6" />
          </div>
          <h3 className="font-display text-base font-semibold text-foreground">
            {state.bills.length === 0
              ? "No bills recorded yet"
              : `No ${filter.toLowerCase()} bills`}
          </h3>
          <div className="flex justify-center">
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setOpenAdd(true)}
            >
              Add your first bill
            </PrimaryButton>
          </div>
        </LedgerSurface>
      ) : (
        <LedgerSurface divided>
          {filtered.map((bill) => {
            const hasEwt = isPhilippines && bill.subjectToEwt && Number(bill.ewtAmount ?? 0) > 0;
            const netPayable =
              hasEwt && Number(bill.netPayableAmount ?? 0) > 0
                ? Number(bill.netPayableAmount)
                : bill.amount;
            const subtitleParts = [
              bill.category,
              bill.dueDate,
              hasEwt ? `EWT ${bill.ewtAtcCode} (-${formatPhp(Number(bill.ewtAmount ?? 0))})` : null,
              hasEwt && bill.form2307Number ? `2307: ${bill.form2307Number}` : null,
            ].filter(Boolean);

            return (
              <LedgerRow
                key={bill.id}
                onClick={() => openBillDetail(bill)}
                leading={<Receipt className="size-4" />}
                title={bill.supplierName}
                subtitle={subtitleParts.join(" · ")}
                trailing={
                  <div className="text-right">
                    <span className="block text-sm font-semibold tabular-nums text-foreground">
                      {formatPhp(netPayable)}
                    </span>
                    {hasEwt && (
                      <span className="block text-[11px] tabular-nums text-muted-foreground">
                        Gross {formatPhp(bill.grossAmount ?? bill.amount)}
                      </span>
                    )}
                    <InlineStatus
                      tone={
                        bill.status === "Paid"
                          ? hasEwt && !bill.form2307Number
                            ? "warning"
                            : "nominal"
                          : bill.status === "Late"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {bill.status === "Paid"
                        ? hasEwt
                          ? bill.form2307Number
                            ? "Paid · 2307 Issued"
                            : "Paid · Issue 2307"
                          : "Paid"
                        : `${bill.status} · Pay`}
                    </InlineStatus>
                  </div>
                }
                showChevron
              />
            );
          })}
        </LedgerSurface>
      )}

      {/* Add a bill modal */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-foreground">Add a bill</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleAddBill} className="space-y-4">
              <LedgerSurface className="space-y-3 p-4">
                {state.suppliers.length > 0 && (
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Saved supplier (optional)
                    </label>
                    <select
                      value={supplierId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSupplierId(id);
                        const match = state.suppliers.find((s) => s.id === id);
                        if (match) {
                          setSupplierName(match.name);
                          if (isPhilippines) {
                            setVendorVatRegistered(match.vatRegistered !== false);
                            if (match.defaultEwtAtc) {
                              setAtcCode(match.defaultEwtAtc);
                              setSubjectToEwt(true);
                            }
                          }
                        }
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="">Other payee / utility</option>
                      {state.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Who to pay</label>
                  <input
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Supplier or utility provider name"
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Gross Bill Amount ({state.currency})
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Due date</label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Type</label>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Rent, electricity, internet, or stock"
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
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
                    vendorDefaultAtc={selectedAddSupplier?.defaultEwtAtc}
                    formatMoney={formatPhp}
                  />
                )}
              </LedgerSurface>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || busy}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {busy ? "Saving..." : "Save bill"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {/* Bill Payment / Form 2307 Modal */}
      {selectedBill && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  {selectedBill.status === "Paid" ? "Bill details" : "Pay bill & post GL"}
                </h2>
                <span className="block text-xs text-muted-foreground">
                  {selectedBill.supplierName} · {selectedBill.category}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBill(null)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>

            {selectedBill.status === "Paid" ? (
              <div className="space-y-4">
                <LedgerSurface className="space-y-2.5 p-4 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Gross Amount</span>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {formatPhp(selectedBill.grossAmount ?? selectedBill.amount)}
                    </span>
                  </div>
                  {isPhilippines && selectedBill.subjectToEwt && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Tax Base (
                          {selectedBill.vendorVatRegistered !== false ? "VAT-Ex" : "Non-VAT"})
                        </span>
                        <span className="font-mono tabular-nums text-foreground">
                          {formatPhp(Number(selectedBill.taxBaseAmount ?? 0))}
                        </span>
                      </div>
                      {Number(selectedBill.inputVatAmount ?? 0) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Input VAT (12%)</span>
                          <span className="font-mono tabular-nums text-foreground">
                            {formatPhp(Number(selectedBill.inputVatAmount ?? 0))}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                        <span>
                          Less: EWT ({selectedBill.ewtAtcCode} - {selectedBill.ewtRate}%)
                        </span>
                        <span className="font-mono tabular-nums">
                          -{formatPhp(Number(selectedBill.ewtAmount ?? 0))}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                        <span>Net Cash Paid</span>
                        <span className="font-mono tabular-nums text-primary">
                          {formatPhp(Number(selectedBill.netPayableAmount ?? selectedBill.amount))}
                        </span>
                      </div>
                    </>
                  )}
                  {selectedBill.form2307Number && (
                    <div className="flex items-center justify-between border-t border-border pt-2.5">
                      <InlineStatus tone="nominal">
                        <FileCheck2 className="size-3.5" /> BIR Form 2307 Issued
                      </InlineStatus>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        {selectedBill.form2307Number}
                      </span>
                    </div>
                  )}
                </LedgerSurface>

                {isPhilippines &&
                  selectedBill.subjectToEwt &&
                  Number(selectedBill.ewtAmount ?? 0) > 0 && (
                    <PrimaryButton
                      type="button"
                      disabled={issuing2307 || (!selectedBill.form2307Number && isReadOnly)}
                      title={
                        !selectedBill.form2307Number && isReadOnly
                          ? SUBSCRIPTION_READ_ONLY_ERROR
                          : undefined
                      }
                      onClick={() => handleIssueForm2307(selectedBill)}
                    >
                      <Printer className="size-4" />
                      {issuing2307
                        ? "Preparing Form 2307..."
                        : selectedBill.form2307Number
                          ? "Reprint BIR Form 2307"
                          : "Issue BIR Form 2307"}
                    </PrimaryButton>
                  )}
              </div>
            ) : (
              <form onSubmit={handleConfirmPayBill} className="space-y-4">
                <ReadOnlyUpgradeNotice actionLabel="record bill payments" />
                <LedgerSurface className="space-y-3 p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Payment date
                      </label>
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Payment method
                      </label>
                      <div className="mt-1 grid grid-cols-3 gap-1.5">
                        {(["Bank", "Cash", "GCash"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setPayMethod(m)}
                            className={cn(
                              "h-10 rounded-lg border text-xs font-semibold transition-colors",
                              payMethod === m
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {isPhilippines ? (
                    <PhEwtCalculatorCard
                      grossAmount={selectedBill.grossAmount ?? selectedBill.amount}
                      subjectToEwt={paySubjectToEwt}
                      onSubjectToEwtChange={setPaySubjectToEwt}
                      vendorVatRegistered={payVendorVatReg}
                      onVendorVatRegisteredChange={setPayVendorVatReg}
                      selectedAtcCode={payAtcCode}
                      onAtcCodeChange={setPayAtcCode}
                      isTwaEnabled={isTwaEnabled}
                      atcs={atcs}
                      formatMoney={formatPhp}
                    />
                  ) : (
                    <div className="flex justify-between border-t border-border pt-3 text-sm font-semibold">
                      <span>Amount to Pay</span>
                      <span className="font-mono tabular-nums">
                        {formatPhp(selectedBill.amount)}
                      </span>
                    </div>
                  )}
                </LedgerSurface>

                <PrimaryButton
                  type="submit"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                >
                  {busy ? "Recording..." : "Confirm payment & post"}
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}
    </PageStage>
  );
}
