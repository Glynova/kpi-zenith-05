import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRightCircle,
  Ban,
  FileText,
  Mail,
  Package,
  Plus,
  Printer,
  Scale,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerRow, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import { GmailComposeDialog } from "@/components/gmail/gmail-compose-dialog";
import { GmailWebDraftLink } from "@/components/gmail/gmail-web-draft-link";
import {
  BackHeader,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  ShopLogoBadge,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { PhCwtCollectionModal } from "@/components/tax/cwt-collection-modal";
import { usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import {
  computeInvoiceLineTotal,
  computeInvoiceSubtotal,
  EDITABLE_QUOTATION_STATUSES,
  getInvoiceStatusTone,
  getQuotationActionState,
  getQuotationStatusTone,
  isInvoiceOverdue,
  LEGACY_QUOTATION_ALERT_COPY,
  LEGACY_QUOTATION_REPAIR_BUTTON_LABEL,
  mergeShopPaymentMethods,
  normalizePaymentMethodName,
  resolveInvoiceCustomerDetails,
  roundInvoiceMoney,
  summarizeInvoiceItems,
  type CreateInvoiceStatus,
  type EditableQuotationStatus,
  type InvoiceLifecycleStatus,
  type InvoiceLineItem,
} from "@/lib/invoices";
import { buildInvoiceGmailPayload } from "@/lib/gmail-document-payloads";
import { printHtmlDocument } from "@/lib/print-frame";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type ShopInvoice } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  formatTaxIdEntriesForReceipt,
  resolveReceiptAddressLines,
} from "@/lib/tax/receipt-template";
import {
  calculatePhWithholdingBreakdown,
  formatPhTin,
  renderPhSalesInvoiceHtml,
  round2,
} from "@/lib/tax/withholding";
import {
  convertStockToUnit,
  formatSellingQty,
  getSellingUnitOptions,
  scaleUnitPrice,
  toBaseStockQty,
} from "@/lib/selling-units";
import { normalizeUnit } from "@/lib/units";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/invoices")({
  component: InvoicesPage,
});

type DraftInvoiceLine = {
  key: string;
  productId: string | null;
  name: string;
  qty: string;
  price: string;
  basePrice?: string;
  unit?: string;
  sku?: string;
  isCustom: boolean;
};

