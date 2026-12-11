import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  Info,
  Lock,
  Printer,
  Receipt,
  RefreshCw,
  SearchCheck,
  Send,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import {
  ActionBar,
  GroupCard,
  ListRow,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { TablePagination } from "@/components/table-pagination";
import { logDocumentEvent } from "@/lib/audit";
import { usePagination } from "@/lib/pagination";
import { canManageTaxSettings } from "@/lib/permissions";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import {
  bookReportToCsv,
  bookReportToJson,
  bookReportToPrintableHtml,
  buildBirReturnSummary,
  buildBookReport,
  type BookExpenseRecord,
  type BookJournalRow,
  type BookKey,
  type BookPurchaseRecord,
  type BookSaleRecord,
} from "@/lib/tax/books";
import { generateCasDocumentationPack } from "@/lib/tax/cas-docs";
import { canTransmitLiveEis } from "@/lib/tax/eis";
import { formatManilaTimestamp, round2 } from "@/lib/tax/engine";
import { getCountryEntry, resolvePackCountryCode } from "@/lib/locale-catalog";
import {
  createDefaultBusinessTaxProfile,
  createDefaultOtherSettings,
  getCountryPack,
  resolveCountryPackVariant,
} from "@/lib/tax/packs";
import type { CountryCode } from "@/lib/tax/types";
import {
  aggregateSnapshotsToInvoices,
  analyzeSalesJournalProblems,
  buildSgIafExport,
  formatTaxCurrency,
  resolveStatusChangeBanner,
  type FrozenSalesInvoice,
  type SalesJournalProblem,
  type StatusChangeBanner,
} from "@/lib/tax/reporting";
import {
  closeAccountingPeriodRecord,
  loadBusinessTaxWorkspace,
  retryEisTransmissionRecord,
} from "@/lib/tax/service";
import { buildThermalReceiptPayloadFromSaleAndSnapshots } from "@/lib/tax/receipt-template";
import { buildSlpDat, buildSlsDat } from "@/lib/tax/slsp";
import { printThermalReceipt } from "@/lib/thermal-printer";
import { cn } from "@/lib/utils";

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatTimestampInTimezone(
  timeZone: string,
  dateInput: Date | string = new Date(),
): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return String(dateInput);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
      .format(d)
      .replace(", ", " ");
  } catch {
    return formatManilaTimestamp(d);
  }
}

export function StatusChangeNotice({ banner }: { banner: StatusChangeBanner | null }) {
  if (!banner) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-foreground"
    >
      <Info className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <p className="font-medium">{banner.message}</p>
    </div>
  );
}

export function useTaxHubDatasets() {
  const { state } = useShopStore();
  const businessId = state.businessId;

  const query = useQuery({
    queryKey: ["tax-workspace", businessId],
    enabled: !!businessId,
    queryFn: () => loadBusinessTaxWorkspace(businessId!),
  });

  const derived = useMemo(() => {
    const fallbackCountryCode: CountryCode = state.country
      ? resolvePackCountryCode(state.country)
      : "PH";
    const fallbackPack = getCountryPack(fallbackCountryCode);
    const fallbackTaxStatus =
      state.taxStatus && fallbackPack.statuses.some((s) => s.value === state.taxStatus)
        ? state.taxStatus
        : state.vatRegistered && fallbackCountryCode === "PH"
          ? "vat_registered"
          : fallbackPack.defaultTaxStatus;

    const activeProfile =
      query.data?.profile ??
      (businessId
        ? createDefaultBusinessTaxProfile(businessId, {
            countryCode: fallbackCountryCode,
            taxStatus: fallbackTaxStatus,
            tin: fallbackCountryCode === "PH" ? state.tin : "",
            legalEntityName: state.shopName,
            registeredAddress: state.address,
            ...(fallbackCountryCode === "XX" && state.country
              ? {
                  other: {
                    ...createDefaultOtherSettings(),
                    jurisdictionName: getCountryEntry(state.country)?.name ?? state.country,
                  },
                }
              : {}),
          })
        : null);

    const resolvedCode = activeProfile?.countryCode ?? fallbackCountryCode;
    const packFromWorkspace = query.data?.countryPacks?.find((p) => p.countryCode === resolvedCode);
    const rawActivePack = packFromWorkspace ?? getCountryPack(resolvedCode);
    const activePack = {
      ...rawActivePack,
      currencyCode:
        packFromWorkspace?.currencyCode || state.currencyCode || rawActivePack.currencyCode,
      timezone: packFromWorkspace?.timezone || state.timezone || rawActivePack.timezone,
    };

    const frozenInvoices: FrozenSalesInvoice[] = activeProfile
      ? aggregateSnapshotsToInvoices({
          snapshots: query.data?.snapshots ?? [],
          sales: state.sales,
          customers: state.customers,
          activeProfile,
          currencyCodeOverride: activePack.currencyCode,
        })
      : [];

    const statusBanner = activeProfile
      ? resolveStatusChangeBanner({
          profile: activeProfile,
          auditLogs: query.data?.auditLogs ?? [],
          snapshots: query.data?.snapshots ?? [],
        })
      : null;

    const sales: BookSaleRecord[] = frozenInvoices.map((inv) => ({
      id: inv.id,
      receiptNo: inv.invoiceNo,
      date: inv.date,
      customerId: inv.customerId,
      customerName: inv.customerName,
      customerTin: inv.customerTaxId,
      method: inv.method,
      status: inv.status,
      vatableAmount: inv.vatableSales,
      vatAmount: inv.outputVat,
      vatExemptAmount: inv.vatExemptSales,
      zeroRatedAmount: inv.zeroRatedSales,
      statutoryDiscountAmount: inv.seniorPwdDiscount,
      total: inv.total,
    }));

    const isInputTaxActive =
      activeProfile?.taxStatus === "vat_registered" ||
      activeProfile?.taxStatus === "gst_registered";
    const inputRate = Number(
      activeProfile?.countryCode === "XX"
        ? (activeProfile.other?.rateTable?.standard ?? 10)
        : (activePack.statutoryConfig.standardRate ?? 0),
    );

    const purchases: BookPurchaseRecord[] = state.purchaseOrders.map((po) => {
      const sup = state.suppliers.find((x) => x.id === po.supplierId);
      const net =
        isInputTaxActive && inputRate > 0
          ? round2(po.total / (1 + inputRate / 100))
          : round2(po.total);
      const inputVat = isInputTaxActive && inputRate > 0 ? round2(po.total - net) : 0;
      return {
        id: po.id,
        reference: po.poNumber,
        date: po.date.slice(0, 10),
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        supplierTin: sup?.contact?.match(/(?:TIN|UEN|EIN|VAT|GST)[:\s]*([A-Z0-9-]+)/i)?.[1] ?? null,
        status: po.status,
        vatableAmount: net,
        inputVatAmount: inputVat,
        exemptAmount: 0,
        zeroRatedAmount: 0,
        withholdingAmount: 0,
        total: po.total,
      };
    });

    const expenses: BookExpenseRecord[] = state.expenses.map((e) => ({
      id: e.id,
      date: (e.date || e.createdAt || new Date().toISOString()).slice(0, 10),
      reference: `EXP-${e.id.slice(0, 6).toUpperCase()}`,
      title: e.title,
      category: e.category,
      paidWith: e.paidWith,
      amount: e.amount,
      withholdingAmount: 0,
    }));

    // Combine persisted journal rows with derived summary postings when journals haven't synced yet
    let journals: BookJournalRow[] = query.data?.journalRows ?? [];
    if (journals.length === 0) {
      journals = sales.flatMap((s) => {
        if (s.status === "Refunded" || s.status === "Voided") return [];
        const rows: BookJournalRow[] = [
          {
            entryNumber: `JE-${s.receiptNo}`,
            entryDate: s.date,
            journalType: "sales",
            reference: s.receiptNo,
            memo: `Sale ${s.receiptNo}`,
            accountCode: "1100",
            accountName: "Cash / Accounts Receivable",
            counterpartyName: s.customerName,
            debit: s.total,
            credit: 0,
          },
          {
            entryNumber: `JE-${s.receiptNo}`,
            entryDate: s.date,
            journalType: "sales",
            reference: s.receiptNo,
            memo: `Sale ${s.receiptNo}`,
            accountCode: "4000",
            accountName: "Sales Revenue",
            counterpartyName: s.customerName,
            debit: 0,
            credit: round2(s.vatableAmount + s.vatExemptAmount + s.zeroRatedAmount),
          },
        ];
        if (s.vatAmount > 0) {
          rows.push({
            entryNumber: `JE-${s.receiptNo}`,
            entryDate: s.date,
            journalType: "sales",
            reference: s.receiptNo,
            memo: `Output Tax ${s.receiptNo}`,
            accountCode: "2200",
            accountName: "Output Tax Payable",
            debit: 0,
            credit: s.vatAmount,
          });
        }
        return rows;
      });
    }

    return {
      activeProfile,
      activePack,
      frozenInvoices,
      statusBanner,
      sales,
      purchases,
      expenses,
      journals,
    };
  }, [
    businessId,
    state.sales,
    state.purchaseOrders,
    state.expenses,
    state.customers,
    state.suppliers,
    state.country,
    state.currencyCode,
    state.taxStatus,
    state.timezone,
    state.vatRegistered,
    state.tin,
    state.shopName,
    state.address,
    query.data,
  ]);

  return { query, ...derived };
}

