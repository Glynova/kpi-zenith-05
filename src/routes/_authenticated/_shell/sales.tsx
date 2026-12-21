import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Coins,
  FileText,
  Percent,
  Printer,
  Receipt,
  RotateCcw,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import {
  ActionBar,
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  ManagerPinModal,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  formatBusinessRelativeDateLabel,
  getDateRange,
  isoDateKey,
  useBusinessDateKey,
} from "@/lib/date-range";
import { formatExactReceiptDateTime } from "@/lib/format";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { formatOrderFulfillmentSummary, getOrderFulfillmentLabel } from "@/lib/pos-order-details";
import {
  formatPaymentMethodSummaryLabel,
  formatSalePaymentReferenceSummary,
} from "@/lib/pos-split-payment";
import { useShopStore, type ShopSale } from "@/lib/shop-store";
import { isManagerOrOwnerStaffRole } from "@/lib/staff-pins";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { buildThermalReceiptPayloadFromSaleAndSnapshots } from "@/lib/tax/receipt-template";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { printThermalReceipt } from "@/lib/thermal-printer";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/sales")({
  component: SalesHistoryPage,
});

function SalesHistoryPage() {
  const { state, loading, refundSale, discardOfflineSaleItem, verifyStaffPin, formatPhp } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to refund sales" : undefined;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "Paid" | "Pay later" | "Refunded">("all");
  const [dateWindow, setDateWindow] = useState<"all" | "today" | "last7" | "last30">("today");
  const [selected, setSelected] = useState<ShopSale | null>(null);
  const [refundMode, setRefundMode] = useState(false);
  const [refundMethod, setRefundMethod] = useState<"Cash" | "GCash">("Cash");
  const [refundReason, setRefundReason] = useState("Customer changed mind");
  const [refunding, setRefunding] = useState(false);
  const [refundPinOpen, setRefundPinOpen] = useState(false);
  const [cancelPendingOpen, setCancelPendingOpen] = useState(false);
  const [cancelPendingReason, setCancelPendingReason] = useState("Canceled before sync");
  const [cancelingPending, setCancelingPending] = useState(false);
  const [printingReceipt, setPrintingReceipt] = useState(false);

  const tz = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayKey = useBusinessDateKey(tz);

  const { data: taxWorkspace } = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  if (loading) {
    return <ShopLoadingState label="Loading sales history..." />;
  }

  const activeRange =
    dateWindow === "all" || dateWindow === "today"
      ? null
      : getDateRange({ preset: dateWindow }, { timezone: tz });

  const filtered = state.sales.filter((s) => {
    if (filter !== "all" && s.status !== filter) return false;
    if (dateWindow === "today") {
      if (isoDateKey(s.createdAt, tz) !== todayKey) return false;
    } else if (activeRange) {
      const saleDate = isoDateKey(s.createdAt, tz);
      if (!saleDate || saleDate < activeRange.fromDate || saleDate > activeRange.toDate) {
        return false;
      }
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.receiptNo.toLowerCase().includes(q) ||
      s.customerName.toLowerCase().includes(q) ||
      (getOrderFulfillmentLabel(s.orderType) ?? "").toLowerCase().includes(q) ||
      (s.tableLabel ?? "").toLowerCase().includes(q) ||
      (s.fulfillmentNote ?? "").toLowerCase().includes(q) ||
      (s.gcashRef ?? "").toLowerCase().includes(q) ||
      (s.walletAccountName ?? "").toLowerCase().includes(q) ||
      (s.paymentBreakdown ?? []).some(
        (p) =>
          (p.reference ?? "").toLowerCase().includes(q) ||
          (p.walletAccountName ?? "").toLowerCase().includes(q),
      ) ||
      s.items.some((i) => i.name.toLowerCase().includes(q))
    );
  });

  if (selected && refundMode) {
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Refund"
          subtitle={`Receipt ${selected.receiptNo} · ${selected.customerName}`}
          onBack={() => setRefundMode(false)}
        />

        <ReadOnlyUpgradeNotice actionLabel="process refunds" />

        <GroupCard className="space-y-4 p-5">
          <div>
            <span className="block text-xs font-semibold text-muted-foreground">
              Give money back via
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {(["Cash", "GCash"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setRefundMethod(m)}
                  className={cn(
                    "h-12 rounded-2xl text-sm font-semibold",
                    refundMethod === m
                      ? "bg-pill-active text-pill-active-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground">Reason</label>
            <input
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            variant="danger"
            disabled={refunding || isReadOnly}
            title={readOnlyTitle}
            onClick={async () => {
              if (isReadOnly) return;
              const effectiveRole = state.activePosCashier?.role ?? state.businessRole;
              if (!isManagerOrOwnerStaffRole(effectiveRole)) {
                const hasManagerPin = state.staff.some(
                  (s) => s.hasPin && isManagerOrOwnerStaffRole(s.role),
                );
                if (!hasManagerPin) {
                  toast.error(
                    "Manager or owner approval is required for refunds. Set a Manager PIN in Staff first.",
                  );
                  return;
                }
                setRefundPinOpen(true);
                return;
              }
              setRefunding(true);
              try {
                await refundSale(selected.id, `${refundMethod}: ${refundReason}`);
                toast.success(`Refunded ${formatPhp(selected.total)}`);
                setRefundMode(false);
                setSelected(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not refund sale.");
              } finally {
                setRefunding(false);
              }
            }}
          >
            {refunding ? "Refunding..." : `Give ${formatPhp(selected.total)} back`}
          </PrimaryButton>
        </ActionBar>

        <ManagerPinModal
          open={refundPinOpen}
          title="Approve refund"
          reason="Enter an Owner or Manager 4–6 digit PIN to process this refund."
          confirmLabel="Approve refund"
          onClose={() => setRefundPinOpen(false)}
          onVerifyPin={async (enteredPin) => {
            const res = await verifyStaffPin({
              pin: enteredPin,
              requiredRoles: ["Owner", "Manager"],
            });
            if (!res.verified) {
              return res.message || "A Manager or Owner PIN is required.";
            }
            setRefunding(true);
            try {
              const approverNote = res.fullName ? ` (Approved by ${res.fullName})` : "";
              await refundSale(selected.id, `${refundMethod}: ${refundReason}${approverNote}`);
              toast.success(`Refunded ${formatPhp(selected.total)}`);
              setRefundMode(false);
              setSelected(null);
            } finally {
              setRefunding(false);
            }
            return true;
          }}
          onApproved={() => setRefundPinOpen(false)}
        />
      </PageStage>
    );
  }

  if (selected) {
    const serialLookupById = new Map(
      state.serials.filter((s) => s.id && s.serialNumber).map((s) => [s.id, s.serialNumber]),
    );
    const receiptPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: selected,
      activeProfile: taxWorkspace?.profile ?? null,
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
        currencyCode: state.currencyCode || "PHP",
        timezone: state.timezone,
        showVat: state.showVatOnReceipt,
        countryCode: resolvePackCountryCode(state.country || "PH"),
        taxStatus: state.taxStatus || undefined,
        vatRegistered: state.vatRegistered,
        eightPercentIncomeTaxOption: taxWorkspace?.profile.eightPercentIncomeTaxOption,
      },
      serialLookupById,
    });

    return (
      <PageStage size="balanced">
        <BackHeader
          title={`Sale ${selected.receiptNo}`}
          subtitle={`${formatExactReceiptDateTime(selected.createdAt, state.timezone) || selected.timeLabel} · ${selected.cashierName}`}
          onBack={() => setSelected(null)}
          right={
            <StatusPill
              tone={
                selected.status === "Paid"
                  ? "green"
                  : selected.status === "Refunded"
                    ? "red"
                    : "amber"
              }
            >
              {selected.status}
            </StatusPill>
          }
        />

        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <dl className="shop-navy-card p-6 text-center">
              <dt className="text-xs text-white/70">
                {[
                  formatPaymentMethodSummaryLabel(
                    selected.method,
                    selected.paymentBreakdown,
                    selected.walletAccountName,
                  ),
                  getOrderFulfillmentLabel(selected.orderType),
                  selected.tableLabel,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </dt>
              <dd className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums">
                {formatPhp(selected.total)}
              </dd>
              <dd className="mt-1 text-xs text-white/75">{selected.customerName}</dd>
              {(() => {
                const refSummary = formatSalePaymentReferenceSummary({
                  method: selected.method,
                  singleRef: selected.gcashRef,
                  paymentBreakdown: selected.paymentBreakdown,
                });
                return refSummary ? (
                  <dd className="mt-1.5 font-mono text-xs tabular-nums text-white/80">
                    {refSummary}
                  </dd>
                ) : null;
              })()}
              {selected.fulfillmentNote && (
                <dd className="mt-1 text-xs text-white/70">Note: {selected.fulfillmentNote}</dd>
              )}
            </dl>

            <ActionBar align="start">
              <PrimaryButton
                inline
                variant="white"
                disabled={printingReceipt}
                onClick={async () => {
                  setPrintingReceipt(true);
                  try {
                    const res = await printThermalReceipt(receiptPayload, state.receiptSettings);
                    toast.success(
                      res.mode === "system"
                        ? "Receipt opened for printing"
                        : `Printed on ${res.printerLabel ?? "thermal printer"}`,
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not print receipt.");
                  } finally {
                    setPrintingReceipt(false);
                  }
                }}
              >
                <Printer className="size-4" />
                {printingReceipt ? "Printing..." : "Print receipt"}
              </PrimaryButton>
              {selected.status !== "Refunded" &&
                !selected.queuedOffline &&
                !selected.pendingInvoiceNumber && (
                  <PrimaryButton
                    inline
                    variant="white"
                    disabled={isReadOnly}
                    title={readOnlyTitle}
                    onClick={() => setRefundMode(true)}
                  >
                    <RotateCcw className="size-4 text-destructive" />
                    Refund this sale
                  </PrimaryButton>
                )}
              {selected.status !== "Refunded" &&
                (selected.queuedOffline || selected.pendingInvoiceNumber) && (
                  <PrimaryButton
                    inline
                    variant="white"
                    disabled={isReadOnly || cancelingPending}
                    title="Cancels this offline order locally without using an official BIR Sales Invoice number"
                    onClick={() => {
                      setCancelPendingReason("Canceled before sync");
                      setCancelPendingOpen(true);
                    }}
                  >
                    <RotateCcw className="size-4 text-amber-700 dark:text-amber-300" />
                    Cancel local order
                  </PrimaryButton>
                )}
            </ActionBar>
            {selected.queuedOffline || selected.pendingInvoiceNumber ? (
              <p className="text-xs text-muted-foreground">
                Pending Sync · Official BIR void is blocked until synced. Cancel locally to avoid
                consuming an invoice number.
              </p>
            ) : selected.status === "Refunded" ? (
              <p className="text-xs text-muted-foreground">
                This record is already refunded/voided and locked for audit compliance.
              </p>
            ) : null}
            {cancelPendingOpen && (
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <div className="text-sm font-semibold text-foreground">
                  Cancel unsynced order locally?
                </div>
                <p className="text-xs text-muted-foreground">
                  Removes this pending order from the sync queue so no official BIR Sales Invoice
                  number is wasted.
                </p>
                <input
                  value={cancelPendingReason}
                  onChange={(e) => setCancelPendingReason(e.target.value)}
                  placeholder="Reason (e.g. Duplicate ring-up)"
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <PrimaryButton inline variant="white" onClick={() => setCancelPendingOpen(false)}>
                    Keep order
                  </PrimaryButton>
                  <PrimaryButton
                    inline
                    disabled={cancelingPending || !cancelPendingReason.trim()}
                    onClick={async () => {
                      setCancelingPending(true);
                      try {
                        await discardOfflineSaleItem(selected.id);
                        toast.success(
                          `Canceled local order (${cancelPendingReason.trim()}). No invoice number used.`,
                        );
                        setCancelPendingOpen(false);
                        setSelected(null);
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not cancel local order.",
                        );
                      } finally {
                        setCancelingPending(false);
                      }
                    }}
                  >
                    {cancelingPending ? "Canceling..." : "Confirm local cancel"}
                  </PrimaryButton>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <GroupCard>
              {selected.items.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  No line items recorded on this receipt.
                </div>
              ) : (
                selected.items.map((line, i) => (
                  <ListRow
                    key={i}
                    title={line.name}
                    subtitle={`${line.qty} × ${formatPhp(line.price)}`}
                    trailing={
                      <span className="font-display text-sm font-bold tabular-nums">
                        {formatPhp(line.qty * line.price)}
                      </span>
                    }
                  />
                ))
              )}
            </GroupCard>

            <ReceiptPaperPreview payload={receiptPayload} compact />
          </div>
        </div>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Sales history" backTo="/dashboard" />

      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/invoices"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <FileText className="size-3.5 text-primary dark:text-blue-400" />
          Invoices
        </Link>
        <Link
          to="/customers"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <Users className="size-3.5 text-primary dark:text-blue-400" />
          Customers
        </Link>
        <Link
          to="/daily-close"
          search={{ tab: "cash" }}
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <Coins className="size-3.5 text-primary dark:text-blue-400" />
          Cash drawer
        </Link>
        <Link
          to="/promos"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <Percent className="size-3.5 text-primary dark:text-blue-400" />
          Promos
        </Link>
        <Link
          to="/reports"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <BarChart3 className="size-3.5 text-primary dark:text-blue-400" />
          Reports
        </Link>
      </div>

      <SearchField value={search} onChange={setSearch} placeholder="Search receipt or item" />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <FilterPills
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: `All ${state.sales.length}` },
            { id: "Paid", label: "Paid" },
            { id: "Pay later", label: "Pay later" },
            { id: "Refunded", label: "Refunded" },
          ]}
        />
        <FilterPills
          value={dateWindow}
          onChange={setDateWindow}
          options={[
            { id: "today", label: "Today" },
            { id: "last7", label: "7 days" },
            { id: "last30", label: "30 days" },
            { id: "all", label: "All dates" },
          ]}
        />
      </div>

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              {dateWindow === "today" ? "No sales recorded today" : "No sales recorded"}
            </h2>
            {dateWindow === "today" && state.sales.length > 0 && (
              <button
                type="button"
                onClick={() => setDateWindow("all")}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Show all dates ({state.sales.length})
              </button>
            )}
          </div>
        ) : (
          filtered.map((sale) => (
            <ListRow
              key={sale.id}
              onClick={() => setSelected(sale)}
              leading={
                <IconTile
                  tone={
                    sale.status === "Refunded"
                      ? "red"
                      : sale.status === "Pay later"
                        ? "amber"
                        : "green"
                  }
                >
                  <Receipt className="size-5" />
                </IconTile>
              }
              title={`${sale.receiptNo} · ${sale.customerName}`}
              subtitle={[
                sale.timeLabel === "Queued offline"
                  ? "Queued offline"
                  : formatBusinessRelativeDateLabel(sale.createdAt, {
                      timeZone: tz,
                      todayKey,
                    }),
                formatPaymentMethodSummaryLabel(
                  sale.method,
                  sale.paymentBreakdown,
                  sale.walletAccountName,
                ),
                formatSalePaymentReferenceSummary({
                  method: sale.method,
                  singleRef: sale.gcashRef,
                  paymentBreakdown: sale.paymentBreakdown,
                }),
                formatOrderFulfillmentSummary({
                  orderType: sale.orderType,
                  tableLabel: sale.tableLabel,
                  fulfillmentNote: sale.fulfillmentNote,
                }),
              ]
                .filter(Boolean)
                .join(" · ")}
              trailing={
                <div className="text-right">
                  <span className="block font-display text-[15px] font-bold tabular-nums text-foreground">
                    {formatPhp(sale.total)}
                  </span>
                  {sale.status !== "Paid" && (
                    <StatusPill tone={sale.status === "Refunded" ? "red" : "amber"}>
                      {sale.status}
                    </StatusPill>
                  )}
                </div>
              }
              showChevron
            />
          ))
        )}
      </GroupCard>
    </PageStage>
  );
}
