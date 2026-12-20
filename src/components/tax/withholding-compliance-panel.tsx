import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileUp,
  History,
  Paperclip,
  Printer,
  Scale,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, KpiStrip, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import { ShopLoadingState } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useTaxHubDatasets } from "@/components/tax/tax-hub-panels";
import { Button } from "@/components/ui/button";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { resolveImageSrc } from "@/lib/storage-images";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { formatManilaTimestamp } from "@/lib/tax/engine";
import {
  attachCwtForm2307Record,
  recordForm2307Issuance,
  uploadForm2307File,
} from "@/lib/tax/service";
import type { CwtCollectionRecord } from "@/lib/tax/types";
import {
  buildForm0619ECsv,
  buildForm0619ESummary,
  buildForm2307QuarterData,
  buildQapCsv,
  buildQapSchedule,
  buildSawtCsv,
  filterSawtCollectionsByQuarter,
  formatPhTin,
  getQuarterFromDate,
  renderForm2307Html,
  type WithholdingPayableDocument,
} from "@/lib/tax/withholding";

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function WithholdingCompliancePanel() {
  const queryClient = useQueryClient();
  const { state, markBill2307Issued, markExpense2307Issued, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { query, activeProfile } = useTaxHubDatasets();

  const currentQuarterInfo = getQuarterFromDate(new Date().toISOString().slice(0, 10));
  const [tab, setTab] = useState<"ewt" | "cwt" | "audit">("ewt");
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<number>(currentQuarterInfo.year);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(currentQuarterInfo.quarter);
  const [issuingId, setIssuingId] = useState<string | null>(null);

  // Attach 2307 dialog state for SAWT/CWT collections
  const [attachingRow, setAttachingRow] = useState<CwtCollectionRecord | null>(null);
  const [attachRefNo, setAttachRefNo] = useState("");
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [savingAttach, setSavingAttach] = useState(false);

  // Preview 2307 attachment modal
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>("");

  const atcMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of query.data?.withholdingCategories ?? []) {
      map.set(c.atcCode, c.name);
    }
    return map;
  }, [query.data?.withholdingCategories]);

  const payableDocs: WithholdingPayableDocument[] = useMemo(() => {
    const billDocs: WithholdingPayableDocument[] = state.bills
      .filter((b) => b.subjectToEwt && Number(b.ewtAmount ?? 0) > 0)
      .map((b) => {
        const sup = b.supplierId
          ? state.suppliers.find((s) => s.id === b.supplierId)
          : state.suppliers.find((s) => s.name.toLowerCase() === b.supplierName.toLowerCase());
        const docDate = (b.paidAt || b.rawDueDate || new Date().toISOString()).slice(0, 10);
        return {
          id: b.id,
          reference: `AP-${b.id.slice(0, 6).toUpperCase()}`,
          date: docDate,
          supplierId: b.supplierId ?? sup?.id ?? null,
          payeeName: b.supplierName,
          payeeTin: b.supplierTin || sup?.tin || "",
          payeeAddress: b.supplierAddress || sup?.address || "Philippines",
          atcCode: b.ewtAtcCode || "",
          natureOfIncomePayment:
            atcMap.get(b.ewtAtcCode || "") || b.category || "Supplier Income Payment",
          taxBaseAmount: Number(b.taxBaseAmount ?? 0),
          rate: Number(b.ewtRate ?? 0),
          withholdingAmount: Number(b.ewtAmount ?? 0),
          grossAmount: Number(b.grossAmount ?? b.amount),
          vatAmount: Number(b.inputVatAmount ?? 0),
          netPayableAmount: Number(b.netPayableAmount ?? b.amount),
          form2307Number: b.form2307Number,
          form2307IssuedAt: b.form2307IssuedAt,
          sourceType: "ap_bill",
        };
      });

    const expenseDocs: WithholdingPayableDocument[] = state.expenses
      .filter((ex) => ex.subjectToEwt && Number(ex.ewtAmount ?? 0) > 0)
      .map((ex) => {
        const sup = ex.supplierId ? state.suppliers.find((s) => s.id === ex.supplierId) : undefined;
        const docDate = (ex.createdAt || new Date().toISOString()).slice(0, 10);
        return {
          id: ex.id,
          reference: `EXP-${ex.id.slice(0, 6).toUpperCase()}`,
          date: docDate,
          supplierId: ex.supplierId ?? null,
          payeeName: ex.supplierName || sup?.name || ex.title,
          payeeTin: ex.supplierTin || sup?.tin || "",
          payeeAddress: ex.supplierAddress || sup?.address || "Philippines",
          atcCode: ex.ewtAtcCode || "",
          natureOfIncomePayment:
            atcMap.get(ex.ewtAtcCode || "") || ex.category || ex.title || "Expense Payment",
          taxBaseAmount: Number(ex.taxBaseAmount ?? 0),
          rate: Number(ex.ewtRate ?? 0),
          withholdingAmount: Number(ex.ewtAmount ?? 0),
          grossAmount: Number(ex.amount),
          vatAmount: Number(ex.inputVatAmount ?? 0),
          netPayableAmount: Number(ex.netPayableAmount ?? ex.amount),
          form2307Number: ex.form2307Number,
          form2307IssuedAt: ex.form2307IssuedAt,
          sourceType: "expense",
        };
      });

    return [...billDocs, ...expenseDocs].sort((a, b) => b.date.localeCompare(a.date));
  }, [state.bills, state.expenses, state.suppliers, atcMap]);

  const form0619E = useMemo(
    () => buildForm0619ESummary(payableDocs, selectedMonth),
    [payableDocs, selectedMonth],
  );

  const qapSchedule = useMemo(
    () => buildQapSchedule(payableDocs, selectedYear, selectedQuarter),
    [payableDocs, selectedYear, selectedQuarter],
  );

  const allCwtCollections = useMemo(
    () => query.data?.cwtCollections ?? [],
    [query.data?.cwtCollections],
  );
  const quarterSawt = useMemo(
    () => filterSawtCollectionsByQuarter(allCwtCollections, selectedYear, selectedQuarter),
    [allCwtCollections, selectedYear, selectedQuarter],
  );

  const cwtTotalQuarter = useMemo(
    () => quarterSawt.reduce((s, r) => s + Number(r.cwtAmount ?? 0), 0),
    [quarterSawt],
  );
  const cwtPendingCount = useMemo(
    () => quarterSawt.filter((r) => r.certificateStatus !== "collected").length,
    [quarterSawt],
  );

  const withholdingAuditLogs = useMemo(() => {
    const logs = query.data?.auditLogs ?? [];
    return logs.filter(
      (l) =>
        l.entityName === "business_withholding_atcs" ||
        l.entityName === "withholding_certificates" ||
        l.entityName === "withholding_cwt_collections" ||
        (l.entityName === "journal_entries" && l.fieldName === "withholding_gl_posted") ||
        (l.entityName === "business_tax_profiles" && l.fieldName === "isWithholdingAgent"),
    );
  }, [query.data?.auditLogs]);

  if (query.isLoading || !activeProfile) {
    return <ShopLoadingState label="Loading withholding compliance..." />;
  }

  if (activeProfile.countryCode !== "PH") {
    return (
      <LedgerSurface className="p-6 text-center text-sm text-muted-foreground">
        Philippine BIR EWT &amp; CWT withholding compliance is only active for Philippines
        workspaces.
      </LedgerSurface>
    );
  }

  async function handleIssue2307FromHub(doc: WithholdingPayableDocument) {
    if (!state.businessId || !activeProfile) return;
    if (!doc.form2307Number && isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const certNumber =
      doc.form2307Number || `2307-${doc.date.slice(0, 4)}-${doc.id.slice(0, 6).toUpperCase()}`;

    const samePayeeDocs = payableDocs.filter(
      (d) => d.payeeName.toLowerCase() === doc.payeeName.toLowerCase(),
    );

    const payload = buildForm2307QuarterData({
      certificateNumber: certNumber,
      payorName: activeProfile.legalEntityName || state.shopName || "Company",
      payorTin: formatPhTin(activeProfile.tin || state.tin, activeProfile.tinBranchCode || "000"),
      payorAddress: activeProfile.registeredAddress || state.address || "Philippines",
      payeeName: doc.payeeName,
      payeeTin: doc.payeeTin || "",
      payeeAddress: doc.payeeAddress || "Philippines",
      referenceDate: doc.date,
      documents: samePayeeDocs,
    });

    setIssuingId(doc.id);
    try {
      if (!doc.form2307Number) {
        await recordForm2307Issuance({
          businessId: state.businessId,
          sourceType: doc.sourceType,
          sourceId: doc.id,
          certificateNumber: certNumber,
          payorName: payload.payorName,
          payorTin: payload.payorTin,
          payorAddress: payload.payorAddress,
          payeeName: payload.payeeName,
          payeeTin: payload.payeeTin,
          payeeAddress: payload.payeeAddress,
          periodFrom: payload.periodFrom,
          periodTo: payload.periodTo,
          atcCode: doc.atcCode,
          rate: doc.rate,
          taxBaseAmount: doc.taxBaseAmount,
          withholdingAmount: doc.withholdingAmount,
          incomeDescription: doc.natureOfIncomePayment,
          reference: doc.reference,
          actorEmail: state.userEmail,
        });
        if (doc.sourceType === "ap_bill") {
          await markBill2307Issued(doc.id, certNumber);
        } else {
          await markExpense2307Issued(doc.id, certNumber);
        }
        void queryClient.invalidateQueries({ queryKey: ["tax-workspace"] });
      }
      await printHtmlDocument(renderForm2307Html(payload));
      toast.success(`BIR Form 2307 (${certNumber}) ready to print.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not issue Form 2307.");
    } finally {
      setIssuingId(null);
    }
  }

  async function handleSaveAttached2307(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!attachingRow || !state.businessId) return;
    if (!attachRefNo.trim() && !attachFile) {
      toast.error("Please enter the Form 2307 Ref No. or upload the certificate file.");
      return;
    }

    setSavingAttach(true);
    try {
      let path = attachingRow.attachmentPath ?? null;
      if (attachFile) {
        path = await uploadForm2307File(
          state.businessId,
          attachFile,
          attachRefNo.trim() || attachingRow.documentNumber || "2307",
        );
      }
      await attachCwtForm2307Record({
        businessId: state.businessId,
        collectionId: attachingRow.id,
        form2307Ref: attachRefNo.trim() || attachingRow.documentNumber || "ATTACHED",
        attachmentPath: path,
        actorEmail: state.userEmail,
      });
      void queryClient.invalidateQueries({ queryKey: ["tax-workspace"] });
      toast.success("Attached Form 2307 to CWT collection.");
      setAttachingRow(null);
      setAttachRefNo("");
      setAttachFile(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach Form 2307.");
    } finally {
      setSavingAttach(false);
    }
  }

  async function handlePreviewAttachment(row: CwtCollectionRecord) {
    if (!row.attachmentPath) {
      toast.error("No file uploaded for this Form 2307.");
      return;
    }
    const resolved = await resolveImageSrc(row.attachmentPath);
    if (!resolved) {
      toast.error("Could not load uploaded Form 2307 file.");
      return;
    }
    setPreviewLabel(row.form2307Ref || row.customerName);
    setPreviewUrl(resolved);
  }

  return (
    <div className="space-y-4">
      <ReadOnlyUpgradeNotice actionLabel="issue Form 2307 certificates or attach CWT files" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedBar
          value={tab}
          onChange={setTab}
          options={[
            { id: "ewt", label: "EWT Summary (Payable)" },
            { id: "cwt", label: "CWT Summary (Receivable)" },
            { id: "audit", label: "Withholding CAS Trail" },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {tab === "ewt" && (
            <label className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
              0619-E Month
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                className="h-9 rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>
          )}
          {tab !== "audit" && (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Quarter"
                value={selectedQuarter}
                onChange={(e) => setSelectedQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                className="h-9 rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value={1}>Q1 (Jan–Mar)</option>
                <option value={2}>Q2 (Apr–Jun)</option>
                <option value={3}>Q3 (Jul–Sep)</option>
                <option value={4}>Q4 (Oct–Dec)</option>
              </select>
              <input
                type="number"
                aria-label="Year"
                value={selectedYear}
                onChange={(e) => {
                  const yr = Number(e.target.value);
                  if (yr >= 2020 && yr <= 2100) setSelectedYear(yr);
                }}
                className="h-9 w-20 rounded-lg border border-border bg-input-bg px-2.5 font-mono text-xs font-medium tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: EWT SUMMARY (PAYABLE) */}
      {tab === "ewt" && (
        <div className="space-y-4">
          <KpiStrip
            columns={3}
            items={[
              {
                id: "monthly-ewt",
                label: `Monthly EWT Payable (0619-E · ${selectedMonth})`,
                value: formatPhp(form0619E.totalTaxWithheld),
                meta: `Tax base: ${formatPhp(form0619E.totalTaxBase)}`,
              },
              {
                id: "quarterly-ewt",
                label: `Quarterly EWT (1601-EQ / QAP · Q${selectedQuarter} ${selectedYear})`,
                value: formatPhp(qapSchedule.totalTaxWithheld),
                meta: `${qapSchedule.rows.length} payee-ATC row(s)`,
                tone: "accent",
              },
              {
                id: "twa-status",
                label: "Withholding Status",
                value: activeProfile.isWithholdingAgent
                  ? "TWA Active (1% / 2%)"
                  : "Standard (5%–15%)",
                meta: `${payableDocs.length} AP / Expense withholding entry(ies)`,
              },
            ]}
          />

          {/* Form 0619-E Monthly Table */}
          <LedgerSurface>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-foreground">
                BIR Form 0619-E — Monthly Remittance Summary ({selectedMonth})
              </h3>
              <button
                type="button"
                onClick={() => {
                  downloadFile(
                    `BIR-0619E-${selectedMonth}.csv`,
                    buildForm0619ECsv(
                      form0619E.rows,
                      activeProfile.legalEntityName || state.shopName,
                      selectedMonth,
                    ),
                    "text/csv;charset=utf-8",
                  );
                  toast.success(`Exported BIR 0619-E summary for ${selectedMonth}`);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Download className="size-3.5 text-muted-foreground" /> Export 0619-E CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">ATC</th>
                    <th className="px-3.5 py-2.5 font-medium">Nature of Income Payment</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Tax Base (Net of VAT)</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Rate</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Tax Withheld</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Txns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {form0619E.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                        No EWT payable transactions recorded for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    form0619E.rows.map((r) => (
                      <tr key={`${r.atcCode}-${r.rate}`} className="hover:bg-muted/30">
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-primary">
                          {r.atcCode}
                        </td>
                        <td className="px-3.5 py-2.5">{r.natureOfIncomePayment}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {formatPhp(r.taxBaseTotal)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {r.rate}%
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatPhp(r.taxWithheldTotal)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {r.transactionCount}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </LedgerSurface>

          {/* Form 1601-EQ / QAP Quarterly Schedule */}
          <LedgerSurface>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-foreground">
                BIR Form 1601-EQ / QAP — Quarterly Alphalist of Payees (Q{selectedQuarter}{" "}
                {selectedYear})
              </h3>
              <button
                type="button"
                onClick={() => {
                  downloadFile(
                    `BIR-1601EQ-QAP-Q${selectedQuarter}-${selectedYear}.csv`,
                    buildQapCsv(
                      qapSchedule.rows,
                      activeProfile.legalEntityName || state.shopName,
                      selectedYear,
                      selectedQuarter,
                    ),
                    "text/csv;charset=utf-8",
                  );
                  toast.success(`Exported QAP CSV for Q${selectedQuarter} ${selectedYear}`);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Download className="size-3.5 text-muted-foreground" /> Export QAP CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Payee TIN</th>
                    <th className="px-3.5 py-2.5 font-medium">Registered Payee</th>
                    <th className="px-3.5 py-2.5 font-medium">ATC</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Income Tax Base</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Rate</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Tax Withheld</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {qapSchedule.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                        No EWT payable transactions recorded for Q{selectedQuarter} {selectedYear}.
                      </td>
                    </tr>
                  ) : (
                    qapSchedule.rows.map((r, idx) => (
                      <tr key={`${r.payeeTin}-${r.atcCode}-${idx}`} className="hover:bg-muted/30">
                        <td className="px-3.5 py-2.5 font-mono">{r.payeeTin}</td>
                        <td className="px-3.5 py-2.5 font-medium">{r.payeeName}</td>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-primary">
                          {r.atcCode}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {formatPhp(r.taxBaseTotal)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {r.rate}%
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatPhp(r.taxWithheldTotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </LedgerSurface>

          {/* Form 2307 Issuance Queue */}
          <LedgerSurface>
            <div className="border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-foreground">
                AP Bills &amp; Expenses Subject to EWT — BIR Form 2307 Issuance
              </h3>
            </div>
            <div className="divide-y divide-border">
              {payableDocs.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                  No Supplier Bills or Expenses have EWT enabled yet. Toggle Subject to Withholding
                  Tax inside Bills to Pay or Expenses.
                </div>
              ) : (
                payableDocs.map((doc) => (
                  <div
                    key={`${doc.sourceType}-${doc.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-foreground">{doc.payeeName}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {doc.reference}
                        </span>
                        <InlineStatus tone="warning">
                          {doc.atcCode} ({doc.rate}%)
                        </InlineStatus>
                        {doc.form2307Number && (
                          <InlineStatus tone="nominal">{doc.form2307Number}</InlineStatus>
                        )}
                      </div>
                      <span className="mt-0.5 block text-muted-foreground tabular-nums">
                        {doc.date} · Base {formatPhp(doc.taxBaseAmount)} · EWT{" "}
                        <span className="font-mono font-semibold text-foreground">
                          {formatPhp(doc.withholdingAmount)}
                        </span>{" "}
                        · Net Paid {formatPhp(doc.netPayableAmount)}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={doc.form2307Number ? "outline" : "default"}
                      disabled={issuingId === doc.id || (!doc.form2307Number && isReadOnly)}
                      title={
                        !doc.form2307Number && isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined
                      }
                      onClick={() => handleIssue2307FromHub(doc)}
                      className="h-8 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Printer className="mr-1.5 size-3.5" />
                      {issuingId === doc.id
                        ? "Preparing..."
                        : doc.form2307Number
                          ? "Reprint 2307"
                          : "Issue 2307"}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </LedgerSurface>
        </div>
      )}

      {/* TAB 2: CWT SUMMARY (RECEIVABLE / SAWT) */}
      {tab === "cwt" && (
        <div className="space-y-4">
          <KpiStrip
            columns={3}
            items={[
              {
                id: "cwt-claimable",
                label: `Total Creditable CWT Claimable (Q${selectedQuarter} ${selectedYear})`,
                value: formatPhp(cwtTotalQuarter),
                meta: "Account 1350 · Pre-paid income tax asset",
                tone: "accent",
              },
              {
                id: "cwt-collected",
                label: "2307 Collected",
                value: String(quarterSawt.length - cwtPendingCount),
                meta: "Supported by customer Form 2307",
                tone: "nominal",
              },
              {
                id: "cwt-pending",
                label: "Pending 2307",
                value: String(cwtPendingCount),
                meta: "Awaiting scanned certificate upload",
                tone: cwtPendingCount > 0 ? "warning" : "muted",
              },
            ]}
          />

          <LedgerSurface>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-foreground">
                BIR SAWT — Summary Alphalist of Withholding Taxes (Q{selectedQuarter} {selectedYear}
                )
              </h3>
              <button
                type="button"
                onClick={() => {
                  downloadFile(
                    `BIR-SAWT-Q${selectedQuarter}-${selectedYear}.csv`,
                    buildSawtCsv(
                      quarterSawt,
                      activeProfile.legalEntityName || state.shopName,
                      selectedYear,
                      selectedQuarter,
                    ),
                    "text/csv;charset=utf-8",
                  );
                  toast.success(`Exported SAWT CSV for Q${selectedQuarter} ${selectedYear}`);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Download className="size-3.5 text-muted-foreground" /> Export SAWT CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Date</th>
                    <th className="px-3.5 py-2.5 font-medium">Customer / Payor</th>
                    <th className="px-3.5 py-2.5 font-medium">Doc Ref</th>
                    <th className="px-3.5 py-2.5 font-medium">ATC</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Tax Base</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">CWT Asset</th>
                    <th className="px-3.5 py-2.5 font-medium">2307 Status</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {quarterSawt.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-muted-foreground">
                        No CWT collections recorded for Q{selectedQuarter} {selectedYear}. Record
                        collections with Client Withheld Tax in Invoices or Owed to you.
                      </td>
                    </tr>
                  ) : (
                    quarterSawt.map((row) => (
                      <tr key={row.id} className="hover:bg-muted/30">
                        <td className="px-3.5 py-2.5 font-mono tabular-nums">
                          {row.collectionDate}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="block font-medium text-foreground">
                            {row.customerName}
                          </span>
                          {row.customerTin && (
                            <span className="block font-mono text-[11px] text-muted-foreground">
                              TIN {row.customerTin}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono">{row.documentNumber || "—"}</td>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-primary">
                          {row.cwtAtcCode || "—"} ({row.cwtRate}%)
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {formatPhp(row.taxBaseAmount)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatPhp(row.cwtAmount)}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {row.certificateStatus === "collected" ? (
                            <InlineStatus tone="nominal">
                              <CheckCircle2 className="size-3" />
                              {row.form2307Ref || "2307 Collected"}
                            </InlineStatus>
                          ) : (
                            <InlineStatus tone="warning">Pending 2307</InlineStatus>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {row.attachmentPath && (
                              <button
                                type="button"
                                onClick={() => void handlePreviewAttachment(row)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted"
                              >
                                <Eye className="size-3" /> View
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isReadOnly}
                              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                              onClick={() => {
                                setAttachingRow(row);
                                setAttachRefNo(row.form2307Ref || "");
                                setAttachFile(null);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold text-primary hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <FileCheck2 className="size-3" />
                              {row.certificateStatus === "collected"
                                ? "Update 2307"
                                : "Attach 2307"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </LedgerSurface>
        </div>
      )}

      {/* TAB 3: WITHHOLDING CAS AUDIT TRAIL */}
      {tab === "audit" && (
        <LedgerSurface>
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <History className="size-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">
              Withholding Tax CAS Audit Trail
            </h3>
          </div>
          <div className="divide-y divide-border">
            {withholdingAuditLogs.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No withholding compliance events logged yet.
              </div>
            ) : (
              withholdingAuditLogs.map((log) => (
                <div key={log.id} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {log.reason || `${log.entityName} · ${log.fieldName}`}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {log.manilaCreatedAt || formatManilaTimestamp(log.createdAt)}
                    </span>
                  </div>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    Actor: {log.actorEmail || "system"} · Entity: {log.entityName} ({log.entityId})
                  </span>
                </div>
              ))
            )}
          </div>
        </LedgerSurface>
      )}

      {/* Attach Form 2307 Modal */}
      {attachingRow && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-balance font-display text-lg font-semibold text-foreground">
                  Attach Customer Form 2307
                </h2>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {attachingRow.customerName} · CWT {formatPhp(attachingRow.cwtAmount)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachingRow(null)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAttached2307} className="space-y-4">
              <LedgerSurface className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    BIR Form 2307 Certificate / Ref No.
                  </label>
                  <input
                    value={attachRefNo}
                    onChange={(e) => setAttachRefNo(e.target.value)}
                    placeholder="e.g. 2307-2026-00412"
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Upload Scanned Certificate (PDF / Image)
                  </label>
                  <label className="mt-1 flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/50">
                    {attachFile ? (
                      <>
                        <Paperclip className="size-4 shrink-0 text-primary" />
                        <span className="truncate">{attachFile.name}</span>
                      </>
                    ) : (
                      <>
                        <FileUp className="size-4 shrink-0 text-muted-foreground" />
                        <span className="text-muted-foreground">Choose PDF, PNG, or JPG</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      className="hidden"
                      onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </LedgerSurface>
              <Button
                type="submit"
                disabled={isReadOnly || savingAttach}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                className="h-10 w-full rounded-lg text-sm font-semibold"
              >
                {savingAttach ? "Uploading..." : "Save & mark 2307 collected"}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Preview Uploaded Form 2307 Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <LedgerSurface className="max-h-[92dvh] w-full max-w-2xl space-y-4 overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <Scale className="size-4 shrink-0 text-muted-foreground" />
                <h3 className="truncate text-sm font-semibold text-foreground">
                  Form 2307 Preview — {previewLabel}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>
            {previewUrl.startsWith("data:application/pdf") || previewUrl.includes(".pdf") ? (
              <iframe
                title="Form 2307 PDF"
                src={previewUrl}
                className="h-[65vh] w-full rounded-lg border border-border"
              />
            ) : (
              <img
                src={previewUrl}
                alt="Scanned BIR Form 2307"
                className="mx-auto max-h-[65vh] rounded-lg border border-border object-contain"
              />
            )}
          </LedgerSurface>
        </div>
      )}
    </div>
  );
}