function makeEmptyCustomLine(index: number): DraftInvoiceLine {
  return {
    key: `line-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    productId: null,
    name: "",
    qty: "1",
    price: "",
    isCustom: true,
  };
}

function InvoicesPage() {
  const navigate = useNavigate();
  const {
    state,
    loading,
    createInvoice,
    markInvoicePaid,
    updateQuotationStatus,
    convertQuotationToInvoice,
    voidInvoice,
    addCustomPaymentMethod,
    formatPhp,
  } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { taxWorkspace, profile, isPhilippines, isCompanyVatRegistered, atcs } = usePhTaxConfig(
    state.businessId,
    state.country,
  );

  const [filter, setFilter] = useState<"all" | InvoiceLifecycleStatus>("all");
  const [openNew, setOpenNew] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<ShopInvoice | null>(null);
  const [collectingInvoice, setCollectingInvoice] = useState<ShopInvoice | null>(null);
  const [gmailInvoice, setGmailInvoice] = useState<ShopInvoice | null>(null);

  // New invoice draft state
  const [customerId, setCustomerId] = useState("");
  const [initialStatus, setInitialStatus] = useState<CreateInvoiceStatus>("Unpaid");
  const [draftLines, setDraftLines] = useState<DraftInvoiceLine[]>(() => [makeEmptyCustomLine(1)]);
  const [selectedCatalogId, setSelectedCatalogId] = useState("");
  const [note, setNote] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<string>("Cash");
  const [addingPaymentMethod, setAddingPaymentMethod] = useState(false);
  const [newPaymentMethodName, setNewPaymentMethodName] = useState("");
  const [savingPaymentMethod, setSavingPaymentMethod] = useState(false);
  const [showEstimatedCwt, setShowEstimatedCwt] = useState(false);
  const [estimatedCwtAtc, setEstimatedCwtAtc] = useState("WC160");
  const [busy, setBusy] = useState(false);

  // Detail modal action states (convert quotation & void)
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertStatus, setConvertStatus] = useState<"Unpaid" | "Paid">("Unpaid");
  const [convertMethod, setConvertMethod] = useState("Cash");
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [detailBusy, setDetailBusy] = useState(false);

  const activeAtcs = useMemo(
    () => atcs.filter((a) => a.isActive !== false && !a.isArchived),
    [atcs],
  );

  const availablePaymentMethods = useMemo(
    () => mergeShopPaymentMethods(state.paymentMethods),
    [state.paymentMethods],
  );

  const effectiveCustomerId = customerId || state.customers[0]?.id || "";
  const selectedCustomer = state.customers.find((c) => c.id === effectiveCustomerId);
  const effectiveCatalogId = selectedCatalogId || state.items[0]?.id || "";

  const parsedDraftSubtotal = useMemo(() => {
    return computeInvoiceSubtotal(
      draftLines.map((line) => ({
        qty: Math.max(0, Number(line.qty) || 0),
        price: Math.max(0, Number(line.price) || 0),
      })),
    );
  }, [draftLines]);

  const estimatedCwtPreview = useMemo(() => {
    const atc = activeAtcs.find((a) => a.atcCode === estimatedCwtAtc) ?? activeAtcs[0];
    return calculatePhWithholdingBreakdown({
      grossAmount: parsedDraftSubtotal,
      isVatRegistered: isCompanyVatRegistered,
      subjectToWithholding: isPhilippines && showEstimatedCwt && Boolean(atc),
      atcCode: atc?.atcCode ?? null,
      atcName: atc?.name ?? null,
      atcRate: atc?.rate ?? 0,
    });
  }, [
    parsedDraftSubtotal,
    activeAtcs,
    estimatedCwtAtc,
    isCompanyVatRegistered,
    isPhilippines,
    showEstimatedCwt,
  ]);

  const statusCounts = useMemo(() => {
    const counts: Record<InvoiceLifecycleStatus, number> = {
      Quotation: 0,
      Unpaid: 0,
      "Partially Paid": 0,
      Late: 0,
      Paid: 0,
      Void: 0,
    };
    for (const inv of state.invoices) {
      counts[inv.status] = (counts[inv.status] ?? 0) + 1;
    }
    return counts;
  }, [state.invoices]);

  const stockWarnings = useMemo(() => {
    if (initialStatus === "Quotation") return [];
    const requestedBaseByProduct = new Map<string, number>();
    for (const line of draftLines) {
      if (!line.productId) continue;
      const item = state.items.find((p) => p.id === line.productId);
      if (!item || item.trackStock === false) continue;
      const rawQty = Number(line.qty) || 0;
      if (rawQty <= 0) continue;
      const baseQty = toBaseStockQty(
        rawQty,
        line.unit || item.sellBy,
        item.sellBy,
        state.unitConversions,
        item.id,
      );
      requestedBaseByProduct.set(item.id, (requestedBaseByProduct.get(item.id) ?? 0) + baseQty);
    }
    const warnings: Array<{ name: string; requested: number; available: number; unit?: string }> =
      [];
    for (const [productId, requestedBase] of requestedBaseByProduct.entries()) {
      const item = state.items.find((p) => p.id === productId);
      if (!item) continue;
      if (requestedBase > item.stock + 1e-6) {
        warnings.push({
          name: item.name,
          requested: Number(requestedBase.toFixed(4)),
          available: item.stock,
          unit: item.sellBy,
        });
      }
    }
    return warnings;
  }, [draftLines, initialStatus, state.items, state.unitConversions]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Invoices" backTo="/money" />
        <ShopLoadingState label="Loading invoices..." />
      </PageStage>
    );
  }

  const filtered = state.invoices.filter((inv) =>
    filter === "all" ? true : inv.status === filter,
  );

  function resetNewInvoiceForm() {
    setInitialStatus("Unpaid");
    setDraftLines([makeEmptyCustomLine(1)]);
    setSelectedCatalogId(state.items[0]?.id || "");
    setNote("");
    setDueDate("");
    setPaymentMethod(availablePaymentMethods[0] ?? "Cash");
    setAddingPaymentMethod(false);
    setNewPaymentMethodName("");
    setShowEstimatedCwt(false);
  }

  function openNewInvoiceModal() {
    const firstCust = state.customers.find((c) => c.id === effectiveCustomerId);
    resetNewInvoiceForm();
    if (isPhilippines && firstCust?.isWithholdingAgent) {
      setShowEstimatedCwt(true);
      if (firstCust.defaultCwtAtc) setEstimatedCwtAtc(firstCust.defaultCwtAtc);
    }
    setOpenNew(true);
  }

  function handleAddCatalogLine() {
    const item = state.items.find((p) => p.id === effectiveCatalogId);
    if (!item) {
      toast.error("No catalog items available to add.");
      return;
    }
    setDraftLines((prev) => {
      const baseUnitNorm = normalizeUnit(item.sellBy);
      const existingIdx = prev.findIndex(
        (line) =>
          line.productId === item.id && normalizeUnit(line.unit ?? item.sellBy) === baseUnitNorm,
      );
      if (existingIdx >= 0) {
        return prev.map((line, idx) =>
          idx === existingIdx
            ? { ...line, qty: String(Math.max(1, (Number(line.qty) || 0) + 1)) }
            : line,
        );
      }
      const catalogLine: DraftInvoiceLine = {
        key: `cat-${item.id}-${Date.now()}`,
        productId: item.id,
        name: item.name,
        qty: "1",
        price: String(roundInvoiceMoney(item.price)),
        basePrice: String(roundInvoiceMoney(item.price)),
        unit: item.sellBy,
        sku: item.sku,
        isCustom: false,
      };
      if (
        prev.length === 1 &&
        prev[0].isCustom &&
        !prev[0].name.trim() &&
        (!prev[0].price || Number(prev[0].price) === 0)
      ) {
        return [catalogLine];
      }
      return [...prev, catalogLine];
    });
  }

  function handleAddCustomLine() {
    setDraftLines((prev) => [...prev, makeEmptyCustomLine(prev.length + 1)]);
  }

  function updateDraftLine(key: string, patch: Partial<DraftInvoiceLine>) {
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) => {
      const next = prev.filter((line) => line.key !== key);
      return next.length > 0 ? next : [makeEmptyCustomLine(1)];
    });
  }

  async function handleSaveCustomPaymentMethod(target: "new" | "convert") {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const clean = normalizePaymentMethodName(newPaymentMethodName);
    if (!clean) {
      toast.error("Enter a payment method name.");
      return;
    }
    setSavingPaymentMethod(true);
    try {
      await addCustomPaymentMethod(clean);
      if (target === "new") {
        setPaymentMethod(clean);
      } else {
        setConvertMethod(clean);
      }
      setNewPaymentMethodName("");
      setAddingPaymentMethod(false);
      toast.success(`Saved payment method "${clean}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save payment method.");
    } finally {
      setSavingPaymentMethod(false);
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const cust = state.customers.find((c) => c.id === effectiveCustomerId);
    if (!cust) {
      toast.error("Please add a customer first.");
      return;
    }

    const validItems: InvoiceLineItem[] = [];
    for (const line of draftLines) {
      const name = line.name.trim();
      const qty = Number(line.qty);
      const price = Number(line.price);
      if (!name) {
        toast.error("Enter a name for every line item.");
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        toast.error(`Enter a valid quantity for "${name}".`);
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        toast.error(`Enter a valid unit price for "${name}".`);
        return;
      }
      validItems.push({
        id: line.key,
        productId: line.productId,
        name,
        qty,
        price: roundInvoiceMoney(price),
        lineTotal: computeInvoiceLineTotal(qty, price),
        unit: line.unit,
        sku: line.sku,
        isCustom: line.isCustom,
      });
    }

    const amt = computeInvoiceSubtotal(validItems);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Invoice total must be greater than zero.");
      return;
    }

    if (initialStatus === "Paid" && !normalizePaymentMethodName(paymentMethod)) {
      toast.error("Select a payment method.");
      return;
    }

    setBusy(true);
    try {
      await createInvoice({
        customerId: cust.id,
        title: summarizeInvoiceItems(validItems),
        note: note.trim() || undefined,
        items: validItems,
        amount: amt,
        dueDate: dueDate || undefined,
        initialStatus,
        paymentMethod: initialStatus === "Paid" ? paymentMethod : null,
        ...(isPhilippines
          ? {
              showEstimatedCwt,
              estimatedCwtAtc: showEstimatedCwt ? estimatedCwtPreview.atcCode : null,
              estimatedCwtRate: showEstimatedCwt ? estimatedCwtPreview.withholdingRate : 0,
              estimatedCwtAmount: showEstimatedCwt ? estimatedCwtPreview.withholdingAmount : 0,
              vatRegisteredSnapshot: isCompanyVatRegistered,
            }
          : {}),
      });
      toast.success(
        initialStatus === "Quotation"
          ? `Saved quotation for ${cust.name}`
          : initialStatus === "Paid"
            ? `Saved paid invoice (${paymentMethod}) for ${cust.name}`
            : `Created invoice for ${cust.name}`,
      );
      resetNewInvoiceForm();
      setOpenNew(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save invoice."));
    } finally {
      setBusy(false);
    }
  }

  async function handlePrintInvoice(inv: ShopInvoice) {
    const cust = state.customers.find((c) => c.id === inv.customerId);
    const details = resolveInvoiceCustomerDetails(inv, cust);
    const isVatSeller = isPhilippines
      ? (inv.vatRegisteredSnapshot ?? isCompanyVatRegistered)
      : false;
    const taxBase = isVatSeller ? round2(inv.amount / 1.12) : inv.amount;
    const vatAmt = isVatSeller ? round2(inv.amount - taxBase) : 0;

    const html = renderPhSalesInvoiceHtml({
      invoiceNumber: inv.invoiceNumber,
      issueDate: inv.rawIssuedDate || inv.issuedDate,
      dueDate: inv.dueDate,
      documentStatus: inv.status,
      quotationStatus: inv.status === "Quotation" ? (inv.quotationStatus ?? "Draft") : null,
      sourceQuotationNumber: inv.sourceQuotationNumber ?? null,
      convertedInvoiceNumber: inv.convertedInvoiceNumber ?? null,
      paymentMethod: inv.status === "Quotation" ? null : (inv.paymentMethod ?? null),
      voidReason: inv.voidReason ?? null,
      sellerName: profile?.legalEntityName || state.shopName || "Company",
      sellerTin: formatPhTin(profile?.tin || state.tin, profile?.tinBranchCode || "000"),
      sellerAddress: profile?.registeredAddress || state.address || "Philippines",
      isSellerVatRegistered: isVatSeller,
      buyerName: details.name,
      buyerTin: details.tin,
      buyerAddress: details.address,
      buyerPhone: details.phone,
      buyerEmail: details.email,
      itemsDescription: summarizeInvoiceItems(inv.items),
      items: inv.items.map((item) => ({
        name: item.name,
        qty: item.qty,
        price: item.price,
        lineTotal: item.lineTotal ?? computeInvoiceLineTotal(item.qty, item.price),
        unit: item.unit,
      })),
      grossTotal: inv.amount,
      vatableSales: isVatSeller ? taxBase : inv.amount,
      vatAmount: vatAmt,
      showEstimatedCwt: Boolean(isPhilippines && inv.showEstimatedCwt),
      estimatedCwtAtc: inv.estimatedCwtAtc,
      estimatedCwtRate: inv.estimatedCwtRate,
      estimatedCwtAmount: inv.estimatedCwtAmount,
      paidAmount: inv.status === "Quotation" ? 0 : inv.paid,
      notes: inv.note ?? undefined,
    });
    await printHtmlDocument(html);
  }

  async function handleUpdateQuotationStatus(
    inv: ShopInvoice,
    nextStatus: EditableQuotationStatus,
  ) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setDetailBusy(true);
    try {
      await updateQuotationStatus(inv.id, nextStatus);
      setSelectedInvoice((prev) =>
        prev && prev.id === inv.id
          ? {
              ...prev,
              quotationStatus: nextStatus,
              acceptedAt:
                nextStatus === "Accepted"
                  ? (prev.acceptedAt ?? new Date().toISOString())
                  : prev.acceptedAt,
            }
          : prev,
      );
      toast.success(`Marked ${inv.invoiceNumber} as ${nextStatus}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update quotation status."));
    } finally {
      setDetailBusy(false);
    }
  }

  async function handleAcceptAndOpenConvert(inv: ShopInvoice) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setDetailBusy(true);
    try {
      const nowIso = new Date().toISOString();
      await updateQuotationStatus(inv.id, "Accepted");
      setSelectedInvoice((prev) =>
        prev && prev.id === inv.id
          ? { ...prev, quotationStatus: "Accepted", acceptedAt: prev.acceptedAt ?? nowIso }
          : prev,
      );
      setVoidOpen(false);
      setConvertStatus("Unpaid");
      setConvertMethod(availablePaymentMethods[0] ?? "Cash");
      setConvertOpen(true);
      toast.success(`Accepted ${inv.invoiceNumber}. Choose Unpaid or Paid to issue invoice.`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not accept quotation."));
    } finally {
      setDetailBusy(false);
    }
  }

  async function handleConvertQuotation(
    inv: ShopInvoice,
    options?: { repairLegacy?: boolean; markAcceptedFirst?: boolean },
  ) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setDetailBusy(true);
    try {
      if (options?.markAcceptedFirst && inv.quotationStatus !== "Accepted") {
        await updateQuotationStatus(inv.id, "Accepted");
      }
      const created = await convertQuotationToInvoice(inv.id, {
        initialStatus: options?.repairLegacy
          ? inv.legacyHasPayment
            ? "Paid"
            : "Unpaid"
          : convertStatus,
        paymentMethod: options?.repairLegacy
          ? (inv.legacyPaymentMethod ?? null)
          : convertStatus === "Paid"
            ? convertMethod
            : null,
        repairLegacy: options?.repairLegacy,
      });
      if (created) {
        toast.success(
          options?.repairLegacy
            ? `Repaired: created ${created.invoiceNumber} linked to ${inv.invoiceNumber}`
            : `Created ${created.invoiceNumber} from ${inv.invoiceNumber}`,
        );
      } else {
        toast.success(`Converted ${inv.invoiceNumber} to Sales Invoice`);
      }
      setConvertOpen(false);
      setSelectedInvoice(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not convert quotation."));
    } finally {
      setDetailBusy(false);
    }
  }

  async function handleVoidInvoice(inv: ShopInvoice) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const cleanReason = voidReason.trim() || "Voided by user";
    setDetailBusy(true);
    try {
      await voidInvoice(inv.id, cleanReason);
      toast.success(`Voided ${inv.invoiceNumber}`);
      setVoidOpen(false);
      setVoidReason("");
      setSelectedInvoice(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not void invoice."));
    } finally {
      setDetailBusy(false);
    }
  }

  const collectingCustomer = collectingInvoice
    ? state.customers.find((c) => c.id === collectingInvoice.customerId)
    : undefined;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Invoices"
        backTo="/money"
        right={
          <InlineAddButton
            label="New invoice"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openNewInvoiceModal}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="create invoices, convert quotations, or record payments" />

      <LedgerSurface className="flex items-center gap-3 px-4 py-3">
        <ShopLogoBadge
          logoUrl={state.businessLogoUrl}
          name={state.shopName || "My Shop"}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-sm font-semibold text-foreground">
            {state.shopName || "My Shop"}
          </h2>
          <span className="block truncate text-xs text-muted-foreground">
            {(() => {
              const prof = taxWorkspace?.profile;
              if (prof) {
                const addrLines = resolveReceiptAddressLines({
                  useRegisteredAddress: state.useRegisteredAddress,
                  storeAddress: state.customAddress,
                  registeredAddress: prof.registeredAddress || state.address,
                  countryCode: prof.countryCode,
                });
                const taxIds = formatTaxIdEntriesForReceipt(prof).map(
                  (e) => `${e.label} ${e.value}`,
                );
                const parts = [...addrLines, ...taxIds];
                if (parts.length > 0) return parts.join(" · ");
              }
              return [state.address, state.tin ? `TIN ${state.tin}` : null]
                .filter(Boolean)
                .join(" · ");
            })()}
          </span>
        </div>
      </LedgerSurface>

      <SegmentedBar
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All (${state.invoices.length})` },
          { id: "Quotation", label: `Quotation (${statusCounts.Quotation})` },
          { id: "Unpaid", label: `Unpaid (${statusCounts.Unpaid})` },
          { id: "Partially Paid", label: `Partial (${statusCounts["Partially Paid"]})` },
          { id: "Late", label: `Late (${statusCounts.Late})` },
          { id: "Paid", label: `Paid (${statusCounts.Paid})` },
          { id: "Void", label: `Void (${statusCounts.Void})` },
        ]}
      />

      {filtered.length === 0 ? (
        <LedgerSurface className="space-y-4 p-8 text-center">
          <div className="mx-auto grid size-10 place-items-center text-muted-foreground">
            {state.customers.length === 0 ? (
              <Users className="size-6" />
            ) : (
              <FileText className="size-6" />
            )}
          </div>
          <h2 className="font-display text-base font-semibold text-foreground">
            {state.invoices.length === 0
              ? state.customers.length === 0
                ? "Add a customer first"
                : "No invoices or quotations yet"
              : `No ${filter.toLowerCase()} records`}
          </h2>
          <div className="flex justify-center gap-2">
            {state.customers.length === 0 ? (
              <PrimaryButton inline onClick={() => navigate({ to: "/customers" })}>
                Go to customers
              </PrimaryButton>
            ) : (
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={openNewInvoiceModal}
              >
                Create first invoice
              </PrimaryButton>
            )}
          </div>
        </LedgerSurface>
      ) : (
        <LedgerSurface divided>
          {filtered.map((inv) => {
            const estCwt =
              isPhilippines && inv.showEstimatedCwt ? Number(inv.estimatedCwtAmount ?? 0) : 0;
            const isQuote = inv.status === "Quotation";
            const quoteStatus = inv.quotationStatus ?? "Draft";
            const dateOrMethodLabel =
              inv.status === "Void"
                ? `Voided${inv.voidReason ? ` (${inv.voidReason})` : ""}`
                : inv.status === "Paid"
                  ? `Paid${inv.paymentMethod ? ` via ${inv.paymentMethod}` : ""}`
                  : inv.status === "Partially Paid"
                    ? `Paid ${formatPhp(inv.paid ?? 0)} · Balance ${formatPhp(Math.max(0, inv.amount - (inv.paid ?? 0)))}${isInvoiceOverdue(inv) ? " · Overdue" : ""}`
                    : isQuote
                      ? inv.convertedInvoiceNumber
                        ? `Converted to ${inv.convertedInvoiceNumber}`
                        : `Quotation${inv.dueDate && inv.dueDate !== "—" ? ` · Valid ${inv.dueDate}` : ""}`
                      : `Due ${inv.dueDate}`;

            const subtitleParts = [
              inv.invoiceNumber,
              !isQuote && inv.sourceQuotationNumber ? `From ${inv.sourceQuotationNumber}` : null,
              summarizeInvoiceItems(inv.items),
              dateOrMethodLabel,
              isQuote && inv.legacyContaminated ? "Needs repair" : null,
              estCwt > 0 ? `Est. CWT ${inv.estimatedCwtAtc} (-${formatPhp(estCwt)})` : null,
            ].filter(Boolean);

            return (
              <LedgerRow
                key={inv.id}
                onClick={() => {
                  setConvertOpen(false);
                  setConvertStatus("Unpaid");
                  setConvertMethod(availablePaymentMethods[0] ?? "Cash");
                  setVoidOpen(false);
                  setVoidReason("");
                  setAddingPaymentMethod(false);
                  setSelectedInvoice(inv);
                }}
                leading={<FileText className="size-4" />}
                title={inv.customerName}
                subtitle={subtitleParts.join(" · ")}
                trailing={
                  <div className="text-right">
                    <span
                      className={cn(
                        "block text-sm font-semibold tabular-nums text-foreground",
                        inv.status === "Void" && "text-muted-foreground line-through",
                      )}
                    >
                      {formatPhp(inv.amount)}
                    </span>
                    <InlineStatus
                      tone={
                        isQuote
                          ? getQuotationStatusTone(quoteStatus)
                          : getInvoiceStatusTone(inv.status)
                      }
                    >
                      {isQuote ? quoteStatus : inv.status}
                    </InlineStatus>
                  </div>
                }
                showChevron
              />
            );
          })}
        </LedgerSurface>
      )}

      {/* Invoice / Quotation Detail Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  {selectedInvoice.invoiceNumber}
                </h2>
                <span className="block text-xs text-muted-foreground">
                  {selectedInvoice.customerName} · Issued {selectedInvoice.issuedDate}
                </span>
                {selectedInvoice.status !== "Quotation" &&
                  selectedInvoice.sourceQuotationNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        const src = state.invoices.find(
                          (x) =>
                            x.id === selectedInvoice.sourceQuotationId ||
                            x.invoiceNumber === selectedInvoice.sourceQuotationNumber,
                        );
                        if (src) setSelectedInvoice(src);
                      }}
                      className="mt-1 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Converted from {selectedInvoice.sourceQuotationNumber}
                    </button>
                  )}
                {selectedInvoice.status === "Quotation" &&
                  selectedInvoice.convertedInvoiceNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = state.invoices.find(
                          (x) =>
                            x.id === selectedInvoice.convertedInvoiceId ||
                            x.invoiceNumber === selectedInvoice.convertedInvoiceNumber,
                        );
                        if (target) setSelectedInvoice(target);
                      }}
                      className="mt-1 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Converted to {selectedInvoice.convertedInvoiceNumber}
                    </button>
                  )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4">
              {selectedInvoice.status === "Quotation" && selectedInvoice.legacyContaminated && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs text-foreground space-y-2.5">
                  <p className="font-medium leading-relaxed text-amber-800 dark:text-amber-300">
                    {LEGACY_QUOTATION_ALERT_COPY}
                  </p>
                  <button
                    type="button"
                    disabled={isReadOnly || detailBusy}
                    onClick={() =>
                      void handleConvertQuotation(selectedInvoice, { repairLegacy: true })
                    }
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {detailBusy ? "Migrating..." : LEGACY_QUOTATION_REPAIR_BUTTON_LABEL}
                  </button>
                </div>
              )}

              {selectedInvoice.status === "Void" && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                  <span className="block font-semibold">Voided (Read-only)</span>
                  <span className="block">
                    {selectedInvoice.voidReason || "Cancelled"}
                    {selectedInvoice.voidedAt ? ` · ${selectedInvoice.voidedAt.slice(0, 10)}` : ""}
                  </span>
                </div>
              )}

              {(() => {
                const detailCust = state.customers.find((c) => c.id === selectedInvoice.customerId);
                const details = resolveInvoiceCustomerDetails(selectedInvoice, detailCust);
                const formattedTin = details.tin
                  ? isPhilippines
                    ? formatPhTin(details.tin) || details.tin
                    : details.tin
                  : undefined;
                const hasPersonalData = Boolean(
                  formattedTin || details.address || details.phone || details.email,
                );
                if (!hasPersonalData) return null;
                return (
                  <LedgerSurface className="space-y-1.5 p-3.5 text-xs">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {selectedInvoice.status === "Quotation" ? "Quoted To" : "Bill To"}
                    </span>
                    <span className="block text-sm font-semibold text-foreground">
                      {details.name}
                    </span>
                    {formattedTin && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">TIN</span>
                        <span className="text-right font-mono text-foreground">{formattedTin}</span>
                      </div>
                    )}
                    {details.address && (
                      <div className="flex justify-between gap-3">
                        <span className="shrink-0 text-muted-foreground">Address</span>
                        <span className="text-right text-foreground">{details.address}</span>
                      </div>
                    )}
                    {details.phone && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Phone</span>
                        <span className="text-right text-foreground">{details.phone}</span>
                      </div>
                    )}
                    {details.email && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Email</span>
                        <span className="break-all text-right text-foreground">
                          {details.email}
                        </span>
                      </div>
                    )}
                  </LedgerSurface>
                );
              })()}

              <LedgerSurface className="space-y-3 p-4 text-xs">
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-border pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <span>Item</span>
                    <span className="text-right">Qty × Price</span>
                    <span className="text-right">Total</span>
                  </div>
                  {selectedInvoice.items.map((line, index) => {
                    const lineTotal =
                      line.lineTotal ?? computeInvoiceLineTotal(line.qty, line.price);
                    return (
                      <div
                        key={line.id || `${line.name}-${index}`}
                        className="grid grid-cols-[1fr_auto_auto] items-baseline gap-2 py-1"
                      >
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-foreground">
                            {line.name}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            {line.productId ? "Catalog item" : "Custom item"}
                            {line.sku ? ` · ${line.sku}` : ""}
                            {selectedInvoice.status !== "Quotation" && line.stockDeducted
                              ? " · Stock deducted"
                              : ""}
                          </span>
                        </div>
                        <span className="whitespace-nowrap font-mono tabular-nums text-muted-foreground">
                          {line.qty}
                          {line.unit ? ` ${line.unit}` : ""} × {formatPhp(line.price)}
                        </span>
                        <span className="whitespace-nowrap font-mono font-semibold tabular-nums text-foreground">
                          {formatPhp(lineTotal)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {selectedInvoice.note && (
                  <div className="flex justify-between gap-3 border-t border-border pt-2">
                    <span className="text-muted-foreground">Note</span>
                    <span className="text-right text-foreground">{selectedInvoice.note}</span>
                  </div>
                )}

                <div className="flex justify-between border-t border-border pt-2">
                  <span className="text-muted-foreground">
                    {selectedInvoice.status === "Quotation"
                      ? "Quoted Total"
                      : "Gross Invoice Total"}
                  </span>
                  <span
                    className={cn(
                      "font-mono font-semibold tabular-nums text-foreground",
                      selectedInvoice.status === "Void" && "text-muted-foreground line-through",
                    )}
                  >
                    {formatPhp(selectedInvoice.amount)}
                  </span>
                </div>

                {isPhilippines &&
                  selectedInvoice.showEstimatedCwt &&
                  Number(selectedInvoice.estimatedCwtAmount ?? 0) > 0 && (
                    <>
                      <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                        <span>
                          Estimated Less: CWT ({selectedInvoice.estimatedCwtAtc} -{" "}
                          {selectedInvoice.estimatedCwtRate}%)
                        </span>
                        <span className="font-mono tabular-nums">
                          -{formatPhp(Number(selectedInvoice.estimatedCwtAmount ?? 0))}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                        <span>Net Collectible After CWT</span>
                        <span className="font-mono tabular-nums text-primary">
                          {formatPhp(
                            round2(
                              Math.max(
                                0,
                                selectedInvoice.amount -
                                  Number(selectedInvoice.estimatedCwtAmount ?? 0),
                              ),
                            ),
                          )}
                        </span>
                      </div>
                    </>
                  )}

                {selectedInvoice.status !== "Quotation" && selectedInvoice.paymentMethod && (
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-muted-foreground">Payment Method</span>
                    <span className="font-semibold text-foreground">
                      {selectedInvoice.paymentMethod}
                    </span>
                  </div>
                )}

                {selectedInvoice.status !== "Quotation" && (selectedInvoice.paid ?? 0) > 0 && (
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-muted-foreground">Amount Paid</span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatPhp(selectedInvoice.paid ?? 0)}
                    </span>
                  </div>
                )}

                {selectedInvoice.status === "Partially Paid" && (
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-muted-foreground">Balance Due</span>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {formatPhp(Math.max(0, selectedInvoice.amount - (selectedInvoice.paid ?? 0)))}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-muted-foreground">
                    {selectedInvoice.status === "Quotation" ? "Approval Status" : "Payment Status"}
                  </span>
                  <InlineStatus
                    tone={
                      selectedInvoice.status === "Quotation"
                        ? getQuotationStatusTone(selectedInvoice.quotationStatus ?? "Draft")
                        : getInvoiceStatusTone(selectedInvoice.status)
                    }
                  >
                    {selectedInvoice.status === "Quotation"
                      ? (selectedInvoice.quotationStatus ?? "Draft")
                      : selectedInvoice.status}
                  </InlineStatus>
                </div>
                {selectedInvoice.status === "Quotation" && selectedInvoice.acceptedAt && (
                  <div className="flex items-center justify-between border-t border-border pt-2 text-[11px]">
                    <span className="text-muted-foreground">Accepted At</span>
                    <span className="font-mono text-foreground">
                      {selectedInvoice.acceptedAt.slice(0, 10)}
                    </span>
                  </div>
                )}
              </LedgerSurface>

              {/* Quotation Approval Status Selector (non-financial) */}
              {selectedInvoice.status === "Quotation" &&
                selectedInvoice.quotationStatus !== "Invoiced" && (
                  <LedgerSurface className="space-y-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Quotation Approval
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        No stock deducted or payment recorded
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {EDITABLE_QUOTATION_STATUSES.map((qs) => {
                        const isActive = (selectedInvoice.quotationStatus ?? "Draft") === qs;
                        return (
                          <button
                            key={qs}
                            type="button"
                            disabled={isReadOnly || detailBusy}
                            onClick={() => void handleUpdateQuotationStatus(selectedInvoice, qs)}
                            className={cn(
                              "min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-50",
                              isActive
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {qs}
                          </button>
                        );
                      })}
                    </div>
                  </LedgerSurface>
                )}

              {/* Quotation Conversion Drawer */}
              {convertOpen &&
                selectedInvoice.status === "Quotation" &&
                selectedInvoice.quotationStatus === "Accepted" && (
                  <LedgerSurface className="space-y-3 p-4">
                    <span className="block text-xs font-semibold text-foreground">
                      Convert Quotation to New INV- Invoice
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      Creates a separate Sales Invoice linked to {selectedInvoice.invoiceNumber},
                      deducts catalog stock, and marks this quotation as Invoiced.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(["Unpaid", "Paid"] as const).map((target) => (
                        <button
                          key={target}
                          type="button"
                          onClick={() => setConvertStatus(target)}
                          className={cn(
                            "h-9 rounded-lg border text-xs font-semibold transition-colors",
                            convertStatus === target
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {target === "Unpaid" ? "Issue as Unpaid" : "Mark Paid now"}
                        </button>
                      ))}
                    </div>
                    {convertStatus === "Paid" && (
                      <div className="space-y-2 border-t border-border pt-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted-foreground">
                            Payment Method
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => setAddingPaymentMethod((prev) => !prev)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                            >
                              <Plus className="size-3" />
                              {addingPaymentMethod ? "Cancel" : "Add method"}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {availablePaymentMethods.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setConvertMethod(m)}
                              className={cn(
                                "h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                                convertMethod.toLowerCase() === m.toLowerCase()
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                        {addingPaymentMethod && (
                          <div className="flex items-center gap-2">
                            <input
                              value={newPaymentMethodName}
                              onChange={(e) => setNewPaymentMethodName(e.target.value)}
                              placeholder="e.g. Maya, Check"
                              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
                            />
                            <button
                              type="button"
                              disabled={savingPaymentMethod}
                              onClick={() => void handleSaveCustomPaymentMethod("convert")}
                              className="h-9 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex flex-col-reverse gap-2.5 [&>*]:w-full sm:flex-row sm:justify-end sm:gap-2 [&>*]:sm:w-auto">
                      <button
                        type="button"
                        onClick={() => setConvertOpen(false)}
                        className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted sm:h-9 sm:text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isReadOnly || detailBusy}
                        onClick={() =>
                          void handleConvertQuotation(selectedInvoice, {
                            markAcceptedFirst: selectedInvoice.quotationStatus !== "Accepted",
                          })
                        }
                        className="h-11 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:h-9 sm:text-xs"
                      >
                        {detailBusy
                          ? "Converting..."
                          : selectedInvoice.quotationStatus === "Accepted"
                            ? "Create INV- Invoice"
                            : "Accept & Create INV- Invoice"}
                      </button>
                    </div>
                  </LedgerSurface>
                )}

              {/* Void Confirmation Drawer */}
              {voidOpen && selectedInvoice.status !== "Void" && (
                <LedgerSurface className="space-y-2.5 border-destructive/40 p-4">
                  <span className="block text-xs font-semibold text-destructive">
                    Void {selectedInvoice.status === "Quotation" ? "Quotation" : "Invoice"}
                  </span>
                  <input
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder="Reason for voiding (e.g. Wrong items, cancelled order)"
                    className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
                  />
                  <div className="flex flex-col-reverse gap-2.5 [&>*]:w-full sm:flex-row sm:justify-end sm:gap-2 [&>*]:sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setVoidOpen(false)}
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted sm:h-9 sm:text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || detailBusy}
                      onClick={() => void handleVoidInvoice(selectedInvoice)}
                      className="h-11 rounded-lg bg-destructive px-3.5 text-sm font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50 sm:h-9 sm:text-xs"
                    >
                      {detailBusy ? "Voiding..." : "Confirm Void"}
                    </button>
                  </div>
                </LedgerSurface>
              )}

              {/* Detail Action Buttons */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void handlePrintInvoice(selectedInvoice)}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <Printer className="size-4" />
                  Print / PDF
                </button>

                <button
                  type="button"
                  onClick={() => setGmailInvoice(selectedInvoice)}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Mail className="size-4" />
                  Send email
                </button>

                {(() => {
                  const detailCust = state.customers.find(
                    (c) => c.id === selectedInvoice.customerId,
                  );
                  const details = resolveInvoiceCustomerDetails(selectedInvoice, detailCust);
                  const draftPayload = buildInvoiceGmailPayload({
                    invoice: {
                      ...selectedInvoice,
                      customerTin: details.tin,
                      customerAddress: details.address,
                    },
                    customerEmail: details.email ?? "",
                    customerAddress: details.address,
                    customerPhone: details.phone,
                    businessName: state.shopName,
                    businessAddress: state.address,
                    businessPhone: state.userPhone,
                    businessTin: state.tin,
                    currencyCode: state.currencyCode,
                  });
                  return (
                    <GmailWebDraftLink
                      to={draftPayload.to}
                      subject={draftPayload.subject}
                      body={draftPayload.bodyText}
                      bodyHtml={draftPayload.bodyHtml}
                      variant="outline"
                      size="md"
                    />
                  );
                })()}

                {(() => {
                  if (
                    selectedInvoice.status !== "Quotation" ||
                    selectedInvoice.legacyContaminated
                  ) {
                    return null;
                  }
                  const actions = getQuotationActionState(
                    selectedInvoice.quotationStatus ?? "Draft",
                  );
                  return (
                    <>
                      {actions.canMarkSent && (
                        <button
                          type="button"
                          disabled={isReadOnly || detailBusy}
                          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                          onClick={() => void handleUpdateQuotationStatus(selectedInvoice, "Sent")}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ArrowRightCircle className="size-4" />
                          Mark as Sent
                        </button>
                      )}
                      {actions.canMarkAccepted && (
                        <button
                          type="button"
                          disabled={isReadOnly || detailBusy}
                          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                          onClick={() =>
                            void handleUpdateQuotationStatus(selectedInvoice, "Accepted")
                          }
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Mark Accepted
                        </button>
                      )}
                      {actions.canAcceptAndConvert && (
                        <button
                          type="button"
                          disabled={isReadOnly || detailBusy}
                          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                          onClick={() => void handleAcceptAndOpenConvert(selectedInvoice)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ArrowRightCircle className="size-4" />
                          Accept &amp; Convert
                        </button>
                      )}
                      {actions.canConvert && (
                        <button
                          type="button"
                          disabled={isReadOnly || detailBusy}
                          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                          onClick={() => {
                            setVoidOpen(false);
                            setConvertOpen((prev) => !prev);
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ArrowRightCircle className="size-4" />
                          Convert to Invoice
                        </button>
                      )}
                    </>
                  );
                })()}

                {(selectedInvoice.status === "Unpaid" ||
                  selectedInvoice.status === "Partially Paid" ||
                  selectedInvoice.status === "Late") && (
                  <button
                    type="button"
                    disabled={isReadOnly}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={() => {
                      const inv = selectedInvoice;
                      setSelectedInvoice(null);
                      setCollectingInvoice(inv);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Wallet className="size-4" />
                    Record Collection
                  </button>
                )}

                {selectedInvoice.status !== "Void" &&
                  !(
                    selectedInvoice.status === "Quotation" &&
                    selectedInvoice.quotationStatus === "Invoiced"
                  ) && (
                    <button
                      type="button"
                      disabled={isReadOnly}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      onClick={() => {
                        setConvertOpen(false);
                        setVoidOpen((prev) => !prev);
                      }}
                      className={cn(
                        "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-card px-4 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50",
                        selectedInvoice.status === "Paid" ? "" : "sm:col-span-2",
                      )}
                    >
                      <Ban className="size-4" />
                      Void {selectedInvoice.status === "Quotation" ? "Quotation" : "Invoice"}
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New invoice / quotation modal */}
      {openNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-foreground">New invoice</h2>
              <button
                type="button"
                onClick={() => setOpenNew(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>
            {state.customers.length === 0 ? (
              <div className="space-y-4 py-4 text-center">
                <PrimaryButton
                  onClick={() => {
                    setOpenNew(false);
                    navigate({ to: "/customers" });
                  }}
                >
                  Add a customer
                </PrimaryButton>
              </div>
            ) : (
              <form onSubmit={handleCreateInvoice} className="space-y-4">
                <LedgerSurface className="space-y-4 p-4">
                  {/* Customer & Document Status */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Customer
                      </label>
                      <select
                        value={effectiveCustomerId}
                        onChange={(e) => {
                          const cid = e.target.value;
                          setCustomerId(cid);
                          const match = state.customers.find((c) => c.id === cid);
                          if (isPhilippines && match) {
                            setShowEstimatedCwt(Boolean(match.isWithholdingAgent));
                            if (match.defaultCwtAtc) setEstimatedCwtAtc(match.defaultCwtAtc);
                          }
                        }}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {state.customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {isPhilippines && c.isWithholdingAgent ? " (WHT Agent)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Document Status
                      </label>
                      <div className="mt-1 grid grid-cols-3 gap-1.5">
                        {(["Unpaid", "Quotation", "Paid"] as const).map((statusOption) => (
                          <button
                            key={statusOption}
                            type="button"
                            onClick={() => setInitialStatus(statusOption)}
                            className={cn(
                              "h-10 rounded-lg border text-xs font-semibold transition-colors",
                              initialStatus === statusOption
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {statusOption}
                          </button>
                        ))}
                      </div>
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        {initialStatus === "Quotation"
                          ? "Quote only · excludes totals & keeps stock unchanged"
                          : initialStatus === "Paid"
                            ? "Deducts catalog stock & marks Paid immediately"
                            : "Deducts catalog stock & tracks customer balance"}
                      </span>
                    </div>
                  </div>

                  {selectedCustomer &&
                    (() => {
                      const previewDetails = resolveInvoiceCustomerDetails(
                        { customerName: selectedCustomer.name },
                        selectedCustomer,
                      );
                      const formattedTin = previewDetails.tin
                        ? isPhilippines
                          ? formatPhTin(previewDetails.tin) || previewDetails.tin
                          : previewDetails.tin
                        : undefined;
                      const rows: Array<{ label: string; value: string; mono?: boolean }> = [
                        ...(formattedTin
                          ? [{ label: "TIN", value: formattedTin, mono: true }]
                          : []),
                        ...(previewDetails.address
                          ? [{ label: "Address", value: previewDetails.address }]
                          : []),
                        ...(previewDetails.phone
                          ? [{ label: "Phone", value: previewDetails.phone }]
                          : []),
                        ...(previewDetails.email
                          ? [{ label: "Email", value: previewDetails.email }]
                          : []),
                      ];
                      return (
                        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
                          <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Customer details on invoice
                          </span>
                          {rows.length > 0 ? (
                            <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                              {rows.map((row) => (
                                <div key={row.label} className="min-w-0">
                                  <span className="text-muted-foreground">{row.label}: </span>
                                  <span
                                    className={cn(
                                      "break-words text-foreground",
                                      row.mono && "font-mono",
                                    )}
                                  >
                                    {row.value}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="mt-1 block text-[11px] text-muted-foreground">
                              No TIN, address, phone, or email saved for this customer yet.
                            </span>
                          )}
                        </div>
                      );
                    })()}

                  {/* Link Products / Items & Custom Line Items */}
                  <div className="space-y-3 border-t border-border pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-foreground">
                        Products &amp; line items
                      </label>
                      <button
                        type="button"
                        onClick={handleAddCustomLine}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted sm:h-8 sm:min-h-0 sm:px-2.5"
                      >
                        <Plus className="size-3.5" />
                        Custom line
                      </button>
                    </div>

                    {/* Catalog picker */}
                    {state.items.length > 0 && (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="relative min-w-0 flex-1">
                          <select
                            aria-label="Select product or item from catalog"
                            value={effectiveCatalogId}
                            onChange={(e) => setSelectedCatalogId(e.target.value)}
                            className="min-h-11 w-full rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:min-h-0"
                          >
                            {state.items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} · {formatPhp(item.price)} ({item.stock} {item.sellBy})
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddCatalogLine}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/15"
                        >
                          <Package className="size-3.5" />
                          Link item
                        </button>
                      </div>
                    )}

                    {/* Line item rows */}
                    <div className="divide-y divide-border rounded-lg border border-border bg-background">
                      {draftLines.map((line, index) => {
                        const qtyNum = Number(line.qty) || 0;
                        const priceNum = Number(line.price) || 0;
                        const lineTotal = computeInvoiceLineTotal(qtyNum, priceNum);
                        const linkedProduct = line.productId
                          ? state.items.find((p) => p.id === line.productId)
                          : undefined;
                        const baseUnit = linkedProduct?.sellBy?.trim() || "pc";
                        const currentUnit = line.unit?.trim() || baseUnit;
                        const unitOptions = linkedProduct
                          ? getSellingUnitOptions(baseUnit, state.unitConversions, linkedProduct.id)
                          : [];
                        const hasUnitChoices = unitOptions.length > 1;
                        const convertedStock =
                          linkedProduct && linkedProduct.trackStock !== false
                            ? convertStockToUnit(
                                linkedProduct.stock,
                                currentUnit,
                                baseUnit,
                                state.unitConversions,
                                linkedProduct.id,
                              )
                            : null;

                        return (
                          <div key={line.key} className="space-y-2 p-3">
                            <div className="flex items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium text-muted-foreground">
                                    {linkedProduct
                                      ? convertedStock !== null
                                        ? `Catalog · ${formatSellingQty(convertedStock)} ${currentUnit} in stock`
                                        : "Catalog item"
                                      : `Custom item #${index + 1}`}
                                  </span>
                                  <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                                    {formatPhp(lineTotal)}
                                  </span>
                                </div>
                                <input
                                  value={line.name}
                                  onChange={(e) =>
                                    updateDraftLine(line.key, { name: e.target.value })
                                  }
                                  placeholder="Item or service description"
                                  className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                />
                              </div>
                              <button
                                type="button"
                                aria-label="Remove line item"
                                onClick={() => removeDraftLine(line.key)}
                                className="mt-5 grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>

                            <div
                              className={cn(
                                "grid gap-2",
                                hasUnitChoices ? "grid-cols-3" : "grid-cols-2",
                              )}
                            >
                              {hasUnitChoices && linkedProduct && (
                                <div>
                                  <label className="text-[11px] font-medium text-muted-foreground">
                                    Way to sell
                                  </label>
                                  <select
                                    aria-label={`Way to sell for ${line.name}`}
                                    value={
                                      unitOptions.find(
                                        (opt) => normalizeUnit(opt) === normalizeUnit(currentUnit),
                                      ) ?? unitOptions[0]
                                    }
                                    onChange={(e) => {
                                      const nextUnit = e.target.value;
                                      const basePriceNum = Number(
                                        line.basePrice ?? linkedProduct.price,
                                      );
                                      const scaled = scaleUnitPrice(
                                        basePriceNum,
                                        nextUnit,
                                        baseUnit,
                                        state.unitConversions,
                                        linkedProduct.id,
                                      );
                                      updateDraftLine(line.key, {
                                        unit: nextUnit,
                                        basePrice: String(roundInvoiceMoney(basePriceNum)),
                                        price: String(scaled),
                                      });
                                    }}
                                    className="mt-0.5 h-9 w-full rounded-lg border border-border bg-input-bg px-2 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    {unitOptions.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              <div>
                                <label className="text-[11px] font-medium text-muted-foreground">
                                  Qty{line.unit ? ` (${line.unit})` : ""}
                                </label>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={line.qty}
                                  onChange={(e) =>
                                    updateDraftLine(line.key, { qty: e.target.value })
                                  }
                                  className="mt-0.5 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-muted-foreground">
                                  Unit Price ({state.currency})
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={line.price}
                                  onChange={(e) =>
                                    updateDraftLine(line.key, { price: e.target.value })
                                  }
                                  placeholder="0.00"
                                  className="mt-0.5 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {stockWarnings.length > 0 && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                        {stockWarnings.map((w) => (
                          <span key={w.name} className="block">
                            {w.name}: issuing {w.requested} {w.unit || "units"} exceeds available{" "}
                            {w.available}.
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                      <span>
                        {initialStatus === "Quotation" ? "Quoted Subtotal" : "Invoice Total"} (
                        {state.currency})
                      </span>
                      <span className="font-mono tabular-nums text-primary">
                        {formatPhp(parsedDraftSubtotal)}
                      </span>
                    </div>
                  </div>

                  {/* Payment Method when Marked Paid at Creation */}
                  {initialStatus === "Paid" && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Payment Method
                        </label>
                        <button
                          type="button"
                          onClick={() => setAddingPaymentMethod((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                        >
                          <Plus className="size-3" />
                          {addingPaymentMethod ? "Cancel" : "Add custom method"}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {availablePaymentMethods.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setPaymentMethod(m)}
                            className={cn(
                              "h-8 rounded-lg border px-3 text-xs font-semibold transition-colors",
                              paymentMethod.toLowerCase() === m.toLowerCase()
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      {addingPaymentMethod && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            value={newPaymentMethodName}
                            onChange={(e) => setNewPaymentMethodName(e.target.value)}
                            placeholder="e.g. Maya, Check, Bank Transfer"
                            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          />
                          <button
                            type="button"
                            disabled={savingPaymentMethod}
                            onClick={() => void handleSaveCustomPaymentMethod("new")}
                            className="h-9 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                          >
                            {savingPaymentMethod ? "Saving..." : "Save method"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Due Date & Note */}
                  <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        {initialStatus === "Quotation" ? "Valid until (optional)" : "Due date"}
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Note / Reference (optional)
                      </label>
                      <input
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="PO ref or payment terms"
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                  </div>

                  {isPhilippines && (
                    <div className="space-y-3 border-t border-border pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Scale className="size-4 text-primary" />
                          <div>
                            <span className="block text-xs font-semibold text-foreground">
                              Show Estimated Less: Withholding Tax (CWT)
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {isCompanyVatRegistered
                                ? "VAT-Registered: Net-of-VAT base (÷ 1.12)"
                                : "Non-VAT: gross invoice amount"}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showEstimatedCwt}
                          onClick={() => setShowEstimatedCwt(!showEstimatedCwt)}
                          className={cn(
                            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
                            showEstimatedCwt ? "bg-primary" : "bg-muted-foreground/30",
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block size-5 rounded-full bg-white transition-transform",
                              showEstimatedCwt ? "translate-x-5" : "translate-x-0.5",
                            )}
                          />
                        </button>
                      </div>

                      {showEstimatedCwt && (
                        <div className="space-y-2.5 border-t border-border pt-2.5">
                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Estimated CWT ATC
                              {selectedCustomer?.defaultCwtAtc
                                ? ` · Customer default ${selectedCustomer.defaultCwtAtc}`
                                : ""}
                            </label>
                            <select
                              value={estimatedCwtAtc}
                              onChange={(e) => setEstimatedCwtAtc(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              {activeAtcs.map((atc) => (
                                <option key={atc.atcCode} value={atc.atcCode}>
                                  {atc.atcCode} ({atc.rate}%) — {atc.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1 border-t border-border pt-2 text-xs">
                            <div className="flex justify-between text-muted-foreground">
                              <span>Net-of-VAT Tax Base</span>
                              <span className="font-mono tabular-nums text-foreground">
                                {formatPhp(estimatedCwtPreview.taxBase)}
                              </span>
                            </div>
                            <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                              <span>
                                Estimated Less: CWT ({estimatedCwtPreview.atcCode} -{" "}
                                {estimatedCwtPreview.withholdingRate}%)
                              </span>
                              <span className="font-mono tabular-nums">
                                -{formatPhp(estimatedCwtPreview.withholdingAmount)}
                              </span>
                            </div>
                            <div className="flex justify-between border-t border-border pt-1 font-semibold text-foreground">
                              <span>Estimated Net Collectible</span>
                              <span className="font-mono tabular-nums text-primary">
                                {formatPhp(estimatedCwtPreview.netCashAmount)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </LedgerSurface>
                <PrimaryButton
                  type="submit"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                >
                  {busy
                    ? "Saving..."
                    : initialStatus === "Quotation"
                      ? "Save quotation"
                      : initialStatus === "Paid"
                        ? `Save paid invoice (${paymentMethod})`
                        : "Save & issue invoice"}
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Invoice Payment & CWT Collection Modal */}
      {collectingInvoice && state.businessId && (
        <PhCwtCollectionModal
          open={Boolean(collectingInvoice)}
          onClose={() => setCollectingInvoice(null)}
          sourceType="invoice"
          invoiceId={collectingInvoice.id}
          customerId={collectingInvoice.customerId}
          customerName={collectingInvoice.customerName}
          customerTin={collectingInvoice.customerTin || collectingCustomer?.tin}
          documentNumber={collectingInvoice.invoiceNumber}
          grossAmountDue={collectingInvoice.amount}
          defaultAtcCode={collectingInvoice.estimatedCwtAtc || collectingCustomer?.defaultCwtAtc}
          defaultSubjectToCwt={Boolean(
            collectingInvoice.showEstimatedCwt || collectingCustomer?.isWithholdingAgent,
          )}
          isPhilippines={isPhilippines}
          isCompanyVatRegistered={isCompanyVatRegistered}
          atcs={atcs}
          businessId={state.businessId}
          actorEmail={state.userEmail}
          currencyLabel={state.currency}
          formatMoney={formatPhp}
          paymentMethods={state.paymentMethods}
          onAddPaymentMethod={addCustomPaymentMethod}
          onComplete={async (res) => {
            await markInvoicePaid(collectingInvoice.id, res.grossSettled, res.method);
          }}
        />
      )}
      {gmailInvoice &&
        (() => {
          const gmailCust = state.customers.find((c) => c.id === gmailInvoice.customerId);
          const details = resolveInvoiceCustomerDetails(gmailInvoice, gmailCust);
          const payload = buildInvoiceGmailPayload({
            invoice: {
              ...gmailInvoice,
              customerTin: details.tin,
              customerAddress: details.address,
            },
            customerEmail: details.email ?? "",
            customerAddress: details.address,
            customerPhone: details.phone,
            businessName: state.shopName,
            businessAddress: state.address,
            businessPhone: state.userPhone,
            businessTin: state.tin,
            currencyCode: state.currencyCode,
          });
          return (
            <GmailComposeDialog
              open={Boolean(gmailInvoice)}
              onOpenChange={(next) => !next && setGmailInvoice(null)}
              title={gmailInvoice.status === "Quotation" ? "Send quotation" : "Send invoice"}
              description="Formatted document HTML is copied automatically on open — review below, then click HTML draft to open Gmail and paste (Ctrl+V / Cmd+V)."
              initialTo={payload.to}
              initialSubject={payload.subject}
              initialBodyText={payload.bodyText}
              initialBodyHtml={payload.bodyHtml}
              documentLabel={payload.documentLabel}
              autoCopyOnOpen
            />
          );
        })()}
    </PageStage>
  );
}
