import { useEffect, useMemo, useState } from "react";
import { Ban, Copy, ExternalLink, Mail, Plus, Printer, Trash2, Wallet, X } from "lucide-react";
import { toast } from "sonner";

import { BirSchemaSetupNotice } from "@/components/bir-schema-setup-notice";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { copyRichEmailToClipboard } from "@/lib/email-clipboard";
import { buildBirSalesInvoiceGmailPayload } from "@/lib/gmail-document-payloads";
import { buildGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { printHtmlDocument } from "@/lib/print-frame";
import {
  buildA4SalesInvoiceHtml,
  buildThermalSalesInvoiceHtml,
  canShareOrEmailBirDocument,
  canVoidBirDocument,
  computeDueDate,
  computeUnifiedDocumentTotals,
  formatPhpAmount,
  getUnifiedStatusLabel,
  isAlreadyVoidedBirDocument,
  isMissingUnifiedBirSchemaError,
  roundBirMoney,
  type BusinessPrintProfile,
  type SalesDocumentStatus,
  type SalesTaxType,
  type UnifiedPaymentMethod,
  type UnifiedPaymentTerms,
  type UnifiedSalesDocument,
} from "@/lib/unified-sales";
import {
  issueSalesInvoiceRpc,
  listDocumentSeries,
  listUnifiedSalesDocuments,
  logDocumentReprintRpc,
  recordDocumentPaymentRpc,
  saveSalesInvoiceDraftRpc,
  voidSalesDocumentRpc,
} from "@/lib/unified-sales.service";

type SimpleCustomer = {
  id: string;
  name: string;
  tin?: string | null;
  address?: string | null;
};

type SimpleProduct = {
  id: string;
  name: string;
  price: number;
};

type DraftLine = {
  key: string;
  productId: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  taxType: SalesTaxType;
};

function makeEmptyLine(taxType: SalesTaxType): DraftLine {
  return {
    key: `l-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    productId: null,
    description: "",
    quantity: "1",
    unitPrice: "",
    taxType,
  };
}

export function UnifiedSalesInvoicePanel({
  businessId,
  businessName,
  registeredAddress,
  vatRegTin,
  isVatRegistered,
  customers,
  products,
  onUseClassicInvoices,
}: {
  businessId: string | null;
  businessName: string;
  registeredAddress?: string | null;
  vatRegTin?: string | null;
  isVatRegistered: boolean;
  customers: SimpleCustomer[];
  products: SimpleProduct[];
  onUseClassicInvoices?: () => void;
}) {
  const [docs, setDocs] = useState<UnifiedSalesDocument[]>([]);
  const [permitInfo, setPermitInfo] = useState<{
    permitNo: string | null;
    dateIssued: string | null;
    validUntil: string | null;
  }>({ permitNo: null, dateIssued: null, validUntil: null });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | SalesDocumentStatus>("ALL");

  // Modals
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | undefined>(undefined);
  const [payingDoc, setPayingDoc] = useState<UnifiedSalesDocument | null>(null);
  const [voidingDoc, setVoidingDoc] = useState<UnifiedSalesDocument | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UnifiedSalesDocument | null>(null);
  const [previewLayout, setPreviewLayout] = useState<"A4" | "80" | "58">("A4");

  // Builder state
  const [customerId, setCustomerId] = useState("");
  const [custName, setCustName] = useState("");
  const [custTin, setCustTin] = useState("");
  const [custAddress, setCustAddress] = useState("");
  const [custStyle, setCustStyle] = useState("");
  const [terms, setTerms] = useState<UnifiedPaymentTerms>("NET_15");
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() =>
    computeDueDate(new Date().toISOString().slice(0, 10), "NET_15"),
  );
  const [ewtEnabled, setEwtEnabled] = useState(false);
  const [ewtRate, setEwtRate] = useState<0.01 | 0.02>(0.02);
  const [discount, setDiscount] = useState("0");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    makeEmptyLine(isVatRegistered ? "VATABLE" : "VAT_EXEMPT"),
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Payment modal state
  const [payMethod, setPayMethod] = useState<UnifiedPaymentMethod>("BANK_TRANSFER");
  const [payAmount, setPayAmount] = useState("");
  const [payEwt, setPayEwt] = useState("0");
  const [payCertNo, setPayCertNo] = useState("");
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Void modal state
  const [voidReason, setVoidReason] = useState("");
  const [voidApprover, setVoidApprover] = useState("");

  // Email / Share modal state (finalized invoices only)
  const [sharingDoc, setSharingDoc] = useState<UnifiedSalesDocument | null>(null);
  const [shareEmail, setShareEmail] = useState("");

  async function refresh() {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [rows, series] = await Promise.all([
        listUnifiedSalesDocuments(businessId),
        listDocumentSeries(businessId),
      ]);
      setDocs(rows);
      const invSeries = series.find((s) => s.channel === "INVOICING") ?? series[0];
      setPermitInfo({
        permitNo: invSeries?.ptu_or_cas_permit_no ?? null,
        dateIssued: invSeries?.date_issued ?? null,
        validUntil: invSeries?.valid_until ?? null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load Sales Invoices.";
      setLoadError(message);
      if (!isMissingUnifiedBirSchemaError(err)) {
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  const today = new Date().toISOString().slice(0, 10);
  const thisMonth = today.slice(0, 7);

  const kpis = useMemo(() => {
    let unpaidAr = 0;
    let overdue = 0;
    let collectedMonth = 0;
    for (const d of docs) {
      if (d.status === "UNPAID" || d.status === "PARTIAL") {
        unpaidAr += d.balance_due;
        if (d.due_date && d.due_date < today) overdue += d.balance_due;
      }
      if (d.status !== "VOID") {
        for (const p of d.payments ?? []) {
          if (String(p.payment_date).slice(0, 7) === thisMonth) {
            collectedMonth += p.amount_applied;
          }
        }
      }
    }
    return {
      unpaidAr: roundBirMoney(unpaidAr),
      overdue: roundBirMoney(overdue),
      collectedMonth: roundBirMoney(collectedMonth),
    };
  }, [docs, today, thisMonth]);

  const visibleDocs = useMemo(
    () => (filter === "ALL" ? docs : docs.filter((d) => d.status === filter)),
    [docs, filter],
  );

  const draftTotals = useMemo(
    () =>
      computeUnifiedDocumentTotals({
        lines: lines.map((l) => ({
          productId: l.productId,
          description: l.description,
          quantity: Number(l.quantity) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          taxType: l.taxType,
        })),
        isVatRegistered,
        discountAmount: Number(discount) || 0,
        ewtRate: ewtEnabled ? ewtRate : 0,
      }),
    [lines, isVatRegistered, discount, ewtEnabled, ewtRate],
  );

  const printProfile: BusinessPrintProfile = {
    businessName,
    registeredAddress,
    vatRegTin,
    isVatRegistered,
    permitNo: permitInfo.permitNo,
    permitDateIssued: permitInfo.dateIssued,
    permitValidUntil: permitInfo.validUntil,
  };

  function openNewBuilder() {
    const d = new Date().toISOString().slice(0, 10);
    setEditingDraftId(undefined);
    setCustomerId("");
    setCustName("");
    setCustTin("");
    setCustAddress("");
    setCustStyle("");
    setTerms("NET_15");
    setIssueDate(d);
    setDueDate(computeDueDate(d, "NET_15"));
    setEwtEnabled(false);
    setEwtRate(0.02);
    setDiscount("0");
    setNotes("");
    setLines([makeEmptyLine(isVatRegistered ? "VATABLE" : "VAT_EXEMPT")]);
    setBuilderOpen(true);
  }

  function openEditDraft(doc: UnifiedSalesDocument) {
    setEditingDraftId(doc.id);
    setCustomerId(doc.customer_id ?? "");
    setCustName(doc.customer_registered_name ?? "");
    setCustTin(doc.customer_tin ?? "");
    setCustAddress(doc.customer_address ?? "");
    setCustStyle(doc.customer_business_style ?? "");
    setTerms((doc.payment_terms as UnifiedPaymentTerms) || "NET_15");
    setIssueDate(doc.issue_date);
    setDueDate(doc.due_date ?? doc.issue_date);
    setEwtEnabled(doc.ewt_rate > 0);
    setEwtRate(doc.ewt_rate === 0.01 ? 0.01 : 0.02);
    setDiscount(String(doc.discount || 0));
    setNotes(doc.notes ?? "");
    setLines(
      (doc.items ?? []).length > 0
        ? (doc.items ?? []).map((it, i) => ({
            key: `ed-${i}`,
            productId: it.product_id,
            description: it.description,
            quantity: String(it.quantity),
            unitPrice: String(it.unit_price),
            taxType: it.tax_type,
          }))
        : [makeEmptyLine(isVatRegistered ? "VATABLE" : "VAT_EXEMPT")],
    );
    setBuilderOpen(true);
  }

  async function handleSaveOrIssue(mode: "DRAFT" | "ISSUE") {
    if (!businessId) return;
    if (draftTotals.items.length === 0) {
      toast.error("Add at least one item.");
      return;
    }
    if (mode === "ISSUE" && !custName.trim()) {
      toast.error("Customer registered name is required to issue an invoice.");
      return;
    }
    setSubmitting(true);
    try {
      const draftRes = await saveSalesInvoiceDraftRpc({
        businessId,
        salesDocumentId: editingDraftId,
        customerId: customerId || null,
        customerRegisteredName: custName.trim() || null,
        customerTin: custTin.trim() || null,
        customerAddress: custAddress.trim() || null,
        customerBusinessStyle: custStyle.trim() || null,
        issueDate,
        dueDate,
        paymentTerms: terms,
        subtotal: draftTotals.subtotal,
        discount: draftTotals.discount,
        vatableSales: draftTotals.vatableSales,
        vatExemptSales: draftTotals.vatExemptSales,
        zeroRatedSales: draftTotals.zeroRatedSales,
        vatAmount: draftTotals.vatAmount,
        ewtRate: draftTotals.ewtRate,
        ewtAmount: draftTotals.ewtAmount,
        totalAmount: draftTotals.totalAmount,
        notes: notes.trim() || null,
        items: draftTotals.items,
      });

      if (mode === "ISSUE") {
        const issued = await issueSalesInvoiceRpc(draftRes.sales_document_id);
        toast.success(`Issued Sales Invoice ${issued.document_number}`);
      } else {
        toast.success("Draft saved.");
      }
      setBuilderOpen(false);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save invoice.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPayment() {
    if (!payingDoc) return;
    const applied = Number(payAmount) || 0;
    const ewt = Number(payEwt) || 0;
    if (applied + ewt <= 0) {
      toast.error("Enter a payment amount greater than zero.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await recordDocumentPaymentRpc({
        salesDocumentId: payingDoc.id,
        paymentMethod: payMethod,
        paymentDate: payDate,
        amountApplied: applied,
        ewtWithheldAmount: ewt,
        ewtCertificateNo: payCertNo.trim() || null,
      });
      toast.success(`Recorded payment ${res.payment_reference_no}`);
      setPayingDoc(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record payment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoid() {
    if (!voidingDoc) return;
    if (!canVoidBirDocument(voidingDoc)) {
      toast.error("Only finalized, non-voided Sales Invoices can be voided.");
      return;
    }
    if (!voidReason.trim()) {
      toast.error("Please enter a reason to void this invoice.");
      return;
    }
    if (!voidApprover.trim()) {
      toast.error("Enter the approving supervisor or owner name for the BIR audit log.");
      return;
    }
    setSubmitting(true);
    try {
      await voidSalesDocumentRpc(voidingDoc.id, voidReason, voidApprover);
      toast.success(
        `Voided ${voidingDoc.document_number || "invoice"}. Stock and ledger reversed.`,
      );
      setVoidingDoc(null);
      setVoidReason("");
      setVoidApprover("");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not void invoice.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePrint(doc: UnifiedSalesDocument, layout: "A4" | "80" | "58") {
    let nextReprintCount = doc.reprint_count;
    if (doc.document_number && doc.status !== "DRAFT") {
      try {
        const res = await logDocumentReprintRpc(doc.id);
        nextReprintCount = res.reprint_count;
        setDocs((prev) =>
          prev.map((row) =>
            row.id === doc.id ? { ...row, reprint_count: nextReprintCount } : row,
          ),
        );
      } catch {
        // Still allow preview print even if logging hits a transient error.
      }
    }
    const isReprint = nextReprintCount > 1;
    const html =
      layout === "A4"
        ? buildA4SalesInvoiceHtml(doc, printProfile, { isReprint })
        : buildThermalSalesInvoiceHtml(doc, printProfile, {
            widthMm: layout === "58" ? 58 : 80,
            isReprint,
          });
    printHtmlDocument(html);
  }

  const statusTabs: Array<"ALL" | SalesDocumentStatus> = [
    "ALL",
    "DRAFT",
    "UNPAID",
    "PARTIAL",
    "PAID",
    "VOID",
  ];

  const schemaMissing = Boolean(loadError && isMissingUnifiedBirSchemaError(loadError));

  if (schemaMissing) {
    return (
      <BirSchemaSetupNotice
        context="invoices"
        onRetry={() => void refresh()}
        onUseClassicInvoices={onUseClassicInvoices}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <GroupCard className="p-4">
          <div className="text-xs text-muted-foreground">Total Unpaid AR</div>
          <div className="mt-1 text-2xl font-bold text-foreground tabular-nums">
            {formatPhpAmount(kpis.unpaidAr)}
          </div>
        </GroupCard>
        <GroupCard className="p-4">
          <div className="text-xs text-muted-foreground">Overdue Invoices</div>
          <div className="mt-1 text-2xl font-bold text-destructive tabular-nums">
            {formatPhpAmount(kpis.overdue)}
          </div>
        </GroupCard>
        <GroupCard className="p-4">
          <div className="text-xs text-muted-foreground">Collected This Month</div>
          <div className="mt-1 text-2xl font-bold text-success tabular-nums">
            {formatPhpAmount(kpis.collectedMonth)}
          </div>
        </GroupCard>
      </div>

      {/* Filter tabs + Create button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-muted p-1 overflow-x-auto">
          {statusTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                filter === tab
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab === "ALL" ? "All" : getUnifiedStatusLabel(tab)}
            </button>
          ))}
        </div>

        <PrimaryButton type="button" onClick={openNewBuilder} className="min-h-[44px] shrink-0">
          <Plus className="h-4 w-4" />
          Create Invoice
        </PrimaryButton>
      </div>

      <GroupCard className="divide-y divide-border overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-muted-foreground">Loading Sales Invoices...</div>
        ) : loadError ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-foreground">
              Could not load BIR Sales Invoices.
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">{loadError}</p>
            <PrimaryButton type="button" onClick={() => void refresh()} className="min-h-[44px]">
              Retry
            </PrimaryButton>
          </div>
        ) : visibleDocs.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-muted-foreground">No Sales Invoices in this view yet.</p>
            <PrimaryButton type="button" onClick={openNewBuilder} className="min-h-[44px]">
              Create First Invoice
            </PrimaryButton>
          </div>
        ) : (
          visibleDocs.map((doc) => {
            const isOverdue =
              (doc.status === "UNPAID" || doc.status === "PARTIAL") &&
              Boolean(doc.due_date && doc.due_date < today);
            return (
              <div
                key={doc.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <span className="font-semibold text-foreground tabular-nums">
                      {doc.document_number || "Draft"}
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-foreground truncate">
                      {doc.customer_registered_name || "Walk-in"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {doc.channel === "POS" ? "POS" : "Invoice"} ·{" "}
                    {getUnifiedStatusLabel(doc.status)}
                    {isOverdue ? " (Overdue)" : ""} · {doc.issue_date}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <div className="text-right mr-2">
                    <div className="text-sm font-semibold text-foreground tabular-nums">
                      {formatPhpAmount(doc.total_amount)}
                    </div>
                    {doc.balance_due > 0 && doc.status !== "VOID" ? (
                      <div className="text-xs text-muted-foreground tabular-nums">
                        Due {formatPhpAmount(doc.balance_due)}
                      </div>
                    ) : null}
                  </div>

                  {doc.status === "DRAFT" ? (
                    <button
                      type="button"
                      onClick={() => openEditDraft(doc)}
                      className="min-h-[40px] rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Edit Draft
                    </button>
                  ) : null}

                  {doc.status === "UNPAID" || doc.status === "PARTIAL" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingDoc(doc);
                        setPayAmount(
                          String(roundBirMoney(Math.max(0, doc.balance_due - doc.ewt_amount))),
                        );
                        setPayEwt(String(doc.ewt_amount || 0));
                        setPayCertNo("");
                        setPayMethod("BANK_TRANSFER");
                        setPayDate(today);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Record Payment
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => {
                      setPreviewDoc(doc);
                      setPreviewLayout(doc.channel === "POS" ? "80" : "A4");
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Preview
                  </button>

                  <button
                    type="button"
                    disabled={!canShareOrEmailBirDocument(doc)}
                    title={
                      canShareOrEmailBirDocument(doc)
                        ? "Email or share finalized Sales Invoice"
                        : "Finalize invoice before emailing or sharing"
                    }
                    onClick={() => {
                      if (!canShareOrEmailBirDocument(doc)) return;
                      setSharingDoc(doc);
                      setShareEmail("");
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Share
                  </button>

                  {canVoidBirDocument(doc) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setVoidingDoc(doc);
                        setVoidReason("");
                        setVoidApprover("");
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-destructive hover:bg-muted"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Void
                    </button>
                  ) : isAlreadyVoidedBirDocument(doc) ? (
                    <span className="text-xs text-muted-foreground">
                      Locked · Voided{doc.void_reason ? `: ${doc.void_reason}` : ""}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </GroupCard>

      {/* Builder Modal */}
      {builderOpen ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-foreground">
                {editingDraftId ? "Edit Draft Invoice" : "New Sales Invoice"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setBuilderOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Pick saved customer
                </span>
                <select
                  value={customerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCustomerId(id);
                    const c = customers.find((x) => x.id === id);
                    if (c) {
                      setCustName(c.name);
                      setCustTin(c.tin ?? "");
                      setCustAddress(c.address ?? "");
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="">Type manually or choose customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Registered Name *</span>
                <input
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Customer TIN</span>
                <input
                  value={custTin}
                  onChange={(e) => setCustTin(e.target.value)}
                  placeholder="000-000-000-000"
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Address</span>
                <input
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Business Style</span>
                <input
                  value={custStyle}
                  onChange={(e) => setCustStyle(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Payment Terms</span>
                <select
                  value={terms}
                  onChange={(e) => {
                    const next = e.target.value as UnifiedPaymentTerms;
                    setTerms(next);
                    setDueDate(computeDueDate(issueDate, next));
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="DUE_ON_RECEIPT">Due on Receipt</option>
                  <option value="NET_15">Net 15 Days</option>
                  <option value="NET_30">Net 30 Days</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Due Date</span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground">Items</span>
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      makeEmptyLine(isVatRegistered ? "VATABLE" : "VAT_EXEMPT"),
                    ])
                  }
                  className="text-xs font-semibold text-primary hover:underline min-h-[36px] px-2"
                >
                  + Add Item
                </button>
              </div>
              {lines.map((line, idx) => (
                <div key={line.key} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    list="bir-invoice-products"
                    placeholder="Item description"
                    value={line.description}
                    onChange={(e) => {
                      const val = e.target.value;
                      const prod = products.find((p) => p.name === val);
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                description: val,
                                productId: prod?.id ?? l.productId,
                                unitPrice: prod ? String(prod.price) : l.unitPrice,
                              }
                            : l,
                        ),
                      );
                    }}
                    className="col-span-12 sm:col-span-5 min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Qty"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                    className="col-span-3 sm:col-span-2 min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-2 text-sm text-foreground tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Price"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, unitPrice: e.target.value } : l)),
                      )
                    }
                    className="col-span-4 sm:col-span-2 min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-2 text-sm text-foreground tabular-nums"
                  />
                  <select
                    value={line.taxType}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, taxType: e.target.value as SalesTaxType } : l,
                        ),
                      )
                    }
                    className="col-span-3 sm:col-span-2 min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-1.5 text-xs text-foreground"
                  >
                    <option value="VATABLE">V (12%)</option>
                    <option value="VAT_EXEMPT">VE</option>
                    <option value="ZERO_RATED">Z</option>
                  </select>
                  <button
                    type="button"
                    aria-label="Remove item"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 sm:col-span-1 min-h-[44px] flex items-center justify-center rounded-xl text-muted-foreground hover:text-destructive disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <datalist id="bir-invoice-products">
                {products.map((p) => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <label className="flex items-center gap-2 text-sm text-foreground min-h-[44px]">
                <input
                  type="checkbox"
                  checked={ewtEnabled}
                  onChange={(e) => setEwtEnabled(e.target.checked)}
                  className="h-4 w-4"
                />
                Apply Withholding Tax (EWT)
              </label>
              {ewtEnabled ? (
                <div className="flex items-center gap-1 rounded-xl bg-muted p-1">
                  <button
                    type="button"
                    onClick={() => setEwtRate(0.01)}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                      ewtRate === 0.01
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    1%
                  </button>
                  <button
                    type="button"
                    onClick={() => setEwtRate(0.02)}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                      ewtRate === 0.02
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    2%
                  </button>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl bg-muted p-3.5 text-sm space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">VATable Sales</span>
                <span>{formatPhpAmount(draftTotals.vatableSales)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">12% VAT</span>
                <span>{formatPhpAmount(draftTotals.vatAmount)}</span>
              </div>
              {draftTotals.ewtAmount > 0 ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Less EWT ({ewtRate * 100}%)</span>
                  <span>-{formatPhpAmount(draftTotals.ewtAmount)}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-bold text-foreground border-t border-border pt-1.5 mt-1">
                <span>Net Payable</span>
                <span>{formatPhpAmount(draftTotals.netPayable)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveOrIssue("DRAFT")}
                className="min-h-[48px] rounded-xl border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted"
              >
                Save Draft
              </button>
              <PrimaryButton
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveOrIssue("ISSUE")}
                className="min-h-[48px] justify-center"
              >
                Issue Invoice
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}

      {/* Record Payment Modal */}
      {payingDoc ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-foreground">
                Record Payment · {payingDoc.document_number}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPayingDoc(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              Remaining balance: {formatPhpAmount(payingDoc.balance_due)}
            </p>
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Payment method</span>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as UnifiedPaymentMethod)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="EWALLET">E-Wallet</option>
                  <option value="CARD">Card</option>
                  <option value="CHECK">Check</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Amount received (PHP)
                </span>
                <input
                  type="number"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">EWT withheld</span>
                  <input
                    type="number"
                    step="0.01"
                    value={payEwt}
                    onChange={(e) => setPayEwt(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Form 2307 #</span>
                  <input
                    value={payCertNo}
                    onChange={(e) => setPayCertNo(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Payment date</span>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums"
                />
              </label>
            </div>
            <PrimaryButton
              type="button"
              disabled={submitting}
              onClick={() => void handleRecordPayment()}
              className="w-full min-h-[48px] justify-center"
            >
              Confirm Payment
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      {/* Void Reason Modal */}
      {voidingDoc ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-card border border-border p-5 space-y-4">
            <h2 className="text-lg font-bold text-foreground">Void {voidingDoc.document_number}</h2>
            <p className="text-xs text-muted-foreground">
              Finalized invoices cannot be deleted. Voiding restores inventory and posts a reversing
              ledger entry.
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Approved by (Owner / Supervisor)
              </span>
              <input
                value={voidApprover}
                onChange={(e) => setVoidApprover(e.target.value)}
                placeholder="e.g. Maria Santos (Manager)"
                className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Reason (required)</span>
              <input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Wrong customer details"
                className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVoidingDoc(null)}
                className="min-h-[48px] rounded-xl border border-border bg-card text-sm font-semibold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleVoid()}
                className="min-h-[48px] rounded-xl bg-destructive text-sm font-semibold text-destructive-foreground"
              >
                Void Invoice
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Email / Share Finalized Invoice Modal */}
      {sharingDoc && canShareOrEmailBirDocument(sharingDoc)
        ? (() => {
            const payload = buildBirSalesInvoiceGmailPayload({
              doc: sharingDoc,
              printProfile,
              recipientEmail: shareEmail,
            });
            const gmailUrl = buildGmailWebComposeUrl({
              to: shareEmail.trim(),
              subject: payload.subject,
              body: payload.bodyText,
            });
            return (
              <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
                <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-card border border-border p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-foreground">
                        Share {sharingDoc.document_number}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Finalized BIR Sales Invoice · {getUnifiedStatusLabel(sharingDoc.status)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Close share dialog"
                      onClick={() => setSharingDoc(null)}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-muted"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Customer email (optional)
                    </span>
                    <input
                      type="email"
                      value={shareEmail}
                      onChange={(e) => setShareEmail(e.target.value)}
                      placeholder="billing@customer.com"
                      className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await copyRichEmailToClipboard(
                          payload.bodyHtml ?? "",
                          payload.bodyText,
                        );
                        if (res === "failed") {
                          toast.error("Could not copy invoice email to clipboard.");
                        } else {
                          toast.success("Copied BIR Sales Invoice email to clipboard.");
                        }
                      }}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted"
                    >
                      <Copy className="h-4 w-4" />
                      Copy invoice email
                    </button>
                    <a
                      href={gmailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground hover:opacity-90"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Open in Gmail
                    </a>
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {/* Dual Template Preview Modal */}
      {previewDoc ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-3xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-card border border-border overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div className="flex items-center gap-1 rounded-xl bg-muted p-1">
                {(["A4", "80", "58"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPreviewLayout(mode)}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                      previewLayout === mode
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    {mode === "A4" ? "A4 PDF" : `${mode}mm Thermal`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <PrimaryButton
                  type="button"
                  onClick={() => void handlePrint(previewDoc, previewLayout)}
                  className="min-h-[40px]"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </PrimaryButton>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreviewDoc(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-muted p-3 overflow-auto min-h-[420px]">
              <iframe
                title="Sales Invoice Preview"
                sandbox="allow-same-origin"
                className="w-full h-[540px] rounded-xl bg-white border border-border"
                srcDoc={
                  previewLayout === "A4"
                    ? buildA4SalesInvoiceHtml(previewDoc, printProfile)
                    : buildThermalSalesInvoiceHtml(previewDoc, printProfile, {
                        widthMm: previewLayout === "58" ? 58 : 80,
                      })
                }
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
