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

import { InlineStatus, LedgerRow, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import { ActionBar, ShopLoadingState } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { logDocumentEvent } from "@/lib/audit";
import { usePagination } from "@/lib/pagination";
import { canManageTaxSettings } from "@/lib/permissions";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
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
import { UsSalesTaxSummaryReport } from "@/components/tax/us-sales-tax-report";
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
      className="flex items-start gap-2.5 rounded-lg border border-border border-l-2 border-l-amber-600/70 bg-card px-4 py-3 text-xs text-foreground"
    >
      <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span className="font-medium">{banner.message}</span>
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
          billingInvoices: state.invoices.filter((inv) => inv.status !== "Quotation"),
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
      channel: inv.channel ?? (/^INV-/i.test(inv.invoiceNo) ? "Invoice" : "POS"),
      paidAmount: inv.paidAmount,
    }));

    const isInputTaxActive =
      activeProfile?.taxStatus === "vat_registered" ||
      activeProfile?.taxStatus === "gst_registered";
    const inputRate = Number(
      activeProfile?.countryCode === "XX"
        ? (activeProfile.other?.rateTable?.standard ?? 10)
        : (activePack.statutoryConfig.standardRate ?? 0),
    );

    const poPurchases: BookPurchaseRecord[] = state.purchaseOrders.map((po) => {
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
        supplierTin:
          sup?.tin ||
          sup?.contact?.match(/(?:TIN|UEN|EIN|VAT|GST)[:\s]*([A-Z0-9-]+)/i)?.[1] ||
          null,
        status: po.status,
        vatableAmount: net,
        inputVatAmount: inputVat,
        exemptAmount: 0,
        zeroRatedAmount: 0,
        withholdingAmount: 0,
        total: po.total,
      };
    });

    const apPurchases: BookPurchaseRecord[] = state.bills.map((b) => {
      const sup = b.supplierId ? state.suppliers.find((x) => x.id === b.supplierId) : undefined;
      const gross = Number(b.grossAmount ?? b.amount);
      const hasEwt = Boolean(b.subjectToEwt);
      const net = hasEwt
        ? Number(b.taxBaseAmount ?? gross)
        : isInputTaxActive && inputRate > 0
          ? round2(gross / (1 + inputRate / 100))
          : round2(gross);
      const inputVat = hasEwt
        ? Number(b.inputVatAmount ?? 0)
        : isInputTaxActive && inputRate > 0
          ? round2(gross - net)
          : 0;
      return {
        id: b.id,
        reference: `AP-${b.id.slice(0, 6).toUpperCase()}`,
        date: (b.paidAt || b.rawDueDate || new Date().toISOString()).slice(0, 10),
        supplierId: b.supplierId ?? null,
        supplierName: b.supplierName,
        supplierTin: b.supplierTin || sup?.tin || null,
        status: b.status,
        vatableAmount: net,
        inputVatAmount: inputVat,
        exemptAmount: 0,
        zeroRatedAmount: 0,
        withholdingAmount: Number(b.ewtAmount ?? 0),
        total: gross,
      };
    });

    const purchases: BookPurchaseRecord[] = [...poPurchases, ...apPurchases];

    const expenses: BookExpenseRecord[] = state.expenses.map((e) => ({
      id: e.id,
      date: (e.createdAt || e.date || new Date().toISOString()).slice(0, 10),
      reference: `EXP-${e.id.slice(0, 6).toUpperCase()}`,
      title: e.title,
      category: e.category,
      paidWith: e.paidWith,
      amount: e.amount,
      withholdingAmount: Number(e.ewtAmount ?? 0),
    }));

    // Combine persisted journal rows with derived summary postings when journals haven't synced yet
    let journals: BookJournalRow[] = query.data?.journalRows ?? [];
    if (journals.length === 0) {
      journals = sales.flatMap((s) => {
        if (s.status === "Refunded" || s.status === "Voided" || s.status === "Void") return [];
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
    state.invoices,
    state.bills,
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
    const serialLookupById = new Map(
      state.serials.filter((s) => s.id && s.serialNumber).map((s) => [s.id, s.serialNumber]),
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
            createdAt: selectedSnapshot.computedAt || selectedSnapshot.date,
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
      serialLookupById,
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
        timezone: state.timezone,
        showVat: state.showVatOnReceipt,
        countryCode: resolvePackCountryCode(state.country || "PH"),
        taxStatus: state.taxStatus || undefined,
        vatRegistered: state.vatRegistered,
        eightPercentIncomeTaxOption: activeProfile?.eightPercentIncomeTaxOption,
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
      <SegmentedBar
        value={selectedBook}
        onChange={(next) => {
          setSelectedBook(next);
          setProblems(null);
          pagination.resetPage();
        }}
        options={books.map((b) => ({ id: b.key, label: b.label }))}
      />

      {isSalesJournal && <StatusChangeNotice banner={statusBanner} />}

      <LedgerSurface>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">{report.title}</h3>
            <span className="block text-xs text-muted-foreground">
              {isSalesJournal
                ? `${variant.salesJournal.subtitle} · ${report.rows.length} entries`
                : `Generated (${activePack.timezone}): ${formatTimestampInTimezone(activePack.timezone)} · ${report.rows.length} entries`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {isSalesJournal && (
              <button
                type="button"
                onClick={handleFindProblems}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-background px-3 text-xs font-medium text-amber-700 hover:bg-muted dark:text-amber-400"
              >
                <SearchCheck className="size-3.5" /> Find problems
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              <Download className="size-3.5 text-muted-foreground" /> CSV
            </button>
            <button
              type="button"
              onClick={() => void handleExport("json")}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              <FileCode2 className="size-3.5 text-muted-foreground" /> JSON
            </button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleExport("print")}
              className="h-8 rounded-lg px-3 text-xs font-semibold"
            >
              <Printer className="mr-1.5 size-3.5" /> Print book
            </Button>
          </div>
        </div>

        {isSalesJournal && (
          <div className="flex flex-wrap items-end gap-3 border-b border-border bg-muted/20 px-4 py-3 text-xs">
            <div>
              <label className="block text-xs font-medium text-muted-foreground">From</label>
              <input
                type="date"
                aria-label="Sales journal from date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-lg border border-border bg-input-bg px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">To</label>
              <input
                type="date"
                aria-label="Sales journal to date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-lg border border-border bg-input-bg px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">Status</label>
              <select
                aria-label="Sales journal status filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  pagination.resetPage();
                }}
                className="mt-1 h-9 rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        {isSalesJournal && problems !== null && (
          <div className="space-y-2 border-b border-border bg-muted/20 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {problems.length === 0
                  ? "No Sales Journal issues found"
                  : `${problems.length} issue(s) flagged in Sales Journal`}
                {frozenInvoices.length !== filteredInvoices.length
                  ? ` · Checked all ${frozenInvoices.length} invoices across all dates`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => setProblems(null)}
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Dismiss
              </button>
            </div>
            {problems.length === 0 ? (
              <span className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4 shrink-0" />
                Zero-net invoices, sequence gaps/duplicates, mixed number formats, and required tax
                IDs all look clean.
              </span>
            ) : (
              <div className="space-y-1.5">
                {problems.map((p) => (
                  <div
                    key={p.code}
                    className={cn(
                      "rounded-lg border border-border border-l-2 bg-card px-3 py-2 text-xs",
                      p.severity === "error" ? "border-l-destructive" : "border-l-amber-600/70",
                    )}
                  >
                    <span className="block font-semibold text-foreground">{p.title}</span>
                    <span className="block text-muted-foreground">{p.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Mobile (< 768px): Thumb-friendly stacked cards, zero horizontal scrolling */}
        <div className="divide-y divide-border md:hidden">
          {report.rows.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              No records available for {report.title}.
            </div>
          ) : (
            pagination.items.map((row, idx) => {
              const realIndex = rowOffset + idx;
              const meta = report.rowMeta?.[realIndex];
              const matchedInvoice = meta ? invoiceById.get(meta.invoiceId) : undefined;
              const docCol =
                report.columns.find(
                  (_, cIdx) => report.columnMeta?.[cIdx]?.kind === "invoiceLink",
                ) ??
                report.columns.find((c) => /invoice|doc|ref|number/i.test(c)) ??
                report.columns[1] ??
                report.columns[0];
              const dateCol = report.columns.find((c) => /date/i.test(c)) ?? report.columns[0];
              const totalCol =
                report.columns.find((c) => /^total$/i.test(c)) ??
                report.columns.find((_, cIdx) => report.columnMeta?.[cIdx]?.kind === "money");
              const statusCol =
                report.columns.find((_, cIdx) => report.columnMeta?.[cIdx]?.kind === "status") ??
                report.columns.find((c) => /status/i.test(c));
              const customerCol = report.columns.find((c) =>
                /customer|supplier|payee|account/i.test(c),
              );
              const channelCol = report.columns.find((c) => /channel|source|type/i.test(c));
              const methodCol = report.columns.find((c) => /method|payment/i.test(c));
              const statusVal = statusCol ? String(row[statusCol] ?? "") : "";
              const totalVal = totalCol ? row[totalCol] : undefined;
              const docVal = docCol ? String(row[docCol] ?? "—") : "—";

              return (
                <div
                  key={meta?.invoiceId ?? realIndex}
                  onClick={
                    isSalesJournal && matchedInvoice
                      ? () => setSelectedSnapshot(matchedInvoice)
                      : undefined
                  }
                  className={cn(
                    "space-y-2 p-4",
                    isSalesJournal && matchedInvoice && "cursor-pointer active:bg-muted/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-sm font-semibold text-foreground">
                          {docVal}
                        </span>
                        {channelCol && row[channelCol] ? (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-primary">
                            {String(row[channelCol])}
                          </span>
                        ) : null}
                      </div>
                      {customerCol && row[customerCol] ? (
                        <p className="mt-0.5 truncate text-xs font-medium text-foreground">
                          {String(row[customerCol])}
                        </p>
                      ) : null}
                    </div>
                    {totalCol && typeof totalVal === "number" ? (
                      <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-foreground">
                        {formatCellMoney(totalVal, meta?.currencyCode)}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {dateCol && row[dateCol] ? <span>{String(row[dateCol])}</span> : null}
                      {methodCol && row[methodCol] ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{String(row[methodCol])}</span>
                        </>
                      ) : null}
                    </div>
                    {statusVal ? (
                      <InlineStatus
                        tone={
                          statusVal === "Paid"
                            ? "nominal"
                            : statusVal === "Refunded" || statusVal === "Voided"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {statusVal}
                      </InlineStatus>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop (>= 768px): Structured accounting table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                {report.columns.map((c, idx) => {
                  const colMeta = report.columnMeta?.[idx];
                  const isMoneyCol = colMeta?.kind === "money";
                  return (
                    <th
                      key={c}
                      className={cn(
                        "whitespace-nowrap px-3.5 py-2.5 font-medium",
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
                      className="hover:bg-muted/30"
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
                                {String(val ?? "—")}
                              </button>
                            </td>
                          );
                        }
                        if (isSalesJournal && colMeta?.kind === "status") {
                          const st = String(val ?? "");
                          return (
                            <td key={c} className="whitespace-nowrap px-3.5 py-2.5">
                              <InlineStatus
                                tone={
                                  st === "Paid"
                                    ? "nominal"
                                    : st === "Refunded" || st === "Voided"
                                      ? "danger"
                                      : "warning"
                                }
                              >
                                {st}
                              </InlineStatus>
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
              <tfoot className="border-t border-border bg-muted/40 font-semibold text-foreground">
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
      </LedgerSurface>

      {/* Receipt Snapshot Modal */}
      {selectedSnapshot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Receipt snapshot ${selectedSnapshot.invoiceNo}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <LedgerSurface className="max-h-[92dvh] w-full max-w-2xl space-y-4 overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div className="min-w-0">
                <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {selectedSnapshot.invoiceTitle} · Original Receipt Snapshot
                </span>
                <h2 className="mt-0.5 font-mono text-lg font-semibold text-foreground">
                  {selectedSnapshot.invoiceNo}
                </h2>
                <span className="block text-xs text-muted-foreground">
                  Date: {selectedSnapshot.date} · Customer: {selectedSnapshot.customerName}
                  {selectedSnapshot.customerTaxId
                    ? ` · ${variant.taxIdLabel}: ${selectedSnapshot.customerTaxId}`
                    : ""}
                  {selectedSnapshot.shipToState ? ` · State: ${selectedSnapshot.shipToState}` : ""}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedSnapshot(null)}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Pack: {getCountryPack(selectedSnapshot.countryCode).countryName}</span>
                <span>·</span>
                <InlineStatus
                  tone={
                    selectedSnapshot.status === "Paid"
                      ? "nominal"
                      : selectedSnapshot.status === "Refunded" ||
                          selectedSnapshot.status === "Voided"
                        ? "danger"
                        : "warning"
                  }
                >
                  {selectedSnapshot.status}
                </InlineStatus>
                <span>·</span>
                <span>
                  {selectedSnapshot.fromSnapshot ? "Frozen Snapshot" : "Derived Fallback"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedBar
                  value={snapshotTab}
                  onChange={setSnapshotTab}
                  options={[
                    { id: "accounting", label: "Tax lines" },
                    { id: "receipt", label: "Receipt view" },
                  ]}
                />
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
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <Printer className="size-3.5" />
                    {printingSnapshot ? "Printing..." : "Print"}
                  </button>
                )}
              </div>
            </div>

            {snapshotTab === "receipt" && snapshotReceiptPayload ? (
              <div className="border-t border-border pt-4">
                <ReceiptPaperPreview payload={snapshotReceiptPayload} compact />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Item</th>
                        <th className="px-3 py-2 font-medium">Code</th>
                        <th className="px-3 py-2 text-right font-medium">Rate</th>
                        <th className="px-3 py-2 text-right font-medium">Net</th>
                        <th className="px-3 py-2 text-right font-medium">Tax</th>
                        <th className="px-3 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedSnapshot.lines.map((line) => (
                        <tr key={line.lineId}>
                          <td className="px-3 py-2">
                            {line.description} × {line.quantity}
                          </td>
                          <td className="px-3 py-2 font-mono">{line.taxCode}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {line.rate}%
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatTaxCurrency(
                              line.taxableBase + line.exemptAmount + line.zeroRatedAmount,
                              selectedSnapshot.currencyCode,
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatTaxCurrency(line.taxAmount, selectedSnapshot.currencyCode)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {formatTaxCurrency(line.lineTotal, selectedSnapshot.currencyCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-2 border-t border-border pt-3 text-xs tabular-nums sm:grid-cols-2">
                  {selectedSnapshot.countryCode === "US" ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Taxable sales</span>
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatableSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Exempt / resale</span>
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatExemptSales + selectedSnapshot.zeroRatedSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">State tax</span>
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.stateTax,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Local tax</span>
                        <span className="font-semibold">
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
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatableSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Exempt / Zero-rated</span>
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.vatExemptSales + selectedSnapshot.zeroRatedSales,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Tax collected</span>
                        <span className="font-semibold">
                          {formatTaxCurrency(
                            selectedSnapshot.outputVat + selectedSnapshot.percentageTax3,
                            selectedSnapshot.currencyCode,
                          )}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between border-t border-border pt-2 font-semibold sm:col-span-2">
                    <span>Invoice Total</span>
                    <span>
                      {formatTaxCurrency(selectedSnapshot.total, selectedSnapshot.currencyCode)}
                    </span>
                  </div>
                </div>
              </>
            )}

            <span className="block font-mono text-xs text-muted-foreground">
              Support record ID: {selectedSnapshot.internalId}
            </span>
          </LedgerSurface>
        </div>
      )}
    </div>
  );
}

export function ReturnsAndPeriodsPanel() {
  const { state, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const qc = useQueryClient();
  const { query, activeProfile, activePack, frozenInvoices, sales, purchases } =
    useTaxHubDatasets();
  const hasRolePermission = canManageTaxSettings(state.businessRole);
  const canEdit = hasRolePermission && !isReadOnly;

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
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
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
          <LedgerSurface className="shop-navy-card space-y-3 p-5">
            <h3 className="text-sm font-semibold text-white">
              {summary.taxStatus === "vat_registered"
                ? "BIR 2550Q — VAT Return Summary Data"
                : "BIR 2551Q — Percentage Tax Summary Data"}
            </h3>
            {summary.taxStatus === "vat_registered" ? (
              <div className="space-y-1.5 text-xs tabular-nums text-white">
                <div className="flex justify-between">
                  <span className="text-white/75">VATable Sales</span>
                  <span className="font-semibold">{formatPhp(summary.vat2550Q.vatableSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">Output VAT</span>
                  <span className="font-semibold">{formatPhp(summary.vat2550Q.outputVat)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">Zero-Rated Sales</span>
                  <span className="font-semibold">
                    {formatPhp(summary.vat2550Q.zeroRatedSales)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">VAT-Exempt Sales</span>
                  <span className="font-semibold">{formatPhp(summary.vat2550Q.exemptSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">Less: Input VAT</span>
                  <span className="font-semibold">{formatPhp(summary.vat2550Q.inputVat)}</span>
                </div>
                <div className="flex justify-between border-t border-white/20 pt-2 text-sm font-semibold text-white">
                  <span>Net VAT Payable</span>
                  <span>{formatPhp(summary.vat2550Q.netVatPayable)}</span>
                </div>
              </div>
            ) : activeProfile.eightPercentIncomeTaxOption ? (
              <div className="space-y-2 text-xs text-white">
                <span className="block text-white/75">
                  The 8% flat income tax option is active. Percentage tax (Form 2551Q) is waived in
                  lieu of 8% income tax on gross sales/receipts.
                </span>
                <div className="flex justify-between border-t border-white/20 pt-2 text-sm font-semibold tabular-nums text-white">
                  <span>Gross Sales Base</span>
                  <span>{formatPhp(summary.percentageTax2551Q.taxableGrossReceipts)}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 text-xs tabular-nums text-white">
                <div className="flex justify-between">
                  <span className="text-white/75">Taxable Gross Receipts</span>
                  <span className="font-semibold">
                    {formatPhp(summary.percentageTax2551Q.taxableGrossReceipts)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/75">Percentage Tax Rate</span>
                  <span className="font-semibold">{summary.percentageTax2551Q.ratePercent}%</span>
                </div>
                <div className="flex justify-between border-t border-white/20 pt-2 text-sm font-semibold text-white">
                  <span>Estimated Percentage Tax Due</span>
                  <span>{formatPhp(summary.percentageTax2551Q.taxDue)}</span>
                </div>
              </div>
            )}
          </LedgerSurface>

          <LedgerSurface className="shop-navy-card space-y-3 p-5">
            <h3 className="text-sm font-semibold text-white">
              Expanded Withholding Tax (0619E / 1601EQ / Form 2307)
            </h3>
            <div className="space-y-1.5 text-xs tabular-nums text-white">
              <div className="flex justify-between">
                <span className="text-white/75">Total Income Payments Subject to EWT</span>
                <span className="font-semibold">
                  {formatPhp(summary.ewtRemittance.totalIncomePayments)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/75">Total Tax Withheld</span>
                <span className="font-semibold">
                  {formatPhp(summary.ewtRemittance.totalTaxWithheld)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/75">Form 2307 Payee Certificates</span>
                <span className="font-semibold">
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
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/25 bg-white/12 px-3.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <Download className="size-3.5 text-white/80" /> Export return &amp; 2307 JSON
              </button>
            </ActionBar>
          </LedgerSurface>
        </div>
      )}

      {countryCode === "SG" && (
        <LedgerSurface className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">IRAS GST F5 Return Data</h3>
            <span className="font-mono text-xs text-muted-foreground">
              UEN: {activeProfile.sg?.uen || "Not set"}
            </span>
          </div>
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 1: Standard-rated supplies (SR)</span>
              <span className="font-semibold">{formatTaxCurrency(sgStd, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 2: Zero-rated supplies (ZR)</span>
              <span className="font-semibold">{formatTaxCurrency(sgZero, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 3: Exempt supplies (ES)</span>
              <span className="font-semibold">{formatTaxCurrency(sgEx, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 6: Output tax due</span>
              <span className="font-semibold">{formatTaxCurrency(sgOut, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Box 7: Input tax &amp; refunds claimed</span>
              <span className="font-semibold">{formatTaxCurrency(sgIn, currencyCode)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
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
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <Download className="size-3.5 text-muted-foreground" /> Export F5 JSON
            </button>
          </ActionBar>
        </LedgerSurface>
      )}

      {countryCode === "US" && state.businessId && (
        <UsSalesTaxSummaryReport businessId={state.businessId} currencyCode={currencyCode} />
      )}

      {countryCode === "US" && (
        <LedgerSurface className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Sales Tax Collected by State &amp; Local Area
            </h3>
            <span className="font-mono text-xs text-muted-foreground">
              EIN: {activeProfile.us?.ein || "Not set"}
            </span>
          </div>
          {usByState.length === 0 ? (
            <span className="block text-xs text-muted-foreground">
              No sales recorded between {periodStart} and {periodEnd}.
            </span>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">State</th>
                    <th className="px-3 py-2 text-right font-medium">Taxable sales</th>
                    <th className="px-3 py-2 text-right font-medium">Exempt / resale</th>
                    <th className="px-3 py-2 text-right font-medium">State tax</th>
                    <th className="px-3 py-2 text-right font-medium">Local tax</th>
                    <th className="px-3 py-2 text-right font-medium">Total tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {usByState.map((row) => (
                    <tr key={row.state}>
                      <td className="px-3 py-2 font-mono font-semibold">{row.state}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatTaxCurrency(row.taxable, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatTaxCurrency(row.exempt, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatTaxCurrency(row.stateTax, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatTaxCurrency(row.localTax, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatTaxCurrency(round2(row.stateTax + row.localTax), currencyCode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </LedgerSurface>
      )}

      {countryCode !== "PH" && countryCode !== "SG" && countryCode !== "US" && (
        <LedgerSurface className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              VAT/GST Return Data ({activeProfile.other?.jurisdictionName || "Generic Jurisdiction"}
              )
            </h3>
            <span className="font-mono text-xs text-muted-foreground">
              VAT/GST no.: {activeProfile.other?.vatGstNumber || "Not set"}
            </span>
          </div>
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Net Sales</span>
              <span className="font-semibold">{formatTaxCurrency(xxNet, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Output VAT/GST Collected</span>
              <span className="font-semibold">{formatTaxCurrency(xxOut, currencyCode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Input VAT/GST Credits</span>
              <span className="font-semibold">{formatTaxCurrency(xxIn, currencyCode)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
              <span>Net Tax Payable</span>
              <span>{formatTaxCurrency(round2(xxOut - xxIn), currencyCode)}</span>
            </div>
          </div>
        </LedgerSurface>
      )}

      {/* Period Close & Lock */}
      <LedgerSurface className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            Accounting Period Close &amp; Lock
          </h3>
          <Lock className="size-4 text-muted-foreground" />
        </div>
        <ReadOnlyUpgradeNotice actionLabel="close and lock accounting periods" />
        {hasRolePermission && (
          <div className="grid gap-2.5 sm:grid-cols-4">
            <input
              type="date"
              disabled={busy || !canEdit}
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <input
              type="date"
              disabled={busy || !canEdit}
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <input
              disabled={busy || !canEdit}
              value={periodNote}
              onChange={(e) => setPeriodNote(e.target.value)}
              placeholder="Close notes"
              className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <Button
              type="button"
              disabled={busy || !canEdit}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => void handleClosePeriod()}
              className="h-9 rounded-lg px-3.5 text-xs font-semibold"
            >
              Close &amp; lock period
            </Button>
          </div>
        )}
        {query.data.periods.length > 0 && (
          <div className="divide-y divide-border rounded-lg border border-border">
            {query.data.periods.map((p) => (
              <LedgerRow
                key={p.id}
                title={`${p.periodStart} to ${p.periodEnd}`}
                subtitle={`${p.notes || "Closed"} · ${p.manilaClosedAt || ""}`}
                trailing={<InlineStatus tone="muted">{p.status.toUpperCase()}</InlineStatus>}
              />
            ))}
          </div>
        )}
      </LedgerSurface>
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
    <LedgerSurface className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          BIR RELIEF — Summary List of Sales (SLS) &amp; Purchases (SLP)
        </h3>
        <input
          type="date"
          value={periodEnd}
          onChange={(e) => setPeriodEnd(e.target.value)}
          className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </div>

      <div className="grid divide-y divide-border border-t border-border pt-4 sm:grid-cols-2 sm:gap-6 sm:divide-x sm:divide-y-0">
        <div className="space-y-2 pb-4 sm:pb-0 sm:pr-4">
          <h4 className="text-xs font-semibold text-foreground">
            Summary List of Sales (SLS .DAT)
          </h4>
          <span className="block text-xs text-muted-foreground tabular-nums">
            Valid TIN buyers: <strong className="text-foreground">{sls.buyers}</strong> · Skipped
            (missing TIN): <strong className="text-foreground">{sls.skipped}</strong>
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              downloadFile(`SLS-${periodEnd}.DAT`, sls.content, "text/plain;charset=utf-8");
              toast.success("Downloaded SLS .DAT file.");
            }}
            className="h-9 rounded-lg px-3.5 text-xs font-semibold"
          >
            <FileSpreadsheet className="mr-1.5 size-3.5" /> Download SLS .DAT
          </Button>
        </div>

        <div className="space-y-2 pt-4 sm:pl-6 sm:pt-0">
          <h4 className="text-xs font-semibold text-foreground">
            Summary List of Purchases (SLP .DAT)
          </h4>
          <span className="block text-xs text-muted-foreground tabular-nums">
            Valid TIN suppliers: <strong className="text-foreground">{slp.suppliers}</strong> ·
            Skipped (missing TIN): <strong className="text-foreground">{slp.skipped}</strong>
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              downloadFile(`SLP-${periodEnd}.DAT`, slp.content, "text/plain;charset=utf-8");
              toast.success("Downloaded SLP .DAT file.");
            }}
            className="h-9 rounded-lg px-3.5 text-xs font-semibold"
          >
            <FileSpreadsheet className="mr-1.5 size-3.5" /> Download SLP .DAT
          </Button>
        </div>
      </div>
    </LedgerSurface>
  );
}

export function EisQueuePanel() {
  const { state } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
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
      <ReadOnlyUpgradeNotice actionLabel="retry e-invoice transmissions" />
      <LedgerSurface className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="size-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">{panelTitle}</h3>
          </div>
          {isPh ? (
            <InlineStatus tone={gate.ready ? "nominal" : "warning"}>
              {gate.ready ? "PTI Active · Queue Ready" : "Gated (Requires PTI & Flag)"}
            </InlineStatus>
          ) : isSg ? (
            <InlineStatus tone={sgReady ? "nominal" : "warning"}>
              {sgReady
                ? `Peppol: ${activeProfile.sg?.invoiceNow.status.toUpperCase()}`
                : "Peppol ID Required"}
            </InlineStatus>
          ) : (
            <InlineStatus tone={xxReady ? "nominal" : "muted"}>
              {xxReady ? `ID: ${activeProfile.other?.optionalEInvoiceId}` : "Optional Queue"}
            </InlineStatus>
          )}
        </div>

        {isPh ? (
          <>
            <div className="space-y-1 border-l-2 border-amber-600/70 pl-3 text-xs">
              <span className="block font-semibold text-foreground">
                RMC 98-2026 Compliance Notice (Target Deadline: 31 December 2026)
              </span>
              <span className="block text-muted-foreground">
                • A <strong>Permit to Issue (PTI)</strong> Electronic Invoice is mandatory before
                issuing e-invoices; a CAS permit alone does not authorize EIS transmission.
              </span>
              <span className="block text-muted-foreground">
                • EIS Certification follows within ~6 months of PTI. Electronic invoicing and
                electronic sales reporting are separate BIR obligations.
              </span>
              {query.data.hostedEisFlag.hosted_eis_provider_mode && (
                <span className="block font-semibold text-amber-700 dark:text-amber-400">
                  Hosted EIS Provider Mode (RMC 110-2026):{" "}
                  {query.data.hostedEisFlag.accreditation_status}
                </span>
              )}
            </div>

            {!gate.ready && gate.reason && (
              <span className="block text-xs text-muted-foreground">
                <AlertTriangle className="mr-1 inline size-3.5 text-amber-600 dark:text-amber-400" />
                {gate.reason} Configure PTI and feature flags in <strong>Settings &gt; Tax</strong>.
              </span>
            )}
          </>
        ) : isSg ? (
          <span className="block text-xs text-muted-foreground">
            Provider:{" "}
            <strong className="text-foreground">
              {activeProfile.sg?.invoiceNow.providerName || "Not configured"}
            </strong>{" "}
            · Peppol ID:{" "}
            <strong className="text-foreground">
              {activeProfile.sg?.invoiceNow.peppolId || "Not set"}
            </strong>{" "}
            · Status:{" "}
            <strong className="text-foreground">
              {activeProfile.sg?.invoiceNow.status || "not_registered"}
            </strong>
          </span>
        ) : (
          <span className="block text-xs text-muted-foreground">
            E-invoice ID:{" "}
            <strong className="text-foreground">
              {activeProfile.other?.optionalEInvoiceId || "Not set"}
            </strong>{" "}
            · Configure Access Point details in <strong>Settings &gt; Tax</strong>.
          </span>
        )}
      </LedgerSurface>

      <LedgerSurface divided>
        {query.data.eisTransmissions.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No e-invoice transmissions queued yet. Completed sales appear here when e-invoicing is
            enabled.
          </div>
        ) : (
          query.data.eisTransmissions.map((tx) => (
            <LedgerRow
              key={tx.id}
              title={`${tx.documentNumber} · ${tx.adapterKey}`}
              subtitle={`Attempts: ${tx.attemptCount}${tx.lastError ? ` · ${tx.lastError}` : ""}`}
              trailing={
                <div className="flex items-center gap-2">
                  <InlineStatus
                    tone={
                      tx.status === "accepted"
                        ? "nominal"
                        : tx.status === "failed" || tx.status === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {tx.status}
                  </InlineStatus>
                  <button
                    type="button"
                    onClick={() => setSelectedPayload(JSON.stringify(tx.payloadJson, null, 2))}
                    className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    disabled={isReadOnly || busyId === tx.id}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={async () => {
                      if (!state.businessId || isReadOnly) return;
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
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-semibold text-primary hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw className="size-3" /> Retry
                  </button>
                </div>
              }
            />
          ))
        )}
      </LedgerSurface>

      {selectedPayload && (
        <LedgerSurface className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">E-Invoice JSON Payload Inspector</h3>
            <button
              type="button"
              onClick={() => setSelectedPayload(null)}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Close
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
            {selectedPayload}
          </pre>
        </LedgerSurface>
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
      <LedgerSurface className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-foreground">{packTitle}</h3>
          </div>
          <InlineStatus tone="nominal">
            {getCountryPack(activeProfile.countryCode).timezone}
          </InlineStatus>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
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
            className="h-9 rounded-lg px-3.5 text-xs font-semibold"
          >
            <Archive className="mr-1.5 size-3.5" />
            {isPh ? "Download Full CAS Backup (.json)" : "Download Records Backup (.json)"}
          </Button>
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
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <BookOpen className="size-3.5 text-muted-foreground" />
            {isPh ? "Download CAS Docs Pack (.md)" : "Download Records Docs (.md)"}
          </button>
        </div>
      </LedgerSurface>

      {/* Void Log */}
      <LedgerSurface divided>
        <div className="flex items-center gap-2 px-4 py-3">
          <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Sequential Numbering Void Log ({query.data.voidLogs.length})
          </h3>
        </div>
        {query.data.voidLogs.length === 0 ? (
          <div className="p-5 text-xs text-muted-foreground">
            No voided sales or invoices recorded yet for {state.shopName || "this shop"}.
          </div>
        ) : (
          query.data.voidLogs.map((v) => (
            <LedgerRow
              key={v.id}
              title={`${v.documentType.toUpperCase()} #${v.documentNumber}`}
              subtitle={`Reason: ${v.voidReason} · Voided ${v.manilaVoidedAt}`}
              trailing={<InlineStatus tone="danger">VOIDED</InlineStatus>}
            />
          ))
        )}
      </LedgerSurface>

      {/* Interactive Documentation Viewer */}
      <LedgerSurface className="space-y-3 p-5">
        <SegmentedBar
          value={docSection}
          onChange={setDocSection}
          options={[
            { id: "manual", label: "User Manual" },
            { id: "dictionary", label: "Data Dictionary" },
            { id: "reports", label: "Books & Reports List" },
            { id: "controls", label: "System Controls & Release Log" },
          ]}
        />
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/35 p-4 font-mono text-xs text-foreground">
          {activeMarkdown}
        </pre>
      </LedgerSurface>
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
    <LedgerSurface className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">IRAS Audit File (IAF) Export</h3>
        <span className="font-mono text-xs text-muted-foreground">
          UEN: {activeProfile.sg?.uen || "Not set"}
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-muted-foreground">From</label>
          <input
            type="date"
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            className="mt-1 h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground">To</label>
          <input
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            className="mt-1 h-9 rounded-lg border border-border bg-input-bg px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
        <Button
          type="button"
          onClick={() => {
            downloadFile(iaf.filename, iaf.content, "text/plain;charset=utf-8");
            toast.success(`Downloaded ${iaf.filename} (${iaf.rowCount} rows).`);
          }}
          className="h-9 rounded-lg px-4 text-xs font-semibold"
        >
          <Download className="mr-1.5 size-3.5" /> Download IAF ({iaf.rowCount} supplies)
        </Button>
      </div>
    </LedgerSurface>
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
      <LedgerSurface className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
          <span className="text-xs font-medium text-foreground">Exemption certificates</span>
        </div>
        <button
          type="button"
          onClick={() =>
            navigate({
              to: "/settings/store-tax" as never,
              search: { tab: "numbering" } as never,
            })
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
        >
          Manage in Tax settings <ExternalLink className="size-3.5 text-muted-foreground" />
        </button>
      </LedgerSurface>

      <LedgerSurface divided>
        {certOverrides.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No customer exemption or resale certificates on file yet.
          </div>
        ) : (
          certOverrides.map((ov) => {
            const cust = state.customers.find((c) => c.id === ov.targetId);
            return (
              <LedgerRow
                key={ov.id}
                title={cust?.name ?? ov.targetLabel ?? ov.targetId}
                subtitle={`Cert #: ${ov.exemptionCertificateNumber || "Not set"} · Reason: ${ov.reason}${ov.exemptionCertificateExpiry ? ` · Expires ${ov.exemptionCertificateExpiry}` : ""}`}
                trailing={<InlineStatus tone="nominal">Active</InlineStatus>}
              />
            );
          })
        )}
      </LedgerSurface>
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
      <LedgerSurface className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">
            1099 vendor tracking:{" "}
            <strong className="text-foreground">
              {activeProfile.us?.track1099Vendors ? "Enabled" : "Disabled"}
            </strong>
          </span>
        </div>
        <InlineStatus tone={activeProfile.us?.track1099Vendors ? "nominal" : "muted"}>
          {activeProfile.us?.track1099Vendors ? "W-9 tracking active" : "Tracking optional"}
        </InlineStatus>
      </LedgerSurface>

      <LedgerSurface divided>
        {vendors.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No supplier payments recorded yet.
          </div>
        ) : (
          vendors.map((v) => (
            <LedgerRow
              key={v.name}
              title={v.name}
              subtitle={v.w9OnFile ? "W-9 / Tax ID on file" : "W-9 / Tax ID not recorded"}
              trailing={
                <span className="font-mono text-xs font-semibold tabular-nums">
                  {formatTaxCurrency(v.total, activePack.currencyCode)}
                </span>
              }
            />
          ))
        )}
      </LedgerSurface>
    </div>
  );
}