export function BooksOfAccountsPanel() {
  const { state, formatPhp } = useShopStore();
  const {
    query,
    activeProfile,
    activePack,
    frozenInvoices,
    statusBanner,
    sales,
    purchases,
    expenses,
    journals,
  } = useTaxHubDatasets();
  const [selectedBook, setSelectedBook] = useState<BookKey>("sales_journal");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [problems, setProblems] = useState<SalesJournalProblem[] | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<FrozenSalesInvoice | null>(null);
  const [snapshotTab, setSnapshotTab] = useState<"accounting" | "receipt">("accounting");
  const [printingSnapshot, setPrintingSnapshot] = useState(false);

  const snapshotReceiptPayload = useMemo(() => {
    if (!selectedSnapshot) return null;
    const matchedSale = state.sales.find(
      (s) =>
        s.id === selectedSnapshot.internalId ||
        s.receiptNo === selectedSnapshot.internalId ||
        s.receiptNo === selectedSnapshot.invoiceNo,
    );
    return buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: matchedSale
        ? {
            ...matchedSale,
            receiptNo: selectedSnapshot.invoiceNo,
          }
        : {
            id: selectedSnapshot.internalId,
            receiptNo: selectedSnapshot.invoiceNo,
            createdAt: selectedSnapshot.date,
            timeLabel: selectedSnapshot.date,
            customerName: selectedSnapshot.customerName,
            method: selectedSnapshot.method || "Cash",
            items: selectedSnapshot.lines.map((l) => ({
              name: l.description,
              qty: l.quantity,
              price: l.quantity > 0 ? round2(l.lineTotal / l.quantity) : l.lineTotal,
            })),
            subtotal: selectedSnapshot.total,
            discountAmount: 0,
            total: selectedSnapshot.total,
          },
      snapshot: {
        receiptPresentation: selectedSnapshot.receiptPresentation,
        invoiceTitle: selectedSnapshot.invoiceTitle,
        countryCode: selectedSnapshot.countryCode,
        currencyCode: selectedSnapshot.currencyCode,
        vatableSales: selectedSnapshot.vatableSales,
        vatExemptSales: selectedSnapshot.vatExemptSales,
        zeroRatedSales: selectedSnapshot.zeroRatedSales,
        outputVat: selectedSnapshot.outputVat,
        percentageTax3: selectedSnapshot.percentageTax3,
        stateTax: selectedSnapshot.stateTax,
        localTax: selectedSnapshot.localTax,
        taxStatus: selectedSnapshot.taxStatus,
        eightPercentIncomeTaxOption: selectedSnapshot.eightPercentIncomeTaxOption,
      },
      activeProfile,
      shopFallback: {
        shopName: state.shopName || "My Shop",
        logoUrl: state.businessLogoUrl,
        address: state.address,
        useRegisteredAddress: state.useRegisteredAddress,
        customAddress: state.customAddress,
        tin: state.tin,
        phone: state.userPhone,
        email: state.userEmail,
        footer: state.receiptFooter || state.receiptSettings.footer,
        currencyCode: state.currencyCode,
        showVat: state.showVatOnReceipt,
      },
    });
  }, [selectedSnapshot, state, activeProfile]);

  const variant = activeProfile
    ? resolveCountryPackVariant(activeProfile.countryCode, activeProfile.taxStatus, activeProfile)
    : null;

  const filteredInvoices = frozenInvoices.filter((inv) => {
    if (dateFrom && inv.date < dateFrom) return false;
    if (dateTo && inv.date > dateTo) return false;
    if (statusFilter !== "all" && inv.status.toLowerCase() !== statusFilter.toLowerCase()) {
      return false;
    }
    return true;
  });

  const report = activeProfile
    ? buildBookReport(selectedBook, {
        sales,
        purchases,
        expenses,
        journals,
        profile: activeProfile,
        frozenInvoices: selectedBook === "sales_journal" ? filteredInvoices : frozenInvoices,
      })
    : null;

  const pagination = usePagination(report?.rows ?? [], 20);

  if (query.isLoading || !query.data || !activeProfile || !variant || !report) {
    return <ShopLoadingState label="Compiling books of accounts..." />;
  }

  const books: { key: BookKey; label: string }[] = [
    { key: "sales_journal", label: "Sales Journal" },
    { key: "purchase_journal", label: "Purchase Journal" },
    { key: "cash_receipts", label: "Cash Receipts" },
    { key: "cash_disbursements", label: "Cash Disbursements" },
    { key: "general_journal", label: "General Journal" },
    { key: "general_ledger", label: "General Ledger" },
    { key: "ar_subsidiary", label: "AR Subsidiary" },
    { key: "ap_subsidiary", label: "AP Subsidiary" },
  ];

  const isSalesJournal = selectedBook === "sales_journal";
  const currencyCode = report.currencyCode ?? activePack.currencyCode;
  const formatCellMoney = (amount: number, rowCurrency?: string) =>
    isSalesJournal ? formatTaxCurrency(amount, rowCurrency ?? currencyCode) : formatPhp(amount);
  const rowOffset = pagination.start > 0 ? pagination.start - 1 : 0;

  async function handleExport(kind: "csv" | "json" | "print") {
    if (!query.data || !state.businessId || !report) return;
    if (kind === "csv") {
      downloadFile(
        `${report.key}-${new Date().toISOString().slice(0, 10)}.csv`,
        bookReportToCsv(report),
        "text/csv;charset=utf-8",
      );
      try {
        await logDocumentEvent(state.businessId, "EXPORT", "tax_books", report.key, {
          format: "csv",
        });
      } catch {
        // Non-blocking if audit RPC unavailable
      }
      toast.success(`${report.title} CSV exported.`);
    } else if (kind === "json") {
      downloadFile(
        `${report.key}-${new Date().toISOString().slice(0, 10)}.json`,
        bookReportToJson(report),
        "application/json",
      );
      toast.success(`${report.title} JSON exported.`);
    } else {
      await printHtmlDocument(bookReportToPrintableHtml(report, query.data.profile));
      try {
        await logDocumentEvent(state.businessId, "PRINT", "tax_books", report.key, {
          format: "html",
        });
      } catch {
        // Non-blocking
      }
    }
  }

  function handleFindProblems() {
    if (!activeProfile || !variant) return;
    const found = analyzeSalesJournalProblems({
      invoices: frozenInvoices,
      profile: activeProfile,
      variant,
    });
    setProblems(found);
  }

  const invoiceById = new Map(filteredInvoices.map((inv) => [inv.id, inv]));
  const distinctStatuses = Array.from(new Set(frozenInvoices.map((i) => i.status)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {books.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => {
              setSelectedBook(b.key);
              setProblems(null);
              pagination.resetPage();
            }}
            className={cn(
              "h-9 rounded-full px-3.5 text-xs font-bold transition",
              selectedBook === b.key
                ? "bg-pill-active text-pill-active-foreground shadow-sm"
                : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
            )}
          >
            {b.label}
          </button>
        ))}
      </div>

      {isSalesJournal && <StatusChangeNotice banner={statusBanner} />}

      <GroupCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <p className="text-sm font-bold text-foreground">{report.title}</p>
            <p className="text-xs text-muted-foreground">
              {isSalesJournal
                ? `${variant.salesJournal.subtitle} · ${report.rows.length} entries`
                : `Generated (${activePack.timezone}): ${formatTimestampInTimezone(activePack.timezone)} · ${report.rows.length} entries`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isSalesJournal && (
              <button
                type="button"
                onClick={handleFindProblems}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3.5 text-xs font-bold text-foreground hover:bg-amber-500/20"
              >
                <SearchCheck className="size-3.5 text-amber-600" /> Find problems
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
            >
              <Download className="size-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => void handleExport("json")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
            >
              <FileCode2 className="size-3.5" /> JSON
            </button>
            <button
              type="button"
              onClick={() => void handleExport("print")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground"
            >
              <Printer className="size-3.5" /> Print book
            </button>
          </div>
        </div>

        {isSalesJournal && (
          <div className="flex flex-wrap items-end gap-3 border-b border-border bg-muted/20 px-4 py-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground">From</label>
              <input
                type="date"
                aria-label="Sales journal from date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-xl border border-border bg-input-bg px-2.5 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground">To</label>
              <input
                type="date"
                aria-label="Sales journal to date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-xl border border-border bg-input-bg px-2.5 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground">
                Status
              </label>
              <select
                aria-label="Sales journal status filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
              >
                <option value="all">All statuses</option>
                {(distinctStatuses.length > 0
                  ? distinctStatuses
                  : ["Paid", "Pay later", "Refunded", "Voided"]
                ).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            {(dateFrom || dateTo || statusFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  setStatusFilter("all");
                  pagination.resetPage();
                }}
                className="h-9 rounded-full border border-border bg-card px-3 text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        {isSalesJournal && problems !== null && (
          <div className="border-b border-border bg-muted/30 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-foreground">
                {problems.length === 0
                  ? "No Sales Journal issues found"
                  : `${problems.length} issue(s) flagged in Sales Journal`}
                {frozenInvoices.length !== filteredInvoices.length
                  ? ` · Checked all ${frozenInvoices.length} invoices across all dates`
                  : ""}
              </p>
              <button
                type="button"
                onClick={() => setProblems(null)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                Dismiss
              </button>
            </div>
            {problems.length === 0 ? (
              <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-4 shrink-0" />
                Zero-net invoices, sequence gaps/duplicates, mixed number formats, and required tax
                IDs all look clean.
              </p>
            ) : (
              <div className="space-y-1.5">
                {problems.map((p) => (
                  <div
                    key={p.code}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-xs",
                      p.severity === "error"
                        ? "border-destructive/35 bg-destructive/10"
                        : "border-amber-500/35 bg-amber-500/10",
                    )}
                  >
                    <p className="font-bold text-foreground">{p.title}</p>
                    <p className="text-muted-foreground">{p.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/45 text-muted-foreground">
              <tr>
                {report.columns.map((c, idx) => {
                  const colMeta = report.columnMeta?.[idx];
                  const isMoneyCol = colMeta?.kind === "money";
                  return (
                    <th
                      key={c}
                      className={cn(
                        "whitespace-nowrap px-3.5 py-2.5 font-bold",
                        isMoneyCol && "text-right",
                      )}
                    >
                      {c}
                    </th>
                  );
                })}
                {isSalesJournal && <th className="hidden">Internal ID</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={report.columns.length + (isSalesJournal ? 1 : 0)}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    No records available for {report.title}.
                  </td>
                </tr>
              ) : (
                pagination.items.map((row, idx) => {
                  const realIndex = rowOffset + idx;
                  const meta = report.rowMeta?.[realIndex];
                  const matchedInvoice = meta ? invoiceById.get(meta.invoiceId) : undefined;
                  return (
                    <tr
                      key={meta?.invoiceId ?? realIndex}
                      data-internal-id={meta?.internalId}
                      className="hover:bg-muted/20"
                    >
                      {report.columns.map((c, cIdx) => {
                        const val = row[c];
                        const isNum = typeof val === "number";
                        const colMeta = report.columnMeta?.[cIdx];
                        if (isSalesJournal && colMeta?.kind === "invoiceLink" && matchedInvoice) {
                          return (
                            <td key={c} className="whitespace-nowrap px-3.5 py-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedSnapshot(matchedInvoice)}
                                className="inline-flex items-center gap-1.5 font-mono font-semibold text-primary hover:underline"
                                title="View original receipt snapshot"
                              >
                                <Receipt className="size-3.5 shrink-0" />
                                <span>{String(val ?? "—")}</span>
                              </button>
                            </td>
                          );
                        }
                        if (isSalesJournal && colMeta?.kind === "status") {
                          const st = String(val ?? "");
                          return (
                            <td key={c} className="whitespace-nowrap px-3.5 py-2.5">
                              <StatusPill
                                tone={
                                  st === "Paid"
                                    ? "green"
                                    : st === "Refunded" || st === "Voided"
                                      ? "red"
                                      : "amber"
                                }
                              >
                                {st}
                              </StatusPill>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={c}
                            className={cn(
                              "whitespace-nowrap px-3.5 py-2.5",
                              isNum && "text-right font-mono tabular-nums",
                            )}
                          >
                            {isNum ? formatCellMoney(val, meta?.currencyCode) : String(val ?? "—")}
                          </td>
                        );
                      })}
                      {isSalesJournal && (
                        <td className="hidden font-mono">{meta?.internalId ?? "—"}</td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {isSalesJournal && report.rows.length > 0 && Object.keys(report.totals).length > 0 && (
              <tfoot className="border-t-2 border-border bg-muted/40 font-bold text-foreground">
                <tr>
                  {report.columns.map((c, idx) => {
                    if (c in report.totals) {
                      return (
                        <td
                          key={c}
                          className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums"
                        >
                          {formatCellMoney(report.totals[c])}
                        </td>
                      );
                    }
                    if (idx === 0) {
                      return (
                        <td key={c} className="whitespace-nowrap px-3.5 py-2.5">
                          Totals
                        </td>
                      );
                    }
                    return <td key={c} className="whitespace-nowrap px-3.5 py-2.5" />;
                  })}
                  <td className="hidden" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <TablePagination
          total={pagination.total}
          page={pagination.page}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </GroupCard>

      {/* Receipt Snapshot Modal */}
      {selectedSnapshot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Receipt snapshot ${selectedSnapshot.invoiceNo}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <GroupCard className="w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {selectedSnapshot.invoiceTitle} · Original Receipt Snapshot
                </p>
                <p className="mt-0.5 font-mono text-lg font-extrabold text-foreground">
                  {selectedSnapshot.invoiceNo}
                </p>
                <p className="text-xs text-muted-foreground">
                  Date: {selectedSnapshot.date} · Customer: {selectedSnapshot.customerName}
                  {selectedSnapshot.customerTaxId
                    ? ` · ${variant.taxIdLabel}: ${selectedSnapshot.customerTaxId}`
                    : ""}
                  {selectedSnapshot.shipToState ? ` · State: ${selectedSnapshot.shipToState}` : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close receipt snapshot"
                onClick={() => setSelectedSnapshot(null)}
                className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <StatusPill tone="navy">
                  Pack: {getCountryPack(selectedSnapshot.countryCode).countryName}
                </StatusPill>
                <StatusPill tone="blue">Status: {selectedSnapshot.status}</StatusPill>
                <StatusPill tone="slate">
                  {selectedSnapshot.fromSnapshot ? "Frozen Snapshot" : "Derived Fallback"}
                </StatusPill>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSnapshotTab("accounting")}
                  className={cn(
                    "h-8 rounded-full px-3 text-xs font-semibold transition",
                    snapshotTab === "accounting"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  Tax lines
                </button>
                <button
                  type="button"
                  onClick={() => setSnapshotTab("receipt")}
                  className={cn(
                    "h-8 rounded-full px-3 text-xs font-semibold transition",
                    snapshotTab === "receipt"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  Receipt view
                </button>
                {snapshotReceiptPayload && (
                  <button
                    type="button"
                    disabled={printingSnapshot}
                    onClick={async () => {
                      setPrintingSnapshot(true);
                      try {
                        const res = await printThermalReceipt(
                          snapshotReceiptPayload,
                          state.receiptSettings,
                        );
                        toast.success(
                          res.mode === "system"
                            ? "Receipt opened for printing"
                            : `Printed on ${res.printerLabel ?? "thermal printer"}`,
                        );
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not print receipt.",
                        );
                      } finally {
                        setPrintingSnapshot(false);
                      }
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <Printer className="size-3.5" />
                    {printingSnapshot ? "Printing..." : "Print"}
                  </button>
                )}
              </div>
            </div>

            {snapshotTab === "receipt" && snapshotReceiptPayload ? (
              <div className="rounded-2xl bg-muted/30 p-4">
                <ReceiptPaperPreview payload={snapshotReceiptPayload} compact />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/45 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-bold">Item</th>
                        <th className="px-3 py-2 font-bold">Code</th>
                        <th className="px-3 py-2 text-right font-bold">Rate</th>
                        <th className="px-3 py-2 text-right font-bold">Net</th>
                        <th className="px-3 py-2 text-right font-bold">Tax</th>
                        <th className="px-3 py-2 text-right font-bold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedSnapshot.lines.map((line) => (
                        <tr key={line.lineId}>
                          <td className="px-3 py-2">
                            {line.description} × {line.quantity}
                          </td>
                          <td className="px-3 py-2 font-mono">{line.taxCode}</td>
                          <td className="px-3 py-2 text-right font-mono">{line.rate}%</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatTaxCurrency(
                              line.taxableBase + line.exemptAmount + line.zeroRatedAmount,
                              selectedSnapshot.currencyCode,
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatTaxCurrency(line.taxAmount, selectedSnapshot.currencyCode)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold">
                            {formatTaxCurrency(line.lineTotal, selectedSnapshot.currencyCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-2 rounded-2xl bg-muted/30 p-3.5 text-xs tabular-nums sm:grid-cols-2">
                  {selectedSnapshot.countryCode === "US" ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Taxable sales</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatableSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Exempt / resale</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatExemptSales + selectedSnapshot.zeroRatedSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">State tax</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.stateTax,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Local tax</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.localTax,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Net / Taxable sales</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatableSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Exempt / Zero-rated</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatExemptSales + selectedSnapshot.zeroRatedSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Tax collected</span>
                        <span className="font-bold">
                          {formatTaxCurrency(
                            selectedSnapshot.outputVat + selectedSnapshot.percentageTax3,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between font-extrabold sm:col-span-2 border-t border-border pt-2">
                    <span>Invoice Total</span>
                    <span>
                      {formatTaxCurrency(selectedSnapshot.total, selectedSnapshot.currencyCode)}
                    </span>
                  </div>
                </div>
              </>
            )}

            <p className="text-[11px] font-mono text-muted-foreground">
              Support record ID: {selectedSnapshot.internalId}
            </p>
          </GroupCard>
        </div>
      )}
    </div>
  );
}

export function ReturnsAndPeriodsPanel() {
  const { state, formatPhp } = useShopStore();
  const qc = useQueryClient();
  const { query, activeProfile, activePack, frozenInvoices, sales, purchases } =
    useTaxHubDatasets();
  const canEdit = canManageTaxSettings(state.businessRole);

  const [periodStart, setPeriodStart] = useState(`${new Date().toISOString().slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));
  const [periodNote, setPeriodNote] = useState("Month-end tax close");
  const [busy, setBusy] = useState(false);

  const periodInvoices = useMemo(
    () =>
      frozenInvoices.filter(
        (inv) => !inv.isVoided && inv.date >= periodStart && inv.date <= periodEnd,
      ),
    [frozenInvoices, periodStart, periodEnd],
  );

  // US Sales Tax by State breakdown
  const usByState = useMemo(() => {
    const map = new Map<
      string,
      { state: string; taxable: number; exempt: number; stateTax: number; localTax: number }
    >();
    const defaultState = activeProfile?.us?.homeState || "UNASSIGNED";
    for (const inv of periodInvoices) {
      const stKey = inv.shipToState || defaultState;
      const cur = map.get(stKey) ?? {
        state: stKey,
        taxable: 0,
        exempt: 0,
        stateTax: 0,
        localTax: 0,
      };
      cur.taxable = round2(cur.taxable + inv.vatableSales);
      cur.exempt = round2(cur.exempt + inv.vatExemptSales + inv.zeroRatedSales);
      cur.stateTax = round2(cur.stateTax + inv.stateTax);
      cur.localTax = round2(cur.localTax + inv.localTax);
      map.set(stKey, cur);
    }
    return [...map.values()].sort((a, b) => a.state.localeCompare(b.state));
  }, [periodInvoices, activeProfile?.us?.homeState]);

  if (query.isLoading || !query.data || !activeProfile) {
    return <ShopLoadingState label="Computing return schedules..." />;
  }

  const countryCode = activeProfile.countryCode;
  const currencyCode = activePack.currencyCode;
  const periodPurchases = purchases.filter((p) => p.date >= periodStart && p.date <= periodEnd);

  const summary =
    countryCode === "PH"
      ? buildBirReturnSummary(
          `${periodStart} to ${periodEnd}`,
          activeProfile,
          sales,
          purchases,
          query.data.snapshots,
        )
      : null;

  async function handleClosePeriod() {
    if (!state.businessId) return;
    setBusy(true);
    try {
      await closeAccountingPeriodRecord(
        state.businessId,
        periodStart,
        periodEnd,
        periodNote,
        state.userEmail,
      );
      await qc.invalidateQueries({ queryKey: ["tax-workspace", state.businessId] });
      toast.success(`Accounting period ${periodStart} to ${periodEnd} locked.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not close accounting period.");
    } finally {
      setBusy(false);
    }
  }

  const sgStd = round2(periodInvoices.reduce((s, i) => s + i.vatableSales, 0));
  const sgZero = round2(periodInvoices.reduce((s, i) => s + i.zeroRatedSales, 0));
  const sgEx = round2(periodInvoices.reduce((s, i) => s + i.vatExemptSales, 0));
  const sgOut = round2(periodInvoices.reduce((s, i) => s + i.outputVat, 0));
  const sgIn = round2(periodPurchases.reduce((s, p) => s + p.inputVatAmount, 0));

  const xxNet = round2(periodInvoices.reduce((s, i) => s + i.netSales, 0));
  const xxOut = round2(periodInvoices.reduce((s, i) => s + i.outputVat, 0));
  const xxIn = round2(periodPurchases.reduce((s, p) => s + p.inputVatAmount, 0));

  return (
    <div className="space-y-4">
      {countryCode === "PH" && summary && (
        <div className="grid gap-4 md:grid-cols-2">
          <GroupCard className="p-5 space-y-3">
            <p className="text-sm font-bold text-foreground">
              {summary.taxStatus === "vat_registered"
                ? "BIR 2550Q — VAT Return Summary Data"
                : "BIR 2551Q — Percentage Tax Summary Data"}
            </p>
            {summary.taxStatus === "vat_registered" ? (
              <div className="space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">VATable Sales</span>
                  <span className="font-bold">{formatPhp(summary.vat2550Q.vatableSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Output VAT</span>
                  <span className="font-bold">{formatPhp(summary.vat2550Q.outputVat)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Zero-Rated Sales</span>
                  <span className="font-bold">{formatPhp(summary.vat2550Q.zeroRatedSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">VAT-Exempt Sales</span>
                  <span className="font-bold">{formatPhp(summary.vat2550Q.exemptSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Less: Input VAT</span>
                  <span className="font-bold">{formatPhp(summary.vat2550Q.inputVat)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
                  <span>Net VAT Payable</span>
                  <span>{formatPhp(summary.vat2550Q.netVatPayable)}</span>
                </div>
              </div>
            ) : activeProfile.eightPercentIncomeTaxOption ? (
              <div className="space-y-2 text-xs">
                <p className="text-muted-foreground">
                  The 8% flat income tax option is active. Percentage tax (Form 2551Q) is waived in
                  lieu of 8% income tax on gross sales/receipts.
                </p>
                <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold tabular-nums">
                  <span>Gross Sales Base</span>
                  <span>{formatPhp(summary.percentageTax2551Q.taxableGrossReceipts)}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Taxable Gross Receipts</span>
                  <span className="font-bold">
                    {formatPhp(summary.percentageTax2551Q.taxableGrossReceipts)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Percentage Tax Rate</span>
                  <span className="font-bold">{summary.percentageTax2551Q.ratePercent}%</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
                  <span>Estimated Percentage Tax Due</span>
                  <span>{formatPhp(summary.percentageTax2551Q.taxDue)}</span>
                </div>
              </div>
            )}
          </GroupCard>

          <GroupCard className="p-5 space-y-3">
            <p className="text-sm font-bold text-foreground">
              Expanded Withholding Tax (0619E / 1601EQ / Form 2307)
            </p>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Income Payments Subject to EWT</span>
                <span className="font-bold">
                  {formatPhp(summary.ewtRemittance.totalIncomePayments)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Tax Withheld</span>
                <span className="font-bold">
                  {formatPhp(summary.ewtRemittance.totalTaxWithheld)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Form 2307 Payee Certificates</span>
                <span className="font-bold">
                  {summary.ewtRemittance.form2307Certificates.length} payees
                </span>
              </div>
            </div>
            <ActionBar align="start">
              <button
                type="button"
                onClick={() => {
                  downloadFile(
                    `bir-return-summary-${periodEnd}.json`,
                    JSON.stringify(summary, null, 2),
                    "application/json",
                  );
                  toast.success("Return & Form 2307 dataset exported.");
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
              >
                <Download className="size-3.5" /> Export return &amp; 2307 JSON
              </button>
            </ActionBar>
          </GroupCard>
        </div>
      )}

      {countryCode === "SG" && (
        <GroupCard className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-foreground">IRAS GST F5 Return Data</p>
            <StatusPill tone="navy">UEN: {activeProfile.sg?.uen || "Not set"}</StatusPill>
          </div>
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 1: Standard-rated supplies (SR)</span>
              <span className="font-bold">{formatTaxCurrency(sgStd, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 2: Zero-rated supplies (ZR)</span>
              <span className="font-bold">{formatTaxCurrency(sgZero, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 3: Exempt supplies (ES)</span>
              <span className="font-bold">{formatTaxCurrency(sgEx, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 6: Output tax due</span>
              <span className="font-bold">{formatTaxCurrency(sgOut, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 7: Input tax &amp; refunds claimed</span>
              <span className="font-bold">{formatTaxCurrency(sgIn, currencyCode)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
              <span>Box 8: Net GST payable / (claimable)</span>
              <span>{formatTaxCurrency(round2(sgOut - sgIn), currencyCode)}</span>
            </div>
          </div>
          <ActionBar align="start">
            <button
              type="button"
              onClick={() => {
                downloadFile(
                  `sg-gst-f5-${periodEnd}.json`,
                  JSON.stringify(
                    {
                      period: `${periodStart} to ${periodEnd}`,
                      uen: activeProfile.sg?.uen,
                      gstRegistrationNumber: activeProfile.sg?.gstRegistrationNumber,
                      box1StandardRated: sgStd,
                      box2ZeroRated: sgZero,
                      box3Exempt: sgEx,
                      box6OutputTax: sgOut,
                      box7InputTax: sgIn,
                      box8NetGst: round2(sgOut - sgIn),
                    },
                    null,
                    2,
                  ),
                  "application/json",
                );
                toast.success("GST F5 return summary exported.");
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
            >
              <Download className="size-3.5" /> Export F5 JSON
            </button>
          </ActionBar>
        </GroupCard>
      )}

      {countryCode === "US" && (
        <GroupCard className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-foreground">
              Sales Tax Collected by State &amp; Local Area
            </p>
            <StatusPill tone="navy">EIN: {activeProfile.us?.ein || "Not set"}</StatusPill>
          </div>
          {usByState.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No sales recorded between {periodStart} and {periodEnd}.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/45 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-bold">State</th>
                    <th className="px-3 py-2 text-right font-bold">Taxable sales</th>
                    <th className="px-3 py-2 text-right font-bold">Exempt / resale</th>
                    <th className="px-3 py-2 text-right font-bold">State tax</th>
                    <th className="px-3 py-2 text-right font-bold">Local tax</th>
                    <th className="px-3 py-2 text-right font-bold">Total tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {usByState.map((row) => (
                    <tr key={row.state}>
                      <td className="px-3 py-2 font-mono font-bold">{row.state}</td>
                      <td className="px-3 py-2 text-right">
                        {formatTaxCurrency(row.taxable, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatTaxCurrency(row.exempt, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatTaxCurrency(row.stateTax, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatTaxCurrency(row.localTax, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">
                        {formatTaxCurrency(round2(row.stateTax + row.localTax), currencyCode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GroupCard>
      )}

      {countryCode !== "PH" && countryCode !== "SG" && countryCode !== "US" && (
        <GroupCard className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-foreground">
              VAT/GST Return Data ({activeProfile.other?.jurisdictionName || "Generic Jurisdiction"}
              )
            </p>
            <StatusPill tone="navy">
              VAT/GST no.: {activeProfile.other?.vatGstNumber || "Not set"}
            </StatusPill>
          </div>
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Net Sales</span>
              <span className="font-bold">{formatTaxCurrency(xxNet, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Output VAT/GST Collected</span>
              <span className="font-bold">{formatTaxCurrency(xxOut, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Input VAT/GST Credits</span>
              <span className="font-bold">{formatTaxCurrency(xxIn, currencyCode)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-extrabold">
              <span>Net Tax Payable</span>
              <span>{formatTaxCurrency(round2(xxOut - xxIn), currencyCode)}</span>
            </div>
          </div>
        </GroupCard>
      )}

      {/* Period Close & Lock */}
      <GroupCard className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-foreground">Accounting Period Close &amp; Lock</p>
            <p className="text-xs text-muted-foreground">
              Closed periods prevent retroactive tax setting changes and backdated postings.
            </p>
          </div>
          <Lock className="size-4 text-muted-foreground" />
        </div>
        {canEdit && (
          <div className="grid gap-2.5 sm:grid-cols-4">
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
            />
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
            />
            <input
              value={periodNote}
              onChange={(e) => setPeriodNote(e.target.value)}
              placeholder="Close notes"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
            />
            <PrimaryButton inline disabled={busy} onClick={() => void handleClosePeriod()}>
              Close &amp; lock period
            </PrimaryButton>
          </div>
        )}
        {query.data.periods.length > 0 && (
          <div className="divide-y divide-border rounded-2xl border border-border">
            {query.data.periods.map((p) => (
              <ListRow
                key={p.id}
                title={`${p.periodStart} to ${p.periodEnd}`}
                subtitle={`${p.notes || "Closed"} · ${p.manilaClosedAt || ""}`}
                trailing={<StatusPill tone="navy">{p.status.toUpperCase()}</StatusPill>}
              />
            ))}
          </div>
        )}
      </GroupCard>
    </div>
  );
}

export function ReliefSlspPanel() {
  const { state } = useShopStore();
  const { query, sales, purchases } = useTaxHubDatasets();
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));

  if (query.isLoading || !query.data) {
    return <ShopLoadingState label="Preparing RELIEF SLS/SLP datasets..." />;
  }

  const owner = {
    tin: query.data.profile.tin || state.tin || "000000000",
    registered_name: query.data.profile.legalEntityName || state.shopName || "BUSINESS",
    trade_name: state.shopName,
    address: query.data.profile.registeredAddress || state.address,
    rdo_code: query.data.profile.rdoCode || "",
  };

  const sls = buildSlsDat(
    owner,
    sales.map((s) => ({
      buyer_tin: s.customerTin,
      buyer_name: s.customerName,
      vatable_amount: s.vatableAmount,
      vat_amount: s.vatAmount,
      vat_exempt_amount: s.vatExemptAmount,
      zero_rated_amount: s.zeroRatedAmount,
    })),
    periodEnd,
  );

  const slp = buildSlpDat(
    owner,
    purchases.map((p) => ({
      supplier_tin: p.supplierTin,
      supplier_name: p.supplierName,
      vat_exempt_amount: p.exemptAmount,
      zero_rated_amount: p.zeroRatedAmount,
      other_goods_amount: p.vatableAmount,
      input_vat_amount: p.inputVatAmount,
    })),
    periodEnd,
  );

  return (
    <GroupCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">
            BIR RELIEF — Summary List of Sales (SLS) &amp; Purchases (SLP)
          </p>
          <p className="text-xs text-muted-foreground">
            Generates standard 9-digit-TIN grouped `.DAT` files. Counterparties without a valid
            9-digit TIN are excluded per RELIEF spec.
          </p>
        </div>
        <input
          type="date"
          value={periodEnd}
          onChange={(e) => setPeriodEnd(e.target.value)}
          className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-2">
          <p className="text-xs font-bold text-foreground">Summary List of Sales (SLS .DAT)</p>
          <p className="text-xs text-muted-foreground">
            Included buyers with valid TIN: <strong>{sls.buyers}</strong> · Skipped (missing TIN):{" "}
            <strong>{sls.skipped}</strong>
          </p>
          <button
            type="button"
            onClick={() => {
              downloadFile(`SLS-${periodEnd}.DAT`, sls.content, "text/plain;charset=utf-8");
              toast.success("Downloaded SLS .DAT file.");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground"
          >
            <FileSpreadsheet className="size-3.5" /> Download SLS .DAT
          </button>
        </div>

        <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-2">
          <p className="text-xs font-bold text-foreground">Summary List of Purchases (SLP .DAT)</p>
          <p className="text-xs text-muted-foreground">
            Included suppliers with valid TIN: <strong>{slp.suppliers}</strong> · Skipped (missing
            TIN): <strong>{slp.skipped}</strong>
          </p>
          <button
            type="button"
            onClick={() => {
              downloadFile(`SLP-${periodEnd}.DAT`, slp.content, "text/plain;charset=utf-8");
              toast.success("Downloaded SLP .DAT file.");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground"
          >
            <FileSpreadsheet className="size-3.5" /> Download SLP .DAT
          </button>
        </div>
      </div>
    </GroupCard>
  );
}

export function EisQueuePanel() {
  const { state } = useShopStore();
  const qc = useQueryClient();
  const { query, activeProfile } = useTaxHubDatasets();
  const [selectedPayload, setSelectedPayload] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (query.isLoading || !query.data || !activeProfile) {
    return <ShopLoadingState label="Loading e-invoicing queue..." />;
  }

  const isPh = activeProfile.countryCode === "PH";
  const isSg = activeProfile.countryCode === "SG";
  const gate = canTransmitLiveEis(activeProfile);
  const sgReady =
    isSg &&
    activeProfile.taxStatus === "gst_registered" &&
    Boolean(activeProfile.sg?.invoiceNow?.peppolId?.trim());
  const xxReady = !isPh && !isSg && Boolean(activeProfile.other?.optionalEInvoiceId?.trim());

  const panelTitle = isPh
    ? "BIR Electronic Invoicing (EIS) Transmission Queue"
    : isSg
      ? "InvoiceNow (Peppol) Transmission Queue"
      : "E-Invoice Transmission Queue";

  return (
    <div className="space-y-4">
      <GroupCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="size-4 text-primary" />
            <p className="text-sm font-bold text-foreground">{panelTitle}</p>
          </div>
          {isPh ? (
            <StatusPill tone={gate.ready ? "green" : "amber"}>
              {gate.ready ? "PTI Active · Queue Ready" : "Gated (Requires PTI & Flag)"}
            </StatusPill>
          ) : isSg ? (
            <StatusPill tone={sgReady ? "green" : "amber"}>
              {sgReady
                ? `Peppol: ${activeProfile.sg?.invoiceNow.status.toUpperCase()}`
                : "Peppol ID Required"}
            </StatusPill>
          ) : (
            <StatusPill tone={xxReady ? "green" : "slate"}>
              {xxReady ? `ID: ${activeProfile.other?.optionalEInvoiceId}` : "Optional Queue"}
            </StatusPill>
          )}
        </div>

        {isPh ? (
          <>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-1">
              <p className="font-bold text-foreground">
                RMC 98-2026 Compliance Notice (Target Deadline: 31 December 2026)
              </p>
              <p className="text-muted-foreground">
                • A <strong>Permit to Issue (PTI)</strong> Electronic Invoice is mandatory before
                issuing e-invoices; a CAS permit alone does not authorize EIS transmission.
              </p>
              <p className="text-muted-foreground">
                • EIS Certification follows within ~6 months of PTI. Electronic invoicing and
                electronic sales reporting are separate BIR obligations.
              </p>
              {query.data.hostedEisFlag.hosted_eis_provider_mode && (
                <p className="text-amber-700 dark:text-amber-300 font-semibold">
                  Hosted EIS Provider Mode (RMC 110-2026):{" "}
                  {query.data.hostedEisFlag.accreditation_status}
                </p>
              )}
            </div>

            {!gate.ready && gate.reason && (
              <p className="text-xs text-muted-foreground">
                <AlertTriangle className="mr-1 inline size-3.5 text-amber-600" />
                {gate.reason} Configure PTI and feature flags in <strong>Settings &gt; Tax</strong>.
              </p>
            )}
          </>
        ) : isSg ? (
          <p className="text-xs text-muted-foreground">
            Provider:{" "}
            <strong>{activeProfile.sg?.invoiceNow.providerName || "Not configured"}</strong> ·
            Peppol ID: <strong>{activeProfile.sg?.invoiceNow.peppolId || "Not set"}</strong> ·
            Status: <strong>{activeProfile.sg?.invoiceNow.status || "not_registered"}</strong>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            E-invoice ID: <strong>{activeProfile.other?.optionalEInvoiceId || "Not set"}</strong> ·
            Configure Access Point details in <strong>Settings &gt; Tax</strong>.
          </p>
        )}
      </GroupCard>

      <GroupCard>
        {query.data.eisTransmissions.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No e-invoice transmissions queued yet. Completed sales appear here when e-invoicing is
            enabled.
          </div>
        ) : (
          query.data.eisTransmissions.map((tx) => (
            <ListRow
              key={tx.id}
              title={`${tx.documentNumber} · ${tx.adapterKey}`}
              subtitle={`Attempts: ${tx.attemptCount}${tx.lastError ? ` · ${tx.lastError}` : ""}`}
              trailing={
                <div className="flex items-center gap-2">
                  <StatusPill
                    tone={
                      tx.status === "accepted"
                        ? "green"
                        : tx.status === "failed" || tx.status === "rejected"
                          ? "red"
                          : "amber"
                    }
                  >
                    {tx.status}
                  </StatusPill>
                  <button
                    type="button"
                    onClick={() => setSelectedPayload(JSON.stringify(tx.payloadJson, null, 2))}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    disabled={busyId === tx.id}
                    onClick={async () => {
                      if (!state.businessId) return;
                      setBusyId(tx.id);
                      try {
                        await retryEisTransmissionRecord(state.businessId, tx.id);
                        await qc.invalidateQueries({
                          queryKey: ["tax-workspace", state.businessId],
                        });
                        toast.info("Queued for e-invoice retry.");
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-semibold text-primary"
                  >
                    <RefreshCw className="size-3" /> Retry
                  </button>
                </div>
              }
            />
          ))
        )}
      </GroupCard>

      {selectedPayload && (
        <GroupCard className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold">E-Invoice JSON Payload Inspector</p>
            <button
              type="button"
              onClick={() => setSelectedPayload(null)}
              className="text-xs font-semibold text-primary"
            >
              Close
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-xl bg-muted/50 p-3 font-mono text-[11px] text-foreground">
            {selectedPayload}
          </pre>
        </GroupCard>
      )}
    </div>
  );
}

export function CasControlsAndDocsPanel() {
  const { state } = useShopStore();
  const { query, activeProfile, sales, purchases, expenses, journals } = useTaxHubDatasets();
  const [docSection, setDocSection] = useState<"manual" | "dictionary" | "reports" | "controls">(
    "manual",
  );

  if (query.isLoading || !query.data || !activeProfile) {
    return <ShopLoadingState label="Generating records documentation pack..." />;
  }

  const isPh = activeProfile.countryCode === "PH";
  const isUs = activeProfile.countryCode === "US";
  const pack = generateCasDocumentationPack(
    activeProfile,
    getCountryPack(activeProfile.countryCode),
  );

  const activeMarkdown =
    docSection === "manual"
      ? pack.userManualMarkdown
      : docSection === "dictionary"
        ? pack.dataDictionaryMarkdown
        : docSection === "reports"
          ? pack.booksAndReportsMarkdown
          : pack.systemControlsAndReleaseLogMarkdown;

  const packTitle = isPh
    ? "BIR CAS Controls, Void Log & Retention Backup"
    : isUs
      ? "Accountant Pack, Void Log & Retention Backup"
      : "Records Pack, Void Log & Retention Backup";

  return (
    <div className="space-y-4">
      <GroupCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" />
            <p className="text-sm font-bold text-foreground">{packTitle}</p>
          </div>
          <StatusPill tone="green">{getCountryPack(activeProfile.countryCode).timezone}</StatusPill>
        </div>
        <p className="text-xs text-muted-foreground">
          Posted records and snapshots are immutable (no hard deletes). Corrections require formal
          void/reversal entries preserving original sequential invoice numbers.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const bundle = {
                exportedAt: new Date().toISOString(),
                profile: query.data!.profile,
                snapshots: query.data!.snapshots,
                auditLogs: query.data!.auditLogs,
                voidLogs: query.data!.voidLogs,
                periods: query.data!.periods,
                salesCount: sales.length,
                purchasesCount: purchases.length,
                expensesCount: expenses.length,
                journalsCount: journals.length,
              };
              downloadFile(
                `tax-records-backup-${new Date().toISOString().slice(0, 10)}.json`,
                JSON.stringify(bundle, null, 2),
                "application/json",
              );
              toast.success("Records JSON backup downloaded.");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground"
          >
            <Archive className="size-3.5" />{" "}
            {isPh ? "Download Full CAS Backup (.json)" : "Download Records Backup (.json)"}
          </button>
          <button
            type="button"
            onClick={() => {
              const fullMd = [
                pack.userManualMarkdown,
                pack.dataDictionaryMarkdown,
                pack.booksAndReportsMarkdown,
                pack.systemControlsAndReleaseLogMarkdown,
              ].join("\n\n---\n\n");
              downloadFile(
                isPh ? "daraven-cas-documentation-pack.md" : "daraven-records-documentation.md",
                fullMd,
                "text/markdown",
              );
              toast.success("Documentation pack downloaded.");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
          >
            <BookOpen className="size-3.5" />{" "}
            {isPh ? "Download CAS Docs Pack (.md)" : "Download Records Docs (.md)"}
          </button>
        </div>
      </GroupCard>

      {/* Void Log */}
      <GroupCard>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ShieldAlert className="size-4 text-amber-600" />
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Sequential Numbering Void Log ({query.data.voidLogs.length})
          </p>
        </div>
        {query.data.voidLogs.length === 0 ? (
          <div className="p-5 text-xs text-muted-foreground">
            No voided sales or invoices recorded yet for {state.shopName || "this shop"}.
          </div>
        ) : (
          query.data.voidLogs.map((v) => (
            <ListRow
              key={v.id}
              title={`${v.documentType.toUpperCase()} #${v.documentNumber}`}
              subtitle={`Reason: ${v.voidReason} · Voided ${v.manilaVoidedAt}`}
              trailing={<StatusPill tone="red">VOIDED</StatusPill>}
            />
          ))
        )}
      </GroupCard>

      {/* Interactive Documentation Viewer */}
      <GroupCard className="p-5 space-y-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: "manual", label: "User Manual" },
            { id: "dictionary", label: "Data Dictionary" },
            { id: "reports", label: "Books & Reports List" },
            { id: "controls", label: "System Controls & Release Log" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDocSection(tab.id as typeof docSection)}
              className={cn(
                "h-9 rounded-full px-3.5 text-xs font-bold transition",
                docSection === tab.id
                  ? "bg-pill-active text-pill-active-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl border border-border bg-muted/35 p-4 font-mono text-xs text-foreground">
          {activeMarkdown}
        </pre>
      </GroupCard>
    </div>
  );
}

export function IafExportPanel() {
  const { query, activeProfile, frozenInvoices } = useTaxHubDatasets();
  const [periodStart, setPeriodStart] = useState(`${new Date().toISOString().slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));

  if (query.isLoading || !query.data || !activeProfile) {
    return <ShopLoadingState label="Preparing IRAS Audit File..." />;
  }

  const iaf = buildSgIafExport({
    profile: activeProfile,
    invoices: frozenInvoices,
    periodStart,
    periodEnd,
  });

  return (
    <GroupCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">IRAS Audit File (IAF) Export</p>
          <p className="text-xs text-muted-foreground">
            Exports Singapore GST supply transactions (`SR`, `ZR`, `ES`) in pipe-delimited IRAS
            Audit File layout.
          </p>
        </div>
        <StatusPill tone="navy">UEN: {activeProfile.sg?.uen || "Not set"}</StatusPill>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-muted-foreground">From</label>
          <input
            type="date"
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            className="mt-1 h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-muted-foreground">To</label>
          <input
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            className="mt-1 h-10 rounded-xl border border-border bg-input-bg px-3 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            downloadFile(iaf.filename, iaf.content, "text/plain;charset=utf-8");
            toast.success(`Downloaded ${iaf.filename} (${iaf.rowCount} rows).`);
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground"
        >
          <Download className="size-3.5" /> Download IAF ({iaf.rowCount} supplies)
        </button>
      </div>
    </GroupCard>
  );
}

export function ExemptionCertificatesPanel() {
  const navigate = useNavigate();
  const { state } = useShopStore();
  const { query } = useTaxHubDatasets();

  if (query.isLoading || !query.data) {
    return <ShopLoadingState label="Loading exemption and resale certificates..." />;
  }

  const certOverrides = query.data.overrides.filter(
    (o) => !o.isArchived && o.targetType === "customer",
  );

  return (
    <div className="space-y-4">
      <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="text-xs text-muted-foreground">
            Customer resale and tax-exemption certificates are managed in Tax settings under{" "}
            <strong>Overrides &amp; exemptions</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate({ to: "/settings", search: { tab: "tax" } })}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
        >
          Manage in Tax settings <ExternalLink className="size-3.5" />
        </button>
      </GroupCard>

      <GroupCard>
        {certOverrides.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No customer exemption or resale certificates on file yet.
          </div>
        ) : (
          certOverrides.map((ov) => {
            const cust = state.customers.find((c) => c.id === ov.targetId);
            return (
              <ListRow
                key={ov.id}
                title={cust?.name ?? ov.targetLabel ?? ov.targetId}
                subtitle={`Cert #: ${ov.exemptionCertificateNumber || "Not set"} · Reason: ${ov.reason}${ov.exemptionCertificateExpiry ? ` · Expires ${ov.exemptionCertificateExpiry}` : ""}`}
                trailing={<StatusPill tone="green">Active</StatusPill>}
              />
            );
          })
        )}
      </GroupCard>
    </div>
  );
}

export function Vendors1099Panel() {
  const { state } = useShopStore();
  const { query, activeProfile, activePack, purchases } = useTaxHubDatasets();

  if (query.isLoading || !query.data || !activeProfile) {
    return <ShopLoadingState label="Loading 1099 vendor totals..." />;
  }

  const byVendor = new Map<string, { name: string; w9OnFile: boolean; total: number }>();
  for (const p of purchases) {
    const sup = state.suppliers.find((s) => s.id === p.supplierId);
    const cur = byVendor.get(p.supplierName) ?? {
      name: p.supplierName,
      w9OnFile: Boolean(
        p.supplierTin ||
        sup?.contact?.toLowerCase().includes("w-9") ||
        sup?.contact?.toLowerCase().includes("ein"),
      ),
      total: 0,
    };
    cur.total = round2(cur.total + p.total);
    byVendor.set(p.supplierName, cur);
  }
  const vendors = [...byVendor.values()];

  return (
    <div className="space-y-4">
      <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-primary" />
          <p className="text-xs text-muted-foreground">
            1099 vendor tracking in Tax settings:{" "}
            <strong>{activeProfile.us?.track1099Vendors ? "Enabled" : "Disabled"}</strong>
          </p>
        </div>
        <StatusPill tone={activeProfile.us?.track1099Vendors ? "green" : "slate"}>
          {activeProfile.us?.track1099Vendors ? "W-9 tracking active" : "Tracking optional"}
        </StatusPill>
      </GroupCard>

      <GroupCard>
        {vendors.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No supplier payments recorded yet.
          </div>
        ) : (
          vendors.map((v) => (
            <ListRow
              key={v.name}
              title={v.name}
              subtitle={v.w9OnFile ? "W-9 / Tax ID on file" : "W-9 / Tax ID not recorded"}
              trailing={
                <span className="font-mono text-xs font-bold tabular-nums">
                  {formatTaxCurrency(v.total, activePack.currencyCode)}
                </span>
              }
            />
          ))
        )}
      </GroupCard>
    </div>
  );
}
