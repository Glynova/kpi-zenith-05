import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  Bell,
  Check,
  Clock,
  CreditCard,
  Gift,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  ScanBarcode,
  ScanLine,
  Share2,
  Smartphone,
  Sparkles,
  Split,
  Star,
  Tag,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { toast } from "sonner";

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
  ShopBannerToast,
  ShopLoadingState,
  ShopLogoBadge,
  StatusPill,
} from "@/components/shop-ui";
import { ImageThumb } from "@/components/image-upload";
import {
  HardwareScannerSetupDialog,
  MobileCameraScannerDialog,
  type ScanLookupOutcome,
} from "@/components/pos-barcode-modals";
import { SendReceiptModal } from "@/components/pos-receipt-modal";
import {
  loadScannerConfig,
  playScanTone,
  saveScannerConfig,
  useHardwareBarcodeScanner,
  type HardwareScannerConfig,
} from "@/lib/barcode-scanner";
import type { Row } from "@/lib/db";
import {
  checkPosQrPhPayment,
  createPosQrPhPayment,
  type PosQrPhResult,
} from "@/lib/qrph.functions";
import {
  appendLoyaltyEntry,
  computePromoMatch,
  fetchRetailModules,
  getCustomerPointsMap,
  redeemGiftCard,
} from "@/lib/retail-modules";
import { ManagerApprovalRequiredError } from "@/lib/sales";
import { useShopStore, type DiningTable, type ShopItem, type ShopSale } from "@/lib/shop-store";
import { printThermalReceipt, type ThermalReceiptPayload } from "@/lib/thermal-printer";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/pos")({
  validateSearch: (search: Record<string, unknown>): { tableId?: string } =>
    typeof search.tableId === "string" ? { tableId: search.tableId } : {},
  component: SellPosPage,
});

type PosView =
  | "sell"
  | "held"
  | "tables"
  | "table-detail"
  | "discount"
  | "charge"
  | "gcash"
  | "split"
  | "complete"
  | "receipt";

