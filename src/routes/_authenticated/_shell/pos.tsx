import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BadgePercent,
  Banknote,
  Bell,
  Camera,
  Check,
  ChefHat,
  ChevronDown,
  Clock,
  Coins,
  CreditCard,
  Gift,
  ImagePlus,
  KeyRound,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  QrCode,
  Receipt as ReceiptIcon,
  RotateCcw,
  ScanBarcode,
  ScanLine,
  Share2,
  Smartphone,
  Sparkles,
  Split,
  Star,
  Tag,
  Trash2,
  UserCheck,
  UtensilsCrossed,
  Wallet,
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
  StatusPill,
} from "@/components/shop-ui";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useImageSrc } from "@/components/image-upload";
import {
  HardwareScannerSetupDialog,
  MobileCameraScannerDialog,
  type ScanLookupOutcome,
} from "@/components/pos-barcode-modals";
import { EwalletAccountMenuItems } from "@/components/ewallet-account-picker";
import { CashInOutDialog, OpenRegisterDialog } from "@/components/cash-drawer-dialog";
import { PosPaymentReferenceCapture } from "@/components/pos-payment-reference-capture";
import { PosWalletQrDisplay } from "@/components/pos-wallet-qr-display";

const SendReceiptModal = lazy(() =>
  import("@/components/pos-receipt-modal").then((m) => ({
    default: m.SendReceiptModal,
  })),
);
const TablesProductionWorkspace = lazy(() =>
  import("@/components/tables-production-workspace").then((m) => ({
    default: m.TablesProductionWorkspace,
  })),
);
import { financeTrackerQueryKey, loadFinanceTrackerSettings } from "@/lib/finance-settings";
import { getEwalletFinanceCards, getPosWalletQrCards } from "@/lib/money-projection";
import { isMissingUnifiedBirRpcError, logDocumentReprintRpc } from "@/lib/unified-sales.service";
import {
  loadScannerConfig,
  playScanTone,
  saveScannerConfig,
  useHardwareBarcodeScanner,
  type HardwareScannerConfig,
} from "@/lib/barcode-scanner";
import type { Row } from "@/lib/db";
import { canAccessRoute } from "@/lib/permissions";
import { buildPosAvailabilityMap } from "@/lib/pos-availability";
import {
  appendLoyaltyEntry,
  computePromoMatch,
  createShopPromotion,
  evaluatePromoDeal,
  fetchRetailModules,
  getCustomerPointsMap,
  redeemGiftCard,
  toggleShopPromotion,
  type ShopPromoRecord,
} from "@/lib/retail-modules";
import { formatCurrencyExact } from "@/lib/format";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { reconcileActiveDiscount, type ActiveDiscountSource } from "@/lib/pos-discount";
import { evaluatePosOrderTax } from "@/lib/pos-tax";
import { loadUsTenantTaxSettings, recordInvoiceTaxLines } from "@/lib/tax/us-sales-tax.service";
import { formatUsRatePercent } from "@/lib/tax/us-sales-tax";
import {
  ORDER_FULFILLMENT_OPTIONS,
  formatOrderFulfillmentSummary,
  getOrderFulfillmentLabel,
  type OrderFulfillmentType,
} from "@/lib/pos-order-details";
import {
  SPLIT_PAYMENT_METHOD_OPTIONS,
  buildSplitPaymentLegs,
  computeSplitPaymentAmounts,
  formatPaymentMethodSummaryLabel,
  getDefaultSplitFirstAmount,
  getPaymentMethodDisplayLabel,
  getSplitReferenceLabel,
  getSplitReferencePlaceholder,
  isReferenceSupportedMethod,
  selectDistinctSplitMethodPair,
  validateSplitPaymentReferences,
  type SplitPaymentLeg,
  type SplitPaymentMethod,
} from "@/lib/pos-split-payment";
import { canApplyLargeDiscount } from "@/lib/discount-limit";
import { isManagerOrOwnerStaffRole } from "@/lib/staff-pins";
import { getTableProductionStatus, isTableInProduction } from "@/lib/production-bom";
import { getWarrantyStatus } from "@/lib/serials";
import { ManagerApprovalRequiredError } from "@/lib/sales";
import {
  extractErrorDetails,
  extractErrorMessage,
  type ExtractedErrorDetails,
} from "@/lib/setup-helpers";
import {
  useShopStore,
  type DiningTable,
  type SaleItemLine,
  type ShopItem,
  type ShopSale,
} from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { buildThermalReceiptPayloadFromSaleAndSnapshots } from "@/lib/tax/receipt-template";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { printThermalReceipt, type ThermalReceiptPayload } from "@/lib/thermal-printer";
import {
  convertStockToUnit,
  formatSellingQty,
  getSellingUnitOptions,
  isSameSellingUnit,
  scaleUnitPrice,
  toBaseStockQty,
} from "@/lib/selling-units";
import { normalizeUnit } from "@/lib/units";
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
    setCartLineUnit,
    setCartLineSerials,
    removeCartLine,
    clearCart,
    holdCurrentOrder,
    resumeHeldOrder,
    completeSale,
    openRegister,
    createCustomer,
    saveTables,
    sendCartToTableProduction,
    updateCustomerEmail,
    verifyStaffPin,
    switchPosCashier,
    clearPosCashier,
  } = useShopStore();
  const formatPhp = useCallback(
    (amount: number) => formatCurrencyExact(amount, state.currencyCode || state.currency || "PHP"),
    [state.currencyCode, state.currency],
  );
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to ring up sales or edit orders" : undefined;

  const [view, setView] = useState<PosView>("sell");
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("All");
  const [busy, setBusy] = useState(false);
  const [receiptPreviewWidth, setReceiptPreviewWidth] = useState<"58mm" | "80mm">(() =>
    state.receiptSettings?.paperWidth === "58mm" ? "58mm" : "80mm",
  );
  const [salePrintCounts, setSalePrintCounts] = useState<Record<string, number>>({});
  const [openRegisterModalOpen, setOpenRegisterModalOpen] = useState(false);
  const [cashInOutModalOpen, setCashInOutModalOpen] = useState(false);
  const [registerBannerDismissed, setRegisterBannerDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.sessionStorage.getItem("daraven-pos-register-dismissed") === "1";
  });
  const [inlineFloatInput, setInlineFloatInput] = useState("2500");
  const [openingRegisterBusy, setOpeningRegisterBusy] = useState(false);

  // Dual-mode barcode scanning state (mobile WebRTC camera + desktop/tablet HID hardware)
  const [cameraScannerOpen, setCameraScannerOpen] = useState(false);
  const [hwSetupOpen, setHwSetupOpen] = useState(false);
  const [scannerConfig, setScannerConfig] = useState<HardwareScannerConfig>(() =>
    loadScannerConfig(),
  );

  // Customer, order fulfillment type, table & production state
  const [orderType, setOrderType] = useState<OrderFulfillmentType>("dine_in");
  const [fulfillmentNote, setFulfillmentNote] = useState("");
  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [appliedRouteTable, setAppliedRouteTable] = useState<string | null>(null);
  const [kitchenNote, setKitchenNote] = useState("");
  const [chargeSource, setChargeSource] = useState<"cart" | "table">("cart");
  const [tablesInitialTab, setTablesInitialTab] = useState<"tables" | "production">("tables");
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);

  // Quick-add customer modal inside Order details
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState("");
  const [quickCustPhone, setQuickCustPhone] = useState("");
  const [quickCustEmail, setQuickCustEmail] = useState("");
  const [quickCustNotes, setQuickCustNotes] = useState("");
  const [savingQuickCust, setSavingQuickCust] = useState(false);

  // Option picker for sized items / add-ons
  const [optionPickerItem, setOptionPickerItem] = useState<ShopItem | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<string>("Regular");
  const [selectedChoiceDelta, setSelectedChoiceDelta] = useState(0);
  const [selectedOptionUnit, setSelectedOptionUnit] = useState<string>("");

  // Serial number picker for serialized cart lines
  const [serialPickerLine, setSerialPickerLine] = useState<{
    itemId: string;
    itemName: string;
    qty: number;
    noteKey: string;
    unit?: string;
    selectedIds: string[];
  } | null>(null);
  const [serialScanInput, setSerialScanInput] = useState("");

  // Discount + Promo Deals + Rewards + Manager PIN state
  const [discountTab, setDiscountTab] = useState<"promos" | "discounts" | "points" | "gift">(
    "promos",
  );
  const [discountReturnView, setDiscountReturnView] = useState<"sell" | "charge">("charge");
  const [promoCreatorOpen, setPromoCreatorOpen] = useState(false);
  const [newPromoName, setNewPromoName] = useState("");
  const [newPromoType, setNewPromoType] = useState<ShopPromoRecord["promoType"]>("percent");
  const [newPromoValue, setNewPromoValue] = useState("10");
  const [newPromoScope, setNewPromoScope] = useState<ShopPromoRecord["scope"]>("all");
  const [newPromoScopeLabel, setNewPromoScopeLabel] = useState("All items");
  const [newPromoSchedule, setNewPromoSchedule] =
    useState<ShopPromoRecord["schedule"]>("every_day");
  const [newPromoTimeWindow, setNewPromoTimeWindow] = useState("All day");
  const [savingPromo, setSavingPromo] = useState(false);
  const [togglingPromoId, setTogglingPromoId] = useState<string | null>(null);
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
  const [pinModalMode, setPinModalMode] = useState<null | "sale">(null);
  const [cashierSwitchOpen, setCashierSwitchOpen] = useState(false);
  const [approvedDiscountPin, setApprovedDiscountPin] = useState<string | null>(null);
  const [pendingDiscountRequest, setPendingDiscountRequest] = useState<{
    pct: number;
    label: string;
    idNumber?: string;
    returnTo: "sell" | "charge";
    extra?: {
      amount?: number;
      promoId?: string;
      source?: ActiveDiscountSource;
      sourceMaxAmount?: number;
    };
  } | null>(null);
  const [pendingSaleRequest, setPendingSaleRequest] = useState<{
    method: ShopSale["method"];
    extra?: { cashGiven?: number; gcashRef?: string; splitPayments?: SplitPaymentLeg[] };
  } | null>(null);
  const [checkoutError, setCheckoutError] = useState<{
    error: ExtractedErrorDetails;
    method: ShopSale["method"];
    extra?: {
      cashGiven?: number;
      gcashRef?: string;
      splitPayments?: SplitPaymentLeg[];
      pin?: string;
    };
  } | null>(null);

  // Payment state
  const [payMethod, setPayMethod] = useState<ShopSale["method"]>("Cash");
  const [cashTendered, setCashTendered] = useState("");
  const [payLaterCustomerId, setPayLaterCustomerId] = useState("");
  const [checkoutCustomerId, setCheckoutCustomerId] = useState("");
  const [splitFirstMethod, setSplitFirstMethod] = useState<SplitPaymentMethod>("Cash");
  const [splitSecondMethod, setSplitSecondMethod] = useState<SplitPaymentMethod>("GCash");
  const [splitFirstAmount, setSplitFirstAmount] = useState("0");
  const [splitFirstRef, setSplitFirstRef] = useState("");
  const [splitSecondRef, setSplitSecondRef] = useState("");
  const [lastSale, setLastSale] = useState<ShopSale | null>(null);
  const [receiptSentToast, setReceiptSentToast] = useState(false);
  const [receiptSentEmail, setReceiptSentEmail] = useState<string | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [sendReceiptOpen, setSendReceiptOpen] = useState(false);

  // Manual / extracted GCash & e-wallet reference verification state
  const [manualGcashRef, setManualGcashRef] = useState("");
  const [walletPayMode, setWalletPayMode] = useState<"store-qr" | "upload" | "camera">("upload");
  const [walletPayModeTouched, setWalletPayModeTouched] = useState(false);
  const [selectedWalletQrCardId, setSelectedWalletQrCardId] = useState("");

  // Required card terminal reference & slip scan state
  const [cardRef, setCardRef] = useState("");
  const [cardScanMode, setCardScanMode] = useState<"upload" | "camera">("upload");
  const [splitScanLeg, setSplitScanLeg] = useState<{
    leg: "first" | "second";
    mode: "upload" | "camera";
  } | null>(null);

  const retailQuery = useQuery({
    queryKey: ["retail-modules", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => fetchRetailModules(state.businessId!),
  });

  const financeQuery = useQuery({
    queryKey: financeTrackerQueryKey(state.businessId),
    enabled: !!state.businessId,
    queryFn: () => loadFinanceTrackerSettings(state.businessId!),
  });

  const [selectedWalletCardId, setSelectedWalletCardId] = useState("");
  const [splitFirstWalletCardId, setSplitFirstWalletCardId] = useState("");
  const [splitSecondWalletCardId, setSplitSecondWalletCardId] = useState("");

  const ewalletCards = useMemo(
    () => getEwalletFinanceCards(financeQuery.data?.cards ?? []),
    [financeQuery.data?.cards],
  );

  const selectedWalletCard = useMemo(
    () => ewalletCards.find((card) => card.id === selectedWalletCardId) ?? ewalletCards[0] ?? null,
    [ewalletCards, selectedWalletCardId],
  );

  const walletQrCards = useMemo(
    () => getPosWalletQrCards(financeQuery.data?.cards ?? []),
    [financeQuery.data?.cards],
  );

  useEffect(() => {
    if (ewalletCards.length === 0) {
      setSelectedWalletCardId("");
      setSplitFirstWalletCardId("");
      setSplitSecondWalletCardId("");
      return;
    }
    setSelectedWalletCardId((prev) =>
      ewalletCards.some((card) => card.id === prev) ? prev : ewalletCards[0]!.id,
    );
    setSplitFirstWalletCardId((prev) =>
      ewalletCards.some((card) => card.id === prev) ? prev : ewalletCards[0]!.id,
    );
    setSplitSecondWalletCardId((prev) =>
      ewalletCards.some((card) => card.id === prev) ? prev : ewalletCards[0]!.id,
    );
  }, [ewalletCards]);

  useEffect(() => {
    if (walletQrCards.length > 0) {
      setSelectedWalletQrCardId((prev) =>
        walletQrCards.some((card) => card.id === prev) ? prev : walletQrCards[0].id,
      );
      if (!walletPayModeTouched) {
        setWalletPayMode("store-qr");
      }
    } else {
      setSelectedWalletQrCardId("");
      if (!walletPayModeTouched) {
        setWalletPayMode("upload");
      }
    }
  }, [walletQrCards, walletPayModeTouched]);

  const { data: taxWorkspace } = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  const isUsMode =
    resolvePackCountryCode(state.country || taxWorkspace?.profile.countryCode || "PH") === "US";
  const { data: usTaxSettings } = useQuery({
    queryKey: ["us-tax-settings", state.businessId],
    enabled: Boolean(state.businessId && isUsMode),
    queryFn: () => loadUsTenantTaxSettings(state.businessId!, taxWorkspace?.profile.us),
  });
  const [usTaxExempt, setUsTaxExempt] = useState(false);
  const [usExemptionCertNo, setUsExemptionCertNo] = useState("");

  useEffect(() => {
    if (routeTableId && routeTableId !== appliedRouteTable && state.tables.length > 0) {
      const match = state.tables.find((t) => t.id === routeTableId);
      if (match) {
        setOrderType("dine_in");
        setActiveTableId(match.id);
        setCheckoutCustomerId(match.customerId ?? "");
        setFulfillmentNote("");
        setChargeSource("table");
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

  const availabilityByItemId = useMemo(
    () => buildPosAvailabilityMap(state.items, state.recipes, state.cart, state.unitConversions),
    [state.items, state.recipes, state.cart, state.unitConversions],
  );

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
        const serialMatch = state.serials.find(
          (s) => s.status === "in_stock" && s.serialNumber.trim().toLowerCase() === q,
        );
        if (serialMatch) {
          const parent = state.items.find(
            (it) => !it.isIngredientOnly && it.id === serialMatch.productId,
          );
          if (parent) {
            const alreadyInCart = state.cart.some(
              (c) => c.itemId === parent.id && (c.serialIds ?? []).includes(serialMatch.id),
            );
            if (alreadyInCart) {
              toast.info(`${serialMatch.serialNumber} is already in the order.`);
              return { found: true, label: `${parent.name} (${serialMatch.serialNumber})` };
            }
            const avail = availabilityByItemId.get(parent.id);
            if (avail ? avail.cannotAddMore : parent.trackStock !== false && parent.stock <= 0) {
              toast.error(
                `${parent.name} (${serialMatch.serialNumber}) has 0 stock available in this location.`,
              );
              return { found: false };
            }
            const defaultLine = state.cart.find(
              (c) => c.itemId === parent.id && (c.note ?? "") === "",
            );
            const existingIds = defaultLine?.serialIds ?? [];
            const existingNumbers = defaultLine?.serialNumbers ?? [];
            const nextSerials = existingIds.map((id, idx) => ({
              id,
              serialNumber: existingNumbers[idx] ?? id,
            }));
            nextSerials.push({ id: serialMatch.id, serialNumber: serialMatch.serialNumber });
            addToCart(parent);
            setCartLineSerials(parent.id, nextSerials, "");
            toast.success(`Added ${parent.name} (${serialMatch.serialNumber})`);
            return { found: true, label: `${parent.name} (${serialMatch.serialNumber})` };
          }
        }
        return { found: false };
      }
      const avail = availabilityByItemId.get(match.id);
      if (avail ? avail.cannotAddMore : match.trackStock !== false && match.stock <= 0) {
        toast.error(
          avail && !avail.outOfStock
            ? `No more ${match.name} available based on current cart ingredients.`
            : `${match.name} is out of stock.`,
        );
        return { found: false };
      }
      addToCart(match);
      toast.success(`Added ${match.name}`);
      return { found: true, label: match.name };
    },
    [state.items, state.serials, state.cart, availabilityByItemId, addToCart, setCartLineSerials],
  );

  // Background Desktop/Tablet USB/Bluetooth HID keyboard-wedge barcode listener on Sell
  useHardwareBarcodeScanner({
    enabled:
      !loading &&
      !isReadOnly &&
      view === "sell" &&
      !cameraScannerOpen &&
      !hwSetupOpen &&
      !optionPickerItem &&
      !serialPickerLine,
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

  const itemById = useMemo(() => {
    const map = new Map<string, ShopItem>();
    for (const item of state.items) {
      map.set(item.id, item);
    }
    return map;
  }, [state.items]);

  const stateSerials = state.serials;
  const inStockSerialsByProduct = useMemo(() => {
    const map = new Map<string, typeof stateSerials>();
    for (const s of stateSerials) {
      if (s.status !== "in_stock") continue;
      const list = map.get(s.productId) ?? [];
      list.push(s);
      map.set(s.productId, list);
    }
    return map;
  }, [stateSerials]);

  const openSerialPicker = useCallback((line: SaleItemLine) => {
    setSerialScanInput("");
    setSerialPickerLine({
      itemId: line.itemId,
      itemName: line.name,
      qty: Math.max(1, Math.round(line.qty)),
      noteKey: line.note ?? "",
      unit: line.unit,
      selectedIds: [...(line.serialIds ?? [])],
    });
  }, []);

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

  const activeTable: DiningTable | null =
    orderType === "dine_in" && activeTableId
      ? (state.tables.find((t) => t.id === activeTableId) ?? null)
      : null;

  const selectedCustomer = checkoutCustomerId
    ? (state.customers.find((c) => c.id === checkoutCustomerId) ?? null)
    : null;

  const currentLines = chargeSource === "table" && activeTable ? activeTable.items : state.cart;
  const posTaxEval = useMemo(
    () =>
      evaluatePosOrderTax({
        businessId: state.businessId || "preview",
        taxWorkspace: taxWorkspace ?? null,
        fallbackShop: {
          businessId: state.businessId || "preview",
          country: state.country,
          taxStatus: state.taxStatus,
          vatRegistered: state.vatRegistered,
          tin: state.tin,
          address: state.address,
          shopName: state.shopName,
          currencyCode: state.currencyCode,
        },
        lines: currentLines,
        items: state.items,
        unitConversions: state.unitConversions,
        customer: selectedCustomer
          ? {
              id: selectedCustomer.id,
              name: selectedCustomer.name,
              notes: selectedCustomer.notes,
              taxExemptId:
                (selectedCustomer as { taxExemptId?: string | null; tax_exempt_id?: string | null })
                  .taxExemptId ??
                (selectedCustomer as { taxExemptId?: string | null; tax_exempt_id?: string | null })
                  .tax_exempt_id ??
                null,
            }
          : null,
        activeDiscount: state.activeDiscount,
        usTaxConfig: isUsMode
          ? (usTaxSettings ?? taxWorkspace?.profile.us?.usTaxConfig ?? null)
          : null,
        taxExemptOverride: isUsMode ? usTaxExempt : false,
        exemptionCertificateNo: isUsMode ? usExemptionCertNo : null,
      }),
    [
      state.businessId,
      state.country,
      state.taxStatus,
      state.vatRegistered,
      state.tin,
      state.address,
      state.shopName,
      state.currencyCode,
      state.items,
      state.unitConversions,
      state.activeDiscount,
      taxWorkspace,
      currentLines,
      selectedCustomer,
      isUsMode,
      usTaxSettings,
      usTaxExempt,
      usExemptionCertNo,
    ],
  );
  const subtotal = posTaxEval.subtotal;
  const discountAmt = posTaxEval.discountAmount;
  const totalDue = posTaxEval.total;

  const retailData = retailQuery.data;
  const promoMatch = useMemo(
    () => (retailData ? computePromoMatch(retailData.promotions, currentLines, state.items) : null),
    [retailData, currentLines, state.items],
  );
  const customerPointsMap = useMemo(
    () => (retailData ? getCustomerPointsMap(retailData.loyaltyLedger) : new Map<string, number>()),
    [retailData],
  );

  const promoPesoPerPt = retailData?.loyaltyConfig.redeemPesoPerPoint ?? 1;
  useEffect(() => {
    if (!state.activeDiscount) {
      setApprovedDiscountPin(null);
      return;
    }
    const res = reconcileActiveDiscount({
      activeDiscount: state.activeDiscount,
      lines: currentLines,
      items: state.items,
      promotions: retailData?.promotions ?? [],
      promotionsLoaded: retailData !== undefined,
    });
    if (res.action === "unchanged") return;
    if (res.action === "cleared") {
      setPendingPointsRedeem(null);
      setPendingGiftCardRedeem(null);
      updateState((prev) => ({ ...prev, activeDiscount: null }));
      if (res.message) toast.info(res.message);
      return;
    }
    if (res.action === "updated" && res.nextDiscount) {
      const nextDisc = res.nextDiscount;
      updateState((prev) => ({ ...prev, activeDiscount: nextDisc }));
      if (nextDisc.source === "gift" && nextDisc.amount != null) {
        const nextAmt = nextDisc.amount;
        setPendingGiftCardRedeem((prev) => (prev ? { ...prev, amount: nextAmt } : prev));
      } else if (nextDisc.source === "loyalty" && nextDisc.amount != null) {
        const nextAmt = nextDisc.amount;
        setPendingPointsRedeem((prev) => {
          if (!prev) return prev;
          const nextPts =
            promoPesoPerPt > 0
              ? Math.min(prev.points, Math.max(1, Math.ceil(nextAmt / promoPesoPerPt)))
              : prev.points;
          return { ...prev, pesoValue: nextAmt, points: nextPts };
        });
      } else if (nextDisc.source === "promo" && nextDisc.amount != null) {
        toast.info(`${nextDisc.label} updated (-${formatPhp(nextDisc.amount)})`);
      }
    }
  }, [
    currentLines,
    state.activeDiscount,
    state.items,
    retailData,
    promoPesoPerPt,
    updateState,
    formatPhp,
  ]);

  const finalizePayment = useCallback(
    async (
      method: ShopSale["method"],
      extra?: {
        cashGiven?: number;
        gcashRef?: string;
        walletAccountId?: string;
        walletAccountName?: string;
        splitPayments?: SplitPaymentLeg[];
        pin?: string;
      },
    ) => {
      if (isReadOnly) {
        const msg = "Subscription expired. Renew in Billing to complete sales.";
        setCheckoutError({
          error: { message: msg, code: "SUBSCRIPTION_READ_ONLY" },
          method,
          extra,
        });
        toast.error(msg);
        return;
      }
      const selectedCustId =
        method === "Pay later"
          ? payLaterCustomerId || checkoutCustomerId || state.customers[0]?.id
          : checkoutCustomerId || pendingPointsRedeem?.customerId || undefined;
      const customer = selectedCustId
        ? state.customers.find((c) => c.id === selectedCustId)
        : undefined;
      if (method === "Pay later" && !customer) {
        const msg = "Add a customer first before using Pay later.";
        setCheckoutError({ error: { message: msg }, method, extra });
        toast.error(msg);
        return;
      }
      if (method === "Card" && !extra?.gcashRef?.trim()) {
        const msg = "Enter the reference number from the card terminal before completing the sale.";
        setCheckoutError({ error: { message: msg }, method, extra });
        toast.error(msg);
        return;
      }
      if (method === "Split") {
        const missingCardRef = (extra?.splitPayments ?? []).some(
          (leg) => leg.method === "Card" && !leg.reference?.trim(),
        );
        if (missingCardRef) {
          const msg =
            "Enter the card terminal reference number for the Card split payment before completing the sale.";
          setCheckoutError({ error: { message: msg }, method, extra });
          toast.error(msg);
          return;
        }
      }
      setCheckoutError(null);
      setBusy(true);
      try {
        const sale = await completeSale({
          method,
          customerName: customer?.name,
          customerId: customer?.id,
          cashGiven: extra?.cashGiven,
          gcashRef: extra?.gcashRef,
          walletAccountId: extra?.walletAccountId,
          walletAccountName: extra?.walletAccountName,
          splitPayments: extra?.splitPayments,
          tableId: activeTable?.id,
          tableLabel: orderType === "dine_in" ? activeTable?.number : undefined,
          orderType,
          fulfillmentNote:
            orderType === "deliver" || orderType === "pick_up" ? fulfillmentNote : undefined,
          useCartLines: chargeSource !== "table",
          pin: extra?.pin ?? approvedDiscountPin ?? null,
        });

        if (state.businessId) {
          if (posTaxEval.usTaxResult && posTaxEval.usTaxResult.components.length > 0) {
            void recordInvoiceTaxLines({
              businessId: state.businessId,
              documentType: "pos_sale",
              documentId: sale.id,
              documentNumber: sale.receiptNo,
              documentDate: new Date().toISOString().slice(0, 10),
              taxGroupId: usTaxSettings?.defaultTaxGroupId ?? null,
              taxGroupName: usTaxSettings?.activeGroup.name ?? null,
              components: posTaxEval.usTaxResult.components,
            });
            setUsTaxExempt(false);
            setUsExemptionCertNo("");
          }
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
            const redeemedAmount =
              sale.discountAmount > 0
                ? Math.min(pendingGiftCardRedeem.amount, sale.discountAmount)
                : 0;
            if (redeemedAmount > 0) {
              await redeemGiftCard(state.businessId, {
                cardId: pendingGiftCardRedeem.cardId,
                amountToUse: redeemedAmount,
                saleId: sale.id,
                userId: state.userId,
              }).catch(() => {});
            }
          }

          void queryClient.invalidateQueries({ queryKey: ["retail-modules", state.businessId] });
        }

        setPendingPointsRedeem(null);
        setPendingGiftCardRedeem(null);
        setLastSale(sale);
        setOrderType("dine_in");
        setFulfillmentNote("");
        setCheckoutCustomerId("");
        setPayLaterCustomerId("");
        setActiveTableId(null);
        setKitchenNote("");
        setChargeSource("cart");
        setReceiptSentToast(false);
        setReceiptSentEmail(null);
        setSendReceiptOpen(false);
        setManualGcashRef("");
        setCardRef("");
        setCardScanMode("upload");
        setSplitFirstRef("");
        setSplitSecondRef("");
        setSplitScanLeg(null);
        setWalletPayModeTouched(false);
        setApprovedDiscountPin(null);
        setView("complete");
      } catch (err) {
        const details = extractErrorDetails(err, "Could not complete sale.");
        if (
          err instanceof ManagerApprovalRequiredError ||
          details.message.toLowerCase().includes("manager approval")
        ) {
          setCheckoutError(null);
          setPendingSaleRequest({ method, extra });
          setPinModalMode("sale");
        } else {
          setCheckoutError({ error: details, method, extra });
          toast.error(details.code ? `${details.message} [${details.code}]` : details.message);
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
      posTaxEval.usTaxResult,
      usTaxSettings?.defaultTaxGroupId,
      usTaxSettings?.activeGroup.name,
      activeTable?.id,
      activeTable?.number,
      orderType,
      fulfillmentNote,
      chargeSource,
      approvedDiscountPin,
      isReadOnly,
    ],
  );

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
  const allSellableCount = state.items.filter((it) => !it.isIngredientOnly).length;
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
    if (isReadOnly) {
      toast.error("View-only mode — renew in Billing to ring up items.");
      return;
    }
    const avail = availabilityByItemId.get(item.id);
    if (avail?.cannotAddMore) {
      toast.error(
        avail.outOfStock
          ? `${item.name} is out of stock.`
          : `No more ${item.name} available based on current cart ingredients.`,
      );
      return;
    }
    if (item.optionGroups && item.optionGroups.length > 0) {
      setOptionPickerItem(item);
      setSelectedChoice(item.optionGroups[0].choices[0]?.label ?? "Regular");
      setSelectedChoiceDelta(item.optionGroups[0].choices[0]?.priceDelta ?? 0);
      setSelectedOptionUnit(item.sellBy || "pc");
      return;
    }
    addToCart(item);
  }

  function openRewardsView(
    from: "sell" | "charge",
    tab?: "promos" | "discounts" | "points" | "gift",
  ) {
    setDiscountReturnView(from);
    if (tab) {
      setDiscountTab(tab);
    }
    setView("discount");
  }

  function applyDiscount(
    pct: number,
    label: string,
    idNumber?: string,
    returnTo: "sell" | "charge" = discountReturnView,
    extra?: {
      amount?: number;
      promoId?: string;
      source?: ActiveDiscountSource;
      sourceMaxAmount?: number;
    },
  ) {
    const effectiveOperatorRole = state.activePosCashier?.role ?? state.businessRole;
    const effectivePct =
      extra?.amount != null && subtotal > 0 ? (Number(extra.amount) / subtotal) * 100 : pct;
    const needsManagerOverride =
      effectivePct > state.discountLimitPercent ||
      !canApplyLargeDiscount(effectivePct, effectiveOperatorRole);
    const sessionCanPersistDiscount = isManagerOrOwnerStaffRole(state.businessRole);
    const operatorIsManagerOrOwner = isManagerOrOwnerStaffRole(effectiveOperatorRole);
    if (needsManagerOverride && (!operatorIsManagerOrOwner || !sessionCanPersistDiscount)) {
      setPendingDiscountRequest({ pct, label, idNumber, returnTo, extra });
      return;
    }
    setApprovedDiscountPin(null);
    updateState((prev) => ({
      ...prev,
      activeDiscount: { pct, label, idNumber, ...extra },
    }));
    toast.success(
      effectivePct > state.discountLimitPercent
        ? `Manager discount applied: ${label}`
        : `Applied ${label}`,
    );
    setView(returnTo);
  }

  /* 16 Held orders */
  if (view === "held") {
    return (
      <PageStage size="narrow">
        <BackHeader title="Held orders" onBack={() => setView("sell")} />

        <ReadOnlyUpgradeNotice actionLabel="hold or resume orders" />

        {state.cart.length > 0 && (
          <PrimaryButton
            variant="soft"
            disabled={busy || isReadOnly}
            title={readOnlyTitle}
            onClick={async () => {
              if (isReadOnly) return;
              setBusy(true);
              try {
                const orderLabel = getOrderFulfillmentLabel(orderType) ?? "Order";
                const defaultHoldLabel = selectedCustomer?.name
                  ? `${selectedCustomer.name} · ${orderLabel}`
                  : `Order ${state.heldOrders.length + 1} · ${orderLabel}`;
                await holdCurrentOrder({
                  label: defaultHoldLabel,
                  customerId: selectedCustomer?.id,
                  customerName: selectedCustomer?.name,
                  orderType,
                  tableId: orderType === "dine_in" ? activeTableId : null,
                  fulfillmentNote,
                  kitchenNote,
                });
                setOrderType("dine_in");
                setCheckoutCustomerId("");
                setActiveTableId(null);
                setFulfillmentNote("");
                setKitchenNote("");
                toast.success("Order put on hold");
              } catch (err) {
                toast.error(extractErrorMessage(err, "Could not hold order."));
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
            <div className="flex flex-col items-center p-7 text-center">
              <h2 className="font-display text-base font-bold text-foreground">No held orders</h2>
            </div>
          ) : (
            state.heldOrders.map((hold) => {
              const sum = hold.items.reduce((s, l) => s + l.qty * l.price, 0);
              const holdSummary = [
                `${hold.items.reduce((s, l) => s + l.qty, 0)} items`,
                getOrderFulfillmentLabel(hold.orderType),
                hold.customerName,
                hold.savedAt,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <ListRow
                  key={hold.id}
                  disabled={isReadOnly}
                  onClick={async () => {
                    if (isReadOnly) return;
                    try {
                      const resumed = await resumeHeldOrder(hold.id);
                      const restoredType = resumed?.orderType ?? "dine_in";
                      setOrderType(restoredType);
                      setCheckoutCustomerId(resumed?.customerId ?? "");
                      setActiveTableId(
                        restoredType === "dine_in" ? (resumed?.tableId ?? null) : null,
                      );
                      setFulfillmentNote(resumed?.fulfillmentNote ?? "");
                      setKitchenNote(resumed?.kitchenNote ?? "");
                      setChargeSource("cart");
                      toast.success(`Brought back ${hold.label}`);
                      setView("sell");
                    } catch (err) {
                      toast.error(extractErrorMessage(err, "Could not resume order."));
                    }
                  }}
                  leading={
                    <IconTile tone="amber">
                      <PauseCircle className="size-5" />
                    </IconTile>
                  }
                  title={hold.label}
                  subtitle={holdSummary}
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

  /* Y5 / Y6 Tables & Production Overview */
  if (view === "tables" || view === "table-detail") {
    return (
      <Suspense fallback={<ShopLoadingState label="Opening tables..." />}>
        <TablesProductionWorkspace
          initialTab={tablesInitialTab}
          initialTableId={view === "table-detail" ? activeTableId : null}
          onBack={() => setView("sell")}
          onGoToSell={() => setView("sell")}
          onChargeTable={(tbl) => {
            setOrderType("dine_in");
            setActiveTableId(tbl.id);
            setCheckoutCustomerId(tbl.customerId ?? "");
            setFulfillmentNote("");
            setChargeSource("table");
            setView("charge");
          }}
        />
      </Suspense>
    );
  }

  /* 15 Business promo deals, discounts, use points, or redeem gift card */
  if (view === "discount") {
    const promos = retailData?.promotions ?? [];
    const promoEvaluations = promos.map((promo) => ({
      promo,
      evalRes: evaluatePromoDeal(promo, currentLines, state.items),
    }));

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
        <BackHeader
          title="Promos, discounts & rewards"
          onBack={() => setView(discountReturnView)}
          right={
            state.activeDiscount ? (
              <button
                type="button"
                disabled={isReadOnly}
                title={readOnlyTitle}
                onClick={() => {
                  setPendingPointsRedeem(null);
                  setPendingGiftCardRedeem(null);
                  updateState((prev) => ({ ...prev, activeDiscount: null }));
                  toast.success("Removed active discount");
                }}
                className="inline-flex h-10 cursor-pointer items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Clear applied
              </button>
            ) : undefined
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="create promos or apply discounts and rewards" />

        <FilterPills
          singleRow
          value={discountTab}
          onChange={setDiscountTab}
          options={[
            {
              id: "promos",
              label: promos.length > 0 ? `Promo deals (${promos.length})` : "Promo deals",
            },
            { id: "discounts", label: "Discounts" },
            { id: "points", label: "Use points" },
            { id: "gift", label: "Gift card" },
          ]}
        />

        {discountTab === "promos" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={isReadOnly}
                title={readOnlyTitle}
                onClick={() => setPromoCreatorOpen((open) => !open)}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {promoCreatorOpen ? (
                  <>
                    <X className="size-3.5" />
                    Close
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" />
                    New promo
                  </>
                )}
              </button>
            </div>

            {promoCreatorOpen && (
              <GroupCard className="space-y-4 p-4 sm:p-5">
                <div>
                  <label
                    htmlFor="sell-promo-name"
                    className="block text-xs font-bold text-muted-foreground"
                  >
                    Deal name
                  </label>
                  <input
                    id="sell-promo-name"
                    value={newPromoName}
                    onChange={(e) => setNewPromoName(e.target.value)}
                    placeholder="Happy hour, Weekend treat, Bundle deal..."
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <span className="mb-2 block text-xs font-bold text-muted-foreground">
                    What is the deal?
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "percent", label: "Percent off" },
                        { id: "amount", label: "Amount off" },
                        { id: "bxgy", label: "Buy 2 get 1" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewPromoType(opt.id)}
                        className={cn(
                          "inline-flex h-10 cursor-pointer items-center rounded-full px-4 text-xs font-semibold transition",
                          newPromoType === opt.id
                            ? "bg-pill-active text-pill-active-foreground"
                            : "border border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {newPromoType !== "bxgy" && (
                  <div>
                    <label
                      htmlFor="sell-promo-value"
                      className="block text-xs font-bold text-muted-foreground"
                    >
                      {newPromoType === "percent"
                        ? "How much off? (%)"
                        : `How much off? (${state.currency})`}
                    </label>
                    <input
                      id="sell-promo-value"
                      type="number"
                      min={1}
                      value={newPromoValue}
                      onChange={(e) => setNewPromoValue(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <span className="mb-2 block text-xs font-bold text-muted-foreground">
                    Which items?
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNewPromoScope("all");
                        setNewPromoScopeLabel("All items");
                      }}
                      className={cn(
                        "inline-flex h-10 cursor-pointer items-center rounded-full px-3.5 text-xs font-semibold transition",
                        newPromoScope === "all"
                          ? "bg-pill-active text-pill-active-foreground"
                          : "border border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      All items
                    </button>
                    {state.categories
                      .filter((c) => c.name !== "Ingredients")
                      .slice(0, 6)
                      .map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setNewPromoScope("category");
                            setNewPromoScopeLabel(c.name);
                          }}
                          className={cn(
                            "inline-flex h-10 cursor-pointer items-center rounded-full px-3.5 text-xs font-semibold transition",
                            newPromoScope === "category" && newPromoScopeLabel === c.name
                              ? "bg-pill-active text-pill-active-foreground"
                              : "border border-border bg-card text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {c.name}
                        </button>
                      ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className="mb-2 block text-xs font-bold text-muted-foreground">
                      Schedule
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: "every_day", label: "Every day" },
                          { id: "weekdays", label: "Weekdays" },
                          { id: "weekends", label: "Weekends" },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setNewPromoSchedule(s.id)}
                          className={cn(
                            "inline-flex h-9 cursor-pointer items-center rounded-full px-3 text-xs font-semibold transition",
                            newPromoSchedule === s.id
                              ? "bg-pill-active text-pill-active-foreground"
                              : "border border-border bg-card text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="sell-promo-window"
                      className="block text-xs font-bold text-muted-foreground"
                    >
                      Time window
                    </label>
                    <input
                      id="sell-promo-window"
                      value={newPromoTimeWindow}
                      onChange={(e) => setNewPromoTimeWindow(e.target.value)}
                      placeholder="e.g. 2:00 PM - 5:00 PM or All day"
                      className="mt-1.5 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <PrimaryButton
                  disabled={savingPromo || isReadOnly}
                  title={readOnlyTitle}
                  onClick={async () => {
                    if (isReadOnly || !state.businessId) return;
                    if (!newPromoName.trim()) {
                      toast.error("Enter a promo name.");
                      return;
                    }
                    setSavingPromo(true);
                    try {
                      await createShopPromotion(state.businessId, {
                        name: newPromoName.trim(),
                        promoType: newPromoType,
                        value:
                          newPromoType === "bxgy" ? 1 : Math.max(1, Number(newPromoValue) || 10),
                        scope: newPromoScope,
                        scopeLabel: newPromoScopeLabel,
                        schedule: newPromoSchedule,
                        timeWindow: newPromoTimeWindow.trim() || "All day",
                        active: true,
                        userId: state.userId,
                      });
                      await queryClient.invalidateQueries({
                        queryKey: ["retail-modules", state.businessId],
                      });
                      toast.success(`Added promo "${newPromoName.trim()}"`);
                      setNewPromoName("");
                      setPromoCreatorOpen(false);
                    } catch (err) {
                      toast.error(extractErrorMessage(err, "Could not save promo."));
                    } finally {
                      setSavingPromo(false);
                    }
                  }}
                >
                  {savingPromo ? "Saving..." : "Save promo deal"}
                </PrimaryButton>
              </GroupCard>
            )}

            {promoEvaluations.length === 0 ? (
              <GroupCard className="space-y-3 p-7 text-center">
                <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-secondary text-primary">
                  <Sparkles className="size-5" />
                </div>
                <h3 className="font-display text-base font-bold text-foreground">
                  No business promo deals yet
                </h3>
                {!promoCreatorOpen && (
                  <div className="pt-1">
                    <PrimaryButton
                      inline
                      disabled={isReadOnly}
                      title={readOnlyTitle}
                      onClick={() => setPromoCreatorOpen(true)}
                    >
                      Create first promo
                    </PrimaryButton>
                  </div>
                )}
              </GroupCard>
            ) : (
              <GroupCard className="divide-y divide-divider">
                {promoEvaluations.map(({ promo, evalRes }) => {
                  const isApplied = state.activeDiscount?.label === promo.name;
                  const ruleText =
                    promo.promoType === "percent"
                      ? `${promo.value}% off`
                      : promo.promoType === "amount"
                        ? `${formatPhp(promo.value)} off`
                        : "Buy 2 get 1";

                  return (
                    <div
                      key={promo.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <IconTile tone={promo.active ? "blue" : "slate"}>
                          <Sparkles className="size-5" />
                        </IconTile>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate font-display text-sm font-bold text-foreground">
                              {promo.name}
                            </h3>
                            {isApplied && <StatusPill tone="green">Applied</StatusPill>}
                          </div>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {ruleText} · {promo.scopeLabel} ·{" "}
                            {promo.timeWindow || promo.schedule.replace("_", " ")}
                          </span>
                          <span
                            className={cn(
                              "mt-1 block text-xs font-semibold tabular-nums",
                              evalRes.eligible
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {evalRes.eligible
                              ? `Saves ${formatPhp(evalRes.discountAmount)} on this order`
                              : evalRes.reason}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isReadOnly || togglingPromoId === promo.id}
                          title={readOnlyTitle}
                          onClick={async () => {
                            if (isReadOnly || !state.businessId) return;
                            setTogglingPromoId(promo.id);
                            try {
                              await toggleShopPromotion(state.businessId, promo.id, !promo.active);
                              await queryClient.invalidateQueries({
                                queryKey: ["retail-modules", state.businessId],
                              });
                              toast.success(
                                promo.active ? `Paused ${promo.name}` : `Activated ${promo.name}`,
                              );
                            } catch (err) {
                              toast.error(extractErrorMessage(err, "Could not update promo."));
                            } finally {
                              setTogglingPromoId(null);
                            }
                          }}
                          className={cn(
                            "h-9 cursor-pointer rounded-[8px] px-3 text-xs font-semibold transition disabled:opacity-50",
                            promo.active
                              ? "bg-success/12 text-success hover:bg-success/20"
                              : "border border-border bg-muted text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {promo.active ? "Running" : "Off"}
                        </button>

                        <button
                          type="button"
                          disabled={isReadOnly || !evalRes.eligible || isApplied}
                          title={readOnlyTitle}
                          onClick={() => {
                            setPendingPointsRedeem(null);
                            setPendingGiftCardRedeem(null);
                            applyDiscount(
                              evalRes.pctEquivalent,
                              promo.name,
                              undefined,
                              discountReturnView,
                              {
                                amount: evalRes.discountAmount,
                                promoId: promo.id,
                                source: "promo",
                              },
                            );
                          }}
                          className="h-9 cursor-pointer rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none"
                        >
                          {isApplied ? "Applied" : "Apply deal"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </GroupCard>
            )}
          </div>
        )}

        {discountTab === "discounts" && (
          <>
            {promoMatch && (
              <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3">
                  <IconTile tone="amber">
                    <Sparkles className="size-5" />
                  </IconTile>
                  <div>
                    <h3 className="font-display text-sm font-extrabold text-foreground">
                      {promoMatch.promo.name}
                    </h3>
                    <span className="block text-xs text-muted-foreground">
                      Saves {formatPhp(promoMatch.discountAmount)} on this basket
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isReadOnly}
                  title={readOnlyTitle}
                  onClick={() => {
                    setPendingPointsRedeem(null);
                    setPendingGiftCardRedeem(null);
                    applyDiscount(
                      promoMatch.pctEquivalent,
                      promoMatch.promo.name,
                      undefined,
                      discountReturnView,
                      {
                        amount: promoMatch.discountAmount,
                        promoId: promoMatch.promo.id,
                        source: "promo",
                      },
                    );
                  }}
                  className="h-10 cursor-pointer rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Apply promo
                </button>
              </GroupCard>
            )}

            <GroupCard className="space-y-3 p-4">
              <label
                htmlFor="sell-sc-pwd-id"
                className="block text-xs font-semibold text-muted-foreground"
              >
                Senior / PWD ID (optional for BIR log)
              </label>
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
                    disabled={isReadOnly}
                    title={readOnlyTitle}
                    onClick={() => {
                      setPendingPointsRedeem(null);
                      setPendingGiftCardRedeem(null);
                      if (d.pct === 0) {
                        updateState((p) => ({ ...p, activeDiscount: null }));
                        setView(discountReturnView);
                        return;
                      }
                      applyDiscount(d.pct, d.label, scPwdId);
                    }}
                    className="flex h-14 cursor-pointer flex-col items-start justify-center rounded-2xl bg-muted/60 px-4 text-left hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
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
                  disabled={isReadOnly}
                  title={readOnlyTitle}
                  onClick={() => {
                    setPendingPointsRedeem(null);
                    setPendingGiftCardRedeem(null);
                    applyDiscount(Number(customPct) || 0, `Custom ${customPct}%`);
                  }}
                  className="cursor-pointer rounded-2xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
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
              <span className="block text-sm text-muted-foreground">
                Add a customer first to earn or redeem loyalty points.
              </span>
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

                <div className="flex items-center justify-between rounded-[12px] bg-muted/60 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <Star className="size-4 text-gold" />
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
                            "h-10 cursor-pointer rounded-[22px] px-4 text-xs font-bold",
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

                {(() => {
                  const usablePeso = Math.min(subtotal, Math.round(ptsPeso));
                  const effectivePoints =
                    pesoPerPt > 0
                      ? Math.min(ptsChosen, Math.ceil(usablePeso / pesoPerPt))
                      : ptsChosen;
                  return (
                    <PrimaryButton
                      disabled={
                        isReadOnly || effectivePoints <= 0 || usablePeso <= 0 || subtotal <= 0
                      }
                      title={readOnlyTitle}
                      onClick={() => {
                        if (!activeRewardCust || effectivePoints <= 0 || subtotal <= 0) return;
                        const pct = Math.min(
                          100,
                          Math.max(1, Math.round((usablePeso / subtotal) * 100)),
                        );
                        setPendingGiftCardRedeem(null);
                        setPendingPointsRedeem({
                          customerId: activeRewardCust.id,
                          customerName: activeRewardCust.name,
                          points: effectivePoints,
                          pesoValue: usablePeso,
                        });
                        setCheckoutCustomerId(activeRewardCust.id);
                        updateState((prev) => ({
                          ...prev,
                          activeDiscount: {
                            pct,
                            amount: usablePeso,
                            label: `${effectivePoints} loyalty pts`,
                            source: "loyalty",
                            sourceMaxAmount: ptsPeso,
                          },
                        }));
                        toast.success(
                          `Applied ${effectivePoints} points (-${formatPhp(usablePeso)})`,
                        );
                        setView(discountReturnView);
                      }}
                    >
                      Use {effectivePoints} points (-{formatPhp(usablePeso)})
                    </PrimaryButton>
                  );
                })()}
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
              <div className="flex items-center justify-between rounded-[12px] bg-success/12 px-4 py-3 text-success">
                <div className="flex items-center gap-2">
                  <Gift className="size-4" />
                  <span className="text-sm font-bold">{matchedGift.recipientName}</span>
                </div>
                <span className="font-display text-sm font-extrabold tabular-nums">
                  {formatPhp(matchedGift.remainingBalance)} left
                </span>
              </div>
            ) : cleanCode ? (
              <span className="block text-xs font-semibold text-destructive">
                No active gift card matches &quot;{cleanCode}&quot;.
              </span>
            ) : null}

            <PrimaryButton
              disabled={isReadOnly || !matchedGift || subtotal <= 0}
              title={readOnlyTitle}
              onClick={() => {
                if (!matchedGift || subtotal <= 0) return;
                const usable = Math.min(
                  subtotal,
                  Math.max(0, Math.round(matchedGift.remainingBalance)),
                );
                const pct = Math.min(100, Math.max(1, Math.round((usable / subtotal) * 100)));
                setPendingPointsRedeem(null);
                setPendingGiftCardRedeem({
                  cardId: matchedGift.id,
                  code: matchedGift.code,
                  amount: usable,
                });
                updateState((prev) => ({
                  ...prev,
                  activeDiscount: {
                    pct,
                    amount: usable,
                    label: `Gift card ${matchedGift.code}`,
                    source: "gift",
                    sourceMaxAmount: matchedGift.remainingBalance,
                  },
                }));
                toast.success(`Applied ${matchedGift.code} (-${formatPhp(usable)})`);
                setView(discountReturnView);
              }}
            >
              Redeem gift card
            </PrimaryButton>
          </GroupCard>
        )}

        <ManagerPinModal
          open={Boolean(pendingDiscountRequest)}
          title="Manager discount approval"
          reason="Discount exceeds staff limit. Enter an Owner or Manager 4–6 digit PIN."
          confirmLabel="Approve discount"
          onClose={() => setPendingDiscountRequest(null)}
          onVerifyPin={async (enteredPin) => {
            const res = await verifyStaffPin({
              pin: enteredPin,
              requiredRoles: ["Owner", "Manager"],
            });
            if (!res.verified) {
              return res.message || "A Manager or Owner PIN is required.";
            }
            return true;
          }}
          onApproved={(enteredPin) => {
            const req = pendingDiscountRequest;
            setPendingDiscountRequest(null);
            if (!req) return;
            setApprovedDiscountPin(enteredPin);
            updateState((prev) => ({
              ...prev,
              activeDiscount: {
                pct: req.pct,
                label: req.label,
                idNumber: req.idNumber,
                ...req.extra,
              },
            }));
            toast.success(`Manager discount approved: ${req.label}`);
            setView(req.returnTo);
          }}
        />
      </PageStage>
    );
  }

  const renderCheckoutErrorAlert = () => {
    if (!checkoutError) return null;
    const msgLower = checkoutError.error.message.toLowerCase();
    const showSettingsLink =
      msgLower.includes("settings") ||
      msgLower.includes("switched off") ||
      msgLower.includes("tax") ||
      msgLower.includes("statutory") ||
      msgLower.includes("tin");
    const showBillingLink =
      msgLower.includes("subscription") ||
      msgLower.includes("billing") ||
      checkoutError.error.code === "SUBSCRIPTION_READ_ONLY";

    return (
      <div
        role="alert"
        aria-live="assertive"
        className="rounded-2xl border border-destructive/35 bg-destructive/10 p-4 text-left"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-sm font-bold text-destructive">Sale could not be completed</p>
                {checkoutError.error.code && (
                  <span className="font-mono text-xs font-medium tabular-nums text-destructive/80">
                    Code {checkoutError.error.code}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-foreground">
                {checkoutError.error.message}
              </p>
              {checkoutError.error.hint && (
                <p className="text-xs text-muted-foreground">Hint: {checkoutError.error.hint}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void finalizePayment(checkoutError.method, checkoutError.extra)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-destructive/30 bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" />
                  Retry
                </button>
                {showSettingsLink && canAccessRoute(state.businessRole, "/settings") && (
                  <Link
                    to="/settings"
                    className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-primary transition-colors hover:bg-muted"
                  >
                    Open Settings
                  </Link>
                )}
                {showBillingLink && canAccessRoute(state.businessRole, "/billing") && (
                  <Link
                    to="/billing"
                    className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-primary transition-colors hover:bg-muted"
                  >
                    Open Billing
                  </Link>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss checkout error"
            onClick={() => setCheckoutError(null)}
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
    );
  };

  /* Y3 Pay with GCash / E-wallet */
  if (view === "gcash") {
    const selectedWalletHasQr = Boolean(
      selectedWalletCard && walletQrCards.some((c) => c.id === selectedWalletCard.id),
    );
    const activeWalletLabel = selectedWalletCard?.name || "e-wallet";
    const selectWalletAndSyncMode = (card: (typeof ewalletCards)[number]) => {
      setCheckoutError(null);
      setSelectedWalletCardId(card.id);
      const hasQr = walletQrCards.some((c) => c.id === card.id);
      setWalletPayModeTouched(true);
      if (hasQr) {
        setSelectedWalletQrCardId(card.id);
        setWalletPayMode("store-qr");
      } else {
        setWalletPayMode("upload");
      }
    };

    return (
      <PageStage size="narrow">
        <BackHeader
          title="Pay with wallet"
          onBack={() => {
            setCheckoutError(null);
            setView("charge");
          }}
          right={
            ewalletCards.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Change E-wallet account"
                    className="inline-flex h-10 max-w-[11rem] cursor-pointer items-center gap-1.5 rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
                  >
                    <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{activeWalletLabel}</span>
                    <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <EwalletAccountMenuItems
                    cards={ewalletCards}
                    selectedCardId={selectedWalletCard?.id}
                    onSelectCard={selectWalletAndSyncMode}
                    showQrHint
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            ) : undefined
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="complete e-wallet payments" />
        {renderCheckoutErrorAlert()}

        <GroupCard className="space-y-4 p-5 text-center sm:p-6">
          <dl>
            <dt className="text-sm font-medium text-muted-foreground">
              Amount due via {activeWalletLabel}
            </dt>
            <dd className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums text-foreground">
              {formatPhp(totalDue)}
            </dd>
          </dl>

          <div
            role="tablist"
            aria-label="Choose e-wallet checkout action"
            className="grid grid-cols-1 gap-1.5 rounded-xl bg-muted/60 p-1 sm:grid-cols-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={walletPayMode === "store-qr"}
              onClick={() => {
                setWalletPayModeTouched(true);
                setWalletPayMode("store-qr");
              }}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                walletPayMode === "store-qr"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <QrCode className="size-4 shrink-0" />
              <span className="truncate">Scan store QR</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={walletPayMode === "upload"}
              onClick={() => {
                setWalletPayModeTouched(true);
                setWalletPayMode("upload");
              }}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                walletPayMode === "upload"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ImagePlus className="size-4 shrink-0" />
              <span className="truncate">Upload payment screenshot</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={walletPayMode === "camera"}
              onClick={() => {
                setWalletPayModeTouched(true);
                setWalletPayMode("camera");
              }}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                walletPayMode === "camera"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Camera className="size-4 shrink-0" />
              <span className="truncate">Capture via camera</span>
            </button>
          </div>

          {walletPayMode === "store-qr" ? (
            selectedWalletCard && !selectedWalletHasQr ? (
              <div className="space-y-3 border-t border-border/80 pt-4">
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/25 px-4 py-6 text-center">
                  <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <QrCode className="size-5" />
                  </span>
                  <div className="space-y-1">
                    <span className="block text-sm font-semibold text-foreground">
                      No QR code uploaded for {selectedWalletCard.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Upload a payment screenshot below, pick another E-wallet with a QR code, or
                      add a QR in Money.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setWalletPayModeTouched(true);
                        setWalletPayMode("upload");
                      }}
                      className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95"
                    >
                      <ImagePlus className="size-3.5" />
                      Upload payment screenshot
                    </button>
                    {walletQrCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWalletCardId(walletQrCards[0]!.id);
                          setSelectedWalletQrCardId(walletQrCards[0]!.id);
                        }}
                        className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60"
                      >
                        <QrCode className="size-3.5" />
                        Use {walletQrCards[0]!.name} QR
                      </button>
                    )}
                    <Link
                      to="/money"
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Wallet className="size-3.5" />
                      Open Money
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <PosWalletQrDisplay
                cards={walletQrCards}
                selectedCardId={selectedWalletQrCardId}
                onSelectCard={(cardId) => {
                  setSelectedWalletQrCardId(cardId);
                  setSelectedWalletCardId(cardId);
                }}
                loading={financeQuery.isLoading}
                onSwitchToCaptureRef={() => {
                  setWalletPayModeTouched(true);
                  setWalletPayMode("upload");
                }}
              />
            )
          ) : (
            <PosPaymentReferenceCapture
              mode={walletPayMode}
              businessId={state.businessId}
              expectedAmountPhp={totalDue}
              disabled={isReadOnly || busy}
              onReferenceDetected={({ referenceNumber }) => {
                setCheckoutError(null);
                setManualGcashRef(referenceNumber);
              }}
            />
          )}
        </GroupCard>

        <GroupCard className="space-y-3 p-4">
          <label htmlFor="pos-gcash-ref" className="text-xs font-semibold text-muted-foreground">
            {selectedWalletCard
              ? `${selectedWalletCard.name} reference number`
              : "E-wallet reference number"}
          </label>
          <input
            id="pos-gcash-ref"
            value={manualGcashRef}
            onChange={(e) => {
              setCheckoutError(null);
              setManualGcashRef(e.target.value);
            }}
            placeholder="Enter customer e-wallet reference number"
            className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
          />
          <PrimaryButton
            disabled={isReadOnly || busy || !manualGcashRef.trim()}
            title={readOnlyTitle}
            onClick={() =>
              void finalizePayment("GCash", {
                gcashRef: manualGcashRef.trim(),
                walletAccountId: selectedWalletCard?.id,
                walletAccountName: selectedWalletCard?.name,
              })
            }
          >
            {busy ? "Recording..." : `Record verified e-wallet · ${formatPhp(totalDue)}`}
          </PrimaryButton>
        </GroupCard>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter an Owner or Manager 4–6 digit PIN to allow this sale."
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
    const splitCalc = computeSplitPaymentAmounts({
      totalDue,
      firstAmountInput: splitFirstAmount,
    });
    const splitRefCheck = validateSplitPaymentReferences({
      firstMethod: splitFirstMethod,
      secondMethod: splitSecondMethod,
      firstReference: splitFirstRef,
      secondReference: splitSecondRef,
    });
    const methodIconMap: Record<SplitPaymentMethod, typeof Banknote> = {
      Cash: Banknote,
      GCash: Smartphone,
      Card: CreditCard,
    };

    function handleSelectSplitMethod(
      targetLeg: "first" | "second",
      nextMethod: SplitPaymentMethod,
    ) {
      setCheckoutError(null);
      const nextPair = selectDistinctSplitMethodPair({
        currentFirst: splitFirstMethod,
        currentSecond: splitSecondMethod,
        targetLeg,
        nextMethod,
      });
      const swapped = nextPair.first === splitSecondMethod && nextPair.second === splitFirstMethod;
      setSplitFirstMethod(nextPair.first);
      setSplitSecondMethod(nextPair.second);
      if (swapped) {
        const prevFirstRef = splitFirstRef;
        const prevSecondRef = splitSecondRef;
        const prevFirstWalletId = splitFirstWalletCardId;
        const prevSecondWalletId = splitSecondWalletCardId;
        setSplitFirstRef(isReferenceSupportedMethod(nextPair.first) ? prevSecondRef : "");
        setSplitSecondRef(isReferenceSupportedMethod(nextPair.second) ? prevFirstRef : "");
        setSplitFirstWalletCardId(prevSecondWalletId);
        setSplitSecondWalletCardId(prevFirstWalletId);
        setSplitScanLeg((prev) => {
          if (!prev) return null;
          const flippedLeg = prev.leg === "first" ? "second" : "first";
          const flippedMethod = flippedLeg === "first" ? nextPair.first : nextPair.second;
          return flippedMethod === "Card" ? { ...prev, leg: flippedLeg } : null;
        });
      } else {
        if (!isReferenceSupportedMethod(nextPair.first)) setSplitFirstRef("");
        if (!isReferenceSupportedMethod(nextPair.second)) setSplitSecondRef("");
        setSplitScanLeg((prev) => {
          if (!prev) return null;
          const activeMethod = prev.leg === "first" ? nextPair.first : nextPair.second;
          return activeMethod === "Card" ? prev : null;
        });
      }
    }

    return (
      <PageStage size="narrow">
        <BackHeader
          title="Split payment"
          subtitle={`Total to pay: ${formatPhp(totalDue)}`}
          onBack={() => {
            setCheckoutError(null);
            setView("charge");
          }}
        />

        <ReadOnlyUpgradeNotice actionLabel="complete split payments" />
        {renderCheckoutErrorAlert()}

        <GroupCard className="space-y-4 p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Payment 1
              </span>
              <span className="text-xs font-semibold text-foreground">
                {getPaymentMethodDisplayLabel(
                  splitFirstMethod,
                  splitFirstMethod === "GCash"
                    ? (ewalletCards.find((c) => c.id === splitFirstWalletCardId)?.name ?? null)
                    : null,
                )}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SPLIT_PAYMENT_METHOD_OPTIONS.map((opt) => {
                const Icon = methodIconMap[opt.id];
                const active = splitFirstMethod === opt.id;
                const isMultiWallet = opt.id === "GCash" && ewalletCards.length > 1;
                if (isMultiWallet) {
                  const chosen =
                    ewalletCards.find((c) => c.id === splitFirstWalletCardId) ?? ewalletCards[0];
                  return (
                    <DropdownMenu key={opt.id}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Choose E-wallet account for Payment 1"
                          className={cn(
                            "flex h-13 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                            active
                              ? "bg-pill-active text-pill-active-foreground shadow-sm"
                              : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className="inline-flex max-w-full items-center gap-0.5 truncate">
                            <span className="truncate">
                              {active && chosen ? chosen.name : opt.label}
                            </span>
                            <ChevronDown
                              className="size-3 shrink-0 opacity-80"
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-60">
                        <EwalletAccountMenuItems
                          cards={ewalletCards}
                          selectedCardId={active ? chosen?.id : null}
                          onSelectCard={(card) => {
                            if (splitFirstMethod !== "GCash") {
                              handleSelectSplitMethod("first", "GCash");
                            }
                            setSplitFirstWalletCardId(card.id);
                          }}
                          showQrHint
                        />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  );
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectSplitMethod("first", opt.id)}
                    className={cn(
                      "flex h-13 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs font-semibold transition",
                      active
                        ? "bg-pill-active text-pill-active-foreground shadow-sm"
                        : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="truncate">
                      {opt.id === "GCash" && ewalletCards.length === 1
                        ? ewalletCards[0]!.name
                        : opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="pos-split-first-amount"
              className="text-xs font-semibold text-muted-foreground"
            >
              {getPaymentMethodDisplayLabel(
                splitFirstMethod,
                splitFirstMethod === "GCash"
                  ? (ewalletCards.find((c) => c.id === splitFirstWalletCardId)?.name ?? null)
                  : null,
              )}{" "}
              amount ({state.currency})
            </label>
            <input
              id="pos-split-first-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={splitFirstAmount}
              onChange={(e) => {
                setCheckoutError(null);
                setSplitFirstAmount(e.target.value);
              }}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-lg font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
            />
            {!splitCalc.isValid && splitCalc.error && (
              <p className="mt-1.5 text-xs font-medium text-destructive">{splitCalc.error}</p>
            )}
          </div>

          {isReferenceSupportedMethod(splitFirstMethod) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-split-first-ref"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  {getSplitReferenceLabel(splitFirstMethod)}
                </label>
                {splitFirstMethod === "Card" && (
                  <button
                    type="button"
                    onClick={() =>
                      setSplitScanLeg((prev) =>
                        prev?.leg === "first" ? null : { leg: "first", mode: "upload" },
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline dark:text-blue-300"
                  >
                    <ScanLine className="size-3.5" aria-hidden="true" />
                    {splitScanLeg?.leg === "first" ? "Hide scanner" : "Scan slip"}
                  </button>
                )}
              </div>
              <input
                id="pos-split-first-ref"
                type="text"
                value={splitFirstRef}
                required={splitFirstMethod === "Card"}
                aria-invalid={Boolean(splitRefCheck.firstError)}
                onChange={(e) => {
                  setCheckoutError(null);
                  setSplitFirstRef(e.target.value);
                }}
                placeholder={getSplitReferencePlaceholder(splitFirstMethod)}
                className="h-11 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm font-medium tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {splitFirstMethod === "Card" && splitRefCheck.firstError && (
                <p className="text-xs font-medium text-destructive">{splitRefCheck.firstError}</p>
              )}
              {splitFirstMethod === "Card" && splitScanLeg?.leg === "first" && (
                <div className="space-y-2.5 rounded-2xl border border-border bg-muted/30 p-3">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => setSplitScanLeg({ leg: "first", mode: "upload" })}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition",
                        splitScanLeg.mode === "upload"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ImagePlus className="size-3.5" aria-hidden="true" />
                      Upload slip
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitScanLeg({ leg: "first", mode: "camera" })}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition",
                        splitScanLeg.mode === "camera"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Camera className="size-3.5" aria-hidden="true" />
                      Camera scan
                    </button>
                  </div>
                  <PosPaymentReferenceCapture
                    paymentKind="card"
                    mode={splitScanLeg.mode}
                    businessId={state.businessId}
                    expectedAmountPhp={splitCalc.firstAmount}
                    disabled={isReadOnly || busy}
                    onReferenceDetected={({ referenceNumber }) => {
                      setCheckoutError(null);
                      setSplitFirstRef(referenceNumber);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </GroupCard>

        <GroupCard className="space-y-4 p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Payment 2
              </span>
              <span className="text-xs font-medium text-muted-foreground">Auto-calculated</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SPLIT_PAYMENT_METHOD_OPTIONS.map((opt) => {
                const Icon = methodIconMap[opt.id];
                const active = splitSecondMethod === opt.id;
                const isMultiWallet = opt.id === "GCash" && ewalletCards.length > 1;
                if (isMultiWallet) {
                  const chosen =
                    ewalletCards.find((c) => c.id === splitSecondWalletCardId) ?? ewalletCards[0];
                  return (
                    <DropdownMenu key={opt.id}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Choose E-wallet account for Payment 2"
                          className={cn(
                            "flex h-13 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                            active
                              ? "bg-pill-active text-pill-active-foreground shadow-sm"
                              : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className="inline-flex max-w-full items-center gap-0.5 truncate">
                            <span className="truncate">
                              {active && chosen ? chosen.name : opt.label}
                            </span>
                            <ChevronDown
                              className="size-3 shrink-0 opacity-80"
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-60">
                        <EwalletAccountMenuItems
                          cards={ewalletCards}
                          selectedCardId={active ? chosen?.id : null}
                          onSelectCard={(card) => {
                            if (splitSecondMethod !== "GCash") {
                              handleSelectSplitMethod("second", "GCash");
                            }
                            setSplitSecondWalletCardId(card.id);
                          }}
                          showQrHint
                        />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  );
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectSplitMethod("second", opt.id)}
                    className={cn(
                      "flex h-13 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs font-semibold transition",
                      active
                        ? "bg-pill-active text-pill-active-foreground shadow-sm"
                        : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="truncate">
                      {opt.id === "GCash" && ewalletCards.length === 1
                        ? ewalletCards[0]!.name
                        : opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl bg-secondary p-4">
            <span className="text-sm font-semibold text-foreground">
              Remaining by{" "}
              {getPaymentMethodDisplayLabel(
                splitSecondMethod,
                splitSecondMethod === "GCash"
                  ? (ewalletCards.find((c) => c.id === splitSecondWalletCardId)?.name ?? null)
                  : null,
              )}
            </span>
            <span className="font-display text-xl font-bold tabular-nums text-primary dark:text-blue-300">
              {formatPhp(splitCalc.secondAmount)}
            </span>
          </div>

          {isReferenceSupportedMethod(splitSecondMethod) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-split-second-ref"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  {getSplitReferenceLabel(splitSecondMethod)}
                </label>
                {splitSecondMethod === "Card" && (
                  <button
                    type="button"
                    onClick={() =>
                      setSplitScanLeg((prev) =>
                        prev?.leg === "second" ? null : { leg: "second", mode: "upload" },
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline dark:text-blue-300"
                  >
                    <ScanLine className="size-3.5" aria-hidden="true" />
                    {splitScanLeg?.leg === "second" ? "Hide scanner" : "Scan slip"}
                  </button>
                )}
              </div>
              <input
                id="pos-split-second-ref"
                type="text"
                value={splitSecondRef}
                required={splitSecondMethod === "Card"}
                aria-invalid={Boolean(splitRefCheck.secondError)}
                onChange={(e) => {
                  setCheckoutError(null);
                  setSplitSecondRef(e.target.value);
                }}
                placeholder={getSplitReferencePlaceholder(splitSecondMethod)}
                className="h-11 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm font-medium tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {splitSecondMethod === "Card" && splitRefCheck.secondError && (
                <p className="text-xs font-medium text-destructive">{splitRefCheck.secondError}</p>
              )}
              {splitSecondMethod === "Card" && splitScanLeg?.leg === "second" && (
                <div className="space-y-2.5 rounded-2xl border border-border bg-muted/30 p-3">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => setSplitScanLeg({ leg: "second", mode: "upload" })}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition",
                        splitScanLeg.mode === "upload"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ImagePlus className="size-3.5" aria-hidden="true" />
                      Upload slip
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitScanLeg({ leg: "second", mode: "camera" })}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition",
                        splitScanLeg.mode === "camera"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Camera className="size-3.5" aria-hidden="true" />
                      Camera scan
                    </button>
                  </div>
                  <PosPaymentReferenceCapture
                    paymentKind="card"
                    mode={splitScanLeg.mode}
                    businessId={state.businessId}
                    expectedAmountPhp={splitCalc.secondAmount}
                    disabled={isReadOnly || busy}
                    onReferenceDetected={({ referenceNumber }) => {
                      setCheckoutError(null);
                      setSplitSecondRef(referenceNumber);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </GroupCard>

        <div className="flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3 text-xs font-semibold text-muted-foreground">
          <span>
            {getPaymentMethodDisplayLabel(
              splitFirstMethod,
              splitFirstMethod === "GCash"
                ? (ewalletCards.find((c) => c.id === splitFirstWalletCardId)?.name ?? null)
                : null,
            )}{" "}
            {formatPhp(splitCalc.firstAmount)} +{" "}
            {getPaymentMethodDisplayLabel(
              splitSecondMethod,
              splitSecondMethod === "GCash"
                ? (ewalletCards.find((c) => c.id === splitSecondWalletCardId)?.name ?? null)
                : null,
            )}{" "}
            {formatPhp(splitCalc.secondAmount)}
          </span>
          <span className="font-display text-sm font-bold tabular-nums text-foreground">
            {formatPhp(splitCalc.totalDue)}
          </span>
        </div>

        <PrimaryButton
          disabled={isReadOnly || busy || !splitCalc.isValid || !splitRefCheck.isValid}
          title={readOnlyTitle}
          onClick={() => {
            const firstWallet =
              splitFirstMethod === "GCash"
                ? (ewalletCards.find((c) => c.id === splitFirstWalletCardId) ?? ewalletCards[0])
                : undefined;
            const secondWallet =
              splitSecondMethod === "GCash"
                ? (ewalletCards.find((c) => c.id === splitSecondWalletCardId) ?? ewalletCards[0])
                : undefined;
            void finalizePayment("Split", {
              splitPayments: buildSplitPaymentLegs({
                firstMethod: splitFirstMethod,
                secondMethod: splitSecondMethod,
                firstAmount: splitCalc.firstAmount,
                secondAmount: splitCalc.secondAmount,
                firstReference: splitFirstRef,
                secondReference: splitSecondRef,
                firstWalletAccountId: firstWallet?.id,
                firstWalletAccountName: firstWallet?.name,
                secondWalletAccountId: secondWallet?.id,
                secondWalletAccountName: secondWallet?.name,
              }),
            });
          }}
        >
          {busy ? "Saving..." : `Complete split sale · ${formatPhp(splitCalc.totalDue)}`}
        </PrimaryButton>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter an Owner or Manager 4–6 digit PIN to allow this sale."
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
    const exactTotalDue = Math.round((Number.isFinite(totalDue) ? totalDue : 0) * 100) / 100;
    const numericCash = cashTendered === "" ? exactTotalDue : Number(cashTendered) || 0;
    const change = Math.max(0, Math.round((numericCash - exactTotalDue) * 100) / 100);
    const quickAmounts = Array.from(new Set([exactTotalDue, 200, 500, 1000]));

    return (
      <PageStage size="narrow">
        <BackHeader
          title="Charge"
          onBack={() => {
            setCheckoutError(null);
            setView(chargeSource === "table" && activeTable ? "tables" : "sell");
          }}
          right={
            <button
              type="button"
              onClick={() =>
                openRewardsView(
                  "charge",
                  state.activeDiscount ? "discounts" : promoMatch ? "promos" : "discounts",
                )
              }
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              <Tag className="size-3.5" />
              {state.activeDiscount ? state.activeDiscount.label : "Promos & discounts"}
            </button>
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="complete sales or collect payments" />
        {renderCheckoutErrorAlert()}

        <dl className="shop-navy-card p-6 text-center">
          <dt className="text-sm text-white/75">
            {[
              "Total to pay",
              getOrderFulfillmentLabel(orderType),
              activeTable?.number,
              selectedCustomer?.name,
            ]
              .filter(Boolean)
              .join(" · ")}
          </dt>
          <dd className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums text-white">
            {formatPhp(totalDue)}
          </dd>
          {(discountAmt > 0 || (state.showVatOnReceipt && posTaxEval.taxAmount > 0)) && (
            <dd className="mt-1 text-xs font-medium text-white/80">
              {[
                discountAmt > 0 && state.activeDiscount?.label
                  ? `${state.activeDiscount.label} (-${formatPhp(discountAmt)})`
                  : discountAmt > 0
                    ? `Discount (-${formatPhp(discountAmt)})`
                    : null,
                state.showVatOnReceipt && posTaxEval.taxAmount > 0
                  ? `${posTaxEval.summaryLabel}: ${formatPhp(posTaxEval.taxAmount)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          )}
        </dl>

        {promoMatch && !state.activeDiscount && (
          <GroupCard className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Sparkles className="size-4 shrink-0 text-gold" />
              <span className="truncate text-xs font-bold text-foreground">
                Promo ready: {promoMatch.promo.name} (-{formatPhp(promoMatch.discountAmount)})
              </span>
            </div>
            <button
              type="button"
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => {
                setPendingPointsRedeem(null);
                setPendingGiftCardRedeem(null);
                applyDiscount(
                  promoMatch.pctEquivalent,
                  promoMatch.promo.name,
                  undefined,
                  "charge",
                  {
                    amount: promoMatch.discountAmount,
                    promoId: promoMatch.promo.id,
                    source: "promo",
                  },
                );
              }}
              className="shrink-0 cursor-pointer rounded-full bg-secondary px-3 py-1 text-xs font-extrabold text-primary disabled:cursor-not-allowed disabled:opacity-50"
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

        {totalDue >= 1000 && !checkoutCustomerId && payMethod !== "Pay later" && (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs font-medium text-foreground">
            Total is ₱1,000 or more. Select a customer above to include their name and TIN on the
            Sales Invoice.
          </div>
        )}

        {/* Payment Method Selector */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {[
            { id: "Cash" as const, icon: Banknote, label: "Cash" },
            { id: "GCash" as const, icon: Smartphone, label: "E-wallet" },
            { id: "Card" as const, icon: CreditCard, label: "Card" },
            { id: "Pay later" as const, icon: Clock, label: "Pay later" },
            { id: "Split" as const, icon: Split, label: "Split" },
          ].map((m) => {
            const Icon = m.icon;
            const active = payMethod === m.id;
            const isMultiWallet = m.id === "GCash" && ewalletCards.length > 1;
            if (isMultiWallet) {
              return (
                <DropdownMenu key={m.id}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Choose E-wallet account"
                      className={cn(
                        "flex min-h-[4.75rem] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-3 py-2 text-xs font-semibold whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        active
                          ? "bg-pill-active text-pill-active-foreground shadow-sm"
                          : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                      <span className="inline-flex items-center gap-1">
                        <span>{m.label}</span>
                        <ChevronDown className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
                      </span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-60">
                    <EwalletAccountMenuItems
                      cards={ewalletCards}
                      selectedCardId={selectedWalletCard?.id}
                      onSelectCard={(card) => {
                        setCheckoutError(null);
                        setSelectedWalletCardId(card.id);
                        const hasQr = walletQrCards.some((c) => c.id === card.id);
                        setWalletPayModeTouched(true);
                        if (hasQr) {
                          setSelectedWalletQrCardId(card.id);
                          setWalletPayMode("store-qr");
                        } else {
                          setWalletPayMode("upload");
                        }
                        setView("gcash");
                      }}
                      showQrHint
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            }
            const singleWalletLabel =
              m.id === "GCash" && ewalletCards.length === 1 && ewalletCards[0]!.name.trim()
                ? ewalletCards[0]!.name
                : m.label;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setCheckoutError(null);
                  if (m.id === "GCash") {
                    const onlyCard = ewalletCards[0] ?? null;
                    setSelectedWalletCardId(onlyCard?.id ?? "");
                    const hasQr = Boolean(
                      onlyCard && walletQrCards.some((c) => c.id === onlyCard.id),
                    );
                    setWalletPayModeTouched(false);
                    setWalletPayMode(hasQr ? "store-qr" : "upload");
                    setSelectedWalletQrCardId(hasQr && onlyCard ? onlyCard.id : "");
                    setView("gcash");
                    return;
                  }
                  if (m.id === "Split") {
                    setSplitFirstMethod("Cash");
                    setSplitSecondMethod("GCash");
                    setSplitFirstAmount(getDefaultSplitFirstAmount(totalDue));
                    setSplitFirstRef("");
                    setSplitSecondRef("");
                    setSplitFirstWalletCardId(ewalletCards[0]?.id ?? "");
                    setSplitSecondWalletCardId(ewalletCards[0]?.id ?? "");
                    setSplitScanLeg(null);
                    setView("split");
                    return;
                  }
                  setPayMethod(m.id);
                }}
                className={cn(
                  "flex min-h-[4.75rem] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl px-3 py-2 text-xs font-semibold whitespace-nowrap transition",
                  active
                    ? "bg-pill-active text-pill-active-foreground shadow-sm"
                    : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
                )}
              >
                <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">{singleWalletLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            disabled
            aria-disabled="true"
            title="Daraven Wallet customer payments are coming soon"
            className="flex min-h-[4.75rem] cursor-not-allowed flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-border bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground"
          >
            <Wallet className="size-4.5 shrink-0 opacity-75" aria-hidden="true" />
            <span className="whitespace-nowrap">Daraven Wallet</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold leading-none text-amber-700 dark:text-warning">
              <Clock className="size-3 shrink-0" aria-hidden="true" />
              <span>Coming soon</span>
            </span>
          </button>
        </div>

        {payMethod === "Cash" && (
          <GroupCard className="space-y-4 p-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Cash received ({state.currency})
              </label>
              <input
                type="number"
                value={cashTendered === "" ? exactTotalDue.toFixed(2) : cashTendered}
                onChange={(e) => {
                  setCheckoutError(null);
                  setCashTendered(e.target.value);
                }}
                className="mt-1.5 h-13 w-full rounded-2xl border border-border bg-input-bg px-4 font-display text-2xl font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {quickAmounts.map((amt, idx) => (
                <button
                  key={`${amt}-${idx}`}
                  type="button"
                  onClick={() => {
                    setCheckoutError(null);
                    setCashTendered(amt.toFixed(2));
                  }}
                  className="h-10 rounded-full bg-muted/70 px-4 text-sm font-semibold text-foreground ring-1 ring-border hover:bg-secondary"
                >
                  {amt === exactTotalDue ? `Exact (${formatPhp(amt)})` : formatPhp(amt)}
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

        {payMethod === "Card" && (
          <GroupCard className="space-y-4 p-5">
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => setCardScanMode("upload")}
                  className={cn(
                    "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition",
                    cardScanMode === "upload"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ImagePlus className="size-3.5" aria-hidden="true" />
                  Upload slip photo
                </button>
                <button
                  type="button"
                  onClick={() => setCardScanMode("camera")}
                  className={cn(
                    "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition",
                    cardScanMode === "camera"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Camera className="size-3.5" aria-hidden="true" />
                  Capture via camera
                </button>
              </div>
              <PosPaymentReferenceCapture
                paymentKind="card"
                mode={cardScanMode}
                businessId={state.businessId}
                expectedAmountPhp={totalDue}
                disabled={isReadOnly || busy}
                onReferenceDetected={({ referenceNumber }) => {
                  setCheckoutError(null);
                  setCardRef(referenceNumber);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pos-card-ref" className="text-xs font-semibold text-muted-foreground">
                Card terminal reference number (required)
              </label>
              <input
                id="pos-card-ref"
                type="text"
                required
                aria-invalid={!cardRef.trim()}
                value={cardRef}
                onChange={(e) => {
                  setCheckoutError(null);
                  setCardRef(e.target.value);
                }}
                placeholder="Enter approval code, RRN, or ref no."
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm font-semibold tabular-nums text-foreground placeholder:font-sans placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {!cardRef.trim() && (
                <p className="text-xs font-medium text-muted-foreground">
                  Enter the reference number printed on the card terminal slip before completing the
                  sale.
                </p>
              )}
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
                No saved customers yet
              </div>
            ) : (
              <select
                value={payLaterCustomerId || checkoutCustomerId || state.customers[0]?.id || ""}
                onChange={(e) => {
                  setCheckoutError(null);
                  setPayLaterCustomerId(e.target.value);
                }}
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
            disabled={isReadOnly || busy || (payMethod === "Card" && !cardRef.trim())}
            title={readOnlyTitle}
            onClick={() =>
              void finalizePayment(payMethod, {
                cashGiven: payMethod === "Cash" ? numericCash : undefined,
                gcashRef: payMethod === "Card" ? cardRef.trim() : undefined,
              })
            }
          >
            {busy ? "Processing..." : `Complete sale · ${formatPhp(totalDue)}`}
          </PrimaryButton>
        </ActionBar>

        <ManagerPinModal
          open={pinModalMode === "sale"}
          reason="Some items are out of stock. Enter an Owner or Manager 4–6 digit PIN to allow this sale."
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
    const serialLookupById = new Map(
      state.serials.filter((s) => s.id && s.serialNumber).map((s) => [s.id, s.serialNumber]),
    );
    const localPrints = salePrintCounts[sale.id] ?? 0;
    const baseReprints = sale.reprintCount ?? 0;
    const effectiveReprintCount = Math.max(baseReprints, localPrints > 1 ? localPrints - 1 : 0);
    const basePayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale,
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
    return {
      ...basePayload,
      reprintCount: effectiveReprintCount,
      pendingInvoiceNumber: Boolean(sale.pendingInvoiceNumber),
    };
  }

  async function handlePrintSaleReceipt(sale: ShopSale) {
    setPrintingReceipt(true);
    try {
      const priorPrints = salePrintCounts[sale.id] ?? 0;
      let nextReprintCount = sale.reprintCount ?? 0;
      if (priorPrints > 0) {
        nextReprintCount = Math.max(nextReprintCount + 1, priorPrints);
        if (sale.birDocumentNumber && !sale.pendingInvoiceNumber && !sale.queuedOffline) {
          try {
            const logRes = await logDocumentReprintRpc(sale.id);
            if (typeof logRes?.reprint_count === "number") {
              nextReprintCount = logRes.reprint_count;
            }
          } catch (reprintErr) {
            if (!isMissingUnifiedBirRpcError(reprintErr)) {
              toast.warning("Reprint printed locally. Audit log will update when online.");
            }
          }
        }
      }
      const payload = {
        ...buildSaleReceiptPayload(sale),
        reprintCount: priorPrints > 0 ? Math.max(1, nextReprintCount) : 0,
      };
      const result = await printThermalReceipt(payload, {
        ...state.receiptSettings,
        paperWidth: receiptPreviewWidth,
      });
      setSalePrintCounts((prev) => ({ ...prev, [sale.id]: priorPrints + 1 }));
      toast.success(
        priorPrints > 0
          ? `Reprint #${Math.max(1, nextReprintCount)} opened (${receiptPreviewWidth})`
          : result.mode === "system"
            ? `Thermal receipt opened (${receiptPreviewWidth})`
            : `Printed on ${result.printerLabel ?? "thermal printer"}`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not print receipt."));
    } finally {
      setPrintingReceipt(false);
    }
  }

  /* 4 Sale complete */
  if (view === "complete" && lastSale) {
    const receiptPayload = buildSaleReceiptPayload(lastSale);
    const receiptHeadingParts = [
      receiptPayload.invoiceTitle || "Invoice preview",
      receiptPayload.taxStatusLabel,
    ].filter(Boolean);

    return (
      <PageStage size="wide" className="py-4">
        {receiptSentToast && (
          <ShopBannerToast
            text={receiptSentEmail ? `Receipt sent to ${receiptSentEmail}!` : "Receipt sent!"}
          />
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className="space-y-5">
            <div className="shop-card rounded-[28px] p-7 text-center">
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Check className="size-8 stroke-[2.5]" />
              </div>
              <h1 className="mt-5 font-display text-2xl font-extrabold text-foreground">
                Sale complete!
              </h1>
              <span className="mt-1 block font-display text-3xl font-extrabold tabular-nums text-primary dark:text-blue-300">
                {formatPhp(lastSale.total)}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">
                {[
                  `${receiptPayload.invoiceTitle || "Receipt"} ${lastSale.receiptNo}`,
                  formatPaymentMethodSummaryLabel(
                    lastSale.method,
                    lastSale.paymentBreakdown,
                    lastSale.walletAccountName,
                  ),
                  getOrderFulfillmentLabel(lastSale.orderType),
                  lastSale.tableLabel,
                  lastSale.customerName && lastSale.customerName !== "Walk-in"
                    ? lastSale.customerName
                    : null,
                  lastSale.buyerTaxId ? `TIN/Tax ID: ${lastSale.buyerTaxId}` : null,
                  lastSale.discountIdNumber ? `ID: ${lastSale.discountIdNumber}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {lastSale.paymentBreakdown && lastSale.paymentBreakdown.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-muted-foreground">
                  {lastSale.paymentBreakdown.map((part, idx) => (
                    <span
                      key={`${part.method}-${idx}`}
                      className="rounded-xl bg-muted/70 px-2.5 py-1 text-foreground tabular-nums"
                    >
                      {getPaymentMethodDisplayLabel(part.method, part.walletAccountName)}{" "}
                      {formatPhp(part.amount)}
                      {part.reference ? ` · Ref ${part.reference}` : ""}
                    </span>
                  ))}
                </div>
              )}
              {lastSale.fulfillmentNote && (
                <span className="mt-1 block text-xs font-medium text-muted-foreground">
                  {lastSale.orderType === "deliver" ? "Delivery" : "Pickup"} note:{" "}
                  {lastSale.fulfillmentNote}
                </span>
              )}

              {lastSale.changeGiven !== undefined && lastSale.changeGiven > 0 && (
                <div className="mt-4 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                  Give change: {formatPhp(lastSale.changeGiven)}
                </div>
              )}

              <div className="mt-6 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setView("receipt")}
                  className="flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-muted/70 text-xs font-semibold text-foreground hover:bg-secondary"
                >
                  <ReceiptIcon className="size-4 text-primary dark:text-blue-300" />
                  Receipt
                </button>
                <button
                  type="button"
                  disabled={printingReceipt}
                  onClick={() => void handlePrintSaleReceipt(lastSale)}
                  className="flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-muted/70 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
                >
                  <Printer className="size-4 text-primary dark:text-blue-300" />
                  {printingReceipt ? "Printing..." : "Print"}
                </button>
              </div>
            </div>

            <ActionBar align="start">
              <PrimaryButton inline onClick={() => setView("sell")}>
                New sale
              </PrimaryButton>
            </ActionBar>
          </div>

          <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-xs lg:sticky lg:top-20">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-foreground">Invoice receipt</h2>
                <span className="block truncate text-xs text-muted-foreground">
                  {receiptHeadingParts.join(" · ")}
                </span>
              </div>
              <div
                role="group"
                aria-label="Thermal paper width"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
              >
                {(["58mm", "80mm"] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setReceiptPreviewWidth(w)}
                    className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[32px] ${
                      receiptPreviewWidth === w
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <ReceiptPaperPreview
              payload={receiptPayload}
              paperWidth={receiptPreviewWidth}
              reprintCount={receiptPayload.reprintCount}
              pendingInvoice={lastSale.pendingInvoiceNumber}
              compact
            />
          </div>
        </div>

        {sendReceiptOpen && (
          <Suspense fallback={null}>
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
          </Suspense>
        )}
      </PageStage>
    );
  }

  /* L3 Receipt */
  if (view === "receipt" && lastSale) {
    const receiptPayload = buildSaleReceiptPayload(lastSale);
    return (
      <PageStage size="narrow">
        {receiptSentToast && (
          <ShopBannerToast
            text={receiptSentEmail ? `Receipt sent to ${receiptSentEmail}!` : "Receipt sent!"}
          />
        )}

        <BackHeader title={`Receipt ${lastSale.receiptNo}`} onBack={() => setView("complete")} />

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-xs text-muted-foreground">
            {lastSale.pendingInvoiceNumber
              ? "Offline queue · Assigns number on sync"
              : (salePrintCounts[lastSale.id] ?? 0) > 0
                ? "Next print logs as REPRINT"
                : "Original copy"}
          </span>
          <div
            role="group"
            aria-label="Thermal paper width"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
          >
            {(["58mm", "80mm"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setReceiptPreviewWidth(w)}
                className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[34px] ${
                  receiptPreviewWidth === w
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <ReceiptPaperPreview
          payload={receiptPayload}
          paperWidth={receiptPreviewWidth}
          reprintCount={receiptPayload.reprintCount}
          pendingInvoice={lastSale.pendingInvoiceNumber}
        />

        <ActionBar>
          <PrimaryButton
            inline
            variant="white"
            disabled={printingReceipt}
            onClick={() => void handlePrintSaleReceipt(lastSale)}
          >
            <Printer className="size-4 shrink-0" />
            {printingReceipt ? "Printing..." : "Print"}
          </PrimaryButton>
          <PrimaryButton inline variant="white" onClick={() => setSendReceiptOpen(true)}>
            <Share2 className="size-4 shrink-0" />
            Send
          </PrimaryButton>
          <PrimaryButton inline onClick={() => setView("sell")}>
            Back to Sell
          </PrimaryButton>
        </ActionBar>

        {sendReceiptOpen && (
          <Suspense fallback={null}>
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
          </Suspense>
        )}
      </PageStage>
    );
  }

  /* 2 Sell main POS view */
  const activePromoCount = retailData?.promotions.filter((p) => p.active).length ?? 0;
  const tablesProductionCount = state.tables.filter((t) => {
    const ps = getTableProductionStatus(t);
    return isTableInProduction(t) && (ps === "Preparing" || ps === "Ready");
  }).length;

  function handleOrderTypeChange(nextType: OrderFulfillmentType) {
    setOrderType(nextType);
    if (nextType !== "dine_in") {
      setActiveTableId(null);
      setKitchenNote("");
      if (chargeSource === "table") setChargeSource("cart");
    }
    if (nextType !== "deliver" && nextType !== "pick_up") {
      setFulfillmentNote("");
    }
  }

  async function handleQuickAddCustomerSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quickCustName.trim()) {
      toast.error("Enter a customer name.");
      return;
    }
    setSavingQuickCust(true);
    try {
      const created = await createCustomer({
        name: quickCustName,
        phone: quickCustPhone,
        email: quickCustEmail,
        notes: quickCustNotes,
      });
      if (created?.id) {
        setCheckoutCustomerId(created.id);
        setPayLaterCustomerId("");
      }
      setQuickCustName("");
      setQuickCustPhone("");
      setQuickCustEmail("");
      setQuickCustNotes("");
      setQuickCustOpen(false);
      toast.success(created ? `Added & selected ${created.name}` : "Customer added");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add customer."));
    } finally {
      setSavingQuickCust(false);
    }
  }

  async function handleQuickAddTableFromOrderDetails() {
    const nextNum = state.tables.length + 1;
    const newTbl: DiningTable = {
      id: `tbl-${Date.now()}`,
      number: `Table ${nextNum}`,
      seats: 4,
      status: "Free",
      productionStatus: "Idle",
      items: [],
    };
    await saveTables([...state.tables, newTbl]);
    setOrderType("dine_in");
    setActiveTableId(newTbl.id);
    toast.success(`Added & selected ${newTbl.number}`);
  }

  async function handleSendOrderToProduction() {
    if (orderType !== "dine_in" || !activeTable) {
      toast.error("Select Dine-in and choose a table in Order details first.");
      return;
    }
    if (state.cart.length === 0) {
      toast.error("Add items to the order before sending to production.");
      return;
    }
    setBusy(true);
    try {
      const res = await sendCartToTableProduction({
        tableId: activeTable.id,
        kitchenNote,
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name,
        orderType: "dine_in",
      });
      setActiveTableId(null);
      setKitchenNote("");
      setCheckoutCustomerId("");
      setOrderType("dine_in");
      setFulfillmentNote("");
      setChargeSource("cart");
      setMobileOrderOpen(false);
      toast.success(
        `Sent ${res.itemCount} item${res.itemCount === 1 ? "" : "s"} to ${res.table.number} production`,
        {
          action: {
            label: "Overview",
            onClick: () => {
              setTablesInitialTab("production");
              setView("tables");
            },
          },
        },
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not send order to production."));
    } finally {
      setBusy(false);
    }
  }

  const orderSummaryContextText =
    formatOrderFulfillmentSummary({
      orderType,
      tableLabel: activeTable?.number,
      fulfillmentNote:
        orderType === "deliver" || orderType === "pick_up" ? fulfillmentNote : undefined,
    }) || "Dine-in";

  function renderOrderDetailsFields(scope: "desktop" | "mobile") {
    const inputHeight = scope === "mobile" ? "h-11 text-sm" : "h-10 text-xs";
    return (
      <div className="mb-4 space-y-3">
        {/* Customer Selector + Quick Add */}
        <div className="space-y-1.5">
          <label
            htmlFor={`pos-${scope}-customer`}
            className="text-xs font-semibold text-muted-foreground"
          >
            Customer
          </label>
          <div className="flex items-center gap-2">
            <select
              id={`pos-${scope}-customer`}
              value={checkoutCustomerId}
              onChange={(e) => {
                setCheckoutCustomerId(e.target.value);
                setPayLaterCustomerId("");
              }}
              className={cn(
                "min-w-0 flex-1 rounded-[10px] border border-border bg-input-bg px-3 font-semibold text-foreground focus:border-primary focus:outline-none",
                inputHeight,
              )}
            >
              <option value="">Walk-in customer</option>
              {state.customers.map((c) => {
                const pts = Math.max(0, customerPointsMap.get(c.id) ?? 0);
                return (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {pts > 0 ? ` (${pts} pts)` : ""}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => setQuickCustOpen(true)}
              className={cn(
                "inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[10px] border border-border bg-card px-3 font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
                inputHeight,
              )}
            >
              <Plus className="size-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Fulfillment Type Selector */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-muted-foreground">Order type</span>
          <div
            role="radiogroup"
            aria-label="Order type"
            className="grid grid-cols-4 gap-1 rounded-[10px] border border-border/80 bg-muted/65 p-1"
          >
            {ORDER_FULFILLMENT_OPTIONS.map((opt) => {
              const active = orderType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleOrderTypeChange(opt.id)}
                  className={cn(
                    "cursor-pointer whitespace-nowrap rounded-[8px] px-1.5 text-xs font-semibold transition",
                    scope === "mobile" ? "h-9" : "h-8",
                    active
                      ? "bg-pill-active text-pill-active-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-card/80 hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Table Picker — shown only for Dine-in */}
        {orderType === "dine_in" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`pos-${scope}-order-table`}
                className="text-xs font-semibold text-muted-foreground"
              >
                Table
              </label>
              {state.tables.length === 0 ? (
                <button
                  type="button"
                  disabled={isReadOnly}
                  title={readOnlyTitle}
                  onClick={() => void handleQuickAddTableFromOrderDetails()}
                  className="cursor-pointer whitespace-nowrap text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                >
                  + Add table
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (scope === "mobile") setMobileOrderOpen(false);
                    setTablesInitialTab("production");
                    setView("tables");
                  }}
                  className="cursor-pointer whitespace-nowrap text-xs font-semibold text-primary hover:underline"
                >
                  Production overview
                  {tablesProductionCount > 0 ? ` (${tablesProductionCount})` : ""}
                </button>
              )}
            </div>
            <select
              id={`pos-${scope}-order-table`}
              value={activeTableId ?? ""}
              onChange={(e) => {
                const val = e.target.value || null;
                setActiveTableId(val);
                if (val) {
                  const matched = state.tables.find((tb) => tb.id === val);
                  setKitchenNote(matched?.kitchenNote ?? "");
                  if (matched?.customerId && !checkoutCustomerId) {
                    setCheckoutCustomerId(matched.customerId);
                  }
                } else {
                  setKitchenNote("");
                }
              }}
              className={cn(
                "w-full rounded-[10px] border border-border bg-input-bg px-3 font-semibold text-foreground focus:border-primary focus:outline-none",
                inputHeight,
              )}
            >
              <option value="">No table selected</option>
              {state.tables.map((tb) => {
                const qty = tb.items.reduce((s, l) => s + l.qty, 0);
                return (
                  <option key={tb.id} value={tb.id}>
                    {tb.number} · {tb.status}
                    {qty > 0 ? ` (${qty} item${qty === 1 ? "" : "s"})` : ""}
                  </option>
                );
              })}
            </select>
            {activeTable && activeTable.items.length > 0 && (
              <span className="block text-xs font-medium text-muted-foreground">
                {activeTable.number} already has {activeTable.items.reduce((s, l) => s + l.qty, 0)}{" "}
                item(s) · Sending merges this order.
              </span>
            )}
          </div>
        )}

        {/* Optional Delivery address or Pickup note — shown only for Deliver or Pick-up */}
        {(orderType === "deliver" || orderType === "pick_up") && (
          <div className="space-y-1.5">
            <label
              htmlFor={`pos-${scope}-fulfillment-note`}
              className="text-xs font-semibold text-muted-foreground"
            >
              {orderType === "deliver"
                ? "Delivery address / note (optional)"
                : "Pickup note / time (optional)"}
            </label>
            <input
              id={`pos-${scope}-fulfillment-note`}
              value={fulfillmentNote}
              onChange={(e) => setFulfillmentNote(e.target.value)}
              placeholder={
                orderType === "deliver"
                  ? "Street, unit, landmark, contact..."
                  : "Pickup time, counter note..."
              }
              className={cn(
                "w-full rounded-[10px] border border-border bg-input-bg px-3 font-medium text-foreground focus:border-primary focus:outline-none",
                inputHeight,
              )}
            />
          </div>
        )}
      </div>
    );
  }

  const scanControls = (
    <>
      <button
        type="button"
        disabled={isReadOnly}
        title={readOnlyTitle}
        onClick={() => setCameraScannerOpen(true)}
        className="inline-flex h-10 shrink-0 cursor-pointer flex-row flex-nowrap items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 md:gap-1 md:px-2.5 xl:gap-1.5 xl:px-3"
      >
        <ScanLine className="size-4 shrink-0 text-primary md:size-3.5 xl:size-4" />
        <span className="whitespace-nowrap">Scan</span>
      </button>
      <button
        type="button"
        onClick={() => setHwSetupOpen(true)}
        className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60 md:gap-1 md:px-2.5 xl:gap-1.5 xl:px-3"
      >
        <ScanBarcode className="size-4 shrink-0 text-primary md:size-3.5 xl:size-4" />
        Scanner
        <span className="text-xs font-medium text-muted-foreground">
          {scannerConfig.enabled ? "On" : "Off"}
        </span>
      </button>
    </>
  );

  const registerFeatureControls = (includePromos: boolean) => (
    <>
      <button
        type="button"
        onClick={() => setView("held")}
        className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60 md:gap-1 md:px-2.5 xl:gap-1.5 xl:px-3"
      >
        <PauseCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400 md:size-3.5 xl:size-4" />
        <span className="tabular-nums">Held · {state.heldOrders.length}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setTablesInitialTab("tables");
          setView("tables");
        }}
        className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60 md:gap-1 md:px-2.5 xl:gap-1.5 xl:px-3"
      >
        <UtensilsCrossed className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400 md:size-3.5 xl:size-4" />
        <span className="tabular-nums">
          Tables{tablesProductionCount > 0 ? ` · ${tablesProductionCount}` : ""}
        </span>
      </button>
      {includePromos && (
        <button
          type="button"
          onClick={() => openRewardsView("sell", "promos")}
          className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60"
        >
          <BadgePercent className="size-4 text-primary" />
          Promos{activePromoCount > 0 ? ` · ${activePromoCount}` : ""}
        </button>
      )}
      <button
        type="button"
        onClick={() => setCashierSwitchOpen(true)}
        title={
          state.activePosCashier
            ? `Active cashier: ${state.activePosCashier.name} (${state.activePosCashier.role})`
            : "Switch active POS cashier with staff PIN"
        }
        className={cn(
          "inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold shadow-xs transition md:gap-1 md:px-2.5 xl:gap-1.5 xl:px-3",
          state.activePosCashier
            ? "border-primary/40 bg-primary/10 text-primary dark:text-blue-300"
            : "border-border bg-card text-foreground hover:bg-muted/60",
        )}
      >
        <UserCheck className="size-4 shrink-0 text-primary md:size-3.5 xl:size-4" />
        <span className="max-w-[110px] truncate">
          {state.activePosCashier?.name || "Switch cashier"}
        </span>
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60 md:px-2.5 xl:px-3"
          >
            <Wallet className="size-3.5 shrink-0 text-primary" />
            Cash drawer
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 rounded-2xl p-1.5 shadow-lg">
          <DropdownMenuItem
            disabled={isReadOnly}
            onSelect={() => {
              if (!isReadOnly) setOpenRegisterModalOpen(true);
            }}
            className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-sm font-medium"
          >
            <Wallet className="size-4 text-primary" />
            {state.cashDrawerOpen ? "Update opening float" : "Open register"}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isReadOnly}
            onSelect={() => {
              if (!isReadOnly) setCashInOutModalOpen(true);
            }}
            className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-sm font-medium"
          >
            <Coins className="size-4 text-primary" />
            Cash in / Cash out
          </DropdownMenuItem>
          {state.activePosCashier && (
            <DropdownMenuItem
              onSelect={() => {
                clearPosCashier();
                toast.success(`Cashier reset to ${state.userName || "account user"}`);
              }}
              className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-sm font-medium"
            >
              <KeyRound className="size-4 text-muted-foreground" />
              Reset active cashier
            </DropdownMenuItem>
          )}
          {canAccessRoute(state.businessRole, "/daily-close") && (
            <DropdownMenuItem
              asChild
              className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-sm font-medium"
            >
              <Link to="/daily-close">
                <Clock className="size-4 text-muted-foreground" />
                Daily close &amp; Z-Reading
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <div className="space-y-4">
      {/* Top Register Bar: Search aligned with Category, Scan, Scanner & Shortcut Features on Tablet/Desktop */}
      <div className="flex flex-wrap items-center justify-between gap-3 md:flex-nowrap md:justify-start md:gap-1.5 xl:gap-2">
        <div className="min-w-[220px] flex-1 sm:max-w-md md:min-w-[165px] md:max-w-md">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search by product"
            className="md:h-10 md:gap-2 md:px-3"
          />
        </div>

        {/* Mobile quick utilities */}
        <div className="no-scrollbar flex w-full min-w-0 flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0 md:hidden">
          {scanControls}
          {registerFeatureControls(true)}
          {canAccessRoute(state.businessRole, "/notifications") && (
            <Link
              to="/notifications"
              aria-label={`Notifications (${unreadAlerts} unread)`}
              className="relative grid size-10 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground shadow-xs hover:bg-muted/60"
            >
              <Bell className="size-4.5" />
              {unreadAlerts > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground tabular-nums">
                  {unreadAlerts}
                </span>
              )}
            </Link>
          )}
        </div>

        {/* Tablet & Desktop: Category Dropdown + Location + Scan/Scanner + Shortcut Features aligned with Search */}
        <div className="hidden shrink-0 items-center gap-1.5 md:flex xl:gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Filter products by category"
                className="group inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-pill-active px-3 text-xs font-semibold text-pill-active-foreground shadow-[0_6px_16px_-6px_rgba(24,26,32,0.35)] transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary xl:gap-2 xl:px-3.5 xl:text-xs"
              >
                <span className="max-w-[96px] truncate xl:max-w-[160px]">
                  {cat === "All" ? "All products" : cat}
                </span>
                <span className="text-xs opacity-80 tabular-nums xl:text-xs">
                  {cat === "All"
                    ? allSellableCount
                    : state.items.filter((it) => !it.isIngredientOnly && it.category === cat)
                        .length}
                </span>
                <ChevronDown className="size-3.5 shrink-0 opacity-85 transition-transform duration-150 group-data-[state=open]:rotate-180 xl:size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              collisionPadding={12}
              className="w-60 rounded-2xl p-1.5 shadow-lg"
            >
              {categories.map((c) => {
                const count =
                  c === "All"
                    ? allSellableCount
                    : state.items.filter((it) => !it.isIngredientOnly && it.category === c).length;
                return (
                  <DropdownMenuItem
                    key={c}
                    onSelect={() => setCat(c)}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
                  >
                    <span className="truncate">
                      {c === "All" ? "All products" : c} ({count})
                    </span>
                    {cat === c && <Check className="size-4 shrink-0 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          {scanControls}
          {registerFeatureControls(true)}
        </div>
      </div>

      <ReadOnlyUpgradeNotice actionLabel="ring up sales, edit orders, or open the register" />

      {!state.cashDrawerOpen && !registerBannerDismissed && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-400">
              <Wallet className="size-5" />
            </span>
            <h2 className="min-w-0 text-sm font-bold text-foreground">Register drawer is closed</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {[1000, 2500, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setInlineFloatInput(String(amt))}
                  className={cn(
                    "h-9 cursor-pointer rounded-lg px-2.5 text-xs font-semibold tabular-nums transition",
                    Number(inlineFloatInput) === amt
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {formatPhp(amt)}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={0}
              step="any"
              aria-label="Opening drawer cash"
              value={inlineFloatInput}
              onChange={(e) => setInlineFloatInput(e.target.value)}
              className="h-9 w-24 rounded-lg border border-border bg-input-bg px-2.5 text-sm font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="button"
              disabled={openingRegisterBusy || isReadOnly}
              title={readOnlyTitle}
              onClick={async () => {
                if (isReadOnly) return;
                if (!state.businessId) {
                  toast.error("Set up your shop first.");
                  return;
                }
                const amt = Math.max(0, Number(inlineFloatInput) || 0);
                setOpeningRegisterBusy(true);
                try {
                  await openRegister(amt);
                  toast.success(`Shift started with ${formatPhp(amt)}.`);
                } catch (err) {
                  toast.error(extractErrorMessage(err, "Could not open register."));
                } finally {
                  setOpeningRegisterBusy(false);
                }
              }}
              className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:opacity-95 disabled:opacity-60"
            >
              {openingRegisterBusy ? "Opening..." : "Open till"}
            </button>
            <button
              type="button"
              aria-label="Skip opening register for now"
              onClick={() => {
                setRegisterBannerDismissed(true);
                if (typeof window !== "undefined") {
                  window.sessionStorage.setItem("daraven-pos-register-dismissed", "1");
                }
              }}
              className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            >
              Skip
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_320px] md:items-start lg:grid-cols-[minmax(0,1fr)_348px] xl:grid-cols-[minmax(0,1fr)_372px]">
        {/* Left: Mobile Category Pills & Visual Product Card Grid */}
        <div className="min-w-0 space-y-4">
          <div className="md:hidden">
            <FilterPills
              singleRow
              value={cat}
              onChange={setCat}
              options={categories.map((c) => ({
                id: c,
                label: c === "All" ? "All products" : c,
              }))}
            />
          </div>

          {sellableItems.length === 0 ? (
            <GroupCard className="flex flex-col items-center space-y-2.5 p-8 text-center">
              <h2 className="font-display text-base font-bold text-foreground">
                {state.items.length === 0 ? "No items to sell yet" : "No matching items"}
              </h2>
              {state.items.length === 0 &&
                !isReadOnly &&
                canAccessRoute(state.businessRole, "/stock/add") && (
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
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
              {sellableItems.map((item) => {
                const itemCartLines = state.cart.filter((c) => c.itemId === item.id);
                const inCart = itemCartLines.reduce((s, c) => s + c.qty, 0);
                const inCartBaseQty = itemCartLines.reduce(
                  (s, c) =>
                    s +
                    toBaseStockQty(
                      c.qty,
                      c.unit || item.sellBy,
                      item.sellBy,
                      state.unitConversions,
                      item.id,
                    ),
                  0,
                );
                const hasConvertedCartLine = itemCartLines.some(
                  (c) => c.unit && !isSameSellingUnit(c.unit, item.sellBy),
                );
                const avail = availabilityByItemId.get(item.id);
                const out = avail ? avail.outOfStock : item.trackStock !== false && item.stock <= 0;
                const cannotAddMore = avail ? avail.cannotAddMore : out;
                const badgeText = avail
                  ? avail.badgeLabel
                  : out
                    ? "Out of stock"
                    : `${item.stock} Stock`;
                const hasMultipleVariants = Boolean(
                  item.optionGroups && item.optionGroups.length > 0,
                );
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "group flex flex-col justify-between rounded-[12px] border border-border bg-card p-3 shadow-[var(--shadow-card)] transition duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[var(--shadow-card-hover)] sm:p-3.5",
                      out && "opacity-70",
                    )}
                  >
                    <button
                      type="button"
                      disabled={out || isReadOnly}
                      title={readOnlyTitle}
                      onClick={() => handleTapItem(item)}
                      className="block w-full cursor-pointer text-left disabled:cursor-not-allowed"
                    >
                      <div className="relative mb-3 aspect-[4/3] w-full overflow-hidden rounded-[10px] bg-muted/60">
                        <span
                          className={cn(
                            "absolute left-2.5 top-2.5 z-10 rounded-[6px] px-2 py-0.5 text-xs font-semibold leading-tight tabular-nums",
                            out
                              ? "bg-destructive/12 text-destructive"
                              : "bg-secondary text-secondary-foreground",
                          )}
                        >
                          {badgeText}
                        </span>
                        <PosProductVisual
                          imageUrl={item.imageUrl}
                          name={item.name}
                          category={item.category}
                          tone={item.tone}
                          size="card"
                        />
                      </div>

                      <div className="mb-3 space-y-0.5">
                        <span className="block truncate font-display text-[14px] font-semibold leading-snug text-foreground sm:text-[15px]">
                          {item.name}
                        </span>
                        <div className="flex items-baseline gap-1.5 tabular-nums">
                          <span className="font-display text-[15px] font-bold text-foreground">
                            {formatPhp(item.price)}
                          </span>
                          {item.sellBy && item.sellBy !== "piece" && (
                            <span className="text-xs font-medium text-muted-foreground">
                              / {item.sellBy}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {inCart > 0 ? (
                      <div className="flex min-h-11 w-full items-center justify-between rounded-xl bg-primary px-1.5 text-primary-foreground shadow-[0_6px_16px_-6px_rgba(52,70,212,0.45)] md:min-h-10">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={readOnlyTitle}
                          onClick={() => setCartQty(item.id, -1)}
                          aria-label={`Remove ${item.name}`}
                          className="grid size-8 cursor-pointer place-items-center rounded-lg transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus className="size-3.5 stroke-[2.4]" />
                        </button>
                        <span className="font-display text-sm font-bold tabular-nums">
                          {hasConvertedCartLine
                            ? `${formatSellingQty(inCartBaseQty)} ${item.sellBy}`
                            : formatSellingQty(inCart)}
                        </span>
                        <button
                          type="button"
                          disabled={cannotAddMore || isReadOnly}
                          title={readOnlyTitle}
                          onClick={() => handleTapItem(item)}
                          aria-label={`Add ${item.name}`}
                          className="grid size-8 cursor-pointer place-items-center rounded-lg transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="size-3.5 stroke-[2.4]" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={out || isReadOnly}
                        title={readOnlyTitle}
                        onClick={() => handleTapItem(item)}
                        className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-primary/80 bg-transparent px-3 text-xs font-semibold text-primary transition hover:bg-primary/6 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground disabled:opacity-55 md:min-h-10"
                      >
                        <Plus className="size-3.5 shrink-0" />
                        <span className="truncate">
                          {out
                            ? "Out of stock"
                            : hasMultipleVariants
                              ? "Choose option"
                              : "Add to Order"}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Tablet & Desktop Order Details Card */}
        <aside className="hidden md:sticky md:top-6 md:block">
          <div className="rounded-[24px] border border-border/90 bg-card p-5 text-card-foreground shadow-[var(--shadow-card)] md:max-h-[calc(100dvh-3rem)] md:overflow-y-auto md:overscroll-contain">
            <div className="flex items-center justify-between gap-2 pb-3">
              <h2 className="font-display text-[19px] font-bold tracking-tight text-foreground">
                Order details
              </h2>
              {state.cart.length > 0 && (
                <button
                  type="button"
                  disabled={isReadOnly}
                  title={readOnlyTitle ?? "Clear order"}
                  onClick={clearCart}
                  aria-label="Clear order"
                  className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <X className="size-4.5" />
                </button>
              )}
            </div>

            {renderOrderDetailsFields("desktop")}

            {state.cart.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-muted/35 px-4 py-10 text-center">
                <span className="block text-sm font-medium text-muted-foreground">
                  Tap items or scan a barcode to start.
                </span>
              </div>
            ) : (
              <>
                <div className="max-h-[34vh] space-y-3.5 overflow-y-auto pr-1">
                  {state.cart.map((line, i) => {
                    const catalogItem = itemById.get(line.itemId);
                    const noteKey = line.note ?? "";
                    const baseUnit = catalogItem?.sellBy?.trim() || "pc";
                    const currentUnit = line.unit?.trim() || baseUnit;
                    const unitOptions = catalogItem
                      ? getSellingUnitOptions(baseUnit, state.unitConversions, catalogItem.id)
                      : [currentUnit];
                    const hasUnitChoices = unitOptions.length > 1;
                    const avail = catalogItem ? availabilityByItemId.get(catalogItem.id) : null;
                    const convertedAvailStock =
                      catalogItem &&
                      catalogItem.trackStock !== false &&
                      hasUnitChoices &&
                      (!avail || Number.isFinite(avail.totalAvailable))
                        ? convertStockToUnit(
                            avail?.totalAvailable ?? catalogItem.stock,
                            currentUnit,
                            baseUnit,
                            state.unitConversions,
                            catalogItem.id,
                          )
                        : null;
                    return (
                      <div
                        key={`${line.itemId}-${noteKey}-${normalizeUnit(currentUnit)}-${i}`}
                        className="flex items-start gap-3"
                      >
                        <div className="size-13 shrink-0 overflow-hidden rounded-xl bg-[#F6F7FB] dark:bg-muted/40">
                          <PosProductVisual
                            imageUrl={catalogItem?.imageUrl}
                            name={line.name}
                            category={catalogItem?.category}
                            tone={catalogItem?.tone ?? "blue"}
                            size="thumb"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-display text-sm font-semibold text-foreground">
                              {line.name}
                            </span>
                          </div>
                          <span className="mt-0.5 block text-xs font-bold tabular-nums text-foreground">
                            {formatPhp(line.price * line.qty)}
                            {line.qty > 1 || hasUnitChoices ? (
                              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                ({formatPhp(line.price)} / {currentUnit})
                              </span>
                            ) : null}
                          </span>

                          {hasUnitChoices && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`Way to sell for ${line.name}`}
                                disabled={isReadOnly}
                                value={
                                  unitOptions.find(
                                    (opt) => normalizeUnit(opt) === normalizeUnit(currentUnit),
                                  ) ?? unitOptions[0]
                                }
                                onChange={(e) =>
                                  setCartLineUnit(
                                    line.itemId,
                                    line.note,
                                    currentUnit,
                                    e.target.value,
                                  )
                                }
                                className="h-7 rounded-lg border border-border bg-input-bg px-2 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {unitOptions.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              {convertedAvailStock !== null && (
                                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                                  {formatSellingQty(convertedAvailStock)} {currentUnit} avail
                                </span>
                              )}
                            </div>
                          )}

                          {(catalogItem?.trackSerials || (line.serialIds?.length ?? 0) > 0) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isReadOnly}
                                title={readOnlyTitle}
                                onClick={() => openSerialPicker(line)}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45",
                                  (line.serialIds?.length ?? 0) >= line.qty
                                    ? "border-success/40 bg-success/10 text-success hover:bg-success/15"
                                    : "border-warning/40 bg-warning/10 text-warning hover:bg-warning/15",
                                )}
                              >
                                <ScanBarcode className="size-3" />
                                <span className="tabular-nums">
                                  {line.serialIds?.length ?? 0}/{line.qty} serials
                                </span>
                              </button>
                              {line.serialNumbers && line.serialNumbers.length > 0 && (
                                <span className="truncate font-mono text-xs text-muted-foreground">
                                  {line.serialNumbers.slice(0, 2).join(", ")}
                                  {line.serialNumbers.length > 2
                                    ? ` +${line.serialNumbers.length - 2}`
                                    : ""}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="mt-2 flex items-center justify-between gap-2">
                            <div className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-muted/40 px-1">
                              <button
                                type="button"
                                disabled={isReadOnly}
                                title={readOnlyTitle}
                                onClick={() => setCartQty(line.itemId, -1, noteKey, currentUnit)}
                                aria-label={`Decrease ${line.name}`}
                                className="grid size-6 cursor-pointer place-items-center rounded-full text-foreground/80 hover:bg-card disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                <Minus className="size-3" />
                              </button>
                              <span className="min-w-5 text-center text-xs font-bold tabular-nums text-foreground">
                                {line.qty}
                              </span>
                              <button
                                type="button"
                                disabled={isReadOnly}
                                title={readOnlyTitle}
                                onClick={() => setCartQty(line.itemId, 1, noteKey, currentUnit)}
                                aria-label={`Increase ${line.name}`}
                                className="grid size-6 cursor-pointer place-items-center rounded-full text-foreground/80 hover:bg-card disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                <Plus className="size-3" />
                              </button>
                            </div>

                            <button
                              type="button"
                              disabled={isReadOnly}
                              title={readOnlyTitle ?? "Remove item"}
                              onClick={() => removeCartLine(line.itemId, noteKey, currentUnit)}
                              aria-label={`Delete ${line.name}`}
                              className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {orderType === "dine_in" && activeTable && (
                  <div className="mt-3.5">
                    <label
                      htmlFor="pos-order-kitchen-note"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Kitchen / production note
                    </label>
                    <input
                      id="pos-order-kitchen-note"
                      value={kitchenNote}
                      onChange={(e) => setKitchenNote(e.target.value)}
                      placeholder="Less ice, allergies, prep timing..."
                      className="mt-1 h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                )}

                {/* Promo deals / Discount / Rewards Selector Row */}
                <div className="mt-4 rounded-[12px] bg-muted/75 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {promoMatch && !state.activeDiscount ? (
                        <Sparkles className="size-4 shrink-0 text-gold" />
                      ) : (
                        <BadgePercent className="size-4 shrink-0 text-foreground/75" />
                      )}
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {state.activeDiscount
                            ? state.activeDiscount.label
                            : promoMatch
                              ? promoMatch.promo.name
                              : "Promos, discounts & rewards"}
                        </span>
                        {promoMatch && !state.activeDiscount && (
                          <span className="block text-xs font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                            Saves {formatPhp(promoMatch.discountAmount)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {promoMatch && !state.activeDiscount && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={readOnlyTitle}
                          onClick={() => {
                            setPendingPointsRedeem(null);
                            setPendingGiftCardRedeem(null);
                            applyDiscount(
                              promoMatch.pctEquivalent,
                              promoMatch.promo.name,
                              undefined,
                              "sell",
                              {
                                amount: promoMatch.discountAmount,
                                promoId: promoMatch.promo.id,
                                source: "promo",
                              },
                            );
                          }}
                          className="cursor-pointer rounded-[8px] bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Apply
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openRewardsView("sell", state.activeDiscount ? "discounts" : "promos")
                        }
                        className="cursor-pointer rounded-[8px] bg-pill-active px-3 py-1 text-xs font-semibold text-pill-active-foreground transition hover:opacity-90"
                      >
                        {state.activeDiscount ? "Change" : promoMatch ? "Deals" : "Add"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Subtotal / Tax / Discount / Total Breakdown */}
                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Subtotal</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatPhp(subtotal)}
                    </span>
                  </div>
                  {isUsMode && currentLines.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-2.5">
                      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-foreground">
                        <span>Tax Exempt (nonprofit / reseller)</span>
                        <input
                          type="checkbox"
                          checked={usTaxExempt}
                          onChange={(e) => setUsTaxExempt(e.target.checked)}
                          className="size-4 rounded accent-primary"
                        />
                      </label>
                      {usTaxExempt && (
                        <input
                          type="text"
                          value={usExemptionCertNo}
                          onChange={(e) => setUsExemptionCertNo(e.target.value)}
                          placeholder="Exemption Certificate # (printed on receipt)"
                          className="min-h-[36px] w-full rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 text-xs text-foreground"
                        />
                      )}
                    </div>
                  )}
                  {(state.showVatOnReceipt || isUsMode) && currentLines.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>{posTaxEval.summaryLabel}</span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {formatPhp(posTaxEval.taxAmount)}
                        </span>
                      </div>
                      {posTaxEval.usTaxResult &&
                        !posTaxEval.usTaxResult.taxExempt &&
                        posTaxEval.usTaxResult.components
                          .filter((c) => c.ratePercent > 0 || c.taxAmount > 0)
                          .map((c) => (
                            <div
                              key={`${c.componentType}-${c.label}`}
                              className="flex items-center justify-between pl-2 text-[11px] text-muted-foreground"
                            >
                              <span>
                                {c.label} ({formatUsRatePercent(c.ratePercent)})
                              </span>
                              <span className="tabular-nums">{formatPhp(c.taxAmount)}</span>
                            </div>
                          ))}
                    </div>
                  )}
                  {!state.showVatOnReceipt &&
                    !isUsMode &&
                    !posTaxEval.priceIncludesTax &&
                    posTaxEval.taxAmount > 0 && (
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>Tax added ({posTaxEval.summaryLabel})</span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {formatPhp(posTaxEval.taxAmount)}
                        </span>
                      </div>
                    )}
                  {discountAmt > 0 && (
                    <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                      <span>
                        {state.activeDiscount?.label
                          ? `Discount (${state.activeDiscount.label})`
                          : "Discount"}
                      </span>
                      <span className="font-semibold tabular-nums">-{formatPhp(discountAmt)}</span>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between border-t border-dashed border-border pt-3">
                    <span className="font-display text-base font-bold text-foreground">Total</span>
                    <span className="font-display text-[22px] font-extrabold tabular-nums text-foreground">
                      {formatPhp(totalDue)}
                    </span>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <PrimaryButton
                    disabled={isReadOnly}
                    title={readOnlyTitle}
                    onClick={() => {
                      setChargeSource("cart");
                      setView("charge");
                    }}
                  >
                    Continue
                  </PrimaryButton>
                  {orderType === "dine_in" && (
                    <PrimaryButton
                      variant="navy"
                      disabled={isReadOnly || busy || !activeTable}
                      title={readOnlyTitle}
                      onClick={() => void handleSendOrderToProduction()}
                    >
                      <ChefHat className="size-4" />
                      {activeTable
                        ? `Send to production · ${activeTable.number}`
                        : "Send to production"}
                    </PrimaryButton>
                  )}
                  <button
                    type="button"
                    disabled={isReadOnly || busy}
                    title={readOnlyTitle}
                    onClick={async () => {
                      if (isReadOnly) return;
                      setBusy(true);
                      try {
                        const orderLabel = getOrderFulfillmentLabel(orderType) ?? "Order";
                        const defaultHoldLabel = selectedCustomer?.name
                          ? `${selectedCustomer.name} · ${orderLabel}`
                          : `Order ${state.heldOrders.length + 1} · ${orderLabel}`;
                        await holdCurrentOrder({
                          label: defaultHoldLabel,
                          customerId: selectedCustomer?.id,
                          customerName: selectedCustomer?.name,
                          orderType,
                          tableId: orderType === "dine_in" ? activeTableId : null,
                          fulfillmentNote,
                          kitchenNote,
                        });
                        setOrderType("dine_in");
                        setCheckoutCustomerId("");
                        setActiveTableId(null);
                        setFulfillmentNote("");
                        setKitchenNote("");
                        toast.success("Order put on hold");
                      } catch (err) {
                        toast.error(extractErrorMessage(err, "Could not hold order."));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex h-10 w-full cursor-pointer items-center justify-center rounded-xl text-xs font-semibold text-muted-foreground transition hover:bg-muted/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Hold order for later
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile-Only Floating Order Bar */}
      {totalItemsCount > 0 && (
        <div className="fixed inset-x-4 bottom-20 z-30 md:hidden">
          <div className="flex h-13 w-full items-center justify-between rounded-[12px] bg-pill-active px-3.5 text-pill-active-foreground shadow-[var(--shadow-navy)] ring-1 ring-white/10">
            <button
              type="button"
              onClick={() => setMobileOrderOpen(true)}
              className="min-w-0 flex-1 cursor-pointer text-left"
            >
              <span className="block truncate text-xs text-white/75">
                {[
                  `${totalItemsCount} item${totalItemsCount === 1 ? "" : "s"}`,
                  orderSummaryContextText,
                  selectedCustomer?.name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="block font-display text-lg font-bold tabular-nums">
                {formatPhp(totalDue)}
              </span>
            </button>
            <button
              type="button"
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => {
                setChargeSource("cart");
                setView("charge");
              }}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center rounded-xl bg-primary px-4 font-display text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              Continue &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Mobile Order Details & Fulfillment Sheet */}
      <Sheet open={mobileOrderOpen} onOpenChange={setMobileOrderOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] overflow-y-auto rounded-t-3xl px-5 pb-6 pt-5 md:hidden"
        >
          <SheetHeader className="pr-8 text-left">
            <SheetTitle className="font-display text-lg font-bold text-foreground">
              Order details
            </SheetTitle>
          </SheetHeader>

          <div className="mt-4 space-y-4">
            {renderOrderDetailsFields("mobile")}

            {orderType === "dine_in" && activeTable && (
              <div className="space-y-1.5">
                <label
                  htmlFor="pos-mobile-kitchen-note"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Kitchen / production note
                </label>
                <input
                  id="pos-mobile-kitchen-note"
                  value={kitchenNote}
                  onChange={(e) => setKitchenNote(e.target.value)}
                  placeholder="Less ice, allergies, prep timing..."
                  className="h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}

            <GroupCard>
              {state.cart.map((line, i) => {
                const catalogItem = itemById.get(line.itemId);
                const noteKey = line.note ?? "";
                const baseUnit = catalogItem?.sellBy?.trim() || "pc";
                const currentUnit = line.unit?.trim() || baseUnit;
                const unitOptions = catalogItem
                  ? getSellingUnitOptions(baseUnit, state.unitConversions, catalogItem.id)
                  : [currentUnit];
                const hasUnitChoices = unitOptions.length > 1;
                const showSerialPicker =
                  Boolean(catalogItem?.trackSerials) || (line.serialIds?.length ?? 0) > 0;
                return (
                  <div key={`${line.itemId}-${noteKey}-${normalizeUnit(currentUnit)}-${i}`}>
                    <ListRow
                      title={
                        hasUnitChoices
                          ? `${line.qty} ${currentUnit} × ${line.name}`
                          : `${line.qty}× ${line.name}`
                      }
                      subtitle={
                        [
                          hasUnitChoices ? `${formatPhp(line.price)} / ${currentUnit}` : undefined,
                          line.note,
                          line.serialNumbers?.length
                            ? `Serials: ${line.serialNumbers.join(", ")}`
                            : undefined,
                        ]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                      trailing={
                        <span className="font-display text-sm font-bold tabular-nums text-foreground">
                          {formatPhp(line.price * line.qty)}
                        </span>
                      }
                    />
                    {showSerialPicker && (
                      <div className="px-4 pb-3">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={readOnlyTitle}
                          onClick={() => openSerialPicker(line)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45",
                            (line.serialIds?.length ?? 0) >= line.qty
                              ? "border-success/40 bg-success/10 text-success"
                              : "border-warning/40 bg-warning/10 text-warning",
                          )}
                        >
                          <ScanBarcode className="size-3.5" />
                          <span className="tabular-nums">
                            {line.serialIds?.length ?? 0}/{line.qty} serials
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </GroupCard>

            {currentLines.length > 0 && (
              <div className="space-y-1.5 rounded-2xl border border-border bg-card px-4 py-3 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {formatPhp(subtotal)}
                  </span>
                </div>
                {(state.showVatOnReceipt || isUsMode) && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>{posTaxEval.summaryLabel}</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPhp(posTaxEval.taxAmount)}
                      </span>
                    </div>
                    {posTaxEval.usTaxResult &&
                      !posTaxEval.usTaxResult.taxExempt &&
                      posTaxEval.usTaxResult.components
                        .filter((c) => c.ratePercent > 0 || c.taxAmount > 0)
                        .map((c) => (
                          <div
                            key={`${c.componentType}-${c.label}`}
                            className="flex items-center justify-between pl-2 text-[11px] text-muted-foreground"
                          >
                            <span>
                              {c.label} ({formatUsRatePercent(c.ratePercent)})
                            </span>
                            <span className="tabular-nums">{formatPhp(c.taxAmount)}</span>
                          </div>
                        ))}
                  </div>
                )}
                {!state.showVatOnReceipt &&
                  !isUsMode &&
                  !posTaxEval.priceIncludesTax &&
                  posTaxEval.taxAmount > 0 && (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Tax added ({posTaxEval.summaryLabel})</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatPhp(posTaxEval.taxAmount)}
                      </span>
                    </div>
                  )}
                {discountAmt > 0 && (
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Discount</span>
                    <span className="font-semibold tabular-nums">-{formatPhp(discountAmt)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-dashed border-border pt-2 font-display text-sm font-bold text-foreground">
                  <span>Total</span>
                  <span className="tabular-nums">{formatPhp(totalDue)}</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {orderType === "dine_in" && (
                <PrimaryButton
                  variant="navy"
                  disabled={isReadOnly || busy || !activeTable || state.cart.length === 0}
                  title={readOnlyTitle}
                  onClick={() => void handleSendOrderToProduction()}
                >
                  <ChefHat className="size-4" />
                  {activeTable
                    ? `Send to production · ${activeTable.number}`
                    : "Select table above"}
                </PrimaryButton>
              )}
              <PrimaryButton
                disabled={isReadOnly || state.cart.length === 0}
                title={readOnlyTitle}
                onClick={() => {
                  setMobileOrderOpen(false);
                  setChargeSource("cart");
                  setView("charge");
                }}
              >
                Continue · {formatPhp(totalDue)}
              </PrimaryButton>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Quick Add Customer Dialog (directly inside Sell Order details) */}
      <Dialog open={quickCustOpen} onOpenChange={setQuickCustOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold">Add customer</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleQuickAddCustomerSubmit(e)} className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="pos-quick-cust-name"
                className="text-xs font-semibold text-muted-foreground"
              >
                Name *
              </label>
              <input
                id="pos-quick-cust-name"
                autoFocus
                required
                value={quickCustName}
                onChange={(e) => setQuickCustName(e.target.value)}
                placeholder="Ana Cruz"
                className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="pos-quick-cust-phone"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Phone (optional)
                </label>
                <input
                  id="pos-quick-cust-phone"
                  value={quickCustPhone}
                  onChange={(e) => setQuickCustPhone(e.target.value)}
                  placeholder="0917 555 0100"
                  className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="pos-quick-cust-email"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Email (optional)
                </label>
                <input
                  id="pos-quick-cust-email"
                  type="email"
                  value={quickCustEmail}
                  onChange={(e) => setQuickCustEmail(e.target.value)}
                  placeholder="ana@email.com"
                  className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="pos-quick-cust-notes"
                className="text-xs font-semibold text-muted-foreground"
              >
                Address or note (optional)
              </label>
              <input
                id="pos-quick-cust-notes"
                value={quickCustNotes}
                onChange={(e) => setQuickCustNotes(e.target.value)}
                placeholder="Delivery address, preferences..."
                className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <DialogFooter className="pt-2">
              <button
                type="button"
                onClick={() => setQuickCustOpen(false)}
                className="h-10 cursor-pointer rounded-[10px] border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingQuickCust}
                className="h-10 cursor-pointer rounded-[10px] bg-primary px-4 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-60"
              >
                {savingQuickCust ? "Saving..." : "Save & select"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Serial Number Picker Dialog for Cart Lines */}
      <Dialog
        open={Boolean(serialPickerLine)}
        onOpenChange={(open) => {
          if (!open) {
            setSerialPickerLine(null);
            setSerialScanInput("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          {serialPickerLine &&
            (() => {
              const allInStock = inStockSerialsByProduct.get(serialPickerLine.itemId) ?? [];
              const pickerCatalog = state.items.find((it) => it.id === serialPickerLine.itemId);
              const pickerBaseUnit = pickerCatalog?.sellBy?.trim() || "pc";
              const pickerUnitNorm = normalizeUnit(serialPickerLine.unit ?? pickerBaseUnit);
              const otherLineIds = new Set(
                state.cart
                  .filter(
                    (c) =>
                      c.itemId === serialPickerLine.itemId &&
                      ((c.note ?? "") !== serialPickerLine.noteKey ||
                        normalizeUnit(c.unit ?? pickerBaseUnit) !== pickerUnitNorm),
                  )
                  .flatMap((c) => c.serialIds ?? []),
              );
              const availableSerials = allInStock.filter((s) => !otherLineIds.has(s.id));
              const query = serialScanInput.trim().toLowerCase();
              const filtered = query
                ? availableSerials.filter(
                    (s) =>
                      s.serialNumber.toLowerCase().includes(query) ||
                      (s.supplierName ?? "").toLowerCase().includes(query),
                  )
                : availableSerials;
              const selectedSet = new Set(serialPickerLine.selectedIds);
              const maxPick = serialPickerLine.qty;

              const toggleSerial = (serialId: string) => {
                setSerialPickerLine((prev) => {
                  if (!prev) return null;
                  if (prev.selectedIds.includes(serialId)) {
                    return {
                      ...prev,
                      selectedIds: prev.selectedIds.filter((id) => id !== serialId),
                    };
                  }
                  if (prev.selectedIds.length >= prev.qty) {
                    toast.info(
                      `Maximum ${prev.qty} serial${prev.qty === 1 ? "" : "s"} for this line`,
                    );
                    return prev;
                  }
                  return {
                    ...prev,
                    selectedIds: [...prev.selectedIds, serialId],
                  };
                });
              };

              const handleScanSubmit = (e: React.FormEvent) => {
                e.preventDefault();
                const q = serialScanInput.trim().toLowerCase();
                if (!q) return;
                const exact = availableSerials.find(
                  (s) => s.serialNumber.trim().toLowerCase() === q,
                );
                if (!exact) {
                  toast.error(`No in-stock serial matches "${serialScanInput.trim()}"`);
                  return;
                }
                if (!selectedSet.has(exact.id)) {
                  toggleSerial(exact.id);
                }
                setSerialScanInput("");
              };

              const autoPick = () => {
                const picked = availableSerials.slice(0, maxPick).map((s) => s.id);
                setSerialPickerLine((prev) => (prev ? { ...prev, selectedIds: picked } : null));
              };

              const savePicker = () => {
                const serialMap = new Map(availableSerials.map((s) => [s.id, s.serialNumber]));
                const chosen = serialPickerLine.selectedIds
                  .map((id) => ({ id, serialNumber: serialMap.get(id) ?? id }))
                  .slice(0, maxPick);
                setCartLineSerials(
                  serialPickerLine.itemId,
                  chosen,
                  serialPickerLine.noteKey,
                  serialPickerLine.unit,
                );
                setSerialPickerLine(null);
                setSerialScanInput("");
              };

              return (
                <>
                  <DialogHeader>
                    <DialogTitle>Serials · {serialPickerLine.itemName}</DialogTitle>
                  </DialogHeader>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                      <span className="tabular-nums text-muted-foreground">
                        Selected {serialPickerLine.selectedIds.length} of {maxPick}
                      </span>
                      <div className="flex items-center gap-2">
                        {availableSerials.length > 0 && (
                          <button
                            type="button"
                            onClick={autoPick}
                            className="cursor-pointer font-semibold text-primary hover:underline"
                          >
                            Auto-pick
                          </button>
                        )}
                        {serialPickerLine.selectedIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSerialPickerLine((prev) =>
                                prev ? { ...prev, selectedIds: [] } : null,
                              )
                            }
                            className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <form onSubmit={handleScanSubmit}>
                      <input
                        type="text"
                        value={serialScanInput}
                        onChange={(e) => setSerialScanInput(e.target.value)}
                        placeholder="Scan or search serial number..."
                        autoFocus
                        className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </form>

                    {availableSerials.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
                        <span className="block text-sm font-semibold text-foreground">
                          No in-stock serials
                        </span>
                        {canAccessRoute(state.businessRole, "/serials") && (
                          <Link
                            to="/serials"
                            search={{ productId: serialPickerLine.itemId }}
                            className="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
                          >
                            Add in Serial numbers
                          </Link>
                        )}
                      </div>
                    ) : (
                      <div className="max-h-60 divide-y divide-divider overflow-y-auto rounded-xl border border-border">
                        {filtered.map((s) => {
                          const checked = selectedSet.has(s.id);
                          const warranty = getWarrantyStatus(s.warrantyExpiryIso);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => toggleSerial(s.id)}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition",
                                checked ? "bg-primary/8" : "hover:bg-muted/50",
                              )}
                            >
                              <div className="min-w-0 flex-1">
                                <span className="block truncate font-mono text-sm font-semibold text-foreground">
                                  {s.serialNumber}
                                </span>
                                {(s.supplierName || warranty.label) && (
                                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                    {[s.supplierName, warranty.label].filter(Boolean).join(" · ")}
                                  </span>
                                )}
                              </div>
                              <span
                                className={cn(
                                  "grid size-5 shrink-0 place-items-center rounded border",
                                  checked
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background",
                                )}
                              >
                                {checked && <Check className="size-3.5" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <DialogFooter className="gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSerialPickerLine(null);
                        setSerialScanInput("");
                      }}
                      className="h-10 cursor-pointer rounded-[10px] border border-border bg-card px-4 text-xs font-semibold text-foreground transition hover:bg-muted/60"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={savePicker}
                      className="h-10 cursor-pointer rounded-[10px] bg-primary px-4 text-xs font-semibold text-primary-foreground transition hover:opacity-95"
                    >
                      Apply ({serialPickerLine.selectedIds.length}/{maxPick})
                    </button>
                  </DialogFooter>
                </>
              );
            })()}
        </DialogContent>
      </Dialog>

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
      {optionPickerItem &&
        (() => {
          const optionBaseUnit = optionPickerItem.sellBy?.trim() || "pc";
          const optionUnits = getSellingUnitOptions(
            optionBaseUnit,
            state.unitConversions,
            optionPickerItem.id,
          );
          const activeOptionUnit =
            optionUnits.find(
              (opt) => normalizeUnit(opt) === normalizeUnit(selectedOptionUnit || optionBaseUnit),
            ) ?? optionUnits[0];
          const optionScaledPrice = scaleUnitPrice(
            optionPickerItem.price + selectedChoiceDelta,
            activeOptionUnit,
            optionBaseUnit,
            state.unitConversions,
            optionPickerItem.id,
          );
          const optionAvail = availabilityByItemId.get(optionPickerItem.id);
          const optionStockConverted =
            optionPickerItem.trackStock !== false &&
            (!optionAvail || Number.isFinite(optionAvail.totalAvailable))
              ? convertStockToUnit(
                  optionAvail?.totalAvailable ?? optionPickerItem.stock,
                  activeOptionUnit,
                  optionBaseUnit,
                  state.unitConversions,
                  optionPickerItem.id,
                )
              : null;
          return (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
              <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-foreground shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
                />
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="font-display text-xl font-bold text-foreground">
                    {optionPickerItem.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setOptionPickerItem(null)}
                    className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
                    aria-label="Close options"
                  >
                    <X className="size-5" />
                  </button>
                </div>
                <GroupCard className="space-y-4 p-4">
                  {optionUnits.length > 1 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="pos-option-way-to-sell"
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          Way to sell
                        </label>
                        {optionStockConverted !== null && (
                          <span className="text-xs font-medium tabular-nums text-muted-foreground">
                            {formatSellingQty(optionStockConverted)} {activeOptionUnit} in stock
                          </span>
                        )}
                      </div>
                      <select
                        id="pos-option-way-to-sell"
                        value={activeOptionUnit}
                        onChange={(e) => setSelectedOptionUnit(e.target.value)}
                        className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {optionUnits.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt} ·{" "}
                            {formatPhp(
                              scaleUnitPrice(
                                optionPickerItem.price + selectedChoiceDelta,
                                opt,
                                optionBaseUnit,
                                state.unitConversions,
                                optionPickerItem.id,
                              ),
                            )}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {optionPickerItem.optionGroups?.map((grp) => (
                    <div key={grp.id} className="space-y-2">
                      <span className="block text-xs font-semibold text-muted-foreground">
                        {grp.name}
                      </span>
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
                    disabled={isReadOnly}
                    title={readOnlyTitle}
                    onClick={() => {
                      if (isReadOnly) return;
                      addToCart(
                        optionPickerItem,
                        selectedChoice,
                        selectedChoiceDelta,
                        activeOptionUnit,
                      );
                      setOptionPickerItem(null);
                    }}
                  >
                    Add · {formatPhp(optionScaledPrice)}
                    {optionUnits.length > 1 ? ` / ${activeOptionUnit}` : ""}
                  </PrimaryButton>
                </div>
              </div>
            </div>
          );
        })()}
      <OpenRegisterDialog open={openRegisterModalOpen} onOpenChange={setOpenRegisterModalOpen} />
      <CashInOutDialog open={cashInOutModalOpen} onOpenChange={setCashInOutModalOpen} />
      <ManagerPinModal
        open={cashierSwitchOpen}
        title="Switch POS cashier"
        reason={
          state.staff.some((s) => s.hasPin)
            ? `Current: ${state.activePosCashier?.name || state.userName || "Account owner"} · Enter staff 4–6 digit PIN`
            : "Assign a dedicated PIN to staff members in Staff first"
        }
        confirmLabel="Switch cashier"
        onClose={() => setCashierSwitchOpen(false)}
        onVerifyPin={async (enteredPin) => {
          const switched = await switchPosCashier(enteredPin);
          toast.success(`Cashier switched to ${switched.name} (${switched.role})`);
          return true;
        }}
        onApproved={() => setCashierSwitchOpen(false)}
      />
      <ManagerPinModal
        open={Boolean(pendingDiscountRequest)}
        title="Manager discount approval"
        reason="Discount exceeds staff limit. Enter an Owner or Manager 4–6 digit PIN."
        confirmLabel="Approve discount"
        onClose={() => setPendingDiscountRequest(null)}
        onVerifyPin={async (enteredPin) => {
          const res = await verifyStaffPin({
            pin: enteredPin,
            requiredRoles: ["Owner", "Manager"],
          });
          if (!res.verified) {
            return res.message || "A Manager or Owner PIN is required.";
          }
          return true;
        }}
        onApproved={(enteredPin) => {
          const req = pendingDiscountRequest;
          setPendingDiscountRequest(null);
          if (!req) return;
          setApprovedDiscountPin(enteredPin);
          updateState((prev) => ({
            ...prev,
            activeDiscount: {
              pct: req.pct,
              label: req.label,
              idNumber: req.idNumber,
              ...req.extra,
            },
          }));
          toast.success(`Manager discount approved: ${req.label}`);
          setView(req.returnTo);
        }}
      />
    </div>
  );
}

const POS_TILE_TONES: Record<ShopItem["tone"], string> = {
  blue: "bg-secondary text-secondary-foreground",
  amber: "bg-warning/15 text-warning",
  green: "bg-success/12 text-success",
  pink: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  violet: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
};

function PosProductVisual({
  imageUrl,
  name,
  category,
  tone,
  size,
}: {
  imageUrl?: string | null;
  name: string;
  category?: string;
  tone: ShopItem["tone"];
  size: "card" | "thumb";
}) {
  const src = useImageSrc(imageUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={cn(
          "size-full object-contain transition duration-200",
          size === "card" ? "p-3 group-hover:scale-[1.03]" : "p-1",
        )}
      />
    );
  }

  const monogram =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || name.slice(0, 2).toUpperCase();

  if (size === "thumb") {
    return (
      <div
        className={cn(
          "grid size-full place-items-center font-display text-xs font-bold",
          POS_TILE_TONES[tone],
        )}
      >
        {monogram}
      </div>
    );
  }

  return (
    <div className="flex size-full flex-col items-center justify-center gap-1 px-3 pt-4 text-center">
      <div
        className={cn(
          "grid size-13 place-items-center rounded-2xl font-display text-lg font-bold shadow-xs",
          POS_TILE_TONES[tone],
        )}
      >
        {monogram}
      </div>
      {category && (
        <span className="max-w-full truncate text-xs font-medium text-muted-foreground">
          {category}
        </span>
      )}
    </div>
  );
}