function SellPosPage() {
  const { tableId: routeTableId } = Route.useSearch();
  const queryClient = useQueryClient();
  const {
    state,
    loading,
    updateState,
    addToCart,
    setCartQty,
    clearCart,
    holdCurrentOrder,
    resumeHeldOrder,
    completeSale,
    saveTables,
    updateCustomerEmail,
    formatPhp,
  } = useShopStore();

  const [view, setView] = useState<PosView>("sell");
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("All");
  const [busy, setBusy] = useState(false);

  // Dual-mode barcode scanning state (mobile WebRTC camera + desktop/tablet HID hardware)
  const [cameraScannerOpen, setCameraScannerOpen] = useState(false);
  const [hwSetupOpen, setHwSetupOpen] = useState(false);
  const [scannerConfig, setScannerConfig] = useState<HardwareScannerConfig>(() =>
    loadScannerConfig(),
  );

  // Table state
  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [appliedRouteTable, setAppliedRouteTable] = useState<string | null>(null);
  const [kitchenNote, setKitchenNote] = useState("");

  // Option picker for sized items / add-ons
  const [optionPickerItem, setOptionPickerItem] = useState<ShopItem | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<string>("Regular");
  const [selectedChoiceDelta, setSelectedChoiceDelta] = useState(0);

  // Discount + Rewards + Manager PIN state
  const [discountTab, setDiscountTab] = useState<"discounts" | "points" | "gift">("discounts");
  const [customPct, setCustomPct] = useState("10");
  const [scPwdId, setScPwdId] = useState("");
  const [rewardCustomerId, setRewardCustomerId] = useState("");
  const [pointsToUse, setPointsToUse] = useState("0");
  const [giftCodeInput, setGiftCodeInput] = useState("");
  const [pendingPointsRedeem, setPendingPointsRedeem] = useState<{
    customerId: string;
    customerName: string;
    points: number;
    pesoValue: number;
  } | null>(null);
  const [pendingGiftCardRedeem, setPendingGiftCardRedeem] = useState<{
    cardId: string;
    code: string;
    amount: number;
  } | null>(null);
  const [pinModalMode, setPinModalMode] = useState<null | "discount" | "sale">(null);
  const [pendingDiscount, setPendingDiscount] = useState<{ pct: number; label: string } | null>(
    null,
  );
  const [pendingSaleRequest, setPendingSaleRequest] = useState<{
    method: ShopSale["method"];
    extra?: { cashGiven?: number; gcashRef?: string };
  } | null>(null);

  // Payment state
  const [payMethod, setPayMethod] = useState<ShopSale["method"]>("Cash");
  const [cashTendered, setCashTendered] = useState("");
  const [payLaterCustomerId, setPayLaterCustomerId] = useState("");
  const [checkoutCustomerId, setCheckoutCustomerId] = useState("");
  const [splitCash, setSplitCash] = useState("0");
  const [lastSale, setLastSale] = useState<ShopSale | null>(null);
  const [receiptSentToast, setReceiptSentToast] = useState(false);
  const [receiptSentEmail, setReceiptSentEmail] = useState<string | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [sendReceiptOpen, setSendReceiptOpen] = useState(false);

  // Real PayMongo QR Ph / manual GCash verification state
  const [qrState, setQrState] = useState<{
    loading: boolean;
    error: string | null;
    result: PosQrPhResult | null;
  }>({ loading: false, error: null, result: null });
  const [manualGcashRef, setManualGcashRef] = useState("");
  const [checkingQr, setCheckingQr] = useState(false);

  const retailQuery = useQuery({
    queryKey: ["retail-modules", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => fetchRetailModules(state.businessId!),
  });

  useEffect(() => {
    if (routeTableId && routeTableId !== appliedRouteTable && state.tables.length > 0) {
      const match = state.tables.find((t) => t.id === routeTableId);
      if (match) {
        setActiveTableId(match.id);
        setAppliedRouteTable(routeTableId);
        setView("charge");
      }
    }
  }, [routeTableId, appliedRouteTable, state.tables]);

  useEffect(() => {
    setScannerConfig(loadScannerConfig());
  }, []);

  const updateScannerConfig = useCallback((next: HardwareScannerConfig) => {
    setScannerConfig(saveScannerConfig(next));
  }, []);

  const handleBarcodeMatch = useCallback(
    (rawCode: string): ScanLookupOutcome => {
      const q = rawCode.trim().toLowerCase();
      if (!q) return { found: false };
      const match = state.items.find(
        (it) =>
          !it.isIngredientOnly &&
          (it.barcode.trim().toLowerCase() === q || (it.sku ?? "").trim().toLowerCase() === q),
      );
      if (!match) {
        return { found: false };
      }
      if (match.stock === 0) {
        toast.error(`${match.name} is out of stock.`);
        return { found: false };
      }
      addToCart(match);
      toast.success(`Added ${match.name}`);
      return { found: true, label: match.name };
    },
    [state.items, addToCart],
  );

  // Background Desktop/Tablet USB/Bluetooth HID keyboard-wedge barcode listener on Sell
  useHardwareBarcodeScanner({
    enabled: !loading && view === "sell" && !cameraScannerOpen && !hwSetupOpen && !optionPickerItem,
    config: scannerConfig,
    onScan: (result) => {
      const outcome = handleBarcodeMatch(result.code);
      if (scannerConfig.soundEnabled) {
        playScanTone(outcome.found ? "success" : "error");
      }
      if (!outcome.found) {
        toast.error(`No item matches barcode "${result.code}"`);
      }
    },
  });

  const scannerProductRows = useMemo<Row[]>(
    () =>
      state.items
        .filter((it) => !it.isIngredientOnly)
        .map((it) => ({
          id: it.id,
          name: it.name,
          barcode: it.barcode,
          sku: it.sku ?? "",
          selling_price: it.price,
          product_variants: [],
        })),
    [state.items],
  );

  const activeTable: DiningTable | null = activeTableId
    ? (state.tables.find((t) => t.id === activeTableId) ?? null)
    : null;

  const currentLines =
    activeTable &&
    (view === "charge" || view === "gcash" || view === "split" || view === "discount")
      ? activeTable.items
      : state.cart;
  const subtotal = currentLines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const discountPct = state.activeDiscount?.pct ?? 0;
  const discountAmt = Math.round((subtotal * discountPct) / 100);
  const totalDue = Math.max(0, subtotal - discountAmt);

  const retailData = retailQuery.data;
  const promoMatch = useMemo(
    () => (retailData ? computePromoMatch(retailData.promotions, currentLines, state.items) : null),
    [retailData, currentLines, state.items],
  );
  const customerPointsMap = useMemo(
    () => (retailData ? getCustomerPointsMap(retailData.loyaltyLedger) : new Map<string, number>()),
    [retailData],
  );

  const finalizePayment = useCallback(
    async (
      method: ShopSale["method"],
      extra?: { cashGiven?: number; gcashRef?: string; pin?: string },
    ) => {
      const selectedCustId =
        method === "Pay later"
          ? payLaterCustomerId || state.customers[0]?.id
          : checkoutCustomerId || pendingPointsRedeem?.customerId || undefined;
      const customer = selectedCustId
        ? state.customers.find((c) => c.id === selectedCustId)
        : undefined;
      if (method === "Pay later" && !customer) {
        toast.error("Add a customer first before using Pay later.");
        return;
      }
      setBusy(true);
      try {
        const sale = await completeSale({
          method,
          customerName: customer?.name,
          customerId: customer?.id,
          cashGiven: extra?.cashGiven,
          gcashRef: extra?.gcashRef,
          tableId: activeTable?.id,
          pin: extra?.pin ?? null,
        });

        if (state.businessId) {
          if (pendingPointsRedeem && pendingPointsRedeem.points > 0) {
            await appendLoyaltyEntry(state.businessId, {
              customerId: pendingPointsRedeem.customerId,
              customerName: pendingPointsRedeem.customerName,
              points: -pendingPointsRedeem.points,
              note: `Redeemed on ${sale.receiptNo}`,
              saleId: sale.id,
              userId: state.userId,
            }).catch(() => {});
          } else if (
            customer &&
            retailData?.loyaltyConfig.enabled &&
            sale.total >= retailData.loyaltyConfig.earnPesoPerPoint
          ) {
            const earned = Math.floor(sale.total / retailData.loyaltyConfig.earnPesoPerPoint);
            if (earned > 0) {
              await appendLoyaltyEntry(state.businessId, {
                customerId: customer.id,
                customerName: customer.name,
                points: earned,
                note: `Earned on ${sale.receiptNo}`,
                saleId: sale.id,
                userId: state.userId,
              }).catch(() => {});
            }
          }

          if (pendingGiftCardRedeem && pendingGiftCardRedeem.amount > 0) {
            await redeemGiftCard(state.businessId, {
              cardId: pendingGiftCardRedeem.cardId,
              amountToUse: pendingGiftCardRedeem.amount,
              saleId: sale.id,
              userId: state.userId,
            }).catch(() => {});
          }

          void queryClient.invalidateQueries({ queryKey: ["retail-modules", state.businessId] });
        }

        setPendingPointsRedeem(null);
        setPendingGiftCardRedeem(null);
        setLastSale(sale);
        setCheckoutCustomerId("");
        setActiveTableId(null);
        setReceiptSentToast(false);
        setReceiptSentEmail(null);
        setSendReceiptOpen(false);
        setManualGcashRef("");
        setQrState({ loading: false, error: null, result: null });
        setView("complete");
      } catch (err) {
        if (
          err instanceof ManagerApprovalRequiredError ||
          (err instanceof Error && err.message.toLowerCase().includes("manager approval"))
        ) {
          setPendingSaleRequest({ method, extra });
          setPinModalMode("sale");
        } else {
          toast.error(err instanceof Error ? err.message : "Could not complete sale.");
        }
      } finally {
        setBusy(false);
      }
    },
    [
      payLaterCustomerId,
      checkoutCustomerId,
      pendingPointsRedeem,
      pendingGiftCardRedeem,
      state.customers,
      state.businessId,
      state.userId,
      retailData,
      queryClient,
      completeSale,
      activeTable?.id,
    ],
  );

  const startPosQrPh = useCallback(async () => {
    if (!state.businessId || totalDue <= 0) return;
    setQrState({ loading: true, error: null, result: null });
    try {
      const res = await createPosQrPhPayment({
        data: {
          businessId: state.businessId,
          amountPhp: totalDue,
          description: `${state.shopName || "Daraven"} POS checkout`,
        },
      });
      setQrState({ loading: false, error: null, result: res });
    } catch (err) {
      setQrState({
        loading: false,
        error: err instanceof Error ? err.message : "Could not check PayMongo QR Ph status.",
        result: null,
      });
    }
  }, [state.businessId, state.shopName, totalDue]);

  useEffect(() => {
    if (view !== "gcash" || !state.businessId) return;
    if (!qrState.result || !qrState.result.configured) return;
    const intentId = qrState.result.payment_intent_id;
    let active = true;
    const timer = window.setInterval(async () => {
      if (!active || busy) return;
      try {
        const res = await checkPosQrPhPayment({
          data: { businessId: state.businessId!, paymentIntentId: intentId },
        });
        if (active && res.paid) {
          window.clearInterval(timer);
          await finalizePayment("GCash", {
            gcashRef: res.paymentId || intentId,
          });
        }
      } catch {
        // Keep silent during background polling; manual check surfaces any error
      }
    }, 3500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [view, qrState.result, state.businessId, busy, finalizePayment]);

  if (loading) {
    return <ShopLoadingState label="Loading register..." />;
  }

  const unreadAlerts = state.notifications.filter((n) => n.unread).length;
  const totalItemsCount = state.cart.reduce((s, l) => s + l.qty, 0);

  const categories = Array.from(
    new Set([
      "All",
      ...state.categories.filter((c) => c.name !== "Ingredients").map((c) => c.name),
    ]),
  );
  const sellableItems = state.items.filter((it) => {
    if (it.isIngredientOnly) return false;
    if (cat !== "All" && it.category !== cat) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      it.name.toLowerCase().includes(q) ||
      it.barcode.toLowerCase().includes(q) ||
      (it.sku ?? "").toLowerCase().includes(q)
    );
  });

  function handleTapItem(item: ShopItem) {
    if (item.optionGroups && item.optionGroups.length > 0) {
      setOptionPickerItem(item);
      setSelectedChoice(item.optionGroups[0].choices[0]?.label ?? "Regular");
      setSelectedChoiceDelta(item.optionGroups[0].choices[0]?.priceDelta ?? 0);
      return;
    }
    addToCart(item);
  }

  function applyDiscount(pct: number, label: string, idNumber?: string) {
    if (pct > 20) {
      setPendingDiscount({ pct, label });
      setPinModalMode("discount");
      return;
    }
    updateState((prev) => ({
      ...prev,
      activeDiscount: { pct, label, idNumber },
    }));
    toast.success(`Applied ${label}`);
    setView("charge");
  }

  /* 16 Held orders */
  if (view === "held") {
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Held orders"
          subtitle="Tap an order to bring it back to Sell."
          onBack={() => setView("sell")}
        />

        {state.cart.length > 0 && (
          <PrimaryButton
            variant="soft"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await holdCurrentOrder(`Order ${state.heldOrders.length + 1}`);
                toast.success("Order put on hold");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not hold order.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Put current cart on hold ({totalItemsCount} items)
          </PrimaryButton>
        )}

        <GroupCard>
          {state.heldOrders.length === 0 ? (
            <div className="p-7 text-center">
              <p className="font-display text-base font-bold text-foreground">No held orders</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Put an order on hold when a customer steps aside.
              </p>
            </div>
          ) : (
            state.heldOrders.map((hold) => {
              const sum = hold.items.reduce((s, l) => s + l.qty * l.price, 0);
              return (
                <ListRow
                  key={hold.id}
                  onClick={async () => {
                    try {
                      await resumeHeldOrder(hold.id);
                      toast.success(`Brought back ${hold.label}`);
                      setView("sell");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not resume order.");
                    }
                  }}
                  leading={
                    <IconTile tone="amber">
                      <PauseCircle className="size-5" />
                    </IconTile>
                  }
                  title={hold.label}
                  subtitle={`${hold.items.reduce((s, l) => s + l.qty, 0)} items · ${hold.savedAt}`}
                  trailing={<StatusPill tone="blue">{formatPhp(sum)}</StatusPill>}
                  showChevron
                />
              );
            })
          )}
        </GroupCard>
      </PageStage>
    );
  }

  /* Y5 Tables */
  if (view === "tables") {
    return (
      <PageStage size="balanced">
        <BackHeader
          title="Tables"
          subtitle="Tap a table to take an order or get the bill."
          onBack={() => setView("sell")}
          right={
            <button
              type="button"
              onClick={async () => {
                const nextNum = state.tables.length + 1;
                const nextTables: DiningTable[] = [
                  ...state.tables,
                  {
                    id: `tbl-${Date.now()}`,
                    number: `Table ${nextNum}`,
                    seats: 4,
                    status: "Free",
                    items: [],
                  },
                ];
                await saveTables(nextTables);
                toast.success(`Added Table ${nextNum}`);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground"
            >
              <Plus className="size-3.5" />
              Add table
            </button>
          }
        />

        {state.tables.length === 0 ? (
          <GroupCard className="p-7 text-center">
            <p className="font-display text-base font-bold text-foreground">No tables set up yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add tables for dine-in orders and table bills.
            </p>
          </GroupCard>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {state.tables.map((tbl) => {
              const total = tbl.items.reduce((s, l) => s + l.qty * l.price, 0);
              return (
                <button
                  key={tbl.id}
                  type="button"
                  onClick={() => {
                    setActiveTableId(tbl.id);
                    setKitchenNote(tbl.kitchenNote ?? "");
                    setView("table-detail");
                  }}
                  className={cn(
                    "shop-card-interactive flex flex-col items-start justify-between gap-4 p-4 text-left",
                    tbl.status === "Bill asked" && "ring-2 ring-[#E3B055]",
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-display text-lg font-bold text-foreground">
                      {tbl.number}
                    </span>
                    <StatusPill
                      tone={
                        tbl.status === "Free"
                          ? "green"
                          : tbl.status === "Bill asked"
                            ? "blue"
                            : "amber"
                      }
                    >
                      {tbl.status}
                    </StatusPill>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {tbl.items.length > 0
                      ? `${tbl.items.reduce((s, l) => s + l.qty, 0)} items · ${formatPhp(total)}`
                      : `${tbl.seats} seats · Open`}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </PageStage>
    );
  }

  /* Y6 Table order */
  if (view === "table-detail" && activeTable) {
    const tblTotal = activeTable.items.reduce((s, l) => s + l.qty * l.price, 0);
    return (
      <PageStage size="narrow">
        <BackHeader
          title={activeTable.number}
          subtitle={`${activeTable.seats} seats · ${activeTable.status}`}
          onBack={() => setView("tables")}
          right={
            <StatusPill tone={activeTable.status === "Free" ? "green" : "amber"}>
              {activeTable.status}
            </StatusPill>
          }
        />

        <GroupCard>
          {activeTable.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No items yet. Tap below to add an item from your menu.
            </div>
          ) : (
            activeTable.items.map((line, i) => (
              <ListRow
                key={`${line.itemId}-${i}`}
                title={`${line.qty}× ${line.name}`}
                trailing={
                  <span className="font-display text-sm font-bold tabular-nums text-foreground">
                    {formatPhp(line.qty * line.price)}
                  </span>
                }
              />
            ))
          )}
        </GroupCard>

        <GroupCard className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            {state.items.slice(0, 6).map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={async () => {
                  const nextTables = state.tables.map((tb) =>
                    tb.id === activeTable.id
                      ? {
                          ...tb,
                          status: (tb.status === "Free"
                            ? "Busy"
                            : tb.status) as DiningTable["status"],
                          items: [
                            ...tb.items,
                            { itemId: it.id, name: it.name, qty: 1, price: it.price },
                          ],
                        }
                      : tb,
                  );
                  await saveTables(nextTables);
                }}
                className="rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-primary dark:text-blue-300"
              >
                + {it.name}
              </button>
            ))}
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Kitchen note</label>
            <input
              value={kitchenNote}
              onChange={(e) => setKitchenNote(e.target.value)}
              placeholder="Add note for kitchen"
              className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </GroupCard>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PrimaryButton
            variant="white"
            onClick={async () => {
              const nextTables = state.tables.map((tb) =>
                tb.id === activeTable.id
                  ? {
                      ...tb,
                      status: "Bill asked" as const,
                      kitchenNote,
                      sentToKitchen: true,
                    }
                  : tb,
              );
              await saveTables(nextTables);
              toast.success("Sent to kitchen & bill marked!");
            }}
          >
            Send to kitchen
          </PrimaryButton>
          <PrimaryButton
            disabled={activeTable.items.length === 0}
            onClick={() => setView("charge")}
          >
            Charge {formatPhp(tblTotal)}
          </PrimaryButton>
        </div>
      </PageStage>
    );
  }

  /* 15 Add a discount, use points, or redeem gift card */
  if (view === "discount") {
    const activeRewardCustId = rewardCustomerId || state.customers[0]?.id || "";
    const activeRewardCust = state.customers.find((c) => c.id === activeRewardCustId) ?? null;
    const availPts = activeRewardCust
      ? Math.max(0, customerPointsMap.get(activeRewardCust.id) ?? 0)
      : 0;
    const pesoPerPt = retailData?.loyaltyConfig.redeemPesoPerPoint ?? 1;
    const ptsChosen = Math.min(availPts, Math.max(0, Number(pointsToUse) || 0));
    const ptsPeso = ptsChosen * pesoPerPt;

    const cleanCode = giftCodeInput.trim().toUpperCase();
    const matchedGift = retailData?.giftCards.find(
      (g) => g.code.toUpperCase() === cleanCode && g.status === "active" && g.remainingBalance > 0,
    );

    return (
      <PageStage size="narrow">
        <BackHeader title="Discounts & rewards" onBack={() => setView("charge")} />

        <FilterPills
          singleRow
          value={discountTab}
          onChange={setDiscountTab}
          options={[
            { id: "discounts", label: "Discounts" },
            { id: "points", label: "Use points" },
            { id: "gift", label: "Gift card" },
          ]}
        />

        {discountTab === "discounts" && (
          <>
            {promoMatch && (
              <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3">
                  <IconTile tone="amber">
                    <Sparkles className="size-5" />
                  </IconTile>
                  <div>
                    <p className="font-display text-sm font-extrabold text-foreground">
                      {promoMatch.promo.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Saves {formatPhp(promoMatch.discountAmount)} on this basket
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPendingPointsRedeem(null);
                    setPendingGiftCardRedeem(null);
                    applyDiscount(promoMatch.pctEquivalent, promoMatch.promo.name);
                  }}
                  className="h-10 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground"
                >
                  Apply promo
                </button>
              </GroupCard>
            )}

            <GroupCard className="space-y-3 p-4">
              <p className="text-xs font-semibold text-muted-foreground">
                Senior / PWD ID (optional for BIR log)
              </p>
              <input
                value={scPwdId}
                onChange={(e) => setScPwdId(e.target.value)}
                placeholder="Senior or PWD ID number"
                className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {[
                  { pct: 20, label: "Senior / PWD 20%" },
                  { pct: 10, label: "Staff / Promo 10%" },
                  { pct: 15, label: "VIP 15%" },
                  { pct: 0, label: "No discount" },
                ].map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    onClick={() => {
                      setPendingPointsRedeem(null);
                      setPendingGiftCardRedeem(null);
                      if (d.pct === 0) {
                        updateState((p) => ({ ...p, activeDiscount: null }));
                        setView("charge");
                        return;
                      }
                      applyDiscount(d.pct, d.label, scPwdId);
                    }}
                    className="flex h-14 flex-col items-start justify-center rounded-2xl bg-muted/60 px-4 text-left hover:bg-secondary"
                  >
                    <span className="font-display text-sm font-bold text-foreground">
                      {d.label}
                    </span>
                  </button>
                ))}
              </div>
            </GroupCard>

            <GroupCard className="space-y-3 p-4">
              <label className="text-xs font-semibold text-muted-foreground">
                Custom % (above 20% requires manager PIN)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={customPct}
                  onChange={(e) => setCustomPct(e.target.value)}
                  className="h-12 flex-1 rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPendingPointsRedeem(null);
                    setPendingGiftCardRedeem(null);
                    applyDiscount(Number(customPct) || 0, `Custom ${customPct}%`);
                  }}
                  className="rounded-2xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground"
                >
                  Apply
                </button>
              </div>
            </GroupCard>
          </>
        )}

        {discountTab === "points" && (
          <GroupCard className="space-y-4 p-5">
            {state.customers.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add customers first under Customers to earn and redeem loyalty points.
              </p>
            ) : (
              <>
                <div>
                  <label className="text-xs font-extrabold text-muted-foreground">Customer</label>
                  <select
                    value={activeRewardCustId}
                    onChange={(e) => {
                      setRewardCustomerId(e.target.value);
                      setPointsToUse("0");
                    }}
                    className="mt-1 h-12 w-full rounded-[16px] border border-border bg-input-bg px-3.5 text-sm font-bold text-foreground"
                  >
                    {state.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({Math.max(0, customerPointsMap.get(c.id) ?? 0)} pts)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between rounded-[16px] bg-muted/50 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <Star className="size-4 text-[#E3B055]" />
                    <span className="text-sm font-bold text-foreground">
                      {availPts} points available
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-muted-foreground">
                    Worth {formatPhp(availPts * pesoPerPt)}
                  </span>
                </div>

                <div>
                  <label className="text-xs font-extrabold text-muted-foreground">
                    Points to redeem
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[50, 120, availPts]
                      .filter((n, i, arr) => n > 0 && n <= availPts && arr.indexOf(n) === i)
                      .map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setPointsToUse(String(amt))}
                          className={cn(
                            "h-10 rounded-[22px] px-4 text-xs font-bold",
                            Number(pointsToUse) === amt
                              ? "bg-pill-active text-pill-active-foreground"
                              : "border border-border bg-background text-foreground",
                          )}
                        >
                          {amt === availPts ? `All ${amt}` : amt}
                        </button>
                      ))}
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={availPts}
                    value={pointsToUse}
                    onChange={(e) => setPointsToUse(e.target.value)}
                    className="mt-2.5 h-12 w-full rounded-[16px] border border-border bg-input-bg px-4 font-display text-lg font-bold tabular-nums text-foreground"
                  />
                </div>

                <PrimaryButton
                  disabled={ptsChosen <= 0 || subtotal <= 0}
                  onClick={() => {
                    if (!activeRewardCust || ptsChosen <= 0 || subtotal <= 0) return;
                    const usablePeso = Math.min(subtotal, ptsPeso);
                    const pct = Math.min(
                      100,
                      Math.max(1, Math.round((usablePeso / subtotal) * 100)),
                    );
                    setPendingGiftCardRedeem(null);
                    setPendingPointsRedeem({
                      customerId: activeRewardCust.id,
                      customerName: activeRewardCust.name,
                      points: ptsChosen,
                      pesoValue: usablePeso,
                    });
                    setCheckoutCustomerId(activeRewardCust.id);
                    updateState((prev) => ({
                      ...prev,
                      activeDiscount: { pct, label: `${ptsChosen} loyalty pts` },
                    }));
                    toast.success(`Applied ${ptsChosen} points (-${formatPhp(usablePeso)})`);
                    setView("charge");
                  }}
                >
                  Use {ptsChosen} points (-{formatPhp(Math.min(subtotal, ptsPeso))})
                </PrimaryButton>
              </>
            )}
          </GroupCard>
        )}

        {discountTab === "gift" && (
          <GroupCard className="space-y-4 p-5">
            <div>
              <label className="text-xs font-extrabold text-muted-foreground">Gift card code</label>
              <input
                value={giftCodeInput}
                onChange={(e) => setGiftCodeInput(e.target.value)}
                placeholder="GC-1234"
                className="mt-1 h-12 w-full rounded-[16px] border border-border bg-input-bg px-4 font-mono text-base font-bold uppercase text-foreground"
              />
            </div>

            {matchedGift ? (
              <div className="flex items-center justify-between rounded-[16px] bg-[#DFF5EC] px-4 py-3 text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]">
                <div className="flex items-center gap-2">
                  <Gift className="size-4" />
                  <span className="text-sm font-bold">{matchedGift.recipientName}</span>
                </div>
                <span className="font-display text-sm font-extrabold tabular-nums">
                  {formatPhp(matchedGift.remainingBalance)} left
                </span>
              </div>
            ) : cleanCode ? (
              <p className="text-xs font-semibold text-destructive">
                No active gift card matches &quot;{cleanCode}&quot;.
              </p>
            ) : null}

            <PrimaryButton
              disabled={!matchedGift || subtotal <= 0}
              onClick={() => {
                if (!matchedGift || subtotal <= 0) return;
                const usable = Math.min(subtotal, matchedGift.remainingBalance);
                const pct = Math.min(100, Math.max(1, Math.round((usable / subtotal) * 100)));
                setPendingPointsRedeem(null);
                setPendingGiftCardRedeem({
                  cardId: matchedGift.id,
                  code: matchedGift.code,
                  amount: usable,
                });
                updateState((prev) => ({
                  ...prev,
                  activeDiscount: { pct, label: `Gift card ${matchedGift.code}` },
                }));
                toast.success(`Applied ${matchedGift.code} (-${formatPhp(usable)})`);
                setView("charge");
              }}
            >
              Redeem gift card
            </PrimaryButton>
          </GroupCard>
        )}

        <ManagerPinModal
          open={pinModalMode === "discount"}
          onClose={() => setPinModalMode(null)}
          onApproved={() => {
            setPinModalMode(null);
            if (pendingDiscount) {
              updateState((prev) => ({
                ...prev,
                activeDiscount: pendingDiscount,
              }));
              toast.success(`Manager approved ${pendingDiscount.label}`);
              setPendingDiscount(null);
              setView("charge");
            }
          }}
        />
      </PageStage>
    );
  }

  /* Y3 Pay with GCash (QR Ph) */
  if (view === "gcash") {
    const qrResult = qrState.result;
    return (
      <PageStage size="narrow">
        <BackHeader title="Pay with GCash" onBack={() => setView("charge")} />

        <GroupCard className="space-y-4 p-6 text-center">
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              Amount due via QR Ph / GCash
            </p>
            <p className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums text-foreground">
              {formatPhp(totalDue)}
            </p>
          </div>

          {qrState.loading ? (
            <div className="py-8">
              <ShopLoadingState label="Generating live PayMongo QR Ph..." />
            </div>
          ) : qrResult && qrResult.configured ? (
            <div className="space-y-3">
              <div className="mx-auto flex size-52 items-center justify-center rounded-2xl border border-border bg-white p-3">
                <img
                  src={qrResult.qr_image}
                  alt="Live QR Ph payment code"
                  className="size-full object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <StatusPill tone="green">Live PayMongo QR Ph ({qrResult.mode})</StatusPill>
              </div>
              <p className="text-xs text-muted-foreground">
                Waiting automatically for customer payment confirmation.
              </p>
              <button
                type="button"
                disabled={checkingQr || busy}
                onClick={async () => {
                  if (!state.businessId) return;
                  setCheckingQr(true);
                  try {
                    const res = await checkPosQrPhPayment({
                      data: {
                        businessId: state.businessId,
                        paymentIntentId: qrResult.payment_intent_id,
                      },
                    });
                    if (res.paid) {
                      await finalizePayment("GCash", {
                        gcashRef: res.paymentId || qrResult.payment_intent_id,
                      });
                    } else {
                      toast("Payment is still pending. Ask the customer to complete the scan.");
                    }
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not check payment.");
                  } finally {
                    setCheckingQr(false);
                  }
                }}
                className="inline-flex h-10 items-center justify-center rounded-full bg-secondary px-4 text-xs font-semibold text-primary hover:bg-secondary/80 dark:text-blue-300"
              >
                {checkingQr ? "Checking..." : "Check payment status"}
              </button>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl bg-muted/50 p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-sm font-bold text-foreground">
                  Automated PayMongo QR Ph is not configured
                </p>
                <StatusPill tone="amber">Setup needed</StatusPill>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {qrState.error
                  ? qrState.error
                  : "Add PayMongo API keys on the server to display live verified QR Ph codes at checkout. If the customer sent money directly to your shop GCash wallet or standee QR, enter their reference number below to record the sale."}
              </p>
              {qrState.error && (
                <button
                  type="button"
                  onClick={() => void startPosQrPh()}
                  className="text-xs font-semibold text-primary hover:underline dark:text-blue-300"
                >
                  Retry PayMongo check
                </button>
              )}
            </div>
          )}
        </GroupCard>

        <GroupCard className="space-y-3 p-4">
          <label htmlFor="pos-gcash-ref" className="text-xs font-semibold text-muted-foreground">
            Direct GCash / wallet reference number
          </label>
          <input
            id="pos-gcash-ref"
            value={manualGcashRef}
            onChange={(e) => setManualGcashRef(e.target.value)}
            placeholder="Enter customer GCash reference number"
            className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
          />
          <PrimaryButton
            disabled={busy || !manualGcashRef.trim()}
            onClick={() =>
              void finalizePayment("GCash", {
                gcashRef: manualGcashRef.trim(),
              })
            }
          >
            {busy ? "Recording..." : `Record verified GCash · ${formatPhp(totalDue)}`}
          </PrimaryButton>
        </GroupCard>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter manager PIN to allow this sale."
          onClose={() => {
            setPinModalMode(null);
            setPendingSaleRequest(null);
          }}
          onApproved={(pin) => {
            const req = pendingSaleRequest;
            setPinModalMode(null);
            setPendingSaleRequest(null);
            if (req) {
              void finalizePayment(req.method, { ...req.extra, pin });
            }
          }}
        />
      </PageStage>
    );
  }

  /* Y4 Split payment */
  if (view === "split") {
    const cashPart = Math.min(totalDue, Math.max(0, Number(splitCash) || 0));
    const gcashPart = Math.max(0, totalDue - cashPart);
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Split payment"
          subtitle={`Total to pay: ${formatPhp(totalDue)}`}
          onBack={() => setView("charge")}
        />

        <GroupCard className="space-y-4 p-5">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              Cash amount ({state.currency})
            </label>
            <input
              type="number"
              value={splitCash}
              onChange={(e) => setSplitCash(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-lg font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-secondary p-4">
            <span className="text-sm font-semibold text-foreground">Remaining by GCash / Card</span>
            <span className="font-display text-xl font-bold tabular-nums text-primary dark:text-blue-300">
              {formatPhp(gcashPart)}
            </span>
          </div>
        </GroupCard>

        <PrimaryButton
          disabled={busy}
          onClick={() => void finalizePayment("Split", { cashGiven: cashPart })}
        >
          {busy ? "Saving..." : "Complete split sale"}
        </PrimaryButton>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter manager PIN to allow this sale."
          onClose={() => {
            setPinModalMode(null);
            setPendingSaleRequest(null);
          }}
          onApproved={(pin) => {
            const req = pendingSaleRequest;
            setPinModalMode(null);
            setPendingSaleRequest(null);
            if (req) {
              void finalizePayment(req.method, { ...req.extra, pin });
            }
          }}
        />
      </PageStage>
    );
  }

  /* 3 Charge */
  if (view === "charge") {
    const numericCash = cashTendered === "" ? totalDue : Number(cashTendered) || 0;
    const change = Math.max(0, numericCash - totalDue);

    return (
      <PageStage size="narrow">
        <BackHeader
          title="Charge"
          onBack={() => setView(activeTable ? "table-detail" : "sell")}
          right={
            <button
              type="button"
              onClick={() => setView("discount")}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              <Tag className="size-3.5" />
              {state.activeDiscount ? state.activeDiscount.label : "Add discount"}
            </button>
          }
        />

        <div className="shop-navy-card p-6 text-center">
          <p className="text-sm text-white/75">Total to pay</p>
          <p className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums text-white">
            {formatPhp(totalDue)}
          </p>
          {discountAmt > 0 && (
            <p className="mt-1 text-xs font-semibold text-[#E3B055]">
              Includes {state.activeDiscount?.label} (-{formatPhp(discountAmt)})
            </p>
          )}
        </div>

        {promoMatch && !state.activeDiscount && (
          <GroupCard className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Sparkles className="size-4 shrink-0 text-[#E3B055]" />
              <span className="truncate text-xs font-bold text-foreground">
                Promo ready: {promoMatch.promo.name} (-{formatPhp(promoMatch.discountAmount)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => applyDiscount(promoMatch.pctEquivalent, promoMatch.promo.name)}
              className="shrink-0 rounded-full bg-secondary px-3 py-1 text-xs font-extrabold text-primary"
            >
              Apply
            </button>
          </GroupCard>
        )}

        {state.customers.length > 0 && payMethod !== "Pay later" && (
          <GroupCard className="flex items-center justify-between gap-3 px-4 py-3">
            <label
              htmlFor="pos-loyalty-cust"
              className="shrink-0 text-xs font-bold text-muted-foreground"
            >
              Customer (points)
            </label>
            <select
              id="pos-loyalty-cust"
              value={checkoutCustomerId}
              onChange={(e) => setCheckoutCustomerId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-input-bg px-3 text-xs font-bold text-foreground"
            >
              <option value="">Walk-in (no points)</option>
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({Math.max(0, customerPointsMap.get(c.id) ?? 0)} pts)
                </option>
              ))}
            </select>
          </GroupCard>
        )}

        {/* Payment Method Selector */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {[
            { id: "Cash" as const, icon: Banknote, label: "Cash" },
            { id: "GCash" as const, icon: Smartphone, label: "GCash" },
            { id: "Card" as const, icon: CreditCard, label: "Card" },
            { id: "Pay later" as const, icon: Clock, label: "Pay later" },
            { id: "Split" as const, icon: Split, label: "Split" },
          ].map((m) => {
            const Icon = m.icon;
            const active = payMethod === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (m.id === "GCash") {
                    setView("gcash");
                    void startPosQrPh();
                    return;
                  }
                  if (m.id === "Split") {
                    setSplitCash(String(Math.floor(totalDue / 2)));
                    setView("split");
                    return;
                  }
                  setPayMethod(m.id);
                }}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-semibold transition",
                  active
                    ? "bg-pill-active text-pill-active-foreground shadow-sm"
                    : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                )}
              >
                <Icon className="size-4.5" />
                {m.label}
              </button>
            );
          })}
        </div>

        {payMethod === "Cash" && (
          <GroupCard className="space-y-4 p-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Cash received ({state.currency})
              </label>
              <input
                type="number"
                value={cashTendered === "" ? String(totalDue) : cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                className="mt-1.5 h-13 w-full rounded-2xl border border-border bg-input-bg px-4 font-display text-2xl font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {[totalDue, 200, 500, 1000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setCashTendered(String(amt))}
                  className="h-10 rounded-full bg-muted/70 px-4 text-sm font-semibold text-foreground ring-1 ring-border hover:bg-secondary"
                >
                  {amt === totalDue ? `Exact (${formatPhp(amt)})` : formatPhp(amt)}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <span>Change to give back</span>
              <span className="font-display text-xl font-bold tabular-nums">
                {formatPhp(change)}
              </span>
            </div>
          </GroupCard>
        )}

        {payMethod === "Pay later" && (
          <GroupCard className="space-y-3 p-5">
            <label className="text-xs font-semibold text-muted-foreground">
              Which customer owes this?
            </label>
            {state.customers.length === 0 ? (
              <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                No saved customers yet. Add one under Customers to allow pay-later tabs.
              </div>
            ) : (
              <select
                value={payLaterCustomerId || state.customers[0]?.id || ""}
                onChange={(e) => setPayLaterCustomerId(e.target.value)}
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              >
                {state.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.balanceOwed > 0 ? `Owes ${formatPhp(c.balanceOwed)}` : "Paid up"})
                  </option>
                ))}
              </select>
            )}
          </GroupCard>
        )}

        <ActionBar>
          <PrimaryButton
            inline
            disabled={busy}
            onClick={() =>
              void finalizePayment(payMethod, {
                cashGiven: payMethod === "Cash" ? numericCash : undefined,
              })
            }
          >
            {busy ? "Processing..." : `Complete sale · ${formatPhp(totalDue)}`}
          </PrimaryButton>
        </ActionBar>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter manager PIN to allow this sale."
          onClose={() => {
            setPinModalMode(null);
            setPendingSaleRequest(null);
          }}
          onApproved={(pin) => {
            const req = pendingSaleRequest;
            setPinModalMode(null);
            setPendingSaleRequest(null);
            if (req) {
              void finalizePayment(req.method, { ...req.extra, pin });
            }
          }}
        />
      </PageStage>
    );
  }

  function buildSaleReceiptPayload(sale: ShopSale): ThermalReceiptPayload {
    return {
      receiptNo: sale.receiptNo,
      shopName: state.shopName || "My Shop",
      shopAddress: state.address || undefined,
      shopPhone: state.userPhone || undefined,
      shopEmail: state.userEmail || undefined,
      tin: state.tin || undefined,
      logoUrl: state.businessLogoUrl,
      createdAt: sale.createdAt,
      timeLabel: sale.timeLabel,
      cashierName: sale.cashierName,
      customerName: sale.customerName,
      paymentMethod: sale.method,
      items: sale.items.map((item) => ({
        name: item.name,
        qty: item.qty,
        price: item.price,
        note: item.note,
      })),
      subtotal: sale.subtotal,
      discountLabel: sale.discountLabel,
      discountAmount: sale.discountAmount,
      discountIdNumber: sale.discountIdNumber,
      total: sale.total,
      cashGiven: sale.cashGiven,
      changeGiven: sale.changeGiven,
      gcashRef: sale.gcashRef,
      currencyCode: state.currencyCode || "PHP",
      showVat: state.showVatOnReceipt,
      footer: state.receiptFooter || state.receiptSettings.footer || undefined,
    };
  }

  async function handlePrintSaleReceipt(sale: ShopSale) {
    setPrintingReceipt(true);
    try {
      const payload = buildSaleReceiptPayload(sale);
      const result = await printThermalReceipt(payload, state.receiptSettings);
      toast.success(
        result.mode === "system"
          ? "Thermal receipt opened for printing"
          : `Printed on ${result.printerLabel ?? "thermal printer"}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not print receipt.");
    } finally {
      setPrintingReceipt(false);
    }
  }

  /* 4 Sale complete */
  if (view === "complete" && lastSale) {
    const receiptPayload = buildSaleReceiptPayload(lastSale);
    return (
      <PageStage size="narrow" className="py-4">
        {receiptSentToast && (
          <ShopBannerToast
            text={receiptSentEmail ? `Receipt sent to ${receiptSentEmail}!` : "Receipt sent!"}
          />
        )}

        <div className="shop-card rounded-[28px] p-7 text-center">
          <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
            <Check className="size-8 stroke-[2.5]" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-extrabold text-foreground">
            Sale complete!
          </h1>
          <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-primary dark:text-blue-300">
            {formatPhp(lastSale.total)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Receipt {lastSale.receiptNo} · {lastSale.method}
          </p>

          {lastSale.changeGiven !== undefined && lastSale.changeGiven > 0 && (
            <div className="mt-4 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              Give change: {formatPhp(lastSale.changeGiven)}
            </div>
          )}

          <div className="mt-6 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setView("receipt")}
              className="flex h-12 flex-col items-center justify-center gap-1 rounded-2xl bg-muted/70 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              <ReceiptIcon className="size-4 text-primary dark:text-blue-300" />
              Receipt
            </button>
            <button
              type="button"
              onClick={() => setSendReceiptOpen(true)}
              className="flex h-12 flex-col items-center justify-center gap-1 rounded-2xl bg-muted/70 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              <Share2 className="size-4 text-primary dark:text-blue-300" />
              Send
            </button>
            <button
              type="button"
              disabled={printingReceipt}
              onClick={() => void handlePrintSaleReceipt(lastSale)}
              className="flex h-12 flex-col items-center justify-center gap-1 rounded-2xl bg-muted/70 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
            >
              <Printer className="size-4 text-primary dark:text-blue-300" />
              {printingReceipt ? "Printing..." : "Print"}
            </button>
          </div>
        </div>

        <ActionBar>
          <PrimaryButton inline onClick={() => setView("sell")}>
            New sale
          </PrimaryButton>
        </ActionBar>

        <SendReceiptModal
          open={sendReceiptOpen}
          sale={lastSale}
          receiptPayload={receiptPayload}
          customers={state.customers}
          businessId={state.businessId}
          formatPhp={formatPhp}
          onSaveCustomerEmail={updateCustomerEmail}
          onSentSuccess={(email) => {
            setReceiptSentEmail(email);
            setReceiptSentToast(true);
            toast.success(`Receipt sent to ${email}`);
          }}
          onClose={() => setSendReceiptOpen(false)}
        />
      </PageStage>
    );
  }

  /* L3 Receipt */
  if (view === "receipt" && lastSale) {
    const vatable = Math.round(lastSale.total / 1.12);
    const vat = lastSale.total - vatable;
    const receiptPayload = buildSaleReceiptPayload(lastSale);
    const footerDisplay = state.receiptFooter || state.receiptSettings.footer;
    return (
      <PageStage size="narrow">
        {receiptSentToast && (
          <ShopBannerToast
            text={receiptSentEmail ? `Receipt sent to ${receiptSentEmail}!` : "Receipt sent!"}
          />
        )}

        <BackHeader title={`Receipt ${lastSale.receiptNo}`} onBack={() => setView("complete")} />

        <div className="shop-card rounded-[24px] p-6 font-mono text-xs text-foreground">
          <div className="border-b border-dashed border-border pb-3 text-center">
            <ShopLogoBadge
              logoUrl={state.businessLogoUrl}
              name={state.shopName || "My Shop"}
              size="md"
              className="mx-auto mb-2"
            />
            <p className="font-display text-base font-extrabold">{state.shopName}</p>
            {state.address && <p className="text-muted-foreground">{state.address}</p>}
            {state.tin && <p className="text-muted-foreground">VAT Reg TIN: {state.tin}</p>}
          </div>

          <div className="space-y-1 border-b border-dashed border-border py-3">
            <div className="flex justify-between">
              <span>Receipt:</span>
              <span>{lastSale.receiptNo}</span>
            </div>
            <div className="flex justify-between">
              <span>Cashier:</span>
              <span>{lastSale.cashierName}</span>
            </div>
            <div className="flex justify-between">
              <span>Customer:</span>
              <span>{lastSale.customerName || "Walk-in"}</span>
            </div>
            <div className="flex justify-between">
              <span>Payment:</span>
              <span>{lastSale.method}</span>
            </div>
            <div className="flex justify-between">
              <span>Time:</span>
              <span>{lastSale.timeLabel}</span>
            </div>
          </div>

          <div className="space-y-2 border-b border-dashed border-border py-3">
            {lastSale.items.map((l, i) => (
              <div key={i} className="flex justify-between gap-2">
                <span>
                  {l.qty}× {l.name}
                </span>
                <span className="font-bold tabular-nums">{formatPhp(l.qty * l.price)}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1 py-3">
            {lastSale.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>{lastSale.discountLabel}</span>
                <span>-{formatPhp(lastSale.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold">
              <span>TOTAL</span>
              <span className="tabular-nums">{formatPhp(lastSale.total)}</span>
            </div>
            {lastSale.cashGiven !== undefined && lastSale.cashGiven > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Cash given</span>
                <span className="tabular-nums">{formatPhp(lastSale.cashGiven)}</span>
              </div>
            )}
            {lastSale.changeGiven !== undefined && lastSale.changeGiven > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Change</span>
                <span className="tabular-nums">{formatPhp(lastSale.changeGiven)}</span>
              </div>
            )}
            {state.showVatOnReceipt && (
              <>
                <div className="flex justify-between text-muted-foreground">
                  <span>VATable sales</span>
                  <span>{formatPhp(vatable)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>12% VAT</span>
                  <span>{formatPhp(vat)}</span>
                </div>
              </>
            )}
          </div>

          {footerDisplay && (
            <p className="border-t border-dashed border-border pt-3 text-center text-muted-foreground">
              {footerDisplay}
            </p>
          )}
        </div>

        <ActionBar>
          <PrimaryButton
            inline
            variant="white"
            disabled={printingReceipt}
            onClick={() => void handlePrintSaleReceipt(lastSale)}
          >
            <Printer className="size-4 shrink-0" />
            <span>{printingReceipt ? "Printing..." : "Print"}</span>
          </PrimaryButton>
          <PrimaryButton inline variant="white" onClick={() => setSendReceiptOpen(true)}>
            <Share2 className="size-4 shrink-0" />
            <span>Send</span>
          </PrimaryButton>
          <PrimaryButton inline onClick={() => setView("sell")}>
            Back to Sell
          </PrimaryButton>
        </ActionBar>

        <SendReceiptModal
          open={sendReceiptOpen}
          sale={lastSale}
          receiptPayload={receiptPayload}
          customers={state.customers}
          businessId={state.businessId}
          formatPhp={formatPhp}
          onSaveCustomerEmail={updateCustomerEmail}
          onSentSuccess={(email) => {
            setReceiptSentEmail(email);
            setReceiptSentToast(true);
            toast.success(`Receipt sent to ${email}`);
          }}
          onClose={() => setSendReceiptOpen(false)}
        />
      </PageStage>
    );
  }

  /* 2 Sell main POS view */
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h1 className="shop-title-fluid font-display font-bold text-foreground">Sell</h1>
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          <button
            type="button"
            onClick={() => setCameraScannerOpen(true)}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <ScanLine className="size-4 text-primary dark:text-blue-300" />
            Scan
          </button>
          <button
            type="button"
            onClick={() => setHwSetupOpen(true)}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <ScanBarcode className="size-4 text-primary dark:text-blue-300" />
            <span>Scanner</span>
            <span
              className={cn(
                "size-2 rounded-full",
                scannerConfig.enabled ? "bg-emerald-500" : "bg-muted-foreground",
              )}
              aria-hidden
            />
          </button>
          <button
            type="button"
            onClick={() => setView("held")}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <PauseCircle className="size-4 text-amber-600 dark:text-amber-400" />
            Held · {state.heldOrders.length}
          </button>
          <button
            type="button"
            onClick={() => setView("tables")}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <UtensilsCrossed className="size-4 text-emerald-600 dark:text-emerald-400" />
            Tables
          </button>
          <Link
            to="/daily-close"
            className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-muted-foreground ring-1 ring-border hover:bg-muted/60 hover:text-foreground"
          >
            Cash drawer
          </Link>
          <Link
            to="/notifications"
            aria-label={`Notifications (${unreadAlerts} unread)`}
            className="relative grid size-10 shrink-0 place-items-center rounded-full bg-card text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Bell className="size-4.5" />
            {unreadAlerts > 0 && (
              <span className="absolute right-2 top-2 size-2 rounded-full bg-destructive ring-2 ring-card" />
            )}
          </Link>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-[1.2fr_0.85fr] md:items-start lg:grid-cols-[1.35fr_0.85fr]">
        {/* Left: Search, Categories & Item Cards */}
        <div className="min-w-0 space-y-3.5">
          <SearchField value={search} onChange={setSearch} placeholder="Search menu or barcode" />
          <FilterPills
            singleRow
            value={cat}
            onChange={setCat}
            options={categories.map((c) => ({ id: c, label: c }))}
          />

          {sellableItems.length === 0 ? (
            <GroupCard className="space-y-3 p-7 text-center">
              <p className="font-display text-base font-bold text-foreground">
                {state.items.length === 0 ? "No items to sell yet" : "No matching items"}
              </p>
              <p className="text-sm text-muted-foreground">
                {state.items.length === 0
                  ? "Add your first item in Stock to start ringing up sales."
                  : "Try a different category or search term."}
              </p>
              {state.items.length === 0 && (
                <div>
                  <Link
                    to="/stock/add"
                    className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
                  >
                    Add first item
                  </Link>
                </div>
              )}
            </GroupCard>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {sellableItems.map((item) => {
                const inCart = state.cart
                  .filter((c) => c.itemId === item.id)
                  .reduce((s, c) => s + c.qty, 0);
                const out = item.stock === 0;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "shop-card flex items-center justify-between gap-3 p-3.5",
                      out && "opacity-60",
                    )}
                  >
                    <button
                      type="button"
                      disabled={out}
                      onClick={() => handleTapItem(item)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {item.imageUrl ? (
                        <ImageThumb
                          value={item.imageUrl}
                          alt={item.name}
                          className="size-11 shrink-0 rounded-2xl ring-1 ring-border/70"
                        />
                      ) : (
                        <IconTile tone={item.tone}>{item.name.slice(0, 2).toUpperCase()}</IconTile>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-display text-[15px] font-bold text-foreground">
                          {item.name}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {formatPhp(item.price)} · {out ? "Out of stock" : `${item.stock} left`}
                        </p>
                      </div>
                    </button>

                    {inCart > 0 ? (
                      <div className="flex shrink-0 items-center gap-1.5 rounded-full bg-secondary p-1">
                        <button
                          type="button"
                          onClick={() => setCartQty(item.id, -1)}
                          aria-label={`Remove ${item.name}`}
                          className="grid size-8 place-items-center rounded-full bg-card text-primary shadow-xs dark:text-blue-300"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="min-w-5 text-center font-display text-sm font-bold tabular-nums text-primary dark:text-blue-300">
                          {inCart}
                        </span>
                        <button
                          type="button"
                          disabled={out}
                          onClick={() => handleTapItem(item)}
                          aria-label={`Add ${item.name}`}
                          className="grid size-8 place-items-center rounded-full bg-primary text-primary-foreground"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={out}
                        onClick={() => handleTapItem(item)}
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-secondary px-3.5 text-xs font-bold text-primary hover:bg-accent disabled:opacity-40 dark:text-blue-300"
                      >
                        <Plus className="size-3.5" />
                        Add
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Tablet & Desktop Order Summary Card */}
        <div className="hidden md:sticky md:top-7 md:block">
          <GroupCard className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-foreground">Current order</h2>
              {state.cart.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs font-semibold text-destructive hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {state.cart.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Tap items on the left or scan a barcode to start an order.
              </p>
            ) : (
              <>
                <div className="divide-y divide-divider">
                  {state.cart.map((line, i) => (
                    <div
                      key={`${line.itemId}-${i}`}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{line.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {line.qty} × {formatPhp(line.price)}
                        </p>
                      </div>
                      <span className="shrink-0 font-display font-bold tabular-nums text-foreground">
                        {formatPhp(line.qty * line.price)}
                      </span>
                    </div>
                  ))}
                </div>
                <PrimaryButton onClick={() => setView("charge")}>
                  Charge {formatPhp(totalDue)}
                </PrimaryButton>
              </>
            )}
          </GroupCard>
        </div>
      </div>

      {/* Mobile-Only Floating Dark Navy Cart Bar */}
      {totalItemsCount > 0 && (
        <div className="fixed inset-x-4 bottom-24 z-30 md:hidden">
          <button
            type="button"
            onClick={() => setView("charge")}
            className="flex h-15 w-full items-center justify-between rounded-2xl bg-[#08122F] px-5 text-white shadow-[0_16px_36px_-10px_rgba(8,18,47,0.65)] ring-1 ring-white/10"
          >
            <div className="text-left">
              <p className="text-xs text-white/70">
                {totalItemsCount} item{totalItemsCount === 1 ? "" : "s"}
              </p>
              <p className="font-display text-lg font-bold tabular-nums">{formatPhp(totalDue)}</p>
            </div>
            <span className="inline-flex h-10 items-center rounded-xl bg-primary px-5 font-display text-sm font-bold text-primary-foreground">
              Charge &rarr;
            </span>
          </button>
        </div>
      )}

      {/* Mobile Camera Barcode Scanner Dialog (WebRTC + @zxing/browser) */}
      <MobileCameraScannerDialog
        open={cameraScannerOpen}
        onOpenChange={setCameraScannerOpen}
        onBarcodeDetected={handleBarcodeMatch}
        soundEnabled={scannerConfig.soundEnabled}
      />

      {/* Desktop & Tablet USB/Bluetooth HID Hardware Barcode Scanner Setup */}
      <HardwareScannerSetupDialog
        open={hwSetupOpen}
        onOpenChange={setHwSetupOpen}
        config={scannerConfig}
        onChangeConfig={updateScannerConfig}
        products={scannerProductRows}
        currency={state.currencyCode}
        onAddScannedToCart={handleBarcodeMatch}
        onSwitchToCamera={() => setCameraScannerOpen(true)}
      />

      {/* Quick Size / Add-on Picker Sheet */}
      {optionPickerItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08122F]/55 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-background p-5 text-foreground shadow-2xl ring-1 ring-border">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">
                {optionPickerItem.name}
              </h2>
              <button
                type="button"
                onClick={() => setOptionPickerItem(null)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border"
                aria-label="Close options"
              >
                <X className="size-5" />
              </button>
            </div>
            <GroupCard className="space-y-4 p-4">
              {optionPickerItem.optionGroups?.map((grp) => (
                <div key={grp.id} className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">{grp.name}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {grp.choices.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setSelectedChoice(ch.label);
                          setSelectedChoiceDelta(ch.priceDelta);
                        }}
                        className={cn(
                          "flex h-12 items-center justify-between rounded-xl px-3.5 text-sm font-semibold",
                          selectedChoice === ch.label
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted/70 text-foreground hover:bg-secondary",
                        )}
                      >
                        <span className="truncate">{ch.label}</span>
                        {ch.priceDelta > 0 && <span>+{formatPhp(ch.priceDelta)}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </GroupCard>
            <div className="mt-4">
              <PrimaryButton
                onClick={() => {
                  addToCart(optionPickerItem, selectedChoice, selectedChoiceDelta);
                  setOptionPickerItem(null);
                }}
              >
                Add · {formatPhp(optionPickerItem.price + selectedChoiceDelta)}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
