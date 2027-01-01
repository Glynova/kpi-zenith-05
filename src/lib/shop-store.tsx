/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Context,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { db, callRpc, type Row } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  executeWithMissingColumnFallback,
  isMissingSchemaColumnError,
  isMissingSchemaTableError,
  isMissingZReadingRegisterColumnError,
  MISSING_COMPLIANCE_TABLE_WARNING,
  OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
  PRODUCTS_MIGRATION_MESSAGE,
  REGISTER_OVERRIDE_MIGRATION_MESSAGE,
} from "@/lib/schema-cache-fallback";
import { createAndCompletePosSale, orderTotals } from "@/lib/sales";
import {
  drainPendingBirFinalizations,
  enqueueOfflineSale,
  enqueuePendingBirFinalization,
  listOfflineSales,
  removeOfflineSale,
  removePendingBirFinalization,
  syncOfflineSalesQueue,
  type OfflineSaleRecord,
} from "@/lib/pos-queue";
import { usePwa } from "@/lib/pwa";
import {
  applyOfflinePendingToShopState,
  clearOfflineAuthUser,
  enqueueOfflineMutation,
  isLikelyOfflineError,
  isNavigatorOnline,
  listOfflineMutations,
  loadOfflineAuthUser,
  loadOfflineWorkspaceSnapshot,
  OFFLINE_QUEUE_CHANGED_EVENT,
  patchOfflineWorkspaceSnapshot,
  removeOfflineMutation,
  saveOfflineAuthUser,
  syncOfflineMutationsQueue,
  withOfflineTimeout,
  type OfflineMutationRecord,
} from "@/lib/offline-store";
import {
  resolveAuthUserWithOfflineFallback,
  shouldClearAuthOnStateChange,
} from "@/lib/offline-resilience";
import {
  computeDiscountAmount,
  type ActiveDiscount,
  type ActiveDiscountSource,
} from "@/lib/pos-discount";
import {
  formatSaleFulfillmentNotes,
  normalizeOrderFulfillmentType,
  parseSaleFulfillmentNotes,
  type OrderFulfillmentType,
} from "@/lib/pos-order-details";
import { mergeTableOrderLines } from "@/lib/production-bom";
import { logDocumentEvent, logPrintEvent } from "@/lib/audit";
import { PENDING_INVOICE_LABEL } from "@/lib/unified-sales";
import {
  finalizePosBirDocumentRpc,
  isMissingUnifiedBirRpcError,
} from "@/lib/unified-sales.service";
import {
  buildReadingPreviewFromSales,
  computeAccumulatingGrandTotalSummary,
  computeCashDrawerTotalsFromSales,
  computeExpectedDrawerCash,
  getNextZReadingNumber,
  hasZReadingForDayAndRegister,
  isManualCashDrawerTransaction,
  isMissingReadingBackendError,
  parseNumericRecord,
  POS_READING_RPCS,
  POS_READING_TABLES,
  toBusinessDateStr,
  type RegisterOption,
  type XReadingRecord,
  type ZReadingRecord,
} from "@/lib/pos-readings";
import { fetchAddonGroups, fetchAddonLinks } from "@/lib/addons";
import { defaultsForType, DEFAULT_SETTINGS } from "@/lib/business-config";
import { hasEntitledSubscriptionRow, isAllAccessSlug, type AllAccessSlug } from "@/lib/billing";
import { SUBSCRIPTION_READ_ONLY_ERROR, SubscriptionReadOnlyError } from "@/lib/subscription-guard";
import { ensureBusinessTrialSubscription } from "@/lib/billing.functions";
import { completeShopSetup } from "@/lib/setup.functions";
import {
  ensureDefaultLegalEntityFromBusiness,
  ensurePrimaryEmploymentsForEmployees,
} from "@/lib/payroll-entity-autosync";
import {
  deriveOnboardingTaxSummary,
  extractErrorMessage,
  insertBusinessMinimalWithMembership,
  isServerSetupUnavailableError,
} from "@/lib/setup-helpers";
import { movementSign } from "@/lib/inventory";
import {
  buildAccountNameLookup,
  resolveAccountDisplayName,
  resolveMovementInitiatedBy,
} from "@/lib/stock-history";
import { listBusinessAccountDirectory } from "@/lib/team.functions";
import {
  canAdjustPayslipPay,
  canAdjustShiftOvertime,
  canApprovePurchaseOrders,
  canConfirmPayrollPayout,
  canManageTimeClockShifts,
  type AppRole,
} from "@/lib/permissions";
import {
  addCalendarDays,
  computeWeeklySalesSeries,
  dateInTimeZone,
  DEFAULT_BUSINESS_TIMEZONE,
  formatBusinessRelativeDateLabel,
  isoDateKey,
  useBusinessDateKey,
} from "@/lib/date-range";
import {
  buildPayrollExpenseNote,
  buildPayrollExpenseTitle,
  formatDateRangeLabel,
  normalizePayrollPayoutRecord,
  toLocalIsoDate,
  type PayrollEntryMode,
  type PayrollPaymentMethod,
  type PayrollPayoutItem,
  type PayrollPayoutRecord,
} from "@/lib/payslip";
import { normalizeStaffStatutoryConfig, type StaffStatutoryConfig } from "@/lib/payroll-statutory";
import {
  bulkSavePayrollProfiles,
  loadBusinessPayrollContexts,
  readTenantPayrollEngineModeFromExtra,
  savePayrollProfile,
  type EmployeePayrollContext,
  type PayrollEngineMode,
} from "@/lib/payroll";
import {
  computeReceivingLineInspection,
  computeReceivingSummary,
  isPoOutreachUnlocked,
  isPoReceivable,
  normalizePoStatus,
  resolveUnitConversionFactor,
  type PoLifecycleStatus,
  type ReceivingInspectionLineComputed,
} from "@/lib/po-workflow";
import {
  DEFAULT_RECEIPT_SETTINGS,
  normalizeReceiptSettings,
  type ReceiptSettings,
} from "@/lib/receipt-settings";
import { extractBucketObjectPath, syncBusinessLogoFromStorage } from "@/lib/storage-images";
import {
  BUSINESS_CHANGED_EVENT,
  BUSINESS_STORAGE_KEY,
  LEGACY_LOCAL_WORKSPACE_KEY,
  WAREHOUSE_STORAGE_KEY,
  broadcastBusinessSwitch,
  evictTenantCaches,
} from "@/lib/tenant-isolation";
import { evaluatePosOrderTax } from "@/lib/pos-tax";
import { getCurrencySymbol, resolvePackCountryCode } from "@/lib/locale-catalog";
import {
  createDefaultBusinessTaxProfile,
  createDefaultOtherSettings,
  getCountryPack,
  reconcileTaxStatusWithCompliance,
} from "@/lib/tax/packs";
import type { CountryCode, PhWithholdingBreakdown, TaxStatus } from "@/lib/tax/types";
import {
  ensureUniqueSequentialSalesNumbers,
  resolveNextSequentialInvoiceNumber,
} from "@/lib/tax/reporting";
import {
  computeInvoiceLineTotal,
  computeInvoiceSubtotal,
  computeNextPosReceiptNumber,
  computeNextSequentialDocNumber,
  decodeInvoiceTermsMeta,
  DEFAULT_INVOICE_PAYMENT_METHODS,
  detectLegacyQuotationContamination,
  encodeInvoiceTermsMeta,
  isMissingConversionRpcError,
  isQuotationDocumentNumber,
  mergeShopPaymentMethods,
  normalizePaymentMethodName,
  reconcileQuotationInvoiceLinks,
  resolveInvoiceLifecycleStatus,
  resolveQuotationApprovalStatus,
  roundInvoiceMoney,
  runInvoiceWriteWithColumnRetry,
  summarizeInvoiceItems,
  type CreateInvoiceStatus,
  type EditableQuotationStatus,
  type InvoiceLifecycleStatus,
  type InvoiceLineItem,
  type QuotationApprovalStatus,
} from "@/lib/invoices";
import {
  buildPayslipAdjustmentKey,
  canonicalEmployeeIdKey,
  computePeriodHoursForEmployee,
  computeShiftDurationMs,
  DEFAULT_ATTENDANCE_BREAK_POLICY,
  findStaffByEmployeeId,
  getDateStringInTimezone,
  isPayslipPeriodAdjustmentEmpty,
  isShiftStaleOpen,
  normalizeAttendanceBreakPolicy,
  normalizeEmployeeId,
  normalizePayslipPeriodAdjustment,
  normalizeStaffOvertimeConfig,
  normalizeStaffProfileMedia,
  normalizeStaffRecurringPayConfig,
  resolveAttendanceShiftMinutes,
  resolveCurrentStaffMember,
  validateEmployeeId,
  type AttendanceBreakPolicy,
  type AttendanceShiftRecord,
  type ClockToggleOutcome,
  type EmployeeIdClockOutcome,
  type NormalizedStaffOvertimeConfig,
  type NormalizedStaffRecurringPayConfig,
  type OvertimeRateMode,
  type PayslipPeriodAdjustment,
  type StaffDefaultAvatar,
  type StaffOvertimeConfig,
  type StaffProfileMedia,
  type StaffRecurringPayConfig,
} from "@/lib/employee-id";

const INVOICE_SEQ_KEY_PREFIX = "daraven_invoice_hwm_";

function readInvoiceHighWaterMark(businessId: string): number {
  if (typeof window === "undefined" || !businessId) return 0;
  try {
    const raw = window.localStorage.getItem(`${INVOICE_SEQ_KEY_PREFIX}${businessId}`);
    const num = Number.parseInt(raw ?? "0", 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function writeInvoiceHighWaterMark(businessId: string, seq: number): void {
  if (typeof window === "undefined" || !businessId) return;
  const cleanSeq = Math.max(0, Math.floor(Number(seq) || 0));
  if (cleanSeq <= 0) return;
  try {
    const prev = readInvoiceHighWaterMark(businessId);
    if (cleanSeq > prev) {
      window.localStorage.setItem(`${INVOICE_SEQ_KEY_PREFIX}${businessId}`, String(cleanSeq));
    }
  } catch {
    // ignore storage errors
  }
}
import {
  buildReceiptPresentationSnapshot,
  DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  parseReceiptPresentationSnapshot,
  type ReceiptPresentationSnapshot,
} from "@/lib/tax/receipt-template";
import { normalizeReceiptSerialNumbers } from "@/lib/thermal-printer";
import {
  completeLocalPreviewOnboardingSetup,
  getLocalPreviewAuthSession,
  loadLocalPreviewShop,
  loadLocalTaxWorkspace,
  markLocalPreviewTourCompleted,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
  PREVIEW_AUTH_USER,
  signOutLocalPreviewUser,
  updateLocalPreviewShop,
  type LocalPreviewShop,
} from "@/lib/tax/local-fallback";
import {
  bumpNextSalesSequence,
  loadBusinessTaxWorkspace,
  persistPostedTaxArtifacts,
  recordDocumentVoidLog,
  saveBusinessTaxProfile,
  TAX_TABLES,
  type TaxWorkspaceData,
} from "@/lib/tax/service";
import { fetchAllQueryRows } from "@/lib/pagination";
import {
  ACTIVE_NON_ARCHIVED_FILTER,
  ACTIVE_WAREHOUSE_FILTER,
  isActiveNonArchivedStatus,
  pickDefaultWarehouseId,
  planWarehouseStockTargets,
  resolveWarehouseStockMaps,
} from "@/lib/stock-counts";
import { toIsoDateString, type ShopBatch } from "@/lib/expiration";
import {
  allocateSaleSerials,
  computeSerialDeleteStockDelta,
  computeSerializedStockDrift,
  computeSerialStatusStockDelta,
  getSerialStatusInfo,
  normalizeSerialStatus,
  SERIAL_STATUS_LABELS,
  type SerialMovementLike,
  type SerialStatus,
  type ShopSerialRecord,
} from "@/lib/serials";
import {
  buildBatchProductionRequirements,
  evaluateBomDraft,
  roundMoney2,
  roundQty4,
  type BomCatalogItem,
  type BomConsumptionMode,
  type BomItemVariant,
} from "@/lib/recipes-bom";
import type { BulkImportItemInput } from "@/lib/stock-bulk-import";
import { isSameSellingUnit, scaleUnitPrice, toBaseStockQty } from "@/lib/selling-units";
import { normalizeUnit, type UnitConversionRule } from "@/lib/units";
import {
  appendWalletAccountToSaleNotes,
  extractWalletAccountFromSaleNotes,
  roundSplitMoney,
  type SalePaymentBreakdownEntry,
  type SplitPaymentLeg,
} from "@/lib/pos-split-payment";
import {
  applyPreviewSaleRefundStockRestore,
  applyPreviewSaleStockDeduction,
} from "@/lib/preview-sale-stock";
import {
  appendCashierToSaleNotes,
  extractCashierFromSaleNotes,
  isMissingStaffPinBackendError,
  loadActivePosCashier,
  normalizeStaffRole,
  saveActivePosCashier,
  upsertPreviewStaffPinCredential,
  validateStaffPin,
  verifyPreviewStaffPinCredential,
  type ActivePosCashier,
  type StaffPinVerifyResult,
} from "@/lib/staff-pins";
import {
  getStaffPinStatusesFallback,
  setStaffPinFallback,
  verifyStaffPinFallback,
} from "@/lib/staff-pins.functions";

export type ShopLanguage = "en" | "tl" | "ceb";

export type BusinessTypeOption =
  "Store or shop" | "Food or cafe" | "Online seller" | "Service" | "Wholesale" | "Other";

export type ShopItemOptionChoice = {
  id: string;
  label: string;
  priceDelta: number;
};

export type ShopItemOptionGroup = {
  id: string;
  name: string;
  required: boolean;
  choices: ShopItemOptionChoice[];
};

export type ShopItem = {
  id: string;
  name: string;
  category: string;
  categoryId?: string | null;
  sellBy: string;
  price: number;
  cost: number;
  stock: number;
  lowStockAlert: number;
  barcode: string;
  hasDedicatedBarcode?: boolean;
  sku?: string;
  imageUrl?: string | null;
  expiryDate?: string;
  expiryDateIso?: string | null;
  ownExpiryDateIso?: string | null;
  trackSerials?: boolean;
  trackStock?: boolean;
  isIngredientOnly?: boolean;
  sellOnline?: boolean;
  taxRate?: number | null;
  defaultTaxType?: string | null;
  tone: "blue" | "amber" | "green" | "pink" | "violet";
  consumptionMode?: BomConsumptionMode;
  hasVariants?: boolean;
  variants?: BomItemVariant[];
  optionGroups?: ShopItemOptionGroup[];
};

export type RecipeIngredient = {
  id: string;
  componentProductId?: string;
  variantId?: string | null;
  variantName?: string | null;
  name: string;
  qty: string;
  numericQty?: number;
  unit?: string;
  stockQty?: number;
  unitCost?: number;
  cost: number;
};

export type ShopRecipe = {
  id: string;
  productId: string;
  name: string;
  sellingPrice: number;
  consumptionMode?: BomConsumptionMode;
  totalCost?: number;
  ingredients: RecipeIngredient[];
};

export type ShopCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  notes?: string;
  lastVisit: string;
  balanceOwed: number;
  daysOverdue: number;
  tin?: string;
  address?: string;
  isWithholdingAgent?: boolean;
  defaultCwtAtc?: string | null;
};

export type ShopSupplier = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email?: string;
  balanceOwed: number;
  lastOrder: string;
  tin?: string;
  address?: string;
  vatRegistered?: boolean;
  taxpayerClassification?: "individual" | "corporate";
  defaultEwtAtc?: string | null;
};

export type ShopPurchaseOrderItem = {
  poItemId?: string;
  itemId: string;
  name: string;
  unit: string;
  stockUnit: string;
  ordered: number;
  stockOrdered: number;
  received: number;
  damaged: number;
  rejected: number;
  unitCost: number;
};

export type ShopPurchaseOrder = {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierContact?: string;
  supplierAddress?: string;
  date: string;
  rawDate?: string;
  expectedDate?: string | null;
  notes?: string | null;
  total: number;
  status: "On the way" | "Received";
  rawStatus: PoLifecycleStatus;
  approvedAt?: string | null;
  approvedBy?: string | null;
  sentAt?: string | null;
  closedAt?: string | null;
  cancelReason?: string | null;
  items: ShopPurchaseOrderItem[];
};

export type ShopBill = {
  id: string;
  supplierId?: string;
  supplierName: string;
  supplierTin?: string;
  supplierAddress?: string;
  category: string;
  dueDate: string;
  rawDueDate?: string;
  amount: number;
  grossAmount?: number;
  status: "Due soon" | "Late" | "Paid";
  subjectToEwt?: boolean;
  vendorVatRegistered?: boolean;
  ewtAtcCode?: string | null;
  ewtRate?: number;
  taxBaseAmount?: number;
  inputVatAmount?: number;
  ewtAmount?: number;
  netPayableAmount?: number;
  form2307Number?: string | null;
  form2307IssuedAt?: string | null;
  paidAt?: string | null;
  paymentMethod?: string | null;
  journalEntryId?: string | null;
};

export type ShopInvoice = {
  id: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerTin?: string;
  customerAddress?: string;
  issuedDate: string;
  rawIssuedDate?: string;
  dueDate: string;
  amount: number;
  paid?: number;
  status: InvoiceLifecycleStatus;
  quotationStatus?: QuotationApprovalStatus | null;
  acceptedAt?: string | null;
  sourceQuotationId?: string | null;
  sourceQuotationNumber?: string | null;
  convertedInvoiceId?: string | null;
  convertedInvoiceNumber?: string | null;
  convertedAt?: string | null;
  legacyContaminated?: boolean;
  legacyHasPayment?: boolean;
  legacyHasStockDeduction?: boolean;
  legacyPaidAmount?: number;
  legacyPaymentMethod?: string | null;
  paymentMethod?: string | null;
  paidAt?: string | null;
  voidReason?: string | null;
  voidedAt?: string | null;
  note?: string | null;
  showEstimatedCwt?: boolean;
  estimatedCwtAtc?: string | null;
  estimatedCwtRate?: number;
  estimatedCwtAmount?: number;
  vatRegisteredSnapshot?: boolean;
  items: InvoiceLineItem[];
};

export type SaleItemLine = {
  itemId: string;
  name: string;
  qty: number;
  price: number;
  unit?: string;
  basePrice?: number;
  note?: string;
  taxCode?: string;
  serialIds?: string[];
  serialNumbers?: string[];
};

export type ShopSale = {
  id: string;
  receiptNo: string;
  createdAt: string;
  timeLabel: string;
  customerId?: string;
  customerName: string;
  customerEmail?: string;
  cashierName: string;
  method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
  paymentBreakdown?: SalePaymentBreakdownEntry[];
  items: SaleItemLine[];
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  buyerTaxId?: string;
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  gcashRef?: string;
  walletAccountId?: string;
  walletAccountName?: string;
  status: "Paid" | "Pay later" | "Refunded";
  queuedOffline?: boolean;
  orderType?: OrderFulfillmentType;
  tableLabel?: string;
  fulfillmentNote?: string;
  registerId?: string | null;
  tax?: number;
  vatableAmount?: number;
  vatAmount?: number;
  vatExemptAmount?: number;
  zeroRatedAmount?: number;
  nonVatAmount?: number;
  grandTotalBefore?: number | null;
  grandTotalAfter?: number | null;
  receiptSnapshot?: ReceiptPresentationSnapshot | null;
  pendingInvoiceNumber?: boolean;
  birDocumentNumber?: string | null;
  paymentReferenceNo?: string | null;
  reprintCount?: number;
};

export type { ActiveDiscount, ActiveDiscountSource };
export { computeDiscountAmount };

export type HeldOrder = {
  id: string;
  label: string;
  savedAt: string;
  items: SaleItemLine[];
  customerId?: string;
  customerName?: string;
  orderType?: OrderFulfillmentType;
  tableId?: string;
  fulfillmentNote?: string;
  kitchenNote?: string;
  discountPct: number;
  discountAmount?: number;
  discountLabel?: string;
  discountPromoId?: string;
  discountSource?: ActiveDiscountSource;
  discountSourceMaxAmount?: number;
};

export type ProductionStatus = "Idle" | "Preparing" | "Ready" | "Served";

export type DiningTable = {
  id: string;
  number: string;
  seats: number;
  status: "Free" | "Busy" | "Bill asked";
  guests?: number;
  customerId?: string;
  customerName?: string;
  orderType?: OrderFulfillmentType;
  kitchenNote?: string;
  sentToKitchen?: boolean;
  productionStatus?: ProductionStatus;
  productionSentAt?: string;
  productionUpdatedAt?: string;
  sentByName?: string;
  items: SaleItemLine[];
};

export type StaffMember = {
  id: string;
  userId?: string | null;
  employeeCode: string;
  name: string;
  role: "Owner" | "Manager" | "Cashier" | "Stock person" | "Regular";
  phone: string;
  email: string;
  dailyRate: number;
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number | null;
  defaultAddition: number;
  defaultDeduction: number;
  defaultAdjustmentNote: string | null;
  clockedInAt?: string;
  status: "On shift" | "Off today";
  hoursThisPeriod: number;
  salesThisPeriod: number;
  invitePending?: boolean;
  hasPin?: boolean;
  pinUpdatedAt?: string | null;
  avatarUrl?: string | null;
  defaultAvatar?: StaffDefaultAvatar;
};

export type ExpenseEntry = {
  id: string;
  title: string;
  category: string;
  amount: number;
  paidWith: "Cash" | "GCash" | "Bank" | "Credit card";
  date: string;
  expenseDate?: string;
  createdAt?: string;
  note?: string;
  supplierId?: string | null;
  supplierName?: string | null;
  supplierTin?: string | null;
  supplierAddress?: string | null;
  subjectToEwt?: boolean;
  vendorVatRegistered?: boolean;
  ewtAtcCode?: string | null;
  ewtRate?: number;
  taxBaseAmount?: number;
  inputVatAmount?: number;
  ewtAmount?: number;
  netPayableAmount?: number;
  form2307Number?: string | null;
  form2307IssuedAt?: string | null;
  journalEntryId?: string | null;
  queuedOffline?: boolean;
};

export type ShopBranch = {
  id: string;
  name: string;
  address: string;
  salesToday: number;
  isCurrent: boolean;
};

export type ShopNotification = {
  id: string;
  title: string;
  detail: string;
  tone: "amber" | "green" | "red" | "blue";
  unread: boolean;
  route: string;
};

export type ActivityEntry = {
  id: string;
  actor: string;
  action: string;
  time: string;
  tone: "blue" | "green" | "amber" | "red";
};

export type StockMovementDirection = "in" | "out" | "adjustment";

export type StockMovementEntry = {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  rawType: string;
  typeLabel: string;
  direction: StockMovementDirection;
  quantity: number;
  signedQuantity: number;
  reason: string;
  reference: string;
  referenceType?: string | null;
  warehouseId?: string | null;
  date: string;
  createdAt: string;
  createdById?: string | null;
  initiatedBy: string;
};

export type UnitWay = {
  id: string;
  name: string;
  short: string;
  example: string;
};

export type SerialEntry = ShopSerialRecord;

export type OnlineChannel = {
  id: string;
  name: "Shopee" | "Lazada" | "TikTok Shop" | "Shopify";
  provider: string;
  shopHandle: string;
  connected: boolean;
  lastSync: string;
  ordersToday: number;
};

export type ZReadingSummary = ZReadingRecord;
export type { RegisterOption, XReadingRecord };

export type ShopBusinessSummary = {
  id: string;
  name: string;
  role: AppRole;
  logoUrl: string | null;
  currencyCode: string;
  currency: string;
  businessType: BusinessTypeOption;
};

export type ShopState = {
  signedIn: boolean;
  userId: string | null;
  businessId: string | null;
  businessLogoUrl: string | null;
  businessRole: AppRole | null;
  businesses: ShopBusinessSummary[];
  activeWarehouseId: string | null;
  defaultWarehouseId: string | null;
  productWarehouseStock: Record<string, Record<string, number>>;
  userName: string;
  userEmail: string;
  userPhone: string;
  shopName: string;
  businessType: BusinessTypeOption;
  country: string;
  timezone: string;
  taxStatus: TaxStatus | "";
  city: string;
  address: string;
  tin: string;
  useRegisteredAddress: boolean;
  customAddress: string;
  vatRegistered: boolean;
  receiptFooter: string;
  receiptMigrationDone: boolean;
  receiptMigrationNoticePending: boolean;
  receiptSettings: ReceiptSettings;
  showVatOnReceipt: boolean;
  autoPrintReceipt: boolean;
  currency: string;
  currencyCode: string;
  language: ShopLanguage;
  onboardingCompleted: boolean;
  tourCompleted: boolean;
  planSlug: "all_access_trial" | AllAccessSlug | "inactive";
  subscriptionAccessActive: boolean;
  trialDaysLeft: number;
  trialEnded: boolean;
  printerName: string | null;
  onlineStoreEnabled: boolean;
  onlineStoreSlug: string;
  onlinePaymentAcceptsCash: boolean;
  onlinePaymentAcceptsGcash: boolean;
  cashDrawerOpen: boolean;
  cashDrawerDate?: string;
  activeRegisterId: string | null;
  cashRegisters: RegisterOption[];
  openingCash: number;
  cashAddedToday: number;
  cashRemovedToday: number;
  lastGrandTotal: number;
  accountantEmail: string;
  notificationPrefs: {
    lowStock: boolean;
    dailySummary: boolean;
    billsDue: boolean;
    customerPaid: boolean;
  };
  categories: { id: string; name: string; color: string; count: number }[];
  units: UnitWay[];
  unitConversions: UnitConversionRule[];
  items: ShopItem[];
  batches: ShopBatch[];
  recipes: ShopRecipe[];
  serials: SerialEntry[];
  customers: ShopCustomer[];
  suppliers: ShopSupplier[];
  purchaseOrders: ShopPurchaseOrder[];
  bills: ShopBill[];
  invoices: ShopInvoice[];
  paymentMethods: string[];
  sales: ShopSale[];
  heldOrders: HeldOrder[];
  tables: DiningTable[];
  staff: StaffMember[];
  attendanceLogs: AttendanceShiftRecord[];
  attendancePolicy: AttendanceBreakPolicy;
  payslipAdjustments: Record<string, PayslipPeriodAdjustment>;
  payrollPayouts: PayrollPayoutRecord[];
  statutoryConfigs: Record<string, StaffStatutoryConfig>;
  payrollEngineMode: PayrollEngineMode;
  payrollContexts: Record<string, EmployeePayrollContext>;
  activePosCashier: ActivePosCashier | null;
  discountLimitPercent: number;
  expenses: ExpenseEntry[];
  branches: ShopBranch[];
  notifications: ShopNotification[];
  activities: ActivityEntry[];
  stockMovements: StockMovementEntry[];
  channels: OnlineChannel[];
  xReadings: XReadingRecord[];
  zReadings: ZReadingSummary[];
  cart: SaleItemLine[];
  activeDiscount: ActiveDiscount | null;
  weeklySales: { day: string; amount: number }[];
};

export function isSupabaseConfigured(): boolean {
  return hasConfiguredSupabaseEnv();
}

function currencySymbol(code?: string | null): string {
  return getCurrencySymbol(code);
}

function mapBusinessTypeToLabel(type?: string | null): BusinessTypeOption {
  const t = String(type ?? "").toLowerCase();
  if (t === "restaurant" || t === "food" || t === "cafe") return "Food or cafe";
  if (t === "ecommerce" || t === "online") return "Online seller";
  if (t === "services" || t === "service") return "Service";
  if (t === "wholesale" || t === "distribution") return "Wholesale";
  if (
    t === "retail" ||
    t === "grocery" ||
    t === "clothing" ||
    t === "electronics" ||
    t === "pharmacy"
  ) {
    return "Store or shop";
  }
  return "Other";
}

export function mapLabelToBusinessType(label: BusinessTypeOption): string {
  switch (label) {
    case "Store or shop":
      return "retail";
    case "Food or cafe":
      return "restaurant";
    case "Online seller":
      return "ecommerce";
    case "Service":
      return "services";
    case "Wholesale":
      return "wholesale";
    default:
      return "other";
  }
}

const TONES: ShopItem["tone"][] = ["blue", "amber", "green", "pink", "violet"];
const CAT_COLORS = ["blue", "amber", "pink", "violet", "green"];

function formatShortDate(iso?: string | null, timeZone?: string | null): string {
  return formatBusinessRelativeDateLabel(iso, { timeZone });
}

function mapSaleMethod(m?: string | null): ShopSale["method"] {
  const s = String(m ?? "cash").toLowerCase();
  if (s === "digital_wallet" || s === "gcash" || s === "qrph") return "GCash";
  if (s === "card") return "Card";
  if (s === "credit" || s === "pay_later") return "Pay later";
  if (s === "split") return "Split";
  return "Cash";
}

function toDbPaymentMethod(m: ShopSale["method"]): string {
  if (m === "GCash") return "digital_wallet";
  if (m === "Card") return "card";
  if (m === "Pay later") return "credit";
  if (m === "Split") return "split";
  return "cash";
}

function emptyWeeklySales(timeZone?: string | null): { day: string; amount: number }[] {
  return computeWeeklySalesSeries([], { timeZone }).map(({ day, amount }) => ({ day, amount }));
}

export const EMPTY_STATE: ShopState = {
  signedIn: false,
  userId: null,
  businessId: null,
  businessLogoUrl: null,
  businessRole: null,
  businesses: [],
  activeWarehouseId: null,
  defaultWarehouseId: null,
  productWarehouseStock: {},
  userName: "",
  userEmail: "",
  userPhone: "",
  shopName: "",
  businessType: "Store or shop",
  country: "",
  timezone: "",
  taxStatus: "",
  city: "",
  address: "",
  tin: "",
  useRegisteredAddress: true,
  customAddress: "",
  vatRegistered: false,
  receiptFooter: DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  receiptMigrationDone: false,
  receiptMigrationNoticePending: false,
  receiptSettings: DEFAULT_RECEIPT_SETTINGS,
  showVatOnReceipt: true,
  autoPrintReceipt: false,
  currency: "",
  currencyCode: "",
  language: "en",
  onboardingCompleted: false,
  tourCompleted: false,
  planSlug: "inactive",
  subscriptionAccessActive: true,
  trialDaysLeft: 0,
  trialEnded: false,
  printerName: null,
  onlineStoreEnabled: false,
  onlineStoreSlug: "",
  onlinePaymentAcceptsCash: true,
  onlinePaymentAcceptsGcash: true,
  cashDrawerOpen: false,
  activeRegisterId: null,
  openingCash: 0,
  cashAddedToday: 0,
  cashRemovedToday: 0,
  accountantEmail: "",
  notificationPrefs: {
    lowStock: true,
    dailySummary: true,
    billsDue: true,
    customerPaid: true,
  },
  categories: [],
  units: [],
  unitConversions: [],
  items: [],
  batches: [],
  recipes: [],
  serials: [],
  customers: [],
  suppliers: [],
  purchaseOrders: [],
  bills: [],
  invoices: [],
  paymentMethods: [...DEFAULT_INVOICE_PAYMENT_METHODS],
  sales: [],
  heldOrders: [],
  tables: [],
  staff: [],
  attendanceLogs: [],
  attendancePolicy: { ...DEFAULT_ATTENDANCE_BREAK_POLICY },
  payslipAdjustments: {},
  payrollPayouts: [],
  statutoryConfigs: {},
  payrollEngineMode: "LEGACY",
  payrollContexts: {},
  activePosCashier: null,
  discountLimitPercent: 20,
  expenses: [],
  branches: [],
  notifications: [],
  activities: [],
  stockMovements: [],
  channels: [
    {
      id: "ch-shopee",
      name: "Shopee",
      provider: "shopee",
      shopHandle: "",
      connected: false,
      lastSync: "Not connected",
      ordersToday: 0,
    },
    {
      id: "ch-lazada",
      name: "Lazada",
      provider: "lazada",
      shopHandle: "",
      connected: false,
      lastSync: "Not connected",
      ordersToday: 0,
    },
    {
      id: "ch-tiktok",
      name: "TikTok Shop",
      provider: "tiktok",
      shopHandle: "",
      connected: false,
      lastSync: "Not connected",
      ordersToday: 0,
    },
    {
      id: "ch-shopify",
      name: "Shopify",
      provider: "shopify",
      shopHandle: "",
      connected: false,
      lastSync: "Not connected",
      ordersToday: 0,
    },
  ],
  xReadings: [],
  zReadings: [],
  cashRegisters: [],
  lastGrandTotal: 0,
  cart: [],
  activeDiscount: null,
  weeklySales: emptyWeeklySales(),
};

export const UI_STRINGS: Record<
  ShopLanguage,
  {
    home: string;
    stock: string;
    sell: string;
    money: string;
    more: string;
    todaysSales: string;
    charge: string;
    addItem: string;
    expense: string;
    getPaid: string;
    recentSales: string;
    needsAttention: string;
  }
> = {
  en: {
    home: "Home",
    stock: "Stock",
    sell: "Sell",
    money: "Money",
    more: "More",
    todaysSales: "Today's sales",
    charge: "Charge",
    addItem: "Add item",
    expense: "Expense",
    getPaid: "Get paid",
    recentSales: "Recent sales",
    needsAttention: "Needs your attention",
  },
  tl: {
    home: "Bahay",
    stock: "Paninda",
    sell: "Benta",
    money: "Pera",
    more: "Iba pa",
    todaysSales: "Benta ngayong araw",
    charge: "Singilin",
    addItem: "Dagdag paninda",
    expense: "Gastos",
    getPaid: "Maningil",
    recentSales: "Mga huling benta",
    needsAttention: "Kailangan ng pansin",
  },
  ceb: {
    home: "Balay",
    stock: "Baligya",
    sell: "Halina",
    money: "Kwarta",
    more: "Uban pa",
    todaysSales: "Halin karong adlawa",
    charge: "Bayri",
    addItem: "Dugang baligya",
    expense: "Gasto",
    getPaid: "Panukot",
    recentSales: "Bag-ong mga halin",
    needsAttention: "Angay atimanon",
  },
};

type ShopStoreCtx = {
  state: ShopState;
  loading: boolean;
  t: (typeof UI_STRINGS)["en"];
  refresh: () => void;
  updateState: (updater: (prev: ShopState) => ShopState) => void;
  signOut: () => Promise<void>;
  addToCart: (item: ShopItem, note?: string, extraPrice?: number, unit?: string) => void;
  setCartQty: (itemId: string, delta: number, note?: string, unit?: string) => void;
  setCartLineUnit: (
    itemId: string,
    note: string | undefined,
    currentUnit: string | undefined,
    nextUnit: string,
  ) => void;
  setCartLineSerials: (
    itemId: string,
    serials: Array<{ id: string; serialNumber: string }>,
    note?: string,
    unit?: string,
  ) => void;
  removeCartLine: (itemId: string, note?: string, unit?: string) => void;
  clearCart: () => void;
  holdCurrentOrder: (
    input:
      | string
      | {
          label?: string;
          customerId?: string;
          customerName?: string;
          orderType?: OrderFulfillmentType;
          tableId?: string | null;
          fulfillmentNote?: string;
          kitchenNote?: string;
        },
  ) => Promise<void>;
  resumeHeldOrder: (holdId: string) => Promise<HeldOrder | null>;
  completeSale: (input: {
    method: ShopSale["method"];
    customerName?: string;
    customerId?: string;
    cashGiven?: number;
    gcashRef?: string;
    walletAccountId?: string;
    walletAccountName?: string;
    splitPayments?: SplitPaymentLeg[];
    tableId?: string;
    useCartLines?: boolean;
    pin?: string | null;
    orderType?: OrderFulfillmentType;
    tableLabel?: string;
    fulfillmentNote?: string;
  }) => Promise<ShopSale>;
  refundSale: (saleId: string, reason?: string) => Promise<void>;
  collectCustomerBalance: (customerId: string, amount: number) => Promise<void>;
  payBill: (
    billId: string,
    options?: {
      paymentMethod?: string;
      paidAt?: string;
      breakdown?: PhWithholdingBreakdown;
      supplierId?: string | null;
      journalEntryId?: string | null;
    },
  ) => Promise<void>;
  markBill2307Issued: (billId: string, form2307Number: string) => Promise<void>;
  markExpense2307Issued: (expenseId: string, form2307Number: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  offlineSales: OfflineSaleRecord[];
  offlineMutations: OfflineMutationRecord[];
  offlinePendingCount: number;
  offlineSyncing: boolean;
  offlineLastSyncedAt: string | null;
  syncOfflineQueue: (opts?: {
    onlySaleIds?: string[];
    onlyMutationIds?: string[];
    onlyQueued?: boolean;
  }) => Promise<number>;
  discardOfflineSaleItem: (saleId: string) => Promise<void>;
  discardOfflineMutationItem: (mutationId: string) => Promise<void>;
  adjustStockCount: (counts: Record<string, number>) => Promise<void>;
  recordWastage: (itemId: string, qty: number, reason: string, note?: string) => Promise<void>;
  upsertExpiryEntry: (input: {
    mode: "batch" | "item";
    itemId: string;
    batchId?: string;
    batchNumber?: string;
    expiryDateIso: string;
    quantity?: number;
  }) => Promise<void>;
  writeOffExpiryEntry: (input: {
    source: "batch" | "item";
    itemId: string;
    batchId?: string;
    quantity: number;
    reason?: string;
  }) => Promise<void>;
  clearExpiryEntry: (input: {
    source: "batch" | "item";
    itemId: string;
    batchId?: string;
  }) => Promise<void>;
  moveStock: (itemId: string, qty: number, toBusinessId: string, notes?: string) => Promise<void>;
  createItem: (input: {
    name: string;
    categoryId?: string | null;
    categoryName?: string;
    sellBy: string;
    price: number;
    cost: number;
    stock: number;
    lowStockAlert: number;
    barcode?: string;
    sku?: string;
    imagePath?: string | null;
    trackSerials?: boolean;
    isIngredientOnly?: boolean;
    sellOnline?: boolean;
  }) => Promise<{ id: string } | undefined>;
  bulkCreateItems: (
    items: BulkImportItemInput[],
    onProgress?: (progress: { processed: number; total: number }) => void,
  ) => Promise<{
    importedCount: number;
    failedCount: number;
    createdCategories: string[];
    autoSkuCount: number;
    duplicateSkuAdjustedCount: number;
    errors: string[];
  }>;
  updateItem: (itemId: string, patch: Partial<ShopItem>) => Promise<void>;
  bulkAssignBarcodes: (assignments: Array<{ itemId: string; barcode: string }>) => Promise<number>;
  deleteItem: (itemId: string) => Promise<void>;
  addOptionToItem: (
    itemId: string,
    groupName: string,
    choiceLabel: string,
    extraPrice: number,
  ) => Promise<void>;
  removeOptionChoice: (itemId: string, groupId: string, choiceId: string) => Promise<void>;
  removeOptionGroupFromItem: (itemId: string, groupId: string) => Promise<void>;
  createCategory: (name: string) => Promise<{ id: string; name: string } | undefined>;
  createUnit: (name: string, short: string) => Promise<void>;
  saveItemUnitConversions: (
    productId: string,
    variantId: string | null,
    baseUnit: string,
    rules: Array<{ id?: string; toUnit: string; factor: number }>,
  ) => Promise<void>;
  createCustomer: (input: {
    name: string;
    phone?: string;
    email?: string;
    notes?: string;
    tin?: string;
    address?: string;
    isWithholdingAgent?: boolean;
    defaultCwtAtc?: string | null;
  }) => Promise<{ id: string; name: string } | undefined>;
  updateCustomer: (
    customerId: string,
    patch: {
      name?: string;
      phone?: string;
      email?: string;
      notes?: string;
      tin?: string;
      address?: string;
      isWithholdingAgent?: boolean;
      defaultCwtAtc?: string | null;
    },
  ) => Promise<void>;
  updateCustomerEmail: (customerId: string, email: string) => Promise<void>;
  createSupplier: (input: {
    name: string;
    contact?: string;
    phone?: string;
    email?: string;
    tin?: string;
    address?: string;
    vatRegistered?: boolean;
    taxpayerClassification?: "individual" | "corporate";
    defaultEwtAtc?: string | null;
  }) => Promise<void>;
  updateSupplier: (
    supplierId: string,
    patch: {
      name?: string;
      contact?: string;
      phone?: string;
      email?: string;
      tin?: string;
      address?: string;
      vatRegistered?: boolean;
      taxpayerClassification?: "individual" | "corporate";
      defaultEwtAtc?: string | null;
    },
  ) => Promise<void>;
  createPurchaseOrder: (
    input:
      | {
          supplierId: string;
          items: Array<{ itemId: string; qty: number; unit?: string; unitCost: number }>;
          expectedDate?: string | null;
          notes?: string | null;
        }
      | { supplierId: string; itemId: string; qty: number; unitCost: number },
  ) => Promise<string | null>;
  approvePurchaseOrder: (poId: string) => Promise<void>;
  confirmPurchaseOrderWithSupplier: (
    poId: string,
    input?: { expectedDate?: string | null; notes?: string | null },
  ) => Promise<void>;
  cancelPurchaseOrder: (poId: string, reason?: string) => Promise<void>;
  receivePurchaseOrder: (
    poId: string,
    inspectedLines?: ReceivingInspectionLineComputed[],
    options?: {
      closeShort?: boolean;
      receiptNotes?: string;
      invoiceRef?: string;
    },
  ) => Promise<void>;
  createInvoice: (input: {
    customerId: string;
    title?: string;
    items?: InvoiceLineItem[];
    amount: number;
    dueDate?: string;
    note?: string;
    initialStatus?: CreateInvoiceStatus;
    paymentMethod?: string | null;
    showEstimatedCwt?: boolean;
    estimatedCwtAtc?: string | null;
    estimatedCwtRate?: number;
    estimatedCwtAmount?: number;
    vatRegisteredSnapshot?: boolean;
  }) => Promise<void>;
  markInvoicePaid: (
    invoiceId: string,
    paidAmount?: number,
    paymentMethod?: string | null,
  ) => Promise<void>;
  updateQuotationStatus: (invoiceId: string, nextStatus: EditableQuotationStatus) => Promise<void>;
  convertQuotationToInvoice: (
    invoiceId: string,
    options?: {
      initialStatus?: "Unpaid" | "Paid";
      paymentMethod?: string | null;
      repairLegacy?: boolean;
    },
  ) => Promise<{ invoiceId: string; invoiceNumber: string } | null>;
  voidInvoice: (invoiceId: string, reason?: string) => Promise<void>;
  addCustomPaymentMethod: (methodName: string) => Promise<string[]>;
  createExpense: (input: {
    title: string;
    category: string;
    amount: number;
    paidWith: "Cash" | "GCash" | "Bank" | "Credit card";
    expenseDate?: string;
    note?: string;
    supplierId?: string | null;
    supplierName?: string | null;
    supplierTin?: string | null;
    subjectToEwt?: boolean;
    vendorVatRegistered?: boolean;
    ewtAtcCode?: string | null;
    ewtRate?: number;
    taxBaseAmount?: number;
    inputVatAmount?: number;
    ewtAmount?: number;
    netPayableAmount?: number;
    journalEntryId?: string | null;
  }) => Promise<{ id: string } | undefined>;
  createBill: (input: {
    supplierId?: string;
    supplierName: string;
    category: string;
    amount: number;
    dueDate: string;
    subjectToEwt?: boolean;
    vendorVatRegistered?: boolean;
    ewtAtcCode?: string | null;
    ewtRate?: number;
    taxBaseAmount?: number;
    inputVatAmount?: number;
    ewtAmount?: number;
    netPayableAmount?: number;
    journalEntryId?: string | null;
  }) => Promise<{ id: string } | undefined>;
  createBranch: (input: { name: string; address: string }) => Promise<void>;
  switchBranch: (warehouseId: string | null) => void;
  addStaffMember: (input: {
    name: string;
    employeeCode?: string;
    role: StaffMember["role"];
    phone?: string;
    email?: string;
    dailyRate: number;
    overtimeMode?: OvertimeRateMode;
    overtimeMultiplier?: number;
    overtimeHourlyRate?: number | null;
    defaultAddition?: number;
    defaultDeduction?: number;
    defaultAdjustmentNote?: string | null;
    pin?: string;
    avatarUrl?: string | null;
    defaultAvatar?: StaffDefaultAvatar;
  }) => Promise<void>;
  updateStaffMember: (input: {
    id: string;
    name: string;
    employeeCode?: string;
    role: StaffMember["role"];
    phone?: string;
    email?: string;
    dailyRate: number;
    overtimeMode?: OvertimeRateMode;
    overtimeMultiplier?: number;
    overtimeHourlyRate?: number | null;
    defaultAddition?: number;
    defaultDeduction?: number;
    defaultAdjustmentNote?: string | null;
    pin?: string | null;
    avatarUrl?: string | null;
    defaultAvatar?: StaffDefaultAvatar;
  }) => Promise<void>;
  setStaffPin: (input: { employeeId: string; pin: string | null }) => Promise<void>;
  verifyStaffPin: (input: {
    pin: string;
    requiredRoles?: StaffMember["role"][];
    employeeId?: string;
  }) => Promise<StaffPinVerifyResult>;
  switchPosCashier: (pin: string) => Promise<ActivePosCashier>;
  clearPosCashier: () => void;
  toggleClockIn: (
    employeeId: string,
    options?: { note?: string; source?: "manual" | "scanner" | "pin" },
  ) => Promise<ClockToggleOutcome>;
  clockByEmployeeId: (
    employeeCode: string,
    source?: "manual" | "scanner",
  ) => Promise<EmployeeIdClockOutcome<StaffMember>>;
  undoAttendanceScan: (input: {
    employeeId: string;
    action: "time_in" | "time_out";
    shiftId?: string;
  }) => Promise<void>;
  setShiftOvertimeOverride: (input: {
    shiftId: string;
    manualOvertimeMinutes: number | null;
  }) => Promise<void>;
  saveAttendanceBreakPolicy: (policy: Partial<AttendanceBreakPolicy>) => Promise<void>;
  updateAttendanceShift: (input: {
    shiftId: string;
    workDate?: string;
    timeIn?: string | null;
    timeOut?: string | null;
    unpaidBreakMinutes?: number | null;
    manualOvertimeMinutes?: number | null;
    notes?: string | null;
  }) => Promise<void>;
  setPayslipPayAdjustment: (input: {
    staffId: string;
    startDate: string;
    endDate: string;
    overrideBasePay: number | null;
    addition: number | null;
    deduction: number | null;
    note?: string | null;
    saveAsRecurringDefault?: boolean;
  }) => Promise<void>;
  saveStaffStatutoryConfig: (
    staffId: string,
    config: Partial<StaffStatutoryConfig>,
  ) => Promise<void>;
  bulkSaveStaffStatutoryConfigs: (
    staffIds: string[],
    patch: Partial<StaffStatutoryConfig>,
  ) => Promise<void>;
  confirmPayrollPayout: (input: {
    startDate: string;
    endDate: string;
    payoutDate: string;
    paymentMethod: PayrollPaymentMethod;
    walletAccountId?: string | null;
    walletAccountName?: string | null;
    entryMode: PayrollEntryMode;
    deductFromCashDrawer?: boolean;
    note?: string | null;
    items: PayrollPayoutItem[];
  }) => Promise<PayrollPayoutRecord>;
  voidPayrollPayout: (payoutId: string) => Promise<PayrollPayoutRecord>;
  fetchAttendanceHistory: (input: {
    startDate: string;
    endDate: string;
    employeeId?: string | null;
  }) => Promise<AttendanceShiftRecord[]>;
  openRegister: (openingCash: number) => Promise<void>;
  updateRegisterMetadata: (input: {
    registerId: string;
    machineIdNo?: string | null;
    serialNumber?: string | null;
    posPtuNo?: string | null;
  }) => Promise<void>;
  addCashTransaction: (type: "cash_in" | "cash_out", amount: number, note: string) => Promise<void>;
  generateXReading: (input?: {
    registerId?: string | null;
    businessDate?: string;
  }) => Promise<XReadingRecord>;
  closeDay: (
    actualCash: number,
    reason: string,
    options?: { registerId?: string | null; businessDate?: string },
  ) => Promise<ZReadingSummary | void>;
  logReadingAudit: (input: {
    action: "PRINT" | "REPRINT" | "EXPORT";
    module: string;
    recordId: string;
    details?: Record<string, unknown>;
  }) => Promise<void>;
  saveRecipe: (
    productId: string,
    ingredients: {
      componentProductId: string;
      variantId?: string | null;
      qty: number;
      unit: string;
    }[],
    options?: { consumptionMode?: BomConsumptionMode },
  ) => Promise<void>;
  produceBatch: (productId: string, batchQty: number) => Promise<void>;
  addSerialNumber: (productId: string, serialNumber: string) => Promise<void>;
  addSerialNumbers: (input: {
    productId: string;
    serialNumbers: string[];
    status?: SerialStatus;
    supplierId?: string | null;
    purchaseDateIso?: string | null;
    warrantyExpiryIso?: string | null;
    notes?: string | null;
    syncStock?: boolean;
  }) => Promise<number>;
  updateSerialNumber: (
    serialId: string,
    patch: {
      serialNumber?: string;
      status?: SerialStatus;
      supplierId?: string | null;
      purchaseDateIso?: string | null;
      warrantyExpiryIso?: string | null;
      notes?: string | null;
    },
  ) => Promise<{ stockDelta: number }>;
  deleteSerialNumber: (serialId: string) => Promise<{ stockDelta: number }>;
  reconcileSerializedStock: (
    productId?: string,
  ) => Promise<{ updatedItems: number; totalDelta: number }>;
  restoreSerialSyncStock: (input: {
    productId: string;
    targetStock: number;
    reason?: string;
  }) => Promise<{ previousStock: number; newStock: number; delta: number }>;
  toggleOnlineChannel: (provider: string, handle: string, connected: boolean) => Promise<void>;
  saveShopSettings: (patch: Partial<ShopState>) => Promise<void>;
  dismissReceiptMigrationNotice: () => Promise<void>;
  switchBusiness: (businessId: string) => void;
  syncBusinessLogo: () => Promise<string | null>;
  completeOnboardingSetup: (input: {
    businessType: BusinessTypeOption;
    shopName: string;
    country: string;
    countryName: string;
    packCountryCode: CountryCode;
    taxStatus: TaxStatus;
    currencyCode: string;
    timezone: string;
    city: string;
    multiShop: boolean;
    createNew?: boolean;
  }) => Promise<{ warnings?: string[] } | void>;
  saveTables: (tables: DiningTable[]) => Promise<void>;
  sendCartToTableProduction: (input: {
    tableId: string;
    kitchenNote?: string;
    customerId?: string;
    customerName?: string;
    orderType?: OrderFulfillmentType;
  }) => Promise<{ table: DiningTable; itemCount: number }>;
  updateTableProductionStatus: (
    tableId: string,
    productionStatus: ProductionStatus,
  ) => Promise<void>;
  formatPhp: (amount: number) => string;
};

export async function resolveConcreteWarehouseId(
  businessId: string,
  preferredWarehouseId?: string | null,
): Promise<string> {
  const preferred = preferredWarehouseId?.trim();
  if (preferred) {
    const { data: match } = await db
      .from("warehouses")
      .select("id")
      .eq("business_id", businessId)
      .eq("id", preferred)
      .or(ACTIVE_WAREHOUSE_FILTER)
      .maybeSingle();
    if (match?.id) return String(match.id);
  }

  const { data: activeList, error: whErr } = await db
    .from("warehouses")
    .select("id,is_default,created_at")
    .eq("business_id", businessId)
    .or(ACTIVE_WAREHOUSE_FILTER)
    .order("is_default", { ascending: false })
    .order("created_at")
    .limit(10);
  if (whErr) {
    throw new Error(extractErrorMessage(whErr, "Could not load shop locations."));
  }
  const picked = pickDefaultWarehouseId((activeList ?? []) as Row[]);
  if (picked) return picked;

  const { data: createdWh, error: createErr } = await db
    .from("warehouses")
    .insert({
      business_id: businessId,
      name: "Main",
      type: "store",
      is_default: true,
      is_active: true,
    })
    .select("id")
    .single();
  if (createErr || !createdWh?.id) {
    throw new Error(
      extractErrorMessage(createErr, "Could not prepare a default location for this shop."),
    );
  }
  return String(createdWh.id);
}

const GLOBAL_SHOP_STORE_CTX_KEY = "__daraven_shop_store_ctx__" as const;
const ShopStoreContext: Context<ShopStoreCtx | null> =
  ((globalThis as Record<string, unknown>)[GLOBAL_SHOP_STORE_CTX_KEY] as
    Context<ShopStoreCtx | null> | undefined) ??
  (((globalThis as Record<string, unknown>)[GLOBAL_SHOP_STORE_CTX_KEY] =
    createContext<ShopStoreCtx | null>(null)) as Context<ShopStoreCtx | null>);

export type PosCartCtx = {
  cart: SaleItemLine[];
  activeDiscount: ActiveDiscount | null;
  addToCart: (item: ShopItem, note?: string, extraPrice?: number, unit?: string) => void;
  setCartQty: (itemId: string, delta: number, note?: string, unit?: string) => void;
  setCartLineUnit: (
    itemId: string,
    note: string | undefined,
    currentUnit: string | undefined,
    nextUnit: string,
  ) => void;
  setCartLineSerials: (
    itemId: string,
    serials: Array<{ id: string; serialNumber: string }>,
    note?: string,
    unit?: string,
  ) => void;
  setActiveDiscount: (discount: ActiveDiscount | null) => void;
  removeCartLine: (itemId: string, note?: string, unit?: string) => void;
  clearCart: () => void;
};

const GLOBAL_POS_CART_CTX_KEY = "__daraven_pos_cart_ctx__" as const;
const PosCartContext: Context<PosCartCtx | null> =
  ((globalThis as Record<string, unknown>)[GLOBAL_POS_CART_CTX_KEY] as
    Context<PosCartCtx | null> | undefined) ??
  (((globalThis as Record<string, unknown>)[GLOBAL_POS_CART_CTX_KEY] =
    createContext<PosCartCtx | null>(null)) as Context<PosCartCtx | null>);

export function ShopStoreProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [authUser, setAuthUser] = useState<{ id: string; email: string; name: string } | null>(
    null,
  );
  const [authChecked, setAuthChecked] = useState(false);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);
  const claimedMediaMapRef = useRef<Map<string, string[]>>(new Map());
  const rawLogoMapRef = useRef<Map<string, string | null>>(new Map());
  const logoSyncAttemptedRef = useRef<Set<string>>(new Set());
  const shiftOvertimeOverridesRef = useRef<Map<string, Map<string, number>>>(new Map());
  const shiftBreakOverridesRef = useRef<Map<string, Map<string, number>>>(new Map());

  // Ephemeral register/POS session state (cart, active discount, active counter cashier)
  const [localCart, setLocalCart] = useState<SaleItemLine[]>([]);
  const [localDiscount, setLocalDiscount] = useState<ActiveDiscount | null>(null);
  const [localUiOverrides, setLocalUiOverrides] = useState<Partial<ShopState>>({});
  const [sessionCashierByBiz, setSessionCashierByBiz] = useState<
    Record<string, ActivePosCashier | null>
  >({});
  const { isOnline: pwaIsOnline } = usePwa();
  const [offlineSales, setOfflineSales] = useState<OfflineSaleRecord[]>([]);
  const [offlineMutations, setOfflineMutations] = useState<OfflineMutationRecord[]>([]);
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const [offlineLastSyncedAt, setOfflineLastSyncedAt] = useState<string | null>(null);
  const syncInFlightRef = useRef(false);
  const wasOnlineRef = useRef<boolean>(isNavigatorOnline());
  const lastReconnectSyncAtRef = useRef<number>(0);
  const startupOfflineRecoveryDoneRef = useRef<string | null>(null);

  // Purge legacy fake localStorage blob and obsolete warehouse key on boot & keep BusinessProvider in sync
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_LOCAL_WORKSPACE_KEY);
      window.localStorage.removeItem(WAREHOUSE_STORAGE_KEY);
      setSelectedBusinessId(window.localStorage.getItem(BUSINESS_STORAGE_KEY));
    } catch {
      // ignore
    }

    const handleBusinessChange = (event: Event) => {
      const next =
        (event as CustomEvent<{ businessId?: string }>).detail?.businessId ??
        window.localStorage.getItem(BUSINESS_STORAGE_KEY);
      if (next) {
        setSelectedBusinessId(next);
        setLocalCart([]);
        setLocalDiscount(null);
        setLocalUiOverrides({});
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === BUSINESS_STORAGE_KEY && event.newValue) {
        setSelectedBusinessId(event.newValue);
        setLocalCart([]);
        setLocalDiscount(null);
        setLocalUiOverrides({});
      }
    };
    window.addEventListener(BUSINESS_CHANGED_EVENT, handleBusinessChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(BUSINESS_CHANGED_EVENT, handleBusinessChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!hasConfiguredSupabaseEnv()) {
      const syncPreviewAuth = () => {
        const previewAuth = getLocalPreviewAuthSession();
        const previewShop = loadLocalPreviewShop();
        if (!previewAuth.signedIn) {
          setAuthUser(null);
          setSelectedBusinessId(null);
        } else {
          setAuthUser({
            id: previewAuth.userId,
            email: previewAuth.email,
            name: previewAuth.name,
          });
          setSelectedBusinessId(previewAuth.onboardingCompleted ? previewShop.businessId : null);
        }
        setAuthChecked(true);
        void queryClient.invalidateQueries({ queryKey: ["shop-workspace"] });
      };
      syncPreviewAuth();
      const handleStorage = (event: StorageEvent) => {
        if (event.key === PREVIEW_AUTH_STORAGE_KEY) {
          syncPreviewAuth();
        }
      };
      window.addEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreviewAuth);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreviewAuth);
        window.removeEventListener("storage", handleStorage);
      };
    }
    let active = true;
    const toMinimalUser = (
      u:
        | { id: string; email?: string | null; user_metadata?: Record<string, unknown> }
        | null
        | undefined,
    ) => {
      if (!u?.id) return null;
      const metaName = String(u.user_metadata?.full_name ?? u.email ?? "").trim();
      return { id: u.id, email: u.email ?? "", name: metaName };
    };

    void resolveAuthUserWithOfflineFallback({
      isOnline: isNavigatorOnline(),
      fetchUser: async () => {
        const { data, error } = await withOfflineTimeout(
          supabase.auth.getUser(),
          4500,
          "Auth check timed out",
        );
        if (error) throw error;
        return toMinimalUser(data.user);
      },
      fetchSessionUser: async () => {
        const { data } = await withOfflineTimeout(
          supabase.auth.getSession(),
          4500,
          "Session check timed out",
        );
        return toMinimalUser(data.session?.user);
      },
      loadCachedUser: loadOfflineAuthUser,
      saveCachedUser: (user) => {
        void saveOfflineAuthUser(user);
      },
      isOfflineError: isLikelyOfflineError,
    }).then(({ user }) => {
      if (!active) return;
      setAuthUser(user);
      setAuthChecked(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const minimal = toMinimalUser(session?.user);
      if (minimal) {
        void saveOfflineAuthUser(minimal);
        setAuthUser(minimal);
        setAuthChecked(true);
        return;
      }
      if (
        shouldClearAuthOnStateChange({
          event,
          hasSessionUser: false,
          isOnline: isNavigatorOnline(),
        })
      ) {
        if (event === "SIGNED_OUT") {
          void clearOfflineAuthUser();
        }
        setAuthUser(null);
        setLocalCart([]);
        setLocalDiscount(null);
        setLocalUiOverrides({});
      }
      setAuthChecked(true);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  const workspaceQuery = useQuery({
    queryKey: ["shop-workspace", authUser?.id, selectedBusinessId],
    enabled: authChecked && !!authUser?.id,
    queryFn: async (): Promise<ShopState> => {
      if (!hasConfiguredSupabaseEnv()) {
        const previewAuth = getLocalPreviewAuthSession();
        if (!previewAuth.onboardingCompleted) {
          return {
            ...EMPTY_STATE,
            signedIn: true,
            userId: previewAuth.userId,
            userName: previewAuth.name,
            userEmail: previewAuth.email,
            businesses: [],
            businessId: null,
            onboardingCompleted: false,
            tourCompleted: false,
            planSlug: "all_access_trial",
            subscriptionAccessActive: true,
            trialDaysLeft: 14,
            trialEnded: false,
          };
        }
        const shop = loadLocalPreviewShop();
        const taxWs = loadLocalTaxWorkspace(shop.businessId);
        const pack = getCountryPack(taxWs.profile.countryCode);
        const code = shop.currencyCode || pack.currencyCode || "USD";
        const tz = shop.timezone || pack.timezone || DEFAULT_BUSINESS_TIMEZONE;
        const previewTodayKey = dateInTimeZone(new Date(), tz);
        const samePreviewCashDay = !shop.cashDrawerDate || shop.cashDrawerDate === previewTodayKey;
        const countryIso =
          shop.countryIso ?? (taxWs.profile.countryCode === "XX" ? "" : taxWs.profile.countryCode);
        return {
          ...EMPTY_STATE,
          signedIn: true,
          userId: previewAuth.userId,
          businessId: shop.businessId,
          businessLogoUrl: shop.businessLogoUrl ?? null,
          businessRole: "owner",
          businesses: [
            {
              id: shop.businessId,
              name: shop.shopName || taxWs.profile.legalEntityName,
              role: "owner",
              logoUrl: shop.businessLogoUrl ?? null,
              currencyCode: code,
              currency: currencySymbol(code),
              businessType: (shop.businessType as BusinessTypeOption) || "Store or shop",
            },
          ],
          activeWarehouseId: null,
          defaultWarehouseId: "preview-wh-1",
          productWarehouseStock: {},
          userName: previewAuth.name,
          userEmail: previewAuth.email,
          userPhone: shop.userPhone,
          shopName: shop.shopName || taxWs.profile.legalEntityName,
          businessType: (shop.businessType as BusinessTypeOption) || "Store or shop",
          country: countryIso,
          timezone: tz,
          taxStatus: taxWs.profile.taxStatus,
          city: shop.city ?? "",
          address: taxWs.profile.registeredAddress || shop.address,
          tin: taxWs.profile.countryCode === "PH" ? taxWs.profile.tin : "",
          useRegisteredAddress: shop.useRegisteredAddress !== false,
          customAddress: shop.customAddress ?? "",
          receiptFooter: shop.receiptFooter ?? DEFAULT_RECEIPT_FOOTER_SUGGESTION,
          showVatOnReceipt: shop.showVatOnReceipt !== false,
          receiptMigrationDone: !!shop.receiptMigrationDone,
          receiptMigrationNoticePending: !!shop.receiptMigrationNoticePending,
          vatRegistered:
            taxWs.profile.countryCode === "PH" && taxWs.profile.taxStatus === "vat_registered",
          currency: currencySymbol(code),
          currencyCode: code,
          onboardingCompleted: true,
          tourCompleted: previewAuth.tourCompleted,
          planSlug: "all_access_trial",
          subscriptionAccessActive: true,
          trialDaysLeft: 14,
          trialEnded: false,
          accountantEmail: shop.accountantEmail,
          categories: (() => {
            const catMap = new Map<string, { id: string; name: string; count: number }>([
              ["preview-cat-1", { id: "preview-cat-1", name: "Coffee", count: 0 }],
              ["preview-cat-2", { id: "preview-cat-2", name: "Cafe", count: 0 }],
              ["preview-cat-3", { id: "preview-cat-3", name: "Bakery", count: 0 }],
            ]);
            for (const item of shop.items) {
              const catName = (item.category || "").trim();
              if (!catName) continue;
              const existingById = item.categoryId ? catMap.get(item.categoryId) : undefined;
              const existingByName = [...catMap.values()].find(
                (c) => c.name.toLowerCase() === catName.toLowerCase(),
              );
              const target = existingById ?? existingByName;
              if (target) {
                target.count += 1;
              } else {
                const cid =
                  item.categoryId ||
                  `preview-cat-${catName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                catMap.set(cid, { id: cid, name: catName, count: 1 });
              }
            }
            return [...catMap.values()].map((c, idx) => ({
              id: c.id,
              name: c.name,
              color: CAT_COLORS[idx % CAT_COLORS.length],
              count: c.count,
            }));
          })(),
          items: (() => {
            const activeShopItems = shop.items.filter((it) =>
              isActiveNonArchivedStatus((it as { status?: unknown }).status),
            );
            const normalizedTaxItems =
              taxWs.profile.countryCode === "PH" && taxWs.profile.taxStatus !== "vat_registered"
                ? activeShopItems.map((it) => ({
                    ...it,
                    taxRate: 0,
                    defaultTaxType: taxWs.profile.taxStatus === "exempt" ? "VAT_EXEMPT" : "NON_VAT",
                  }))
                : activeShopItems;
            return normalizedTaxItems.map((it) => {
              const ownIso = toIsoDateString(it.expirationDate);
              const activeBatchIso = (shop.batches ?? [])
                .filter(
                  (b) =>
                    b.productId === it.id &&
                    b.remainingQuantity > 0 &&
                    b.status !== "cleared" &&
                    b.status !== "depleted",
                )
                .map((b) => toIsoDateString(b.expiryDate))
                .filter((x): x is string => Boolean(x))
                .sort()[0];
              const effectiveIso = ownIso ?? activeBatchIso ?? null;
              return {
                ...it,
                trackSerials: Boolean(it.trackSerials),
                hasDedicatedBarcode: Boolean(String(it.barcode ?? "").trim()),
                ownExpiryDateIso: ownIso,
                expiryDateIso: effectiveIso,
                expiryDate: effectiveIso ? formatShortDate(effectiveIso) : undefined,
                consumptionMode: it.consumptionMode ?? "on_sale",
                hasVariants: Boolean(it.hasVariants || (it.variants && it.variants.length > 0)),
                variants: it.variants ?? [],
              };
            });
          })(),
          batches: (shop.batches ?? []).map((b) => {
            const linked = shop.items.find((it) => it.id === b.productId);
            return {
              id: b.id,
              productId: b.productId,
              productName: linked?.name ?? "Item",
              sellBy: linked?.sellBy ?? "pc",
              category: linked?.category ?? "General",
              warehouseId: b.warehouseId ?? "preview-wh-1",
              batchNumber: b.batchNumber,
              expiryDateIso: toIsoDateString(b.expiryDate) ?? b.expiryDate,
              quantity: Number(b.quantity ?? 0),
              remainingQuantity: Number(b.remainingQuantity ?? 0),
              status: b.status || "active",
            };
          }),
          serials: (shop.serials ?? []).map((s) => {
            const linked = shop.items.find((it) => it.id === s.productId);
            const sup = s.supplierId
              ? shop.suppliers.find((sp) => sp.id === s.supplierId)
              : undefined;
            const info = getSerialStatusInfo(s.status);
            return {
              id: s.id,
              productId: s.productId,
              itemName: linked?.name ?? "Item",
              sellBy: linked?.sellBy ?? "pc",
              serialNumber: s.serialNumber,
              status: info.status,
              statusLabel: info.label,
              supplierId: s.supplierId ?? null,
              supplierName: sup?.name ?? null,
              purchaseDateIso: toIsoDateString(s.purchaseDateIso),
              warrantyExpiryIso: toIsoDateString(s.warrantyExpiryIso),
              notes: s.notes ?? null,
              warehouseId: s.warehouseId ?? "preview-wh-1",
              createdAtIso: s.createdAtIso ?? null,
            };
          }),
          recipes: (shop.recipes ?? []).map((rec) => ({
            ...rec,
            consumptionMode: rec.consumptionMode ?? "on_sale",
          })),
          unitConversions: shop.unitConversions ?? [],
          customers: shop.customers,
          suppliers: shop.suppliers,
          purchaseOrders: (shop.purchaseOrders ?? []).map((po) => {
            const sup = shop.suppliers.find((s) => s.id === po.supplierId);
            const rawStatus = normalizePoStatus(po.rawStatus);
            return {
              ...po,
              rawStatus,
              status:
                rawStatus === "received" || rawStatus === "closed" ? "Received" : "On the way",
              supplierPhone: sup?.phone || undefined,
              supplierEmail: sup?.email || undefined,
              supplierContact: sup?.contact || undefined,
              supplierAddress: sup?.address || undefined,
            };
          }),
          bills: shop.bills ?? [],
          expenses: shop.expenses ?? [],
          invoices: reconcileQuotationInvoiceLinks(
            (shop.invoices ?? []).map((inv) => {
              const rawLines: InvoiceLineItem[] = (inv.items ?? []).map((line, idx) => ({
                id: line.id ?? `inv-line-${idx}`,
                productId: line.productId ?? null,
                name: line.name,
                qty: Number(line.qty ?? 1),
                price: Number(line.price ?? 0),
                lineTotal:
                  line.lineTotal !== undefined
                    ? Number(line.lineTotal)
                    : computeInvoiceLineTotal(Number(line.qty ?? 1), Number(line.price ?? 0)),
                unit: line.unit,
                sku: line.sku,
                isCustom: line.isCustom ?? !line.productId,
                stockDeducted: line.stockDeducted,
              }));
              const previewMeta = {
                v: 1 as const,
                documentKind:
                  inv.status === "Quotation" || isQuotationDocumentNumber(inv.invoiceNumber)
                    ? ("quotation" as const)
                    : ("invoice" as const),
                quotationStatus: inv.quotationStatus ?? null,
                acceptedAt: inv.acceptedAt ?? null,
                sourceQuotationId: inv.sourceQuotationId ?? null,
                sourceQuotationNumber: inv.sourceQuotationNumber ?? null,
                convertedInvoiceId: inv.convertedInvoiceId ?? null,
                convertedInvoiceNumber: inv.convertedInvoiceNumber ?? null,
                convertedAt: inv.convertedAt ?? null,
                paymentMethod: inv.paymentMethod ?? null,
                paidAt: inv.paidAt ?? null,
                voidedAt: inv.voidedAt ?? null,
                voidReason: inv.voidReason ?? null,
              };
              const status = resolveInvoiceLifecycleStatus({
                invoiceNumber: inv.invoiceNumber,
                rawStatus: inv.status,
                paid: inv.paid ?? 0,
                total: inv.amount,
                dueDate: inv.dueDate && inv.dueDate !== "—" ? inv.dueDate : null,
                meta: previewMeta,
              });
              const isQuote = status === "Quotation";
              const legacy = isQuote
                ? detectLegacyQuotationContamination({
                    invoiceNumber: inv.invoiceNumber,
                    rawStatus: inv.status,
                    paid: inv.paid ?? 0,
                    paymentMethod: inv.paymentMethod ?? null,
                    meta: previewMeta,
                    items: rawLines,
                  })
                : null;
              const normalizedItems = isQuote
                ? rawLines.map((line) => ({ ...line, stockDeducted: false }))
                : rawLines;
              return {
                ...inv,
                status,
                quotationStatus: isQuote
                  ? resolveQuotationApprovalStatus({ rawStatus: inv.status, meta: previewMeta })
                  : null,
                acceptedAt: isQuote ? (inv.acceptedAt ?? null) : null,
                paid: isQuote ? 0 : inv.paid,
                paymentMethod: isQuote ? null : (inv.paymentMethod ?? null),
                paidAt: isQuote ? null : (inv.paidAt ?? null),
                legacyContaminated: Boolean(legacy?.isContaminated),
                legacyHasPayment: Boolean(legacy?.hasPayment),
                legacyHasStockDeduction: Boolean(legacy?.hasStockDeduction),
                legacyPaidAmount: legacy?.legacyPaidAmount ?? 0,
                legacyPaymentMethod: legacy?.legacyPaymentMethod ?? null,
                voidReason: inv.voidReason ?? null,
                voidedAt: inv.voidedAt ?? null,
                note: inv.note ?? null,
                items: normalizedItems,
              };
            }),
          ),
          paymentMethods: mergeShopPaymentMethods(shop.customPaymentMethods),
          cashDrawerOpen: Boolean(shop.cashDrawerOpen),
          activeRegisterId: shop.cashDrawerOpen ? "preview-reg-1" : null,
          cashRegisters: [
            {
              id: "preview-reg-1",
              name: "Main till",
              status: shop.cashDrawerOpen ? "open" : "closed",
              openedAt: (shop as Record<string, any>).cashDrawerOpenedAt ?? null,
              openingCash: Number(shop.openingCash ?? 0),
              machineIdNo: (shop as Record<string, any>).previewRegisterMeta?.machineIdNo ?? null,
              serialNumber: (shop as Record<string, any>).previewRegisterMeta?.serialNumber ?? null,
              posPtuNo: (shop as Record<string, any>).previewRegisterMeta?.posPtuNo ?? null,
            },
          ],
          openingCash: Number(shop.openingCash ?? 0),
          cashAddedToday: samePreviewCashDay ? Number(shop.cashAddedToday ?? 0) : 0,
          cashRemovedToday: samePreviewCashDay ? Number(shop.cashRemovedToday ?? 0) : 0,
          cashDrawerDate: previewTodayKey,
          lastGrandTotal: Number(
            shop.lastGrandTotal ??
              shop.sales
                .filter((s) => s.status !== "Refunded")
                .reduce((sum, s) => sum + Number(s.total ?? 0), 0),
          ),
          xReadings: Array.isArray(shop.xReadings) ? shop.xReadings : [],
          zReadings: Array.isArray(shop.zReadings) ? shop.zReadings : [],
          sales: shop.sales.map((s) => ({
            ...s,
            timeLabel: formatBusinessRelativeDateLabel(s.createdAt, {
              timeZone: tz,
              todayKey: previewTodayKey,
            }),
            receiptSnapshot: parseReceiptPresentationSnapshot(s.receiptSnapshot),
          })),
          stockMovements: (() => {
            const previewLookup = buildAccountNameLookup({
              currentUser: {
                userId: PREVIEW_AUTH_USER.id,
                fullName: PREVIEW_AUTH_USER.name,
                email: PREVIEW_AUTH_USER.email,
              },
            });
            return (shop.stockMovements ?? []).map((m) => ({
              ...m,
              referenceType: m.referenceType ?? null,
              warehouseId: m.warehouseId ?? null,
              createdById: m.createdById ?? null,
              initiatedBy:
                m.initiatedBy?.trim() || resolveMovementInitiatedBy(m.createdById, previewLookup),
            }));
          })(),
          branches: [
            {
              id: "preview-wh-1",
              name: "Main Store",
              address: taxWs.profile.registeredAddress || shop.address,
              salesToday: shop.sales
                .filter(
                  (s) => s.status !== "Refunded" && isoDateKey(s.createdAt, tz) === previewTodayKey,
                )
                .reduce((sum, s) => sum + s.total, 0),
              isCurrent: true,
            },
          ],
          weeklySales: computeWeeklySalesSeries(shop.sales, {
            todayKey: previewTodayKey,
            timeZone: tz,
          }).map(({ day, amount }) => ({ day, amount })),
          staff: (() => {
            const credByEmp = new Map(
              (shop.staffPinCredentials ?? []).map((c) => [c.employeeId, c]),
            );
            const previewLogs = shop.attendanceLogs ?? [];
            const previewBreakPolicy = normalizeAttendanceBreakPolicy(shop.attendancePolicy);
            const nowMs = Date.now();
            return (shop.staff ?? []).map((st) => {
              const cred = credByEmp.get(st.id);
              const otConfig = normalizeStaffOvertimeConfig(st);
              const payDefaults = normalizeStaffRecurringPayConfig(st);
              const media = normalizeStaffProfileMedia(st);
              const activeOpenShift = previewLogs.find(
                (a) =>
                  a.employeeId === st.id &&
                  Boolean(a.timeIn) &&
                  !a.timeOut &&
                  !isShiftStaleOpen(a, nowMs, tz),
              );
              const computedHours =
                previewLogs.length > 0
                  ? computePeriodHoursForEmployee(st.id, previewLogs, nowMs, {
                      timeZone: tz,
                      breakPolicy: previewBreakPolicy,
                    })
                  : st.hoursThisPeriod;
              return {
                ...st,
                ...otConfig,
                ...payDefaults,
                ...media,
                employeeCode: normalizeEmployeeId(st.employeeCode),
                status: activeOpenShift
                  ? ("On shift" as const)
                  : previewLogs.some((a) => a.employeeId === st.id)
                    ? ("Off today" as const)
                    : st.status,
                hoursThisPeriod: computedHours,
                hasPin: Boolean(cred),
                pinUpdatedAt: cred?.updatedAt ?? null,
              };
            });
          })(),
          attendanceLogs: shop.attendanceLogs ?? [],
          attendancePolicy: normalizeAttendanceBreakPolicy(shop.attendancePolicy),
          payslipAdjustments: (() => {
            const rawMap = shop.payslipAdjustments ?? {};
            const normalized: Record<string, PayslipPeriodAdjustment> = {};
            for (const [key, val] of Object.entries(rawMap)) {
              if (!key || !val || typeof val !== "object") continue;
              const clean = normalizePayslipPeriodAdjustment(val);
              if (!isPayslipPeriodAdjustmentEmpty(clean)) {
                normalized[key] = clean;
              }
            }
            return normalized;
          })(),
          payrollPayouts: (shop.payrollPayouts ?? [])
            .map((p) => normalizePayrollPayoutRecord(p))
            .filter((p): p is PayrollPayoutRecord => Boolean(p))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          statutoryConfigs: (() => {
            const rawMap = shop.statutoryConfigs ?? {};
            const normalized: Record<string, StaffStatutoryConfig> = {};
            for (const [empId, cfg] of Object.entries(rawMap)) {
              if (!empId || !cfg || typeof cfg !== "object") continue;
              normalized[empId] = normalizeStaffStatutoryConfig(cfg);
            }
            return normalized;
          })(),
          activePosCashier: loadActivePosCashier(shop.businessId),
          discountLimitPercent: 20,
          cart: localCart,
          activeDiscount: localDiscount,
        };
      }
      const uid = authUser!.id;
      const offlineSnap = await loadOfflineWorkspaceSnapshot(uid, selectedBusinessId);
      if (!isNavigatorOnline()) {
        if (offlineSnap?.shopState) {
          setOfflineLastSyncedAt(offlineSnap.syncedAt);
          return {
            ...EMPTY_STATE,
            ...(offlineSnap.shopState as ShopState),
            statutoryConfigs: (offlineSnap.shopState as ShopState).statutoryConfigs ?? {},
            cart: localCart,
            activeDiscount: localDiscount,
          };
        }
      }
      try {
        const [{ data: profile }, { data: memberships }] = await withOfflineTimeout(
          Promise.all([
            db.from("profiles").select("*").eq("id", uid).maybeSingle(),
            db
              .from("user_businesses")
              .select("id, role, business_id, businesses(*)")
              .eq("user_id", uid)
              .eq("status", "active"),
          ]),
          6500,
          "Profile fetch timed out",
        );

        const memberList = ((memberships ?? []) as any[]).filter(
          (m) => m.businesses?.id && m.businesses?.status !== "deactivated",
        );
        const businessesList: ShopBusinessSummary[] = memberList.map((m) => {
          const b = m.businesses as Row;
          const rawLogo = typeof b.logo_url === "string" ? b.logo_url.trim() : "";
          const cleanLogo = extractBucketObjectPath(rawLogo) ?? (rawLogo || null);
          const code = String(b.currency ?? "PHP");
          return {
            id: String(b.id),
            name: String(b.name ?? "My shop"),
            role: (m.role as AppRole) ?? "employee",
            logoUrl: cleanLogo,
            currencyCode: code,
            currency: currencySymbol(code),
            businessType: mapBusinessTypeToLabel(String(b.type ?? "")),
          };
        });

        const activeMember =
          memberList.find((m) => m.business_id === selectedBusinessId) ?? memberList[0] ?? null;
        const business = activeMember?.businesses as Row | null;
        const businessId = (business?.id as string | undefined) ?? null;

        if (businessId && selectedBusinessId && selectedBusinessId !== businessId) {
          try {
            window.localStorage.setItem(BUSINESS_STORAGE_KEY, businessId);
            window.localStorage.removeItem(WAREHOUSE_STORAGE_KEY);
          } catch {
            // ignore
          }
        }

        if (!businessId) {
          return {
            ...EMPTY_STATE,
            signedIn: true,
            userId: uid,
            userName: String(profile?.full_name ?? authUser?.name ?? ""),
            userEmail: String(profile?.email ?? authUser?.email ?? ""),
            businesses: businessesList,
            subscriptionAccessActive: true,
            onboardingCompleted: false,
          };
        }

        const [
          complianceRes,
          taxProfileRes,
          settingsRes,
          onboardingRes,
          subRes,
          plansRes,
          warehousesRes,
          categoriesRes,
          unitsRes,
          productsRes,
          balancesRes,
          bundlesRes,
          serialsRes,
          batchesRes,
          customersRes,
          arRes,
          suppliersRes,
          poRes,
          poItemsRes,
          apRes,
          invoicesRes,
          salesRes,
          saleItemsRes,
          salePaymentsRes,
          heldRes,
          employeesRes,
          attendanceRes,
          payrollRes,
          expensesRes,
          notificationsRes,
          auditRes,
          stockMovementsRes,
          connectionsRes,
          registersRes,
          cashTxnRes,
          xReadingsRes,
          zReadingsRes,
          addonGroups,
          addonLinks,
          offlineQueue,
          taxSnapshotsRes,
          variantsRes,
          unitConversionsRes,
          accountDirectoryRes,
          staffPinStatusesRes,
        ] = await withOfflineTimeout(
          Promise.all([
            db.from("business_compliance").select("*").eq("business_id", businessId).maybeSingle(),
            Promise.resolve(
              db
                .from(TAX_TABLES.businessTaxProfiles)
                .select("country_code, tax_status, eis_config, updated_at")
                .eq("business_id", businessId)
                .maybeSingle(),
            ).catch(() => ({ data: null })),
            db.from("business_settings").select("*").eq("business_id", businessId).maybeSingle(),
            db.from("business_onboarding").select("*").eq("business_id", businessId).maybeSingle(),
            db.from("subscriptions").select("*").eq("business_id", businessId).maybeSingle(),
            db.from("subscription_plans").select("*").eq("status", "active").order("sort_order"),
            db
              .from("warehouses")
              .select("*")
              .eq("business_id", businessId)
              .or(ACTIVE_WAREHOUSE_FILTER)
              .order("created_at"),
            db.from("categories").select("*").eq("business_id", businessId).order("name"),
            db.from("units_of_measure").select("*").eq("business_id", businessId).order("name"),
            fetchAllQueryRows<Row>(
              (from, to) =>
                db
                  .from("products")
                  .select("*")
                  .eq("business_id", businessId)
                  .or(ACTIVE_NON_ARCHIVED_FILTER)
                  .order("name")
                  .order("id")
                  .range(from, to),
              { chunkSize: 500 },
            ).then((data) => ({ data })),
            fetchAllQueryRows<Row>(
              (from, to) =>
                db
                  .from("inventory_balances")
                  .select("*")
                  .eq("business_id", businessId)
                  .order("id")
                  .range(from, to),
              { chunkSize: 500 },
            ).then((data) => ({ data })),
            db.from("bundle_components").select("*").eq("business_id", businessId),
            db
              .from("serial_numbers")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(1000),
            db.from("batches").select("*").eq("business_id", businessId).order("expiry_date"),
            db.from("customers").select("*").eq("business_id", businessId).order("name"),
            db.from("accounts_receivable").select("*").eq("business_id", businessId),
            db.from("suppliers").select("*").eq("business_id", businessId).order("name"),
            db
              .from("purchase_orders")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(100),
            db.from("purchase_order_items").select("*").eq("business_id", businessId),
            db.from("accounts_payable").select("*").eq("business_id", businessId).order("due_date"),
            db
              .from("invoices")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(100),
            db
              .from("sales")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(500),
            db
              .from("sale_items")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(500),
            Promise.resolve(
              db
                .from("sale_payments")
                .select("sale_id,method,amount,reference,is_refund")
                .eq("business_id", businessId)
                .eq("is_refund", false)
                .order("created_at", { ascending: true })
                .limit(1500),
            ).catch(() => ({ data: [] })),
            db
              .from("held_orders")
              .select("*")
              .eq("business_id", businessId)
              .eq("status", "held")
              .order("created_at", { ascending: false }),
            db.from("employees").select("*").eq("business_id", businessId).order("full_name"),
            db
              .from("attendance")
              .select("*")
              .eq("business_id", businessId)
              .gte("work_date", new Date(Date.now() - 16 * 86400000).toISOString().slice(0, 10))
              .order("time_in", { ascending: false }),
            db
              .from("payroll")
              .select("*")
              .eq("business_id", businessId)
              .order("period_end", { ascending: false })
              .limit(100),
            db
              .from("expenses")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(150),
            db
              .from("notifications")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(60),
            db
              .from("audit_logs")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(100),
            db
              .from("inventory_movements")
              .select("*")
              .eq("business_id", businessId)
              .order("created_at", { ascending: false })
              .limit(200),
            db.from("commerce_connections").select("*").eq("business_id", businessId),
            db
              .from("cash_registers")
              .select("*")
              .eq("business_id", businessId)
              .order("opened_at", { ascending: false })
              .limit(20),
            db
              .from("cash_transactions")
              .select("*")
              .eq("business_id", businessId)
              .gte(
                "transaction_date",
                addCalendarDays(dateInTimeZone(new Date(), DEFAULT_BUSINESS_TIMEZONE), -1),
              ),
            Promise.resolve(
              db
                .from(POS_READING_TABLES.xReadings)
                .select("*")
                .eq("business_id", businessId)
                .order("created_at", { ascending: false })
                .limit(100),
            ).catch(() => ({ data: [] })),
            db
              .from("z_readings")
              .select("*")
              .eq("business_id", businessId)
              .order("reading_date", { ascending: false })
              .limit(100),
            fetchAddonGroups(businessId).catch(() => []),
            fetchAddonLinks(businessId).catch(() => ({}) as Record<string, string[]>),
            listOfflineSales(businessId).catch(() => []),
            Promise.resolve(
              db
                .from(TAX_TABLES.documentTaxSnapshots)
                .select("document_id, inputs_json")
                .eq("business_id", businessId)
                .in("document_type", ["sale", "pos_sale"])
                .order("computed_at", { ascending: false })
                .limit(500),
            ).catch(() => ({ data: [] })),
            fetchAllQueryRows<Row>(
              (from, to) =>
                db
                  .from("product_variants")
                  .select("*")
                  .eq("business_id", businessId)
                  .or(ACTIVE_NON_ARCHIVED_FILTER)
                  .order("name")
                  .order("id")
                  .range(from, to),
              { chunkSize: 500 },
            )
              .then((data) => ({ data }))
              .catch(() => ({ data: [] as Row[] })),
            db.from("unit_conversions").select("*").eq("business_id", businessId),
            Promise.resolve(listBusinessAccountDirectory({ data: { businessId } })).catch(() => []),
            Promise.resolve(callRpc("get_staff_pin_statuses", { _business_id: businessId }))
              .then(async (res) => {
                if (!res.error) return res;
                if (isMissingStaffPinBackendError(res.error)) {
                  const rows = await getStaffPinStatusesFallback({ data: { businessId } });
                  return { data: rows, error: null };
                }
                return {
                  data: [] as Array<{
                    employee_id: string;
                    has_pin: boolean;
                    updated_at: string | null;
                  }>,
                };
              })
              .catch(async () => {
                try {
                  const rows = await getStaffPinStatusesFallback({ data: { businessId } });
                  return { data: rows, error: null };
                } catch {
                  return {
                    data: [] as Array<{
                      employee_id: string;
                      has_pin: boolean;
                      updated_at: string | null;
                    }>,
                  };
                }
              }),
          ]),
          8000,
          "Workspace fetch timed out",
        );

        const compliance = (complianceRes.data ?? null) as Row | null;
        const taxProfileRow = (taxProfileRes?.data ?? null) as Row | null;
        const settings = (settingsRes.data ?? null) as Row | null;
        const onboarding = (onboardingRes.data ?? null) as Row | null;
        const extra = (settings?.extra as Record<string, any>) ?? {};

        const resolvedCountry = String(
          business?.country ?? taxProfileRow?.country_code ?? compliance?.jurisdiction ?? "",
        );
        const resolvedPackCode = resolvedCountry
          ? resolvePackCountryCode(resolvedCountry)
          : resolvePackCountryCode(String(compliance?.jurisdiction ?? "PH"));
        const resolvedPack = getCountryPack(resolvedPackCode);
        const resolvedCurrencyCode = String(
          business?.currency ?? compliance?.base_currency ?? resolvedPack.currencyCode,
        );
        const resolvedTimezone = String(
          business?.timezone ?? compliance?.timezone ?? resolvedPack.timezone,
        );
        const resolvedTaxStatus: TaxStatus | "" =
          taxProfileRow || compliance
            ? reconcileTaxStatusWithCompliance({
                countryCode: resolvedPackCode,
                profileRow: taxProfileRow,
                complianceRow: compliance,
              })
            : "";
        const resolvedVatRegistered =
          resolvedPackCode === "PH"
            ? resolvedTaxStatus === "vat_registered"
            : !!compliance?.is_vat_registered;
        const forceNonVatItems = resolvedPackCode === "PH" && !resolvedVatRegistered;

        const sub = (subRes.data ?? null) as Row | null;
        const plans = (plansRes.data ?? []) as Row[];
        const subPlan = plans.find((p) => p.id === sub?.plan_id);
        const warehouses = (warehousesRes.data ?? []) as Row[];
        const defaultWarehouseId = pickDefaultWarehouseId(warehouses);
        // Single-location model: always aggregate across any residual balance rows (activeWhId = null)
        // while targeting the single primary location for all writes.
        const activeWhId: string | null = null;
        const currentWarehouse =
          (defaultWarehouseId
            ? warehouses.find((w) => String(w.id) === defaultWarehouseId)
            : undefined) ??
          warehouses[0] ??
          null;

        const balanceRows = (balancesRes.data ?? []) as Row[];
        const productRows = (productsRes.data ?? []) as Row[];
        const variantRows = (variantsRes?.data ?? []) as Row[];

        // Pre-compute balances and verify whether any 0-quantity balance rows on legacy positive-stock
        // items actually have reducing or count movements behind them.
        const preResolution = resolveWarehouseStockMaps({
          balances: balanceRows,
          warehouses,
          activeWarehouseId: activeWhId,
        });
        const zeroBalanceProductIds = new Set<string>();
        for (const b of balanceRows) {
          if (!b.product_id) continue;
          if (Number(b.quantity ?? 0) === 0) {
            zeroBalanceProductIds.add(String(b.product_id));
          }
        }
        const candidateMovementProductIds = new Set<string>();
        for (const p of productRows) {
          const pid = String(p.id);
          if (Number(p.stock ?? 0) > 0 && zeroBalanceProductIds.has(pid)) {
            candidateMovementProductIds.add(pid);
          }
        }
        for (const v of variantRows) {
          const pid = String(v.product_id);
          if (Number(v.stock ?? 0) > 0 && zeroBalanceProductIds.has(pid)) {
            candidateMovementProductIds.add(pid);
          }
        }

        let verificationMovements: Row[] = [];
        if (candidateMovementProductIds.size > 0) {
          const pidList = Array.from(candidateMovementProductIds);
          const chunks: string[][] = [];
          for (let i = 0; i < pidList.length; i += 100) {
            chunks.push(pidList.slice(i, i + 100));
          }
          const chunkResults = await Promise.all(
            chunks.map((chunk) =>
              db
                .from("inventory_movements")
                .select(
                  "product_id,variant_id,warehouse_id,type,quantity,base_quantity,reference_type",
                )
                .eq("business_id", businessId)
                .in("product_id", chunk),
            ),
          );
          verificationMovements = chunkResults.flatMap((res) => (res.data ?? []) as Row[]);
        }

        const stockResolution =
          verificationMovements.length > 0
            ? resolveWarehouseStockMaps({
                balances: balanceRows,
                warehouses,
                activeWarehouseId: activeWhId,
                movements: verificationMovements,
              })
            : preResolution;

        const productWarehouseStock: Record<string, Record<string, number>> = {};
        for (const p of productRows) {
          const pid = String(p.id);
          const breakdown = stockResolution.getProductWarehouseBreakdown(pid);
          if (breakdown.size > 0) {
            productWarehouseStock[pid] = Object.fromEntries(breakdown.entries());
          }
        }

        // Batches earliest expiry per product + normalized batch list
        const batchExpiryIsoMap = new Map<string, string>();
        const batchRows = (batchesRes.data ?? []) as Row[];
        for (const batch of batchRows) {
          const statusStr = String(batch.status ?? "active").toLowerCase();
          if (
            statusStr !== "cleared" &&
            statusStr !== "depleted" &&
            Number(batch.remaining_quantity ?? 0) > 0 &&
            batch.expiry_date
          ) {
            const pid = String(batch.product_id);
            const iso = toIsoDateString(String(batch.expiry_date));
            if (iso && !batchExpiryIsoMap.has(pid)) {
              batchExpiryIsoMap.set(pid, iso);
            }
          }
        }

        const variantsById = new Map<string, Row>();
        const variantsByProduct = new Map<string, BomItemVariant[]>();
        for (const v of variantRows) {
          const vid = String(v.id);
          const pid = String(v.product_id);
          variantsById.set(vid, v);
          const list = variantsByProduct.get(pid) ?? [];
          list.push({
            id: vid,
            name: String(v.name),
            sku: v.sku ? String(v.sku) : undefined,
            cost: Number(v.cost_price ?? 0),
            stock: stockResolution.getVariantStock(vid, v.stock),
          });
          variantsByProduct.set(pid, list);
        }

        const unitConversions: UnitConversionRule[] = (
          (unitConversionsRes?.data ?? []) as Row[]
        ).map((u) => ({
          id: u.id ? String(u.id) : undefined,
          product_id: u.product_id ? String(u.product_id) : null,
          variant_id: u.variant_id ? String(u.variant_id) : null,
          from_unit: String(u.from_unit),
          to_unit: String(u.to_unit),
          factor: Number(u.factor ?? 1),
        }));

        const categoryRows = (categoriesRes.data ?? []) as Row[];
        const catById = new Map<string, string>(
          categoryRows.map((c) => [String(c.id), String(c.name)]),
        );
        const addonGroupById = new Map(addonGroups.map((g) => [g.id, g]));

        const productById = new Map<string, Row>(productRows.map((p) => [String(p.id), p]));

        const items: ShopItem[] = productRows.map((p, idx) => {
          const pid = String(p.id);
          const catName =
            (p.category_id ? catById.get(String(p.category_id)) : undefined) ?? "General";
          const linkedGroupIds = addonLinks[pid] ?? [];
          const optionGroups: ShopItemOptionGroup[] = linkedGroupIds
            .map((gid) => addonGroupById.get(gid))
            .filter((g): g is NonNullable<typeof g> => !!g)
            .map((g) => ({
              id: g.id,
              name: g.name,
              required: g.rule === "pick1_required",
              choices: g.options.map((o) => ({
                id: o.id ?? o.key,
                label: o.name,
                priceDelta: Number(o.extra_price ?? 0),
              })),
            }));
          const itemVariants = variantsByProduct.get(pid) ?? [];

          return {
            id: pid,
            name: String(p.name),
            category: catName,
            categoryId: p.category_id ? String(p.category_id) : null,
            sellBy: String(p.unit || "pc"),
            price: Number(p.selling_price ?? 0),
            cost: Number(p.average_cost ?? p.cost_price ?? 0),
            stock: stockResolution.getProductStock(pid, p.stock),
            lowStockAlert: Number(p.reorder_level ?? p.min_stock ?? 0),
            barcode: String(p.barcode ?? p.sku ?? ""),
            hasDedicatedBarcode: Boolean(String(p.barcode ?? "").trim()),
            sku: String(p.sku ?? ""),
            imageUrl: p.image_url ? String(p.image_url) : null,
            expiryDate: p.expiration_date
              ? formatShortDate(String(p.expiration_date))
              : batchExpiryIsoMap.has(pid)
                ? formatShortDate(batchExpiryIsoMap.get(pid)!)
                : undefined,
            expiryDateIso: p.expiration_date
              ? toIsoDateString(String(p.expiration_date))
              : (batchExpiryIsoMap.get(pid) ?? null),
            ownExpiryDateIso: p.expiration_date ? toIsoDateString(String(p.expiration_date)) : null,
            trackSerials: !!p.track_serial,
            trackStock: p.track_stock !== false,
            isIngredientOnly: p.inventory_model === "raw_material" || p.is_sellable === false,
            sellOnline: p.is_sellable !== false,
            consumptionMode: p.consumption_mode === "on_production" ? "on_production" : "on_sale",
            hasVariants: Boolean(p.has_variants || itemVariants.length > 0),
            variants: itemVariants,
            taxRate: forceNonVatItems ? 0 : p.tax_rate != null ? Number(p.tax_rate) : null,
            defaultTaxType: forceNonVatItems
              ? resolvedTaxStatus === "exempt"
                ? "VAT_EXEMPT"
                : "NON_VAT"
              : p.default_tax_type
                ? String(p.default_tax_type)
                : null,
            tone: TONES[idx % TONES.length],
            optionGroups: optionGroups.length > 0 ? optionGroups : undefined,
          };
        });

        const categories = categoryRows.map((c, idx) => {
          const cid = String(c.id);
          const count = productRows.filter((p) => String(p.category_id ?? "") === cid).length;
          return {
            id: cid,
            name: String(c.name),
            color: CAT_COLORS[idx % CAT_COLORS.length],
            count,
          };
        });

        const units: UnitWay[] = ((unitsRes.data ?? []) as Row[]).map((u) => ({
          id: String(u.id),
          name: String(u.name),
          short: String(u.code),
          example: u.is_base ? `Base ${u.category} unit` : `${u.category} unit`,
        }));

        // Bundle recipes
        const bundleRows = (bundlesRes.data ?? []) as Row[];
        const bundlesByProduct = new Map<string, Row[]>();
        for (const b of bundleRows) {
          const key = String(b.bundle_product_id);
          const arr = bundlesByProduct.get(key) ?? [];
          arr.push(b);
          bundlesByProduct.set(key, arr);
        }
        const batches: ShopBatch[] = batchRows
          .map((b) => {
            const pid = String(b.product_id ?? "");
            const prod = productById.get(pid);
            const catName =
              (prod?.category_id ? catById.get(String(prod.category_id)) : undefined) ?? "General";
            const expiryIso = toIsoDateString(b.expiry_date ? String(b.expiry_date) : null);
            if (!expiryIso) return null;
            return {
              id: String(b.id),
              productId: pid,
              productName: String(prod?.name ?? "Item"),
              sellBy: String(prod?.unit ?? "pc"),
              category: catName,
              warehouseId: b.warehouse_id ? String(b.warehouse_id) : null,
              batchNumber: String(b.batch_number ?? b.lot_number ?? "LOT"),
              expiryDateIso: expiryIso,
              quantity: Number(b.quantity ?? b.remaining_quantity ?? 0),
              remainingQuantity: Number(b.remaining_quantity ?? 0),
              status: String(b.status ?? "active"),
            };
          })
          .filter((b): b is ShopBatch => b !== null);

        const recipes: ShopRecipe[] = Array.from(bundlesByProduct.entries()).map(
          ([bundlePid, rows]) => {
            const parent = productById.get(bundlePid);
            const ingredients: RecipeIngredient[] = rows.map((r) => {
              const comp = productById.get(String(r.component_product_id));
              const variantId = r.variant_id ? String(r.variant_id) : null;
              const variant = variantId ? variantsById.get(variantId) : undefined;
              const qtyVal = Number(r.entered_quantity ?? r.quantity ?? 0);
              const unitStr = String(r.entered_unit ?? comp?.unit ?? "");
              const stockQtyVal = Number(r.quantity ?? 0);
              const unitCostVal = Number(
                r.unit_cost ??
                  (variant && Number(variant.cost_price ?? 0) > 0
                    ? variant.cost_price
                    : undefined) ??
                  comp?.average_cost ??
                  comp?.cost_price ??
                  0,
              );
              return {
                id: String(r.id),
                componentProductId: String(r.component_product_id),
                variantId,
                variantName: variant ? String(variant.name) : null,
                name: String(comp?.name ?? "Ingredient"),
                qty: `${qtyVal}${unitStr ? ` ${unitStr}` : ""}`,
                numericQty: qtyVal,
                unit: unitStr,
                stockQty: stockQtyVal,
                unitCost: unitCostVal,
                cost: roundMoney2(unitCostVal * stockQtyVal),
              };
            });
            return {
              id: `rec-${bundlePid}`,
              productId: bundlePid,
              name: String(parent?.name ?? "Recipe"),
              sellingPrice: Number(parent?.selling_price ?? 0),
              consumptionMode:
                parent?.consumption_mode === "on_production" ? "on_production" : "on_sale",
              totalCost: roundMoney2(ingredients.reduce((sum, ing) => sum + ing.cost, 0)),
              ingredients,
            };
          },
        );

        const supplierNameLookup = new Map<string, string>(
          ((suppliersRes.data ?? []) as Row[]).map((sup) => [
            String(sup.id),
            String(sup.name ?? ""),
          ]),
        );

        const serials: SerialEntry[] = ((serialsRes.data ?? []) as Row[]).map((s) => {
          const prod = productById.get(String(s.product_id));
          const info = getSerialStatusInfo(s.status ? String(s.status) : "in_stock");
          const supId = s.supplier_id ? String(s.supplier_id) : null;
          return {
            id: String(s.id),
            productId: String(s.product_id),
            itemName: String(prod?.name ?? "Item"),
            sellBy: String(prod?.unit ?? "pc"),
            serialNumber: String(s.serial_number),
            status: info.status,
            statusLabel: info.label,
            supplierId: supId,
            supplierName: supId ? (supplierNameLookup.get(supId) ?? null) : null,
            purchaseDateIso: toIsoDateString(s.purchase_date ? String(s.purchase_date) : null),
            warrantyExpiryIso: toIsoDateString(
              s.warranty_expiry ? String(s.warranty_expiry) : null,
            ),
            notes: s.notes ? String(s.notes) : null,
            warehouseId: s.warehouse_id ? String(s.warehouse_id) : null,
            createdAtIso: s.created_at ? String(s.created_at) : null,
          };
        });
        const serialNumberById = new Map<string, string>();
        for (const s of serials) {
          if (s.id && s.serialNumber) {
            serialNumberById.set(s.id, s.serialNumber);
          }
        }

        // Customers & overdue AR calculation
        const arRows = (arRes.data ?? []) as Row[];
        const nowMs = Date.now();
        const customers: ShopCustomer[] = ((customersRes.data ?? []) as Row[])
          .filter((c) => !c.is_walk_in)
          .map((c) => {
            const cid = String(c.id);
            const openAr = arRows.filter(
              (r) =>
                String(r.customer_id ?? "") === cid &&
                r.status !== "paid" &&
                Number(r.amount) > Number(r.paid ?? 0),
            );
            const arOwed = openAr.reduce(
              (s, r) => s + Math.max(0, Number(r.amount) - Number(r.paid ?? 0)),
              0,
            );
            const balanceOwed = Math.max(Number(c.balance ?? 0), arOwed);
            let maxDays = 0;
            for (const r of openAr) {
              if (r.due_date) {
                const diff = Math.floor(
                  (nowMs - new Date(String(r.due_date)).getTime()) / 86400000,
                );
                if (diff > maxDays) maxDays = diff;
              }
            }
            return {
              id: cid,
              name: String(c.name),
              phone: String(c.phone ?? ""),
              email: String(c.email ?? ""),
              notes: c.notes ? String(c.notes) : undefined,
              lastVisit: formatShortDate(
                c.updated_at ? String(c.updated_at) : String(c.created_at),
              ),
              balanceOwed,
              daysOverdue: maxDays,
              tin: c.tax_id ? String(c.tax_id) : undefined,
              address: c.address ? String(c.address) : undefined,
              isWithholdingAgent: !!c.is_withholding_agent,
              defaultCwtAtc: c.default_cwt_atc ? String(c.default_cwt_atc) : null,
            };
          });

        const supplierRows = (suppliersRes.data ?? []) as Row[];
        const supById = new Map<string, Row>(supplierRows.map((s) => [String(s.id), s]));
        const poRows = (poRes.data ?? []) as Row[];
        const poItemRows = (poItemsRes.data ?? []) as Row[];

        const suppliers: ShopSupplier[] = supplierRows.map((s) => {
          const sid = String(s.id);
          const latestPo = poRows.find((p) => String(p.supplier_id ?? "") === sid);
          return {
            id: sid,
            name: String(s.name),
            contact: String(s.contact_person ?? ""),
            phone: String(s.phone ?? ""),
            email: s.email ? String(s.email) : undefined,
            balanceOwed: Number(s.balance ?? 0),
            lastOrder: latestPo ? formatShortDate(String(latestPo.order_date)) : "No orders yet",
            tin: s.tax_number ? String(s.tax_number) : undefined,
            address: s.address ? String(s.address) : undefined,
            vatRegistered: s.vat_registered !== false,
            taxpayerClassification:
              s.taxpayer_classification === "individual" ? "individual" : "corporate",
            defaultEwtAtc: s.default_ewt_atc ? String(s.default_ewt_atc) : null,
          };
        });

        const purchaseOrders: ShopPurchaseOrder[] = poRows.map((po) => {
          const pid = String(po.id);
          const lines = poItemRows.filter((i) => String(i.purchase_order_id) === pid);
          const sup = supById.get(String(po.supplier_id ?? ""));
          const rawStatus = normalizePoStatus(po.status ? String(po.status) : "pending_approval");
          return {
            id: pid,
            poNumber: String(po.po_number),
            supplierId: String(po.supplier_id ?? ""),
            supplierName: String(sup?.name ?? "Supplier"),
            supplierPhone: sup?.phone ? String(sup.phone) : undefined,
            supplierEmail: sup?.email ? String(sup.email) : undefined,
            supplierContact: sup?.contact_person ? String(sup.contact_person) : undefined,
            supplierAddress: sup?.address ? String(sup.address) : undefined,
            date: formatShortDate(String(po.order_date)),
            rawDate: String(po.order_date ?? ""),
            expectedDate: po.expected_date ? String(po.expected_date) : null,
            notes: po.notes ? String(po.notes) : null,
            total: Number(po.total ?? 0),
            status: rawStatus === "received" || rawStatus === "closed" ? "Received" : "On the way",
            rawStatus,
            approvedAt: po.approved_at ? String(po.approved_at) : null,
            approvedBy: po.approved_by ? String(po.approved_by) : null,
            sentAt: po.sent_at ? String(po.sent_at) : null,
            closedAt: po.closed_at ? String(po.closed_at) : null,
            cancelReason: po.cancel_reason ? String(po.cancel_reason) : null,
            items: lines.map((l) => {
              const productId = String(l.product_id ?? "");
              const prod = productById.get(productId);
              const stockUnit = String(prod?.unit ?? l.unit ?? "pcs");
              const orderedUnit = String(l.entered_unit ?? l.unit ?? stockUnit);
              const orderedQty = Number(l.entered_quantity ?? l.quantity ?? 0);
              const stockOrdered = Number(l.quantity ?? orderedQty);
              const lineTotal = Number(l.total ?? 0);
              const expectedUnitCost =
                orderedUnit !== stockUnit && orderedQty > 0 && lineTotal > 0
                  ? roundMoney2(lineTotal / orderedQty)
                  : Number(l.unit_cost ?? 0);
              return {
                poItemId: String(l.id),
                itemId: productId,
                name: String(prod?.name ?? "Item"),
                unit: orderedUnit,
                stockUnit,
                ordered: orderedQty,
                stockOrdered,
                received: Number(l.received_quantity ?? 0),
                damaged: Number(l.damaged_quantity ?? 0),
                rejected: Number(l.rejected_quantity ?? 0),
                unitCost: expectedUnitCost,
              };
            }),
          };
        });

        const bills: ShopBill[] = ((apRes.data ?? []) as Row[]).map((ap) => {
          const sup = supById.get(String(ap.supplier_id ?? ""));
          const noteText = String(ap.notes ?? "");
          const [noteVendor, noteCategory] = noteText.includes(" · ")
            ? noteText.split(" · ", 2)
            : [noteText, "Payable"];
          const isPaid = ap.status === "paid" || Number(ap.paid ?? 0) >= Number(ap.amount ?? 0);
          const dueMs = ap.due_date ? new Date(String(ap.due_date)).getTime() : nowMs;
          const isLate = !isPaid && ap.due_date && dueMs < nowMs;
          const grossAmt = Number(ap.amount ?? 0);
          return {
            id: String(ap.id),
            supplierId: ap.supplier_id ? String(ap.supplier_id) : undefined,
            supplierName: String(sup?.name ?? (noteVendor || "Vendor")),
            supplierTin: sup?.tax_number ? String(sup.tax_number) : undefined,
            supplierAddress: sup?.address ? String(sup.address) : undefined,
            category: String(noteCategory || "Payable"),
            rawDueDate: ap.due_date ? String(ap.due_date).slice(0, 10) : undefined,
            dueDate: ap.due_date
              ? `${isPaid ? "Paid" : "Due"} ${formatShortDate(String(ap.due_date))}`
              : isPaid
                ? "Paid"
                : "No due date",
            amount: isPaid ? grossAmt : Math.max(0, grossAmt - Number(ap.paid ?? 0)),
            grossAmount: grossAmt,
            status: isPaid ? "Paid" : isLate ? "Late" : "Due soon",
            subjectToEwt: !!ap.subject_to_ewt,
            vendorVatRegistered: ap.vendor_vat_registered !== false,
            ewtAtcCode: ap.ewt_atc_code ? String(ap.ewt_atc_code) : null,
            ewtRate: Number(ap.ewt_rate ?? 0),
            taxBaseAmount: Number(ap.tax_base_amount ?? 0),
            inputVatAmount: Number(ap.input_vat_amount ?? 0),
            ewtAmount: Number(ap.ewt_amount ?? 0),
            netPayableAmount: Number(ap.net_payable_amount ?? 0),
            form2307Number: ap.form_2307_number ? String(ap.form_2307_number) : null,
            form2307IssuedAt: ap.form_2307_issued_at ? String(ap.form_2307_issued_at) : null,
            paidAt: ap.paid_at ? String(ap.paid_at) : null,
            paymentMethod: ap.payment_method ? String(ap.payment_method) : null,
            journalEntryId: ap.journal_entry_id ? String(ap.journal_entry_id) : null,
          };
        });

        const custById = new Map<string, ShopCustomer>(customers.map((c) => [c.id, c]));
        const invoices: ShopInvoice[] = reconcileQuotationInvoiceLinks(
          ((invoicesRes.data ?? []) as Row[]).map((inv) => {
            const cid = String(inv.customer_id ?? "");
            const matchedCust = custById.get(cid);
            const cname = String(inv.customer_name_snapshot ?? matchedCust?.name ?? "Customer");
            const meta = decodeInvoiceTermsMeta(inv.terms ? String(inv.terms) : null);
            const rawLines =
              Array.isArray(inv.invoice_lines) && inv.invoice_lines.length > 0
                ? (inv.invoice_lines as Array<Record<string, unknown>>)
                : Array.isArray(meta?.items) && meta.items.length > 0
                  ? (meta.items as Array<Record<string, unknown>>)
                  : [];
            const normalizedLines: InvoiceLineItem[] =
              rawLines.length > 0
                ? rawLines.map((line, idx) => {
                    const qty = Number(line.qty ?? 1);
                    const price = Number(line.price ?? 0);
                    return {
                      id: line.id ? String(line.id) : `inv-${String(inv.id)}-line-${idx}`,
                      productId: line.productId ? String(line.productId) : null,
                      name: String(line.name ?? "Item"),
                      qty,
                      price,
                      lineTotal:
                        line.lineTotal !== undefined
                          ? Number(line.lineTotal)
                          : computeInvoiceLineTotal(qty, price),
                      unit: line.unit ? String(line.unit) : undefined,
                      sku: line.sku ? String(line.sku) : undefined,
                      isCustom:
                        line.isCustom !== undefined ? Boolean(line.isCustom) : !line.productId,
                      stockDeducted:
                        line.stockDeducted !== undefined
                          ? Boolean(line.stockDeducted)
                          : meta?.stockDeducted,
                    };
                  })
                : [
                    {
                      name: String(inv.notes || "Invoice items"),
                      qty: 1,
                      price: Number(inv.total ?? 0),
                      lineTotal: Number(inv.total ?? 0),
                      isCustom: true,
                    },
                  ];
            const invoiceNumber = String(inv.invoice_number);
            const status = resolveInvoiceLifecycleStatus({
              invoiceNumber,
              rawStatus: inv.status ? String(inv.status) : null,
              documentStatus: inv.document_status ? String(inv.document_status) : null,
              paid: Number(inv.paid ?? 0),
              total: Number(inv.total ?? 0),
              dueDate: inv.due_date ? String(inv.due_date) : null,
              meta,
              nowMs,
            });
            const isQuote = status === "Quotation";
            const legacy = isQuote
              ? detectLegacyQuotationContamination({
                  invoiceNumber,
                  rawStatus: inv.status ? String(inv.status) : null,
                  paid: Number(inv.paid ?? 0),
                  paymentMethod: inv.payment_method
                    ? String(inv.payment_method)
                    : (meta?.paymentMethod ?? null),
                  meta,
                  items: normalizedLines,
                })
              : null;
            const quotationStatus = isQuote
              ? resolveQuotationApprovalStatus({
                  rawStatus: inv.status ? String(inv.status) : null,
                  meta,
                })
              : null;
            return {
              id: String(inv.id),
              invoiceNumber,
              customerId: cid,
              customerName: cname,
              customerTin: inv.customer_tin_snapshot
                ? String(inv.customer_tin_snapshot)
                : matchedCust?.tin,
              customerAddress: matchedCust?.address,
              issuedDate: formatShortDate(String(inv.issue_date)),
              rawIssuedDate: String(inv.issue_date ?? "").slice(0, 10),
              dueDate: inv.due_date ? formatShortDate(String(inv.due_date)) : "—",
              amount: Number(inv.total ?? 0),
              paid: isQuote ? 0 : Number(inv.paid ?? 0),
              status,
              quotationStatus,
              acceptedAt: isQuote
                ? inv.accepted_at
                  ? String(inv.accepted_at)
                  : (meta?.acceptedAt ?? null)
                : null,
              sourceQuotationId: inv.source_quotation_id
                ? String(inv.source_quotation_id)
                : (meta?.sourceQuotationId ?? null),
              sourceQuotationNumber: inv.source_quotation_number
                ? String(inv.source_quotation_number)
                : (meta?.sourceQuotationNumber ?? null),
              convertedInvoiceId: inv.converted_invoice_id
                ? String(inv.converted_invoice_id)
                : (meta?.convertedInvoiceId ?? null),
              convertedInvoiceNumber: inv.converted_invoice_number
                ? String(inv.converted_invoice_number)
                : (meta?.convertedInvoiceNumber ?? null),
              convertedAt: inv.converted_at
                ? String(inv.converted_at)
                : (meta?.convertedAt ?? null),
              legacyContaminated: Boolean(legacy?.isContaminated),
              legacyHasPayment: Boolean(legacy?.hasPayment),
              legacyHasStockDeduction: Boolean(legacy?.hasStockDeduction),
              legacyPaidAmount: legacy?.legacyPaidAmount ?? 0,
              legacyPaymentMethod: legacy?.legacyPaymentMethod ?? null,
              paymentMethod: isQuote
                ? null
                : inv.payment_method
                  ? String(inv.payment_method)
                  : (meta?.paymentMethod ?? null),
              paidAt: isQuote ? null : inv.paid_at ? String(inv.paid_at) : (meta?.paidAt ?? null),
              voidReason: inv.void_reason ? String(inv.void_reason) : (meta?.voidReason ?? null),
              voidedAt: inv.voided_at ? String(inv.voided_at) : (meta?.voidedAt ?? null),
              note: meta?.note ?? null,
              showEstimatedCwt: !!inv.show_estimated_cwt,
              estimatedCwtAtc: inv.estimated_cwt_atc ? String(inv.estimated_cwt_atc) : null,
              estimatedCwtRate: Number(inv.estimated_cwt_rate ?? 0),
              estimatedCwtAmount: Number(inv.estimated_cwt_amount ?? 0),
              vatRegisteredSnapshot:
                inv.vat_registered_snapshot != null
                  ? Boolean(inv.vat_registered_snapshot)
                  : undefined,
              items: isQuote
                ? normalizedLines.map((line) => ({ ...line, stockDeducted: false }))
                : normalizedLines,
            };
          }),
        );

        // Sales & sale items & offline queue
        const saleItemsBySale = new Map<string, SaleItemLine[]>();
        for (const si of (saleItemsRes.data ?? []) as Row[]) {
          const sid = String(si.sale_id);
          const arr = saleItemsBySale.get(sid) ?? [];
          const lineSerialIds =
            Array.isArray(si.serial_ids) && si.serial_ids.length > 0
              ? si.serial_ids.map(String).filter(Boolean)
              : [];
          const lineSerialNumbers = normalizeReceiptSerialNumbers(
            lineSerialIds
              .map((id) => serialNumberById.get(id))
              .filter((sn): sn is string => typeof sn === "string" && sn.trim().length > 0),
          );
          arr.push({
            itemId: String(si.product_id ?? ""),
            name: String(si.product_name ?? "Item"),
            qty: Number(si.quantity ?? 1),
            price: Number(si.unit_price ?? 0),
            note: si.notes ? String(si.notes) : undefined,
            ...(lineSerialIds.length > 0 ? { serialIds: lineSerialIds } : {}),
            ...(lineSerialNumbers.length > 0 ? { serialNumbers: lineSerialNumbers } : {}),
          });
          saleItemsBySale.set(sid, arr);
        }

        const salePaymentsBySale = new Map<string, SalePaymentBreakdownEntry[]>();
        for (const sp of (salePaymentsRes?.data ?? []) as Row[]) {
          if (sp.is_refund) continue;
          const sid = String(sp.sale_id ?? "");
          if (!sid) continue;
          const amt = roundSplitMoney(Number(sp.amount ?? 0));
          if (amt <= 0) continue;
          const ref =
            typeof sp.reference === "string" && sp.reference.trim()
              ? sp.reference.trim()
              : undefined;
          const arr = salePaymentsBySale.get(sid) ?? [];
          arr.push({
            method: mapSaleMethod(sp.method ? String(sp.method) : null),
            amount: amt,
            ...(ref ? { reference: ref } : {}),
          });
          salePaymentsBySale.set(sid, arr);
        }

        const staffRows = (employeesRes.data ?? []) as Row[];
        const staffByUserId = new Map<string, string>(
          staffRows.filter((e) => e.user_id).map((e) => [String(e.user_id), String(e.full_name)]),
        );
        const accountByUserId = buildAccountNameLookup({
          directory: accountDirectoryRes,
          employees: staffRows.map((e) => ({
            user_id: e.user_id ? String(e.user_id) : null,
            full_name: e.full_name ? String(e.full_name) : null,
            email: e.email ? String(e.email) : null,
          })),
          currentUser: {
            userId: uid,
            fullName: profile?.full_name ? String(profile.full_name) : (authUser?.name ?? null),
            email: profile?.email ? String(profile.email) : (authUser?.email ?? null),
          },
        });
        const ownerName = String(profile?.full_name ?? authUser?.name ?? "Owner");

        const receiptSnapshotByDocId = new Map<string, ReceiptPresentationSnapshot>();
        for (const snap of (taxSnapshotsRes?.data ?? []) as Row[]) {
          const docId = String(snap.document_id ?? "");
          if (!docId || receiptSnapshotByDocId.has(docId)) continue;
          const inputs = (snap.inputs_json ?? {}) as Record<string, unknown>;
          const parsed = parseReceiptPresentationSnapshot(inputs.receiptPresentation);
          if (parsed) receiptSnapshotByDocId.set(docId, parsed);
        }

        const onlineSales: ShopSale[] = ((salesRes.data ?? []) as Row[]).map((s) => {
          const sid = String(s.id);
          const isRefund =
            s.status === "voided" ||
            s.payment_status === "refunded" ||
            s.document_type === "return";
          const isPayLater =
            !isRefund && (s.payment_method === "credit" || s.payment_status === "unpaid");
          const linkedCust = s.customer_id ? custById.get(String(s.customer_id)) : undefined;
          const parsedFulfillment = parseSaleFulfillmentNotes(
            typeof s.notes === "string" ? s.notes : null,
          );
          const snap = receiptSnapshotByDocId.get(sid) ?? null;
          const extractedTin =
            linkedCust?.notes
              ?.match(/(?:TIN|UEN|EIN|VAT|GST|TAX ID)[:\s#]*([A-Z0-9-]{4,})/i)?.[1]
              ?.trim() ?? undefined;
          const rawItems = saleItemsBySale.get(sid) ?? [];
          const itemsWithTaxCode = rawItems.map((it, idx) => {
            const code = snap?.itemTaxCodes?.[idx]?.trim();
            const serialNumbers =
              it.serialNumbers && it.serialNumbers.length > 0
                ? it.serialNumbers
                : snap?.itemSerialNumbers?.[idx]?.length
                  ? snap.itemSerialNumbers[idx]
                  : undefined;
            return {
              ...it,
              ...(code && !it.taxCode ? { taxCode: code } : {}),
              ...(serialNumbers ? { serialNumbers } : {}),
            };
          });
          const sidPayments = salePaymentsBySale.get(sid);
          const parsedWallet = extractWalletAccountFromSaleNotes(
            typeof s.notes === "string" ? s.notes : null,
          );
          const resolvedPayments = sidPayments?.map((p) =>
            p.method === "GCash" && (parsedWallet.walletAccountName || parsedWallet.walletAccountId)
              ? {
                  ...p,
                  ...(parsedWallet.walletAccountId
                    ? { walletAccountId: parsedWallet.walletAccountId }
                    : {}),
                  ...(parsedWallet.walletAccountName
                    ? { walletAccountName: parsedWallet.walletAccountName }
                    : {}),
                }
              : p,
          );
          const resolvedMethod: ShopSale["method"] =
            resolvedPayments && resolvedPayments.length > 1
              ? "Split"
              : mapSaleMethod(s.payment_method);
          const singleNonCashRef =
            resolvedPayments && resolvedPayments.length === 1
              ? resolvedPayments[0]?.reference
              : undefined;
          return {
            id: sid,
            receiptNo: String(s.sale_number || `#${sid.slice(0, 6)}`),
            createdAt: String(s.created_at),
            timeLabel: formatShortDate(String(s.created_at), resolvedTimezone),
            customerId: s.customer_id ? String(s.customer_id) : undefined,
            customerName: String(s.customer_name_snapshot ?? linkedCust?.name ?? "Walk-in"),
            customerEmail: linkedCust?.email || undefined,
            cashierName:
              extractCashierFromSaleNotes(typeof s.notes === "string" ? s.notes : null) ??
              staffByUserId.get(String(s.created_by ?? "")) ??
              ownerName,
            method: resolvedMethod,
            ...(resolvedPayments && resolvedPayments.length > 0
              ? { paymentBreakdown: resolvedPayments }
              : {}),
            ...(singleNonCashRef ? { gcashRef: singleNonCashRef } : {}),
            ...(parsedWallet.walletAccountId
              ? { walletAccountId: parsedWallet.walletAccountId }
              : {}),
            ...(parsedWallet.walletAccountName
              ? { walletAccountName: parsedWallet.walletAccountName }
              : {}),
            items: itemsWithTaxCode,
            subtotal: Number(s.subtotal ?? s.total ?? 0),
            discountLabel: s.statutory_discount_type
              ? String(s.statutory_discount_type)
              : undefined,
            discountAmount: Number(s.discount ?? 0),
            discountIdNumber: s.statutory_buyer_id
              ? String(s.statutory_buyer_id)
              : snap?.statutoryBuyerId || undefined,
            buyerTaxId: s.statutory_buyer_tin
              ? String(s.statutory_buyer_tin)
              : snap?.buyerTaxId || extractedTin,
            total: Number(s.total ?? 0),
            status: isRefund ? "Refunded" : isPayLater ? "Pay later" : "Paid",
            queuedOffline: false,
            orderType: parsedFulfillment.orderType,
            tableLabel: parsedFulfillment.tableLabel,
            fulfillmentNote: parsedFulfillment.fulfillmentNote,
            registerId: s.register_id ? String(s.register_id) : null,
            tax: s.tax != null ? Number(s.tax) : undefined,
            vatableAmount: s.vatable_amount != null ? Number(s.vatable_amount) : undefined,
            vatAmount: s.vat_amount != null ? Number(s.vat_amount) : undefined,
            vatExemptAmount: s.vat_exempt_amount != null ? Number(s.vat_exempt_amount) : undefined,
            zeroRatedAmount: s.zero_rated_amount != null ? Number(s.zero_rated_amount) : undefined,
            nonVatAmount: s.non_vat_amount != null ? Number(s.non_vat_amount) : undefined,
            grandTotalBefore:
              s.grand_total_before != null ? Number(s.grand_total_before) : undefined,
            grandTotalAfter: s.grand_total_after != null ? Number(s.grand_total_after) : undefined,
            receiptSnapshot: snap,
          };
        });

        const queuedSales: ShopSale[] = offlineQueue.map((q) => {
          const parsedFulfillment = parseSaleFulfillmentNotes(q.notes ?? null);
          const parsedSnap = parseReceiptPresentationSnapshot(q.receiptSnapshot);
          const qLineSubtotal = q.lines.reduce(
            (sum, l) => sum + Number(l.quantity ?? 0) * Number(l.unit_price ?? 0),
            0,
          );
          const qDiscount = q.lines.reduce((sum, l) => sum + Number(l.discount ?? 0), 0);
          const qParsedWallet = extractWalletAccountFromSaleNotes(q.notes ?? null);
          const qPaymentBreakdown: SalePaymentBreakdownEntry[] = (q.payments ?? [])
            .filter((p) => Number(p.amount ?? 0) > 0)
            .map((p) => {
              const mappedMethod = mapSaleMethod(p.method);
              return {
                method: mappedMethod,
                amount: roundSplitMoney(Number(p.amount ?? 0)),
                ...(typeof p.reference === "string" && p.reference.trim()
                  ? { reference: p.reference.trim() }
                  : {}),
                ...(mappedMethod === "GCash" && qParsedWallet.walletAccountId
                  ? { walletAccountId: qParsedWallet.walletAccountId }
                  : {}),
                ...(mappedMethod === "GCash" && qParsedWallet.walletAccountName
                  ? { walletAccountName: qParsedWallet.walletAccountName }
                  : {}),
              };
            });
          const qMethod: ShopSale["method"] =
            qPaymentBreakdown.length > 1 ? "Split" : mapSaleMethod(q.payments[0]?.method);
          const qSingleRef =
            qPaymentBreakdown.length === 1 ? qPaymentBreakdown[0]?.reference : undefined;
          return {
            id: q.id,
            receiptNo: `QUEUED-${q.id.slice(0, 4).toUpperCase()}`,
            createdAt: q.createdAt,
            timeLabel: formatShortDate(q.createdAt, resolvedTimezone),
            customerId: q.customerId ?? undefined,
            customerName: q.customerName || "Walk-in",
            cashierName: ownerName,
            method: qMethod,
            ...(qPaymentBreakdown.length > 0 ? { paymentBreakdown: qPaymentBreakdown } : {}),
            ...(qSingleRef ? { gcashRef: qSingleRef } : {}),
            ...(qParsedWallet.walletAccountId
              ? { walletAccountId: qParsedWallet.walletAccountId }
              : {}),
            ...(qParsedWallet.walletAccountName
              ? { walletAccountName: qParsedWallet.walletAccountName }
              : {}),
            items: q.lines.map((l, idx) => {
              const code = parsedSnap?.itemTaxCodes?.[idx]?.trim();
              const qSerialIds =
                Array.isArray(l.serial_ids) && l.serial_ids.length > 0
                  ? l.serial_ids.map(String).filter(Boolean)
                  : [];
              const qSerialNumbers = normalizeReceiptSerialNumbers(
                qSerialIds
                  .map((id) => serialNumberById.get(id))
                  .filter((sn): sn is string => typeof sn === "string" && sn.trim().length > 0),
              );
              const resolvedSerialNumbers =
                qSerialNumbers.length > 0
                  ? qSerialNumbers
                  : parsedSnap?.itemSerialNumbers?.[idx]?.length
                    ? parsedSnap.itemSerialNumbers[idx]
                    : undefined;
              return {
                itemId: l.product_id,
                name: l.product_name,
                qty: l.quantity,
                price: l.unit_price,
                note: l.notes ?? undefined,
                ...(qSerialIds.length > 0 ? { serialIds: qSerialIds } : {}),
                ...(resolvedSerialNumbers ? { serialNumbers: resolvedSerialNumbers } : {}),
                ...(code ? { taxCode: code } : {}),
              };
            }),
            subtotal: qLineSubtotal > 0 ? qLineSubtotal : q.total,
            discountLabel: q.statutoryDiscountType ?? undefined,
            discountAmount: qDiscount,
            discountIdNumber: q.statutoryBuyerId ?? parsedSnap?.statutoryBuyerId ?? undefined,
            buyerTaxId: q.statutoryBuyerTin ?? parsedSnap?.buyerTaxId ?? undefined,
            total: q.total,
            status: "Paid",
            queuedOffline: true,
            orderType: q.orderType ?? parsedFulfillment.orderType,
            tableLabel: q.tableLabel ?? parsedFulfillment.tableLabel,
            fulfillmentNote: q.fulfillmentNote ?? parsedFulfillment.fulfillmentNote,
            receiptSnapshot: parsedSnap,
          };
        });

        const { sales: normalizedOnlineSales, highestSeq: loadedHighestSeq } =
          ensureUniqueSequentialSalesNumbers(onlineSales, { countryCode: "PH" });
        if (loadedHighestSeq > 0) {
          writeInvoiceHighWaterMark(businessId, loadedHighestSeq);
        }
        const sales = [...queuedSales, ...normalizedOnlineSales];

        // Compute weekly sales from real transactions over the last 7 shop-timezone days
        const todayStr = dateInTimeZone(new Date(), resolvedTimezone);
        const weeklySales = computeWeeklySalesSeries(sales, {
          todayKey: todayStr,
          timeZone: resolvedTimezone,
        }).map(({ day, amount }) => ({ day, amount }));

        const heldOrders: HeldOrder[] = ((heldRes.data ?? []) as Row[]).map((h) => {
          const rawCart = Array.isArray(h.cart) ? (h.cart as any[]) : [];
          const meta = (h.meta && typeof h.meta === "object" ? h.meta : {}) as Record<string, any>;
          return {
            id: String(h.id),
            label: String(h.label ?? "Held order"),
            savedAt: formatShortDate(String(h.created_at), resolvedTimezone),
            items: rawCart.map((c) => ({
              itemId: String(c.itemId ?? c.product_id ?? ""),
              name: String(c.name ?? c.product_name ?? "Item"),
              qty: Number(c.qty ?? c.quantity ?? 1),
              price: Number(c.price ?? c.unit_price ?? 0),
              note: c.note ? String(c.note) : undefined,
            })),
            customerId: meta.customerId ? String(meta.customerId) : undefined,
            customerName: meta.customerName ? String(meta.customerName) : undefined,
            orderType: normalizeOrderFulfillmentType(meta.orderType),
            tableId: meta.tableId ? String(meta.tableId) : undefined,
            fulfillmentNote: meta.fulfillmentNote ? String(meta.fulfillmentNote) : undefined,
            kitchenNote: meta.kitchenNote ? String(meta.kitchenNote) : undefined,
            discountPct: Number(meta.discountPct ?? 0),
            discountAmount:
              meta.discountAmount != null && Number.isFinite(Number(meta.discountAmount))
                ? Number(meta.discountAmount)
                : undefined,
            discountLabel: meta.discountLabel ? String(meta.discountLabel) : undefined,
            discountPromoId: meta.discountPromoId ? String(meta.discountPromoId) : undefined,
            discountSource:
              meta.discountSource === "promo" ||
              meta.discountSource === "loyalty" ||
              meta.discountSource === "gift"
                ? meta.discountSource
                : undefined,
            discountSourceMaxAmount:
              meta.discountSourceMaxAmount != null &&
              Number.isFinite(Number(meta.discountSourceMaxAmount))
                ? Number(meta.discountSourceMaxAmount)
                : undefined,
          };
        });

        const rawStaffOtRates =
          extra.staff_overtime_rates && typeof extra.staff_overtime_rates === "object"
            ? (extra.staff_overtime_rates as Record<string, StaffOvertimeConfig | undefined>)
            : {};
        const staffOtRates = new Map<string, NormalizedStaffOvertimeConfig>();
        for (const [empId, rawCfg] of Object.entries(rawStaffOtRates)) {
          if (!empId || !rawCfg || typeof rawCfg !== "object") continue;
          staffOtRates.set(empId, normalizeStaffOvertimeConfig(rawCfg));
        }

        const attendancePolicy = normalizeAttendanceBreakPolicy(
          extra.attendance_policy && typeof extra.attendance_policy === "object"
            ? (extra.attendance_policy as Partial<AttendanceBreakPolicy>)
            : null,
        );

        const rawShiftOtOverrides =
          extra.shift_overtime_overrides && typeof extra.shift_overtime_overrides === "object"
            ? (extra.shift_overtime_overrides as Record<string, unknown>)
            : {};
        const shiftOtOverrides = new Map<string, number>();
        for (const [shiftId, rawMins] of Object.entries(rawShiftOtOverrides)) {
          const parsed = Number(rawMins);
          if (shiftId && Number.isFinite(parsed) && parsed >= 0) {
            shiftOtOverrides.set(shiftId, Math.floor(parsed));
          }
        }
        shiftOvertimeOverridesRef.current.set(businessId, shiftOtOverrides);

        const rawShiftBreakOverrides =
          extra.shift_break_overrides && typeof extra.shift_break_overrides === "object"
            ? (extra.shift_break_overrides as Record<string, unknown>)
            : {};
        const shiftBreakOverrides = new Map<string, number>();
        for (const [shiftId, rawMins] of Object.entries(rawShiftBreakOverrides)) {
          const parsed = Number(rawMins);
          if (shiftId && Number.isFinite(parsed) && parsed >= 0) {
            shiftBreakOverrides.set(shiftId, Math.min(240, Math.floor(parsed)));
          }
        }
        shiftBreakOverridesRef.current.set(businessId, shiftBreakOverrides);

        const attendanceRows = (attendanceRes.data ?? []) as Row[];
        const attendanceLogs: AttendanceShiftRecord[] = attendanceRows.map((a) => {
          const shiftId = String(a.id);
          const manualOverride = shiftOtOverrides.get(shiftId);
          const manualBreak = shiftBreakOverrides.get(shiftId);
          return {
            id: shiftId,
            employeeId: String(a.employee_id),
            workDate: String(a.work_date ?? ""),
            timeIn: a.time_in ? String(a.time_in) : null,
            timeOut: a.time_out ? String(a.time_out) : null,
            status: String(a.status ?? "present"),
            notes: a.notes ? String(a.notes) : null,
            overtimeHours: Number(a.overtime_hours ?? 0),
            manualOvertimeMinutes: manualOverride !== undefined ? manualOverride : null,
            unpaidBreakMinutes: manualBreak !== undefined ? manualBreak : null,
          };
        });
        const payrollRows = (payrollRes.data ?? []) as Row[];

        const pinStatusByEmployeeId = new Map<
          string,
          { hasPin: boolean; updatedAt: string | null }
        >();
        const rawPinStatuses = Array.isArray((staffPinStatusesRes as { data?: unknown })?.data)
          ? ((staffPinStatusesRes as { data: Row[] }).data ?? [])
          : [];
        for (const ps of rawPinStatuses) {
          if (!ps?.employee_id) continue;
          pinStatusByEmployeeId.set(String(ps.employee_id), {
            hasPin: Boolean(ps.has_pin),
            updatedAt: ps.updated_at ? String(ps.updated_at) : null,
          });
        }

        const rawStaffPayDefaults =
          extra.staff_pay_defaults && typeof extra.staff_pay_defaults === "object"
            ? (extra.staff_pay_defaults as Record<string, StaffRecurringPayConfig | undefined>)
            : {};
        const staffPayDefaults = new Map<string, NormalizedStaffRecurringPayConfig>();
        for (const [empId, rawCfg] of Object.entries(rawStaffPayDefaults)) {
          if (!empId || !rawCfg || typeof rawCfg !== "object") continue;
          staffPayDefaults.set(empId, normalizeStaffRecurringPayConfig(rawCfg));
        }

        const rawPayslipAdjustments =
          extra.payslip_adjustments && typeof extra.payslip_adjustments === "object"
            ? (extra.payslip_adjustments as Record<
                string,
                Partial<PayslipPeriodAdjustment> | undefined
              >)
            : {};
        const payslipAdjustments: Record<string, PayslipPeriodAdjustment> = {};
        for (const [key, rawAdj] of Object.entries(rawPayslipAdjustments)) {
          if (!key || !rawAdj || typeof rawAdj !== "object") continue;
          const clean = normalizePayslipPeriodAdjustment(rawAdj);
          if (!isPayslipPeriodAdjustmentEmpty(clean)) {
            payslipAdjustments[key] = clean;
          }
        }

        const rawPayrollPayouts = Array.isArray(extra.payroll_payouts) ? extra.payroll_payouts : [];
        const payrollPayouts: PayrollPayoutRecord[] = rawPayrollPayouts
          .map((row) => normalizePayrollPayoutRecord(row))
          .filter((row): row is PayrollPayoutRecord => Boolean(row))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const rawStatutoryConfigs =
          extra.staff_statutory_configs && typeof extra.staff_statutory_configs === "object"
            ? (extra.staff_statutory_configs as Record<
                string,
                Partial<StaffStatutoryConfig> | undefined
              >)
            : {};
        const payrollEngineMode = readTenantPayrollEngineModeFromExtra(extra);
        const payrollContexts = await loadBusinessPayrollContexts({
          client: db,
          businessId,
          employeeIds: staffRows.map((e) => String(e.id)),
          legacyJsonConfigs: rawStatutoryConfigs,
          engineMode: payrollEngineMode,
          fallbackBusinessCountry: resolvedCountry,
        });
        const statutoryConfigs: Record<string, StaffStatutoryConfig> = {};
        for (const [empId, ctx] of Object.entries(payrollContexts)) {
          if (ctx.source !== "default") {
            statutoryConfigs[empId] = ctx.config;
          }
        }

        const payrollNoteByExpenseId = new Map<string, string>();
        for (const payout of payrollPayouts) {
          const noteText = buildPayrollExpenseNote({
            startDate: payout.startDate,
            endDate: payout.endDate,
            payoutDate: payout.payoutDate,
            staffNames: payout.items.map((it) => it.staffName),
            userNote: payout.note,
          });
          for (const eid of payout.expenseIds) {
            if (eid) payrollNoteByExpenseId.set(eid, noteText);
          }
        }

        const rawStaffProfiles =
          extra.staff_profiles && typeof extra.staff_profiles === "object"
            ? (extra.staff_profiles as Record<string, Partial<StaffProfileMedia> | undefined>)
            : {};
        const staffProfiles = new Map<string, StaffProfileMedia>();
        for (const [empId, rawProf] of Object.entries(rawStaffProfiles)) {
          if (!empId || !rawProf || typeof rawProf !== "object") continue;
          staffProfiles.set(empId, normalizeStaffProfileMedia(rawProf));
        }

        const evalNowMs = Date.now();
        const staff: StaffMember[] = staffRows.map((e) => {
          const eid = String(e.id);
          const openShift = attendanceLogs.find(
            (a) =>
              a.employeeId === eid &&
              a.timeIn &&
              !a.timeOut &&
              !isShiftStaleOpen(a, evalNowMs, resolvedTimezone),
          );
          const todayAtt =
            openShift ??
            attendanceLogs.find((a) => a.employeeId === eid && a.workDate === todayStr);
          const latestPay = payrollRows.find((p) => String(p.employee_id) === eid);
          const role = normalizeStaffRole(e.position ? String(e.position) : null);
          const pinMeta = pinStatusByEmployeeId.get(eid);
          const otConfig = normalizeStaffOvertimeConfig(staffOtRates.get(eid));
          const payDefaults = normalizeStaffRecurringPayConfig(staffPayDefaults.get(eid));
          const profileMedia = normalizeStaffProfileMedia(staffProfiles.get(eid));
          return {
            id: eid,
            userId: e.user_id ? String(e.user_id) : null,
            employeeCode: normalizeEmployeeId(e.employee_code ? String(e.employee_code) : ""),
            name: String(e.full_name),
            role,
            phone: String(e.phone ?? ""),
            email: String(e.email ?? ""),
            dailyRate: Number(e.salary ?? 0),
            ...otConfig,
            ...payDefaults,
            ...profileMedia,
            clockedInAt: openShift?.timeIn
              ? formatShortDate(openShift.timeIn, resolvedTimezone)
              : todayAtt?.timeIn
                ? formatShortDate(todayAtt.timeIn, resolvedTimezone)
                : undefined,
            status: openShift ? "On shift" : "Off today",
            hoursThisPeriod: computePeriodHoursForEmployee(eid, attendanceLogs, evalNowMs, {
              timeZone: resolvedTimezone,
              breakPolicy: attendancePolicy,
            }),
            salesThisPeriod: Number(latestPay?.net_pay ?? 0),
            hasPin: pinMeta?.hasPin ?? false,
            pinUpdatedAt: pinMeta?.updatedAt ?? null,
          };
        });

        const expenses: ExpenseEntry[] = ((expensesRes.data ?? []) as Row[]).map((exp) => {
          const pm = String(exp.payment_method ?? "").toLowerCase();
          const paidWith: ExpenseEntry["paidWith"] =
            pm.includes("gcash") || pm.includes("wallet")
              ? "GCash"
              : pm.includes("credit") || pm.includes("card")
                ? "Credit card"
                : pm.includes("bank")
                  ? "Bank"
                  : "Cash";
          const sup = exp.supplier_id ? supById.get(String(exp.supplier_id)) : undefined;
          return {
            id: String(exp.id),
            title: String(exp.description || exp.vendor || exp.category || "Expense"),
            category: String(exp.category || "General"),
            amount: Number(exp.amount ?? 0),
            paidWith,
            expenseDate: String(exp.expense_date || exp.created_at || "").slice(0, 10) || undefined,
            date: formatShortDate(String(exp.expense_date || exp.created_at)),
            createdAt: String(exp.created_at),
            note: payrollNoteByExpenseId.get(String(exp.id)),
            supplierId: exp.supplier_id ? String(exp.supplier_id) : null,
            supplierName: sup?.name ? String(sup.name) : exp.vendor ? String(exp.vendor) : null,
            supplierTin: exp.supplier_tin
              ? String(exp.supplier_tin)
              : sup?.tax_number
                ? String(sup.tax_number)
                : null,
            supplierAddress: sup?.address ? String(sup.address) : null,
            subjectToEwt: !!exp.subject_to_ewt,
            vendorVatRegistered: exp.vendor_vat_registered !== false,
            ewtAtcCode: exp.ewt_atc_code ? String(exp.ewt_atc_code) : null,
            ewtRate: Number(exp.ewt_rate ?? 0),
            taxBaseAmount: Number(exp.tax_base_amount ?? 0),
            inputVatAmount: Number(exp.input_vat_amount ?? 0),
            ewtAmount: Number(exp.ewt_amount ?? 0),
            netPayableAmount: Number(exp.net_payable_amount ?? 0),
            form2307Number: exp.form_2307_number ? String(exp.form_2307_number) : null,
            form2307IssuedAt: exp.form_2307_issued_at ? String(exp.form_2307_issued_at) : null,
            journalEntryId: exp.journal_entry_id ? String(exp.journal_entry_id) : null,
          };
        });

        const branches: ShopBranch[] = currentWarehouse
          ? [
              {
                id: String(currentWarehouse.id),
                name: String(currentWarehouse.name),
                address: String(currentWarehouse.location ?? ""),
                salesToday: ((salesRes.data ?? []) as Row[])
                  .filter(
                    (s) =>
                      s.status !== "refunded" &&
                      s.status !== "voided" &&
                      s.status !== "cancelled" &&
                      isoDateKey(String(s.created_at ?? ""), resolvedTimezone) === todayStr,
                  )
                  .reduce((sum, s) => sum + Number(s.total ?? 0), 0),
                isCurrent: true,
              },
            ]
          : [];

        const notifications: ShopNotification[] = ((notificationsRes.data ?? []) as Row[]).map(
          (n) => ({
            id: String(n.id),
            title: String(n.title),
            detail: String(n.message ?? formatShortDate(String(n.created_at))),
            tone:
              n.type === "error" || n.type === "danger"
                ? "red"
                : n.type === "warning"
                  ? "amber"
                  : n.type === "success"
                    ? "green"
                    : "blue",
            unread: !n.is_read,
            route: String(n.link || "/dashboard"),
          }),
        );

        const activities: ActivityEntry[] = ((auditRes.data ?? []) as Row[]).map((a) => ({
          id: String(a.id),
          actor: String(a.user_email ?? ownerName),
          action: `${String(a.module)} · ${String(a.action)}`,
          time: formatShortDate(String(a.created_at)),
          tone:
            a.action.includes("DELETE") || a.action.includes("VOID")
              ? "red"
              : a.action.includes("CREATE") || a.action.includes("INSERT")
                ? "green"
                : "blue",
        }));

        const movementLabelForType = (rawType: string): string => {
          switch (rawType) {
            case "sale":
              return "Sold";
            case "purchase":
            case "purchase_in":
            case "stock_in":
              return "Restocked";
            case "opening_balance":
              return "Opening stock";
            case "adjustment_in":
              return "Adjusted (+)";
            case "adjustment_out":
              return "Adjusted (-)";
            case "stock_count":
              return "Stock count";
            case "wastage":
            case "waste":
            case "damage":
              return "Wastage";
            case "transfer_in":
              return "Transfer in";
            case "transfer_out":
              return "Transfer out";
            case "return_in":
              return "Customer return";
            case "return_out":
              return "Supplier return";
            case "production_in":
            case "production":
              return "Produced";
            case "production_out":
            case "consumption":
              return "Used in recipe";
            default:
              return rawType.replace(/_/g, " ");
          }
        };

        const stockMovements: StockMovementEntry[] = ((stockMovementsRes.data ?? []) as Row[])
          .filter((m) => !activeWhId || !m.warehouse_id || String(m.warehouse_id) === activeWhId)
          .map((m) => {
            const rawType = String(m.type ?? "");
            const prod = productById.get(String(m.product_id ?? ""));
            const rawQty = Number(m.entered_quantity ?? m.quantity ?? 0);
            const absQty = Math.abs(rawQty);
            const unit = String(m.entered_unit || m.unit || prod?.unit || "pc");
            const isAdjustment =
              rawType === "adjustment_in" ||
              rawType === "adjustment_out" ||
              rawType === "stock_count" ||
              String(m.reference_type ?? "") === "stock_count";
            const sign =
              rawType === "purchase_in" ? 1 : rawType === "wastage" ? -1 : movementSign(rawType);
            const direction: StockMovementDirection = isAdjustment
              ? "adjustment"
              : sign > 0
                ? "in"
                : sign < 0
                  ? "out"
                  : rawQty >= 0
                    ? "in"
                    : "out";
            const signedQuantity =
              rawType === "adjustment_out" || direction === "out"
                ? -absQty
                : rawType === "adjustment_in" || direction === "in"
                  ? absQty
                  : rawQty;
            const reason = String(m.reason || m.notes || "").trim();
            const reference = String(m.reference || "").trim();
            const createdAt = String(m.created_at || m.movement_date || new Date().toISOString());
            const createdById = m.created_by ? String(m.created_by) : null;
            return {
              id: String(m.id),
              itemId: String(m.product_id ?? ""),
              itemName: String(prod?.name ?? "Item"),
              unit,
              rawType,
              typeLabel: movementLabelForType(rawType),
              direction,
              quantity: absQty,
              signedQuantity,
              reason,
              reference,
              referenceType: m.reference_type ? String(m.reference_type) : null,
              warehouseId: m.warehouse_id ? String(m.warehouse_id) : null,
              date: formatShortDate(String(m.movement_date || createdAt)),
              createdAt,
              createdById,
              initiatedBy: resolveMovementInitiatedBy(createdById, accountByUserId),
            };
          });

        const connRows = (connectionsRes.data ?? []) as Row[];
        const channelTemplates: Array<{ name: OnlineChannel["name"]; provider: string }> = [
          { name: "Shopee", provider: "shopee" },
          { name: "Lazada", provider: "lazada" },
          { name: "TikTok Shop", provider: "tiktok" },
          { name: "Shopify", provider: "shopify" },
        ];
        const channels: OnlineChannel[] = channelTemplates.map((tpl) => {
          const found = connRows.find((c) => String(c.provider).toLowerCase() === tpl.provider);
          return {
            id: found ? String(found.id) : `ch-${tpl.provider}`,
            name: tpl.name,
            provider: tpl.provider,
            shopHandle: String(found?.display_name ?? found?.external_store_id ?? ""),
            connected: found?.status === "connected" || found?.status === "active",
            lastSync: found ? formatShortDate(String(found.updated_at)) : "Not connected",
            ordersToday: 0,
          };
        });

        const registers = (registersRes.data ?? []) as Row[];
        const registerNamesById = new Map<string, string>(
          registers.map((r) => [String(r.id), String(r.name || "Main till")]),
        );
        const cashRegisters: RegisterOption[] = registers.map((r) => ({
          id: String(r.id),
          name: String(r.name || "Main till"),
          status: String(r.status || "closed"),
          openedAt: r.opened_at ? String(r.opened_at) : null,
          closedAt: r.closed_at ? String(r.closed_at) : null,
          openingCash: Number(r.opening_cash ?? 0),
          machineIdNo: r.machine_id_no ? String(r.machine_id_no) : null,
          serialNumber: r.serial_number ? String(r.serial_number) : null,
          posPtuNo: r.pos_ptu_no ? String(r.pos_ptu_no) : null,
        }));
        const openReg = registers.find((r) => r.status === "open") ?? null;
        const cashTxns = ((cashTxnRes.data ?? []) as Row[]).filter((t) => {
          if (!isManualCashDrawerTransaction(t)) return false;
          const txnKey = isoDateKey(
            String(t.transaction_date || t.created_at || ""),
            resolvedTimezone,
          );
          return !txnKey || txnKey === todayStr;
        });
        const cashAddedToday = cashTxns
          .filter((t) => {
            const type = String(t.type ?? "")
              .trim()
              .toLowerCase();
            return type === "cash_in" || type === "in";
          })
          .reduce((s, t) => s + Number(t.amount ?? 0), 0);
        const cashRemovedToday = cashTxns
          .filter((t) => {
            const type = String(t.type ?? "")
              .trim()
              .toLowerCase();
            return type === "cash_out" || type === "out";
          })
          .reduce((s, t) => s + Number(t.amount ?? 0), 0);

        const xReadingsFromDb: XReadingRecord[] = ((xReadingsRes?.data ?? []) as Row[]).map((x) => {
          const regId = x.register_id ? String(x.register_id) : null;
          return {
            id: String(x.id),
            xNumber: Number(x.x_number ?? 1),
            readingDate: String(x.reading_date),
            registerId: regId,
            registerName: (regId ? registerNamesById.get(regId) : undefined) || "All registers",
            periodStart: String(x.period_start ?? x.created_at),
            periodEnd: String(x.period_end ?? x.created_at),
            beginningInvoice: x.beginning_invoice ? String(x.beginning_invoice) : null,
            endingInvoice: x.ending_invoice ? String(x.ending_invoice) : null,
            transactionCount: Number(x.transaction_count ?? 0),
            beginningGrandTotal: Number(x.beginning_grand_total ?? 0),
            endingGrandTotal: Number(x.ending_grand_total ?? 0),
            grossSales: Number(x.gross_sales ?? 0),
            vatableSales: Number(x.vatable_sales ?? 0),
            vatAmount: Number(x.vat_amount ?? 0),
            vatExemptSales: Number(x.vat_exempt_sales ?? 0),
            zeroRatedSales: Number(x.zero_rated_sales ?? 0),
            nonVatSales: Number(x.non_vat_sales ?? 0),
            discounts: Number(x.discounts ?? 0),
            statutoryDiscounts: parseNumericRecord(x.statutory_discounts),
            voids: Number(x.voids ?? 0),
            voidCount: Number(x.void_count ?? 0),
            refunds: Number(x.refunds ?? 0),
            netSales: Number(x.net_sales ?? 0),
            paymentTotals: parseNumericRecord(x.payment_totals),
            openingCash: Number(x.opening_cash ?? 0),
            cashSales: x.cash_sales != null ? Number(x.cash_sales) : undefined,
            cashAdded: Number(x.cash_added ?? 0),
            cashRemoved: Number(x.cash_removed ?? 0),
            cashRefunds: x.cash_refunds != null ? Number(x.cash_refunds) : undefined,
            expectedCash: Number(x.expected_cash ?? 0),
            generatedByName:
              (typeof x.generated_by_name === "string" && x.generated_by_name.trim()) ||
              staffByUserId.get(String(x.created_by ?? "")) ||
              ownerName,
            createdAt: String(x.created_at ?? x.period_end ?? new Date().toISOString()),
          };
        });
        const xReadingsFallback = Array.isArray(extra.x_readings_fallback)
          ? (extra.x_readings_fallback as XReadingRecord[])
          : [];
        const xMap = new Map<string, XReadingRecord>();
        for (const rec of [...xReadingsFromDb, ...xReadingsFallback]) {
          if (!rec?.id) continue;
          if (!xMap.has(rec.id)) xMap.set(rec.id, rec);
        }
        const xReadings = [...xMap.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const zReadings: ZReadingSummary[] = ((zReadingsRes.data ?? []) as Row[]).map((z) => {
          const regId = z.register_id ? String(z.register_id) : null;
          return {
            id: String(z.id),
            zNumber: Number(z.z_number ?? 1),
            resetCounter: Number(z.reset_counter ?? 0),
            readingDate: String(z.reading_date),
            registerId: regId,
            registerName: (regId ? registerNamesById.get(regId) : undefined) || "All registers",
            beginningInvoice: z.beginning_invoice ? String(z.beginning_invoice) : null,
            endingInvoice: z.ending_invoice ? String(z.ending_invoice) : null,
            transactionCount: Number(z.transaction_count ?? 0),
            beginningGrandTotal: Number(z.beginning_grand_total ?? 0),
            endingGrandTotal: Number(z.ending_grand_total ?? 0),
            grossSales: Number(z.gross_sales ?? 0),
            vatableSales: Number(z.vatable_sales ?? 0),
            vatAmount: Number(z.vat_amount ?? 0),
            vatExemptSales: Number(z.vat_exempt_sales ?? 0),
            zeroRatedSales: Number(z.zero_rated_sales ?? 0),
            nonVatSales: Number(z.non_vat_sales ?? 0),
            discounts: Number(z.discounts ?? 0),
            statutoryDiscounts: parseNumericRecord(z.statutory_discounts),
            voids: Number(z.voids ?? 0),
            voidCount: Number(z.void_count ?? 0),
            refunds: Number(z.refunds ?? 0),
            netSales: Number(z.net_sales ?? 0),
            paymentTotals: parseNumericRecord(z.payment_totals),
            openingCash: Number(z.opening_cash ?? 0),
            cashSales: z.cash_sales != null ? Number(z.cash_sales) : undefined,
            cashAdded: z.cash_added != null ? Number(z.cash_added) : undefined,
            cashRemoved: z.cash_removed != null ? Number(z.cash_removed) : undefined,
            cashRefunds: z.cash_refunds != null ? Number(z.cash_refunds) : undefined,
            expectedCash: Number(z.expected_cash ?? 0),
            countedCash: z.counted_cash != null ? Number(z.counted_cash) : null,
            cashVariance: z.cash_variance != null ? Number(z.cash_variance) : null,
            generatedByName:
              (typeof z.generated_by_name === "string" && z.generated_by_name.trim()) ||
              staffByUserId.get(String(z.created_by ?? "")) ||
              ownerName,
            createdAt: z.created_at ? String(z.created_at) : undefined,
          };
        });

        const planSlugRaw = String(subPlan?.slug ?? "");
        const trialEnds = sub?.trial_ends_at ? new Date(String(sub.trial_ends_at)) : null;
        const isTrialing = sub?.status === "trialing";
        const trialDaysLeft =
          trialEnds && isTrialing
            ? Math.max(0, Math.ceil((trialEnds.getTime() - Date.now()) / 86400000))
            : 0;
        const trialEnded = isTrialing && !!trialEnds && trialEnds.getTime() <= Date.now();
        const subscriptionAccessActive = sub ? hasEntitledSubscriptionRow(sub as any) : false;
        const hasPaidStatus =
          subscriptionAccessActive && (sub?.status === "active" || sub?.status === "past_due");

        const savedTables = Array.isArray(extra.tables) ? (extra.tables as DiningTable[]) : [];

        const claimedPaths: string[] = [];
        for (const p of productRows) {
          if (typeof p.image_url === "string" && p.image_url.trim()) {
            claimedPaths.push(p.image_url.trim());
          }
          if (Array.isArray(p.image_urls)) {
            for (const u of p.image_urls) {
              if (typeof u === "string" && u.trim()) claimedPaths.push(u.trim());
            }
          }
        }
        for (const exp of (expensesRes.data ?? []) as Row[]) {
          if (typeof exp.attachment_url === "string" && exp.attachment_url.trim()) {
            claimedPaths.push(exp.attachment_url.trim());
          }
        }
        claimedMediaMapRef.current.set(businessId, claimedPaths);

        const rawLogo = typeof business?.logo_url === "string" ? business.logo_url.trim() : null;
        rawLogoMapRef.current.set(businessId, rawLogo);
        const businessLogoUrl = extractBucketObjectPath(rawLogo) ?? (rawLogo || null);
        const businessRole = (activeMember?.role as AppRole) ?? null;

        // Cache clean hydrated state in IndexedDB for instant offline startup
        const hydratedState: ShopState = {
          signedIn: true,
          userId: uid,
          businessId,
          businessLogoUrl,
          businessRole,
          businesses: businessesList,
          activeWarehouseId: activeWhId,
          defaultWarehouseId,
          productWarehouseStock,
          userName: ownerName,
          userEmail: String(profile?.email ?? authUser?.email ?? ""),
          userPhone: String(business?.phone ?? ""),
          shopName: String(business?.name ?? ""),
          businessType: mapBusinessTypeToLabel(String(business?.type ?? "")),
          country: resolvedCountry,
          timezone: resolvedTimezone,
          taxStatus: resolvedTaxStatus,
          city: String(currentWarehouse?.location ?? business?.address ?? ""),
          address: String(compliance?.business_address ?? business?.address ?? ""),
          tin: String(compliance?.tin ?? ""),
          useRegisteredAddress: extra.use_registered_address !== false,
          customAddress: String(extra.custom_address ?? ""),
          vatRegistered: resolvedVatRegistered,
          receiptFooter: String(extra.receipt_footer ?? ""),
          receiptMigrationDone: !!extra.receipt_migration_done,
          receiptMigrationNoticePending: !!extra.receipt_migration_notice_pending,
          receiptSettings: normalizeReceiptSettings(extra.receipt_print),
          showVatOnReceipt:
            typeof extra.show_vat_on_receipt === "boolean"
              ? extra.show_vat_on_receipt
              : normalizeReceiptSettings(extra.receipt_print).showTaxDetails,
          autoPrintReceipt: !!extra.auto_print_receipt,
          currency: currencySymbol(resolvedCurrencyCode),
          currencyCode: resolvedCurrencyCode,
          language: (extra.language as ShopLanguage) || "en",
          onboardingCompleted: !!onboarding?.completed || memberList.length > 0,
          tourCompleted: extra.tour_completed !== false,
          planSlug:
            isTrialing && !trialEnded
              ? "all_access_trial"
              : hasPaidStatus && isAllAccessSlug(planSlugRaw)
                ? planSlugRaw
                : hasPaidStatus
                  ? "all_access_1m"
                  : "inactive",
          subscriptionAccessActive,
          trialDaysLeft,
          trialEnded,
          printerName: extra.printer_name ? String(extra.printer_name) : null,
          onlineStoreEnabled: !!extra.online_store_enabled,
          onlineStoreSlug: String(business?.slug ?? extra.online_store_slug ?? ""),
          onlinePaymentAcceptsCash: extra.online_accepts_cash !== false,
          onlinePaymentAcceptsGcash: extra.online_accepts_gcash !== false,
          cashDrawerOpen: !!openReg,
          cashDrawerDate: todayStr,
          activeRegisterId: openReg ? String(openReg.id) : null,
          cashRegisters,
          openingCash: Number(openReg?.opening_cash ?? 0),
          cashAddedToday,
          cashRemovedToday,
          lastGrandTotal: Number(compliance?.last_grand_total ?? 0),
          accountantEmail: String(extra.accountant_email ?? ""),
          notificationPrefs: {
            lowStock: extra.notify_low_stock !== false,
            dailySummary: extra.notify_daily_summary !== false,
            billsDue: extra.notify_bills_due !== false,
            customerPaid: extra.notify_customer_paid !== false,
          },
          categories,
          units,
          unitConversions,
          items,
          batches,
          recipes,
          serials,
          customers,
          suppliers,
          purchaseOrders,
          bills,
          invoices,
          paymentMethods: mergeShopPaymentMethods(extra.payment_methods),
          sales,
          heldOrders,
          tables: savedTables,
          staff,
          attendanceLogs,
          attendancePolicy,
          payslipAdjustments,
          payrollPayouts,
          statutoryConfigs,
          payrollEngineMode,
          payrollContexts,
          activePosCashier: loadActivePosCashier(businessId),
          discountLimitPercent: (() => {
            const configured = Number(settings?.discount_limit_percent ?? 0);
            return Number.isFinite(configured) && configured > 0 ? Math.min(20, configured) : 20;
          })(),
          expenses,
          branches,
          notifications,
          activities,
          stockMovements,
          channels,
          xReadings,
          zReadings,
          cart: localCart,
          activeDiscount: localDiscount,
          weeklySales,
        };
        void patchOfflineWorkspaceSnapshot({
          userId: uid,
          businessId,
          shopState: { ...hydratedState, cart: [], activeDiscount: null },
          memberships: memberList,
          settingsRow: settings,
          onboardingRow: onboarding,
          subscription: sub,
        });
        setOfflineLastSyncedAt(new Date().toISOString());
        return hydratedState;
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          const fallbackSnap =
            offlineSnap ?? (await loadOfflineWorkspaceSnapshot(uid, selectedBusinessId));
          if (fallbackSnap?.shopState) {
            setOfflineLastSyncedAt(fallbackSnap.syncedAt);
            return {
              ...EMPTY_STATE,
              ...(fallbackSnap.shopState as ShopState),
              cart: localCart,
              activeDiscount: localDiscount,
            };
          }
        }
        throw err;
      }
    },
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["shop-workspace"] });
  }, [queryClient]);

  const baseState = workspaceQuery.data ?? EMPTY_STATE;
  const activeBaseTimezone =
    localUiOverrides.timezone || baseState.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const liveTodayKey = useBusinessDateKey(activeBaseTimezone);

  const reloadOfflineQueues = useCallback(async () => {
    const bizId = baseState.businessId;
    if (!bizId || !hasConfiguredSupabaseEnv()) {
      setOfflineSales([]);
      setOfflineMutations([]);
      return;
    }
    const [salesQ, mutQ] = await Promise.all([
      listOfflineSales(bizId).catch(() => []),
      listOfflineMutations(bizId).catch(() => []),
    ]);
    setOfflineSales(salesQ);
    setOfflineMutations(mutQ);
  }, [baseState.businessId]);

  useEffect(() => {
    void reloadOfflineQueues();
  }, [reloadOfflineQueues]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleQueueChange = () => {
      void reloadOfflineQueues();
    };
    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handleQueueChange);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handleQueueChange);
    };
  }, [reloadOfflineQueues]);

  const coreState: ShopState = useMemo(() => {
    const bizId = baseState.businessId;
    const sessionCashierOverride =
      bizId && Object.prototype.hasOwnProperty.call(sessionCashierByBiz, bizId)
        ? sessionCashierByBiz[bizId]
        : undefined;
    const cashDayRolledOver =
      Boolean(baseState.cashDrawerDate) && baseState.cashDrawerDate !== liveTodayKey;
    const merged: ShopState = {
      ...baseState,
      ...localUiOverrides,
      ...(cashDayRolledOver
        ? {
            cashAddedToday: 0,
            cashRemovedToday: 0,
            cashDrawerDate: liveTodayKey,
          }
        : {}),
      activePosCashier:
        sessionCashierOverride !== undefined ? sessionCashierOverride : baseState.activePosCashier,
      cart: EMPTY_STATE.cart,
      activeDiscount: null,
    };
    const resolvedState =
      hasConfiguredSupabaseEnv() && (offlineSales.length > 0 || offlineMutations.length > 0)
        ? applyOfflinePendingToShopState(merged, offlineSales, offlineMutations)
        : merged;

    const tz = resolvedState.timezone || DEFAULT_BUSINESS_TIMEZONE;
    const todaysSalesTotal = resolvedState.sales
      .filter((s) => s.status !== "Refunded" && isoDateKey(s.createdAt, tz) === liveTodayKey)
      .reduce((sum, s) => sum + Number(s.total ?? 0), 0);
    const liveWeeklySales = computeWeeklySalesSeries(resolvedState.sales, {
      todayKey: liveTodayKey,
      timeZone: tz,
    }).map(({ day, amount }) => ({ day, amount }));
    const liveSales = resolvedState.sales.map((s) =>
      s.timeLabel === "Queued offline"
        ? s
        : {
            ...s,
            timeLabel: formatBusinessRelativeDateLabel(s.createdAt, {
              timeZone: tz,
              todayKey: liveTodayKey,
            }),
          },
    );
    const liveBranches =
      resolvedState.branches.length > 0
        ? resolvedState.branches.map((b) =>
            b.isCurrent ? { ...b, salesToday: todaysSalesTotal } : b,
          )
        : resolvedState.branches;

    return {
      ...resolvedState,
      sales: liveSales,
      branches: liveBranches,
      weeklySales: liveWeeklySales,
    };
  }, [
    baseState,
    localUiOverrides,
    sessionCashierByBiz,
    offlineSales,
    offlineMutations,
    liveTodayKey,
  ]);

  const state: ShopState = useMemo(
    () => ({
      ...coreState,
      cart: localCart,
      activeDiscount: localDiscount,
    }),
    [coreState, localCart, localDiscount],
  );

  const offlinePendingCount = offlineSales.length + offlineMutations.length;

  const isSubscriptionReadOnly =
    Boolean(baseState.businessId) &&
    !workspaceQuery.isLoading &&
    !workspaceQuery.error &&
    !baseState.subscriptionAccessActive;

  // Auto-sync missing or legacy Storage business logo into state & DB (owners/admins).
  useEffect(() => {
    if (!hasConfiguredSupabaseEnv()) return;
    if (isSubscriptionReadOnly) return;
    const bizId = baseState.businessId;
    if (!authUser?.id || !baseState.signedIn || !bizId) return;

    const rawLogo = rawLogoMapRef.current.get(bizId) ?? baseState.businessLogoUrl;
    const needsNormalization =
      !!rawLogo &&
      (/^(https?:\/\/.*\/storage\/v1\/object\/|\/?product-images\/)/i.test(rawLogo) ||
        rawLogo.includes("?"));
    const needsSync = !baseState.businessLogoUrl || needsNormalization;

    if (!needsSync || logoSyncAttemptedRef.current.has(bizId)) return;
    logoSyncAttemptedRef.current.add(bizId);

    const canPersist = baseState.businessRole === "owner" || baseState.businessRole === "admin";
    const excludedPaths = claimedMediaMapRef.current.get(bizId) ?? [];

    let cancelled = false;
    void syncBusinessLogoFromStorage({
      businessId: bizId,
      currentLogoUrl: rawLogo,
      excludedPaths,
      canPersist,
      persistFn: async (logoUrl) => {
        const { error } = await db.from("businesses").update({ logo_url: logoUrl }).eq("id", bizId);
        if (error) throw error;
      },
    }).then((res) => {
      if (cancelled || !res.logoUrl) return;
      setLocalUiOverrides((prev) => ({ ...prev, businessLogoUrl: res.logoUrl }));
      if (res.persisted) {
        void queryClient.invalidateQueries({ queryKey: ["shop-workspace"] });
        void queryClient.invalidateQueries({ queryKey: ["memberships"] });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    authUser?.id,
    baseState.signedIn,
    baseState.businessId,
    baseState.businessLogoUrl,
    baseState.businessRole,
    isSubscriptionReadOnly,
    queryClient,
  ]);

  const loading = !authChecked || (!!authUser?.id && workspaceQuery.isLoading);

  const updateState = useCallback(
    (updater: (prev: ShopState) => ShopState) => {
      setLocalUiOverrides((prevOverrides) => {
        const merged = {
          ...baseState,
          ...prevOverrides,
          cart: localCart,
          activeDiscount: localDiscount,
        };
        const next = updater(merged);
        setLocalCart(next.cart);
        setLocalDiscount(next.activeDiscount);
        return {
          ...prevOverrides,
          businessLogoUrl: next.businessLogoUrl,
          language: next.language,
          printerName: next.printerName,
          receiptFooter: next.receiptFooter,
          showVatOnReceipt: next.showVatOnReceipt,
          autoPrintReceipt: next.autoPrintReceipt,
          accountantEmail: next.accountantEmail,
          notificationPrefs: next.notificationPrefs,
          onlineStoreEnabled: next.onlineStoreEnabled,
          onlineStoreSlug: next.onlineStoreSlug,
          onlinePaymentAcceptsCash: next.onlinePaymentAcceptsCash,
          onlinePaymentAcceptsGcash: next.onlinePaymentAcceptsGcash,
          tables: next.tables,
        };
      });
    },
    [baseState, localCart, localDiscount],
  );

  const switchBusiness = useCallback(
    (targetBusinessId: string) => {
      if (!targetBusinessId || targetBusinessId === state.businessId) return;
      if (!baseState.businesses.some((b) => b.id === targetBusinessId)) return;
      setLocalCart([]);
      setLocalDiscount(null);
      setLocalUiOverrides({});
      evictTenantCaches(queryClient, targetBusinessId);
      broadcastBusinessSwitch(targetBusinessId);
      setSelectedBusinessId(targetBusinessId);
    },
    [state.businessId, baseState.businesses, queryClient],
  );

  const syncBusinessLogo = useCallback(async (): Promise<string | null> => {
    const bizId = state.businessId;
    if (!bizId) return null;
    const canPersist = state.businessRole === "owner" || state.businessRole === "admin";
    const excludedPaths = claimedMediaMapRef.current.get(bizId) ?? [];
    const res = await syncBusinessLogoFromStorage({
      businessId: bizId,
      currentLogoUrl: rawLogoMapRef.current.get(bizId) ?? state.businessLogoUrl,
      excludedPaths,
      canPersist,
      persistFn: async (logoUrl) => {
        const { error } = await db.from("businesses").update({ logo_url: logoUrl }).eq("id", bizId);
        if (error) throw error;
      },
    });
    if (res.logoUrl) {
      setLocalUiOverrides((prev) => ({ ...prev, businessLogoUrl: res.logoUrl }));
      if (res.persisted) {
        void queryClient.invalidateQueries({ queryKey: ["shop-workspace"] });
        void queryClient.invalidateQueries({ queryKey: ["memberships"] });
      }
    }
    return res.logoUrl;
  }, [state.businessId, state.businessRole, state.businessLogoUrl, queryClient]);

  const signOut = useCallback(async () => {
    if (!hasConfiguredSupabaseEnv()) {
      signOutLocalPreviewUser();
    } else {
      await supabase.auth.signOut().catch(() => {});
    }
    void clearOfflineAuthUser();
    window.localStorage.removeItem(LEGACY_LOCAL_WORKSPACE_KEY);
    window.localStorage.removeItem(BUSINESS_STORAGE_KEY);
    window.localStorage.removeItem(WAREHOUSE_STORAGE_KEY);
    logoSyncAttemptedRef.current.clear();
    claimedMediaMapRef.current.clear();
    rawLogoMapRef.current.clear();
    setAuthUser(null);
    setSelectedBusinessId(null);
    setLocalCart([]);
    setLocalDiscount(null);
    setLocalUiOverrides({});
    queryClient.clear();
  }, [queryClient]);

  const addToCart = useCallback(
    (item: ShopItem, note?: string, extraPrice = 0, unit?: string) => {
      const baseUnit = item.sellBy?.trim() || "pc";
      const chosenUnit = unit?.trim() || baseUnit;
      const chosenNorm = normalizeUnit(chosenUnit);
      const basePrice = item.price + extraPrice;
      const scaledPrice = scaleUnitPrice(
        basePrice,
        chosenUnit,
        baseUnit,
        state.unitConversions,
        item.id,
      );
      setLocalCart((prev) => {
        const matchesLine = (c: SaleItemLine) =>
          c.itemId === item.id &&
          (c.note ?? "") === (note ?? "") &&
          normalizeUnit(c.unit ?? baseUnit) === chosenNorm;
        const existing = prev.find(matchesLine);
        if (existing) {
          return prev.map((c) => (matchesLine(c) ? { ...c, qty: c.qty + 1 } : c));
        }
        return [
          ...prev,
          {
            itemId: item.id,
            name: note ? `${item.name} (${note})` : item.name,
            qty: 1,
            price: scaledPrice,
            basePrice,
            unit: chosenUnit,
            note,
          },
        ];
      });
    },
    [state.unitConversions],
  );

  const setCartQty = useCallback((itemId: string, delta: number, note?: string, unit?: string) => {
    setLocalCart((prev) => {
      const unitNorm = unit !== undefined ? normalizeUnit(unit) : null;
      const lineMatches = (c: SaleItemLine) => {
        const matchesId = c.itemId === itemId;
        const matchesNote = note === undefined || (c.note ?? "") === note;
        const matchesUnit = unitNorm === null || normalizeUnit(c.unit ?? "pc") === unitNorm;
        return matchesId && matchesNote && matchesUnit;
      };
      // When decreasing from a catalog tile without specifying a unit, decrement only the last matching line
      let decrementedOnce = false;
      return prev
        .map((c) => {
          if (!lineMatches(c)) return c;
          if (unitNorm === null && note === undefined && delta < 0) {
            if (decrementedOnce) return c;
            decrementedOnce = true;
          }
          const nextQty = c.qty + delta;
          if (c.serialIds && c.serialIds.length > Math.max(0, nextQty)) {
            const limit = Math.max(0, Math.round(nextQty));
            return {
              ...c,
              qty: nextQty,
              serialIds: c.serialIds.slice(0, limit),
              serialNumbers: (c.serialNumbers ?? []).slice(0, limit),
            };
          }
          return { ...c, qty: nextQty };
        })
        .filter((c) => c.qty > 0);
    });
  }, []);

  const setCartLineUnit = useCallback(
    (
      itemId: string,
      note: string | undefined,
      currentUnit: string | undefined,
      nextUnit: string,
    ) => {
      const item = state.items.find((it) => it.id === itemId);
      const baseUnit = item?.sellBy?.trim() || "pc";
      const curNorm = normalizeUnit(currentUnit ?? baseUnit);
      const nextClean = nextUnit.trim() || baseUnit;
      const nextNorm = normalizeUnit(nextClean);
      if (curNorm === nextNorm) return;

      setLocalCart((prev) => {
        const sourceIdx = prev.findIndex(
          (c) =>
            c.itemId === itemId &&
            (c.note ?? "") === (note ?? "") &&
            normalizeUnit(c.unit ?? baseUnit) === curNorm,
        );
        if (sourceIdx < 0) return prev;
        const source = prev[sourceIdx];
        const lineBasePrice = source.basePrice ?? item?.price ?? source.price;
        const scaledPrice = scaleUnitPrice(
          lineBasePrice,
          nextClean,
          baseUnit,
          state.unitConversions,
          itemId,
        );

        const targetIdx = prev.findIndex(
          (c, idx) =>
            idx !== sourceIdx &&
            c.itemId === itemId &&
            (c.note ?? "") === (note ?? "") &&
            normalizeUnit(c.unit ?? baseUnit) === nextNorm,
        );

        if (targetIdx >= 0) {
          const target = prev[targetIdx];
          const mergedSerialIds = [...(target.serialIds ?? []), ...(source.serialIds ?? [])];
          const mergedSerialNumbers = [
            ...(target.serialNumbers ?? []),
            ...(source.serialNumbers ?? []),
          ];
          return prev
            .map((c, idx) =>
              idx === targetIdx
                ? {
                    ...c,
                    qty: roundQty4(c.qty + source.qty),
                    price: scaledPrice,
                    basePrice: lineBasePrice,
                    unit: nextClean,
                    ...(mergedSerialIds.length > 0 ? { serialIds: mergedSerialIds } : {}),
                    ...(mergedSerialNumbers.length > 0
                      ? { serialNumbers: mergedSerialNumbers }
                      : {}),
                  }
                : c,
            )
            .filter((_, idx) => idx !== sourceIdx);
        }

        return prev.map((c, idx) =>
          idx === sourceIdx
            ? {
                ...c,
                unit: nextClean,
                basePrice: lineBasePrice,
                price: scaledPrice,
              }
            : c,
        );
      });
    },
    [state.items, state.unitConversions],
  );

  const setCartLineSerials = useCallback(
    (
      itemId: string,
      serials: Array<{ id: string; serialNumber: string }>,
      note?: string,
      unit?: string,
    ) => {
      const ids = serials.map((s) => s.id);
      const numbers = serials.map((s) => s.serialNumber);
      const unitNorm = unit !== undefined ? normalizeUnit(unit) : null;
      setLocalCart((prev) =>
        prev.map((c) => {
          const matchesId = c.itemId === itemId;
          const matchesNote = note === undefined || (c.note ?? "") === note;
          const matchesUnit = unitNorm === null || normalizeUnit(c.unit ?? "pc") === unitNorm;
          return matchesId && matchesNote && matchesUnit
            ? { ...c, serialIds: ids, serialNumbers: numbers }
            : c;
        }),
      );
    },
    [],
  );

  const removeCartLine = useCallback((itemId: string, note?: string, unit?: string) => {
    const unitNorm = unit !== undefined ? normalizeUnit(unit) : null;
    setLocalCart((prev) =>
      prev.filter(
        (c) =>
          !(
            c.itemId === itemId &&
            (note === undefined || (c.note ?? "") === note) &&
            (unitNorm === null || normalizeUnit(c.unit ?? "pc") === unitNorm)
          ),
      ),
    );
  }, []);

  const clearCart = useCallback(() => {
    setLocalCart([]);
    setLocalDiscount(null);
  }, []);

  const holdCurrentOrder = useCallback(
    async (
      input:
        | string
        | {
            label?: string;
            customerId?: string;
            customerName?: string;
            orderType?: OrderFulfillmentType;
            tableId?: string | null;
            fulfillmentNote?: string;
            kitchenNote?: string;
          },
    ) => {
      if (!state.businessId || localCart.length === 0) return;
      const opts = typeof input === "string" ? { label: input } : input;
      const cleanLabel = (opts.label ?? "").trim() || "Walk-in order";
      const cleanCustomerId = opts.customerId?.trim() || undefined;
      const cleanCustomerName = opts.customerName?.trim() || undefined;
      const cleanOrderType = opts.orderType;
      const cleanTableId =
        cleanOrderType === "dine_in" || !cleanOrderType ? opts.tableId || undefined : undefined;
      const cleanFulfillmentNote =
        cleanOrderType === "deliver" || cleanOrderType === "pick_up"
          ? opts.fulfillmentNote?.trim() || undefined
          : undefined;
      const cleanKitchenNote =
        cleanOrderType === "dine_in" || !cleanOrderType
          ? opts.kitchenNote?.trim() || undefined
          : undefined;

      const saveHeldLocally = () => {
        const nextHeld: HeldOrder = {
          id: `offline-hold-${crypto.randomUUID().slice(0, 8)}`,
          label: cleanLabel,
          savedAt: "Just now",
          items: [...localCart],
          customerId: cleanCustomerId,
          customerName: cleanCustomerName,
          orderType: cleanOrderType,
          tableId: cleanTableId,
          fulfillmentNote: cleanFulfillmentNote,
          kitchenNote: cleanKitchenNote,
          discountPct: localDiscount?.pct ?? 0,
          ...(localDiscount?.amount != null ? { discountAmount: localDiscount.amount } : {}),
          discountLabel: localDiscount?.label,
          ...(localDiscount?.promoId ? { discountPromoId: localDiscount.promoId } : {}),
          ...(localDiscount?.source ? { discountSource: localDiscount.source } : {}),
          ...(localDiscount?.sourceMaxAmount != null
            ? { discountSourceMaxAmount: localDiscount.sourceMaxAmount }
            : {}),
        };
        setLocalUiOverrides((prev) => ({
          ...prev,
          heldOrders: [nextHeld, ...(prev.heldOrders ?? state.heldOrders)],
        }));
        setLocalCart([]);
        setLocalDiscount(null);
      };

      if (!hasConfiguredSupabaseEnv() || !isNavigatorOnline()) {
        saveHeldLocally();
        return;
      }

      try {
        await withOfflineTimeout(
          (async () => {
            const heldLocationId = await resolveConcreteWarehouseId(
              state.businessId!,
              state.activeWarehouseId ?? state.defaultWarehouseId,
            );
            const { error } = await db.from("held_orders").insert({
              business_id: state.businessId,
              location_id: heldLocationId,
              register_id: state.activeRegisterId,
              held_by: state.userId,
              label: cleanLabel,
              cart: localCart,
              meta: {
                discountPct: localDiscount?.pct ?? 0,
                ...(localDiscount?.amount != null ? { discountAmount: localDiscount.amount } : {}),
                discountLabel: localDiscount?.label ?? null,
                ...(localDiscount?.promoId ? { discountPromoId: localDiscount.promoId } : {}),
                ...(localDiscount?.source ? { discountSource: localDiscount.source } : {}),
                ...(localDiscount?.sourceMaxAmount != null
                  ? { discountSourceMaxAmount: localDiscount.sourceMaxAmount }
                  : {}),
                ...(cleanCustomerId ? { customerId: cleanCustomerId } : {}),
                ...(cleanCustomerName ? { customerName: cleanCustomerName } : {}),
                ...(cleanOrderType ? { orderType: cleanOrderType } : {}),
                ...(cleanTableId ? { tableId: cleanTableId } : {}),
                ...(cleanFulfillmentNote ? { fulfillmentNote: cleanFulfillmentNote } : {}),
                ...(cleanKitchenNote ? { kitchenNote: cleanKitchenNote } : {}),
              },
              status: "held",
            });
            if (error) throw error;
          })(),
          6500,
          "Hold order timed out",
        );
        setLocalCart([]);
        setLocalDiscount(null);
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          saveHeldLocally();
          return;
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.activeRegisterId,
      state.userId,
      state.heldOrders,
      localCart,
      localDiscount,
      refresh,
    ],
  );

  const resumeHeldOrder = useCallback(
    async (holdId: string): Promise<HeldOrder | null> => {
      if (!state.businessId) return null;
      const found = state.heldOrders.find((h) => h.id === holdId);
      if (!found) return null;
      setLocalCart(found.items);
      setLocalDiscount(
        found.discountPct || (found.discountAmount != null && found.discountAmount > 0)
          ? {
              pct: found.discountPct,
              ...(found.discountAmount != null ? { amount: found.discountAmount } : {}),
              label: found.discountLabel ?? `${found.discountPct}% off`,
              ...(found.discountPromoId ? { promoId: found.discountPromoId } : {}),
              ...(found.discountSource ? { source: found.discountSource } : {}),
              ...(found.discountSourceMaxAmount != null
                ? { sourceMaxAmount: found.discountSourceMaxAmount }
                : {}),
            }
          : null,
      );
      if (
        !hasConfiguredSupabaseEnv() ||
        !isNavigatorOnline() ||
        holdId.startsWith("offline-hold-")
      ) {
        setLocalUiOverrides((prev) => ({
          ...prev,
          heldOrders: (prev.heldOrders ?? state.heldOrders).filter((h) => h.id !== holdId),
        }));
        return found;
      }
      try {
        await withOfflineTimeout(
          Promise.resolve(
            db
              .from("held_orders")
              .update({ status: "resumed" })
              .eq("id", holdId)
              .eq("business_id", state.businessId),
          ),
          5000,
          "Resume order timed out",
        );
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          setLocalUiOverrides((prev) => ({
            ...prev,
            heldOrders: (prev.heldOrders ?? state.heldOrders).filter((h) => h.id !== holdId),
          }));
          return found;
        }
        throw err;
      }
      return found;
    },
    [state.businessId, state.heldOrders, refresh],
  );

  const completeSale = useCallback(
    async (input: {
      method: ShopSale["method"];
      customerName?: string;
      customerId?: string;
      cashGiven?: number;
      gcashRef?: string;
      splitPayments?: SplitPaymentLeg[];
      tableId?: string;
      useCartLines?: boolean;
      pin?: string | null;
      orderType?: OrderFulfillmentType;
      tableLabel?: string;
      fulfillmentNote?: string;
    }): Promise<ShopSale> => {
      if (!state.businessId) throw new Error("Complete shop setup first.");
      const table = input.tableId ? state.tables.find((tb) => tb.id === input.tableId) : null;
      const useCart = Boolean(input.useCartLines);
      const rawLines = table && !useCart ? table.items : localCart;
      if (rawLines.length === 0) throw new Error("Cart is empty.");

      const preferredSerialWarehouse = (() => {
        if (state.activeWarehouseId) return state.activeWarehouseId;
        for (const l of rawLines) {
          const whMap = state.productWarehouseStock[l.itemId];
          if (!whMap) continue;
          const best = Object.entries(whMap).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
          if (best && Number(best[1]) > 0) return best[0];
        }
        return state.defaultWarehouseId;
      })();

      const initialSerialAllocation = allocateSaleSerials({
        lines: rawLines,
        items: state.items,
        serials: state.serials,
        preferredWarehouseId: preferredSerialWarehouse,
      });
      const lines = initialSerialAllocation.lines;

      const resolvedOrderType: OrderFulfillmentType | undefined =
        input.orderType ?? table?.orderType ?? (table ? "dine_in" : undefined);
      const resolvedTableLabel =
        resolvedOrderType === "dine_in" || (!resolvedOrderType && table)
          ? input.tableLabel?.trim() || table?.number || undefined
          : undefined;
      const resolvedFulfillmentNote =
        resolvedOrderType === "deliver" || resolvedOrderType === "pick_up"
          ? input.fulfillmentNote?.trim() || undefined
          : undefined;
      const resolvedCashierName = state.activePosCashier?.name || state.userName || "Cashier";
      const baseSaleNotes = formatSaleFulfillmentNotes({
        orderType: resolvedOrderType,
        tableLabel: resolvedTableLabel,
        fulfillmentNote: resolvedFulfillmentNote,
      });
      const splitWalletLeg =
        input.method === "Split"
          ? (input.splitPayments ?? []).find((leg) => leg.method === "GCash")
          : undefined;
      const resolvedWalletAccountId =
        input.method === "GCash"
          ? input.walletAccountId?.trim() || undefined
          : splitWalletLeg?.walletAccountId?.trim() || undefined;
      const resolvedWalletAccountName =
        input.method === "GCash"
          ? input.walletAccountName?.trim() || undefined
          : splitWalletLeg?.walletAccountName?.trim() || undefined;
      const notesWithCashier = state.activePosCashier?.name
        ? appendCashierToSaleNotes(baseSaleNotes, resolvedCashierName)
        : baseSaleNotes;
      const saleNotes =
        resolvedWalletAccountName || resolvedWalletAccountId
          ? appendWalletAccountToSaleNotes(notesWithCashier, {
              walletAccountId: resolvedWalletAccountId,
              walletAccountName: resolvedWalletAccountName,
            })
          : notesWithCashier;

      const appliedDiscount = localDiscount;
      const saleId = crypto.randomUUID();
      const saleDate = dateInTimeZone(new Date(), state.timezone || DEFAULT_BUSINESS_TIMEZONE);
      const attachedCust = input.customerId
        ? state.customers.find((c) => c.id === input.customerId)
        : undefined;

      const isLocalPreview = !hasConfiguredSupabaseEnv();
      let shouldQueue = !isLocalPreview && !isNavigatorOnline();

      let loadedTaxWs: TaxWorkspaceData | null =
        queryClient.getQueryData<TaxWorkspaceData>(["tax-workspace", state.businessId]) ?? null;
      if (!shouldQueue) {
        try {
          loadedTaxWs = await withOfflineTimeout(
            loadBusinessTaxWorkspace(state.businessId),
            3500,
            "Tax workspace fetch timed out",
          );
        } catch {
          // Use cached query or shop-state fallback when workspace fetch is unavailable
        }
      }

      const activeRegisterObj = state.cashRegisters.find((r) => r.id === state.activeRegisterId);
      const registerIndex = state.activeRegisterId
        ? state.cashRegisters.findIndex((r) => r.id === state.activeRegisterId)
        : -1;
      const registerDigitsMatch = activeRegisterObj?.name?.match(/(\d+)/);
      const activeTerminalId = registerDigitsMatch?.[1]
        ? Math.max(1, Number(registerDigitsMatch[1]) || 1)
        : registerIndex >= 0
          ? registerIndex + 1
          : 1;

      const resolvedTaxSeq = resolveNextSequentialInvoiceNumber({
        existingReceiptNos: state.sales.map((s) => s.receiptNo),
        storedNextSequence: loadedTaxWs?.profile.numberSeriesConfig?.nextSalesSequence ?? 1,
        highWaterMark: readInvoiceHighWaterMark(state.businessId),
        prefix: loadedTaxWs?.profile.numberSeriesConfig?.salesInvoicePrefix,
        countryCode:
          loadedTaxWs?.profile.countryCode ?? resolvePackCountryCode(state.country || "PH"),
      });
      let posReceiptNo = computeNextPosReceiptNumber(
        activeTerminalId,
        state.sales.map((s) => s.receiptNo),
      );
      if (!shouldQueue && !isLocalPreview) {
        try {
          const { data: rpcPosNo, error: posNoErr } = await withOfflineTimeout(
            callRpc("next_pos_receipt_number", {
              _business_id: state.businessId,
              _terminal_id: activeTerminalId,
            }),
            2500,
            "POS sequence fetch timed out",
          );
          if (!posNoErr && typeof rpcPosNo === "string" && /^POS\d+-\d+$/i.test(rpcPosNo.trim())) {
            posReceiptNo = rpcPosNo.trim().toUpperCase();
          }
        } catch {
          // Use local per-register POS{TerminalID}-{000000} fallback when RPC is unavailable.
        }
      }
      const cleanInvoiceNo = posReceiptNo;
      const assignedSeq = resolvedTaxSeq.seq;

      const taxEval = evaluatePosOrderTax({
        businessId: state.businessId,
        documentId: saleId,
        documentNumber: cleanInvoiceNo,
        documentDate: saleDate,
        taxWorkspace: loadedTaxWs,
        fallbackShop: {
          businessId: state.businessId,
          country: state.country,
          taxStatus: state.taxStatus,
          vatRegistered: state.vatRegistered,
          tin: state.tin,
          address: state.address,
          shopName: state.shopName,
          currencyCode: state.currencyCode,
        },
        lines,
        items: state.items,
        unitConversions: state.unitConversions,
        customer: attachedCust
          ? {
              id: attachedCust.id,
              name: input.customerName?.trim() || attachedCust.name,
              notes: attachedCust.notes,
            }
          : null,
        activeDiscount: appliedDiscount,
      });

      const subtotal = taxEval.subtotal;
      const discountAmount = taxEval.discountAmount;
      const total = taxEval.total;
      const cartLines = taxEval.dbSubmissionLines;
      const orderDiscount = taxEval.dbOrderDiscount;
      const orderDiscountType = taxEval.dbOrderDiscountType;
      const statutoryDiscountType = taxEval.statutoryDiscountType;
      const statutoryBuyerName =
        input.customerName?.trim() ||
        attachedCust?.name?.trim() ||
        (statutoryDiscountType ? "Senior / PWD Customer" : null);
      const statutoryBuyerId =
        taxEval.statutoryBuyerId || appliedDiscount?.idNumber?.trim() || null;
      const computedDbTotals = orderTotals(cartLines, {
        taxInclusive: taxEval.priceIncludesTax,
        orderDiscount,
        orderDiscountType,
      });
      const paymentAmount = computedDbTotals.total;
      const frozenReceiptSnapshot = taxEval.calculation
        ? buildReceiptPresentationSnapshot({
            profile: taxEval.profile,
            displayName: state.shopName || taxEval.profile.legalEntityName || "My Shop",
            logoUrl: state.businessLogoUrl,
            useRegisteredAddress: state.useRegisteredAddress,
            storeAddress: state.customAddress,
            footerMessage: state.receiptFooter || state.receiptSettings.footer || "",
            currencyCode:
              state.currencyCode ||
              getCountryPack(taxEval.profile.countryCode).currencyCode ||
              "PHP",
            calculation: taxEval.calculation,
            itemSerialNumbers: lines.map((l) => l.serialNumbers),
            showVat: state.showVatOnReceipt,
            buyerTaxId: taxEval.buyerTaxId,
            statutoryBuyerId: taxEval.statutoryBuyerId,
          })
        : null;
      let resolvedCheckoutLines = lines;

      const dbMethod = toDbPaymentMethod(input.method);
      const normalizedSplitLegs: SalePaymentBreakdownEntry[] | undefined =
        input.method === "Split" && input.splitPayments && input.splitPayments.length > 0
          ? (() => {
              const positive = input.splitPayments.filter((p) => Number(p.amount) > 0);
              if (positive.length >= 2) {
                const firstAmt = roundSplitMoney(
                  Math.min(
                    Math.max(0.01, Number(positive[0].amount)),
                    Math.max(0.01, paymentAmount - 0.01),
                  ),
                );
                const secondAmt = roundSplitMoney(Math.max(0.01, paymentAmount - firstAmt));
                return [
                  {
                    method: positive[0].method,
                    amount: firstAmt,
                    ...(positive[0].method !== "Cash" && positive[0].reference?.trim()
                      ? { reference: positive[0].reference.trim() }
                      : {}),
                    ...(positive[0].method === "GCash" && positive[0].walletAccountId?.trim()
                      ? { walletAccountId: positive[0].walletAccountId.trim() }
                      : {}),
                    ...(positive[0].method === "GCash" && positive[0].walletAccountName?.trim()
                      ? { walletAccountName: positive[0].walletAccountName.trim() }
                      : {}),
                  },
                  {
                    method: positive[1].method,
                    amount: secondAmt,
                    ...(positive[1].method !== "Cash" && positive[1].reference?.trim()
                      ? { reference: positive[1].reference.trim() }
                      : {}),
                    ...(positive[1].method === "GCash" && positive[1].walletAccountId?.trim()
                      ? { walletAccountId: positive[1].walletAccountId.trim() }
                      : {}),
                    ...(positive[1].method === "GCash" && positive[1].walletAccountName?.trim()
                      ? { walletAccountName: positive[1].walletAccountName.trim() }
                      : {}),
                  },
                ];
              }
              return positive.map((p) => ({
                method: p.method,
                amount: roundSplitMoney(p.amount),
                ...(p.method !== "Cash" && p.reference?.trim()
                  ? { reference: p.reference.trim() }
                  : {}),
                ...(p.method === "GCash" && p.walletAccountId?.trim()
                  ? { walletAccountId: p.walletAccountId.trim() }
                  : {}),
                ...(p.method === "GCash" && p.walletAccountName?.trim()
                  ? { walletAccountName: p.walletAccountName.trim() }
                  : {}),
              }));
            })()
          : undefined;
      const payments =
        input.method === "Pay later"
          ? []
          : normalizedSplitLegs && normalizedSplitLegs.length > 0
            ? normalizedSplitLegs.map((leg) => ({
                method: toDbPaymentMethod(leg.method),
                amount: roundSplitMoney(leg.amount),
                tendered: leg.method === "Cash" ? roundSplitMoney(leg.amount) : null,
                ...(leg.reference ? { reference: leg.reference } : {}),
              }))
            : [
                {
                  method: dbMethod,
                  amount: paymentAmount,
                  tendered: input.cashGiven ?? null,
                  ...((input.method === "GCash" || input.method === "Card") &&
                  input.gcashRef?.trim()
                    ? { reference: input.gcashRef.trim() }
                    : {}),
                },
              ];

      const buildOfflineSalePayload = () => ({
        id: saleId,
        businessId: state.businessId!,
        customerId: input.customerId ?? null,
        customerName: input.customerName ?? null,
        orderType: resolvedOrderType,
        tableLabel: resolvedTableLabel,
        fulfillmentNote: resolvedFulfillmentNote,
        notes: saleNotes,
        locationId: state.activeWarehouseId,
        registerId: state.activeRegisterId,
        saleDate,
        orderDiscount,
        orderDiscountType,
        statutoryDiscountType,
        statutoryBuyerName,
        statutoryBuyerId,
        statutoryBuyerTin: taxEval.buyerTaxId,
        statutoryItemsEligible: !!statutoryDiscountType,
        taxInclusive: taxEval.priceIncludesTax,
        receiptSnapshot: frozenReceiptSnapshot as unknown as Record<string, unknown>,
        lines: cartLines,
        payments,
        total,
        offline: true,
        pendingInvoiceNumber: true,
      });

      if (shouldQueue) {
        await enqueueOfflineSale(buildOfflineSalePayload());
        await reloadOfflineQueues();
      } else if (!isLocalPreview) {
        try {
          await withOfflineTimeout(
            (async () => {
              // Verify active register is still open to avoid stale closed-register errors
              let resolvedRegisterId = state.activeRegisterId;
              if (resolvedRegisterId) {
                const { data: regRow } = await db
                  .from("cash_registers")
                  .select("id,status")
                  .eq("id", resolvedRegisterId)
                  .eq("business_id", state.businessId)
                  .maybeSingle();
                if (!regRow || regRow.status !== "open") {
                  const { data: fallbackReg } = await db
                    .from("cash_registers")
                    .select("id")
                    .eq("business_id", state.businessId)
                    .eq("status", "open")
                    .order("opened_at", { ascending: false })
                    .limit(1)
                    .maybeSingle();
                  resolvedRegisterId = fallbackReg?.id ? String(fallbackReg.id) : null;
                }
              }

              // Resolve active warehouse id reliably, preferring stocked warehouse when "All locations" is active
              let resolvedLocationId = await resolveConcreteWarehouseId(
                state.businessId!,
                state.activeWarehouseId ?? state.defaultWarehouseId,
              );

              const cartProductIds = Array.from(
                new Set(lines.map((l) => l.itemId).filter(Boolean)),
              );
              const serializedProductIds = Array.from(
                new Set(
                  lines
                    .filter((l) => {
                      const it = state.items.find((x) => x.id === l.itemId);
                      return (
                        (Boolean(it?.trackSerials) || (l.serialIds?.length ?? 0) > 0) &&
                        it?.trackStock !== false
                      );
                    })
                    .map((l) => l.itemId),
                ),
              );

              let dbAllocationLines = lines;
              let dbSubmissionLinesToSend = cartLines;

              if (cartProductIds.length > 0) {
                const qtyNeededByProduct = new Map<string, number>();
                for (const l of lines) {
                  qtyNeededByProduct.set(
                    l.itemId,
                    (qtyNeededByProduct.get(l.itemId) ?? 0) + Math.max(0, Number(l.qty) || 0),
                  );
                }

                const [{ data: balRows }, { data: prodStockRows }, { data: snRows }] =
                  await Promise.all([
                    db
                      .from("inventory_balances")
                      .select("product_id,warehouse_id,quantity")
                      .eq("business_id", state.businessId)
                      .in("product_id", cartProductIds),
                    db
                      .from("products")
                      .select("id,stock,track_stock,track_serial")
                      .eq("business_id", state.businessId)
                      .in("id", cartProductIds),
                    serializedProductIds.length > 0
                      ? db
                          .from("serial_numbers")
                          .select("id,product_id,serial_number,warehouse_id,status,created_at")
                          .eq("business_id", state.businessId)
                          .in("product_id", serializedProductIds)
                          .eq("status", "in_stock")
                          .order("created_at", { ascending: true })
                      : Promise.resolve({ data: [] as Row[] }),
                  ]);

                const totalAllWhBalByProd = new Map<string, number>();
                const whBalByProdWh = new Map<string, Map<string, number>>();
                for (const b of (balRows ?? []) as Row[]) {
                  const pid = String(b.product_id ?? "");
                  if (!pid) continue;
                  const qty = Number(b.quantity ?? 0);
                  totalAllWhBalByProd.set(pid, (totalAllWhBalByProd.get(pid) ?? 0) + qty);
                  const whId = b.warehouse_id ? String(b.warehouse_id) : "";
                  if (whId) {
                    const byWh = whBalByProdWh.get(pid) ?? new Map<string, number>();
                    byWh.set(whId, (byWh.get(whId) ?? 0) + qty);
                    whBalByProdWh.set(pid, byWh);
                  }
                }

                const prodStockByProd = new Map<
                  string,
                  { stock: number; trackStock: boolean; trackSerial: boolean }
                >();
                for (const pr of (prodStockRows ?? []) as Row[]) {
                  prodStockByProd.set(String(pr.id), {
                    stock: Number(pr.stock ?? 0),
                    trackStock: pr.track_stock !== false,
                    trackSerial: Boolean(pr.track_serial),
                  });
                }

                // When "All locations" is active and default warehouse lacks balance for cart items,
                // target the warehouse that actually holds stock so sale deductions hit real inventory_balances.
                if (!state.activeWarehouseId) {
                  const candidateWhScores = new Map<string, number>();
                  for (const [pid, neededQty] of qtyNeededByProduct.entries()) {
                    const byWh = whBalByProdWh.get(pid);
                    if (!byWh) continue;
                    const defaultBal = resolvedLocationId ? (byWh.get(resolvedLocationId) ?? 0) : 0;
                    if (defaultBal >= neededQty) continue;
                    for (const [whId, qty] of byWh.entries()) {
                      if (qty > 0) {
                        candidateWhScores.set(
                          whId,
                          (candidateWhScores.get(whId) ?? 0) + Math.min(qty, neededQty),
                        );
                      }
                    }
                  }
                  let bestAltWh: string | null = null;
                  let bestScore = 0;
                  for (const [whId, score] of candidateWhScores.entries()) {
                    if (score > bestScore) {
                      bestScore = score;
                      bestAltWh = whId;
                    }
                  }
                  if (bestAltWh) {
                    resolvedLocationId = bestAltWh;
                  }
                }

                // Refresh serial FIFO allocation against live database rows if any tracked item still needs serials
                const liveSnCandidates = ((snRows ?? []) as Row[]).map((s) => ({
                  id: String(s.id),
                  productId: String(s.product_id),
                  serialNumber: String(s.serial_number ?? ""),
                  status: String(s.status ?? "in_stock"),
                  warehouseId: s.warehouse_id ? String(s.warehouse_id) : null,
                  createdAtIso: s.created_at ? String(s.created_at) : null,
                }));
                if (liveSnCandidates.length > 0) {
                  const liveAlloc = allocateSaleSerials({
                    lines,
                    items: state.items,
                    serials: liveSnCandidates,
                    preferredWarehouseId: resolvedLocationId,
                  });
                  dbAllocationLines = liveAlloc.lines;
                  resolvedCheckoutLines = dbAllocationLines;
                  if (frozenReceiptSnapshot) {
                    const liveItemSerials = resolvedCheckoutLines.map((l) =>
                      normalizeReceiptSerialNumbers(l.serialNumbers),
                    );
                    if (liveItemSerials.some((arr) => arr.length > 0)) {
                      frozenReceiptSnapshot.itemSerialNumbers = liveItemSerials;
                    }
                  }
                  dbSubmissionLinesToSend = cartLines.map((cl, idx) => {
                    const allocLine = dbAllocationLines[idx];
                    const ids = allocLine?.serialIds?.length ? allocLine.serialIds : cl.serial_ids;
                    return ids?.length ? { ...cl, serial_ids: ids } : cl;
                  });
                }

                // Only seed missing stock from in_stock serials when BOTH inventory_balances across all warehouses
                // AND legacy products.stock are empty (<= 0) — never fabricate +delta when stock already exists!
                if (serializedProductIds.length > 0) {
                  const matchingWhSerialsByProd = new Map<string, number>();
                  for (const s of liveSnCandidates) {
                    if (
                      resolvedLocationId &&
                      s.warehouseId &&
                      s.warehouseId !== resolvedLocationId
                    ) {
                      continue;
                    }
                    matchingWhSerialsByProd.set(
                      s.productId,
                      (matchingWhSerialsByProd.get(s.productId) ?? 0) + 1,
                    );
                  }
                  for (const pid of serializedProductIds) {
                    const neededQty = qtyNeededByProduct.get(pid) ?? 0;
                    const totalAllWhBal = totalAllWhBalByProd.get(pid) ?? 0;
                    const legacyProductStock = prodStockByProd.get(pid)?.stock ?? 0;
                    const matchingSerialCount = matchingWhSerialsByProd.get(pid) ?? 0;
                    if (
                      neededQty > 0 &&
                      totalAllWhBal <= 0 &&
                      legacyProductStock <= 0 &&
                      matchingSerialCount > 0
                    ) {
                      const syncDelta = Math.min(neededQty, matchingSerialCount);
                      const it = state.items.find((x) => x.id === pid);
                      const { error: syncMoveErr } = await db.from("inventory_movements").insert({
                        business_id: state.businessId,
                        product_id: pid,
                        warehouse_id: resolvedLocationId,
                        type: "adjustment_in",
                        quantity: syncDelta,
                        base_quantity: syncDelta,
                        unit_cost: it?.cost ?? 0,
                        total_cost: syncDelta * (it?.cost ?? 0),
                        reference: "Serial sync",
                        reference_type: "serial",
                        reason: "Matched in-stock serial numbers",
                        movement_date: saleDate,
                        created_by: state.userId ?? null,
                      });
                      if (syncMoveErr) {
                        throw new Error(
                          extractErrorMessage(
                            syncMoveErr,
                            "Could not sync warehouse stock for serial numbers.",
                          ),
                        );
                      }
                    }
                  }
                }
              }

              await createAndCompletePosSale({
                saleId,
                businessId: state.businessId!,
                customerId: input.customerId ?? null,
                locationId: resolvedLocationId,
                registerId: resolvedRegisterId,
                currency: state.currencyCode,
                taxInclusive: taxEval.priceIncludesTax,
                saleDate,
                orderDiscount,
                orderDiscountType,
                statutoryDiscountType,
                statutoryDiscountAmount: taxEval.dbStatutoryDiscountAmount,
                statutoryBuyerName,
                statutoryBuyerId,
                statutoryBuyerTin: taxEval.buyerTaxId,
                statutoryEligibilityConfirmed: !!statutoryDiscountType,
                lines: dbSubmissionLinesToSend,
                paymentMethod: dbMethod,
                payments,
                pin: input.pin ?? null,
                notes: saleNotes,
              });
              const soldSerialIds = dbAllocationLines
                .flatMap((l) => l.serialIds ?? [])
                .filter(Boolean);
              if (soldSerialIds.length > 0) {
                const { error: serialErr } = await db
                  .from("serial_numbers")
                  .update({ status: "sold" })
                  .in("id", soldSerialIds)
                  .eq("business_id", state.businessId)
                  .neq("status", "sold");
                if (serialErr) {
                  throw new Error(
                    extractErrorMessage(
                      serialErr,
                      "Sale completed, but failed to update serial number status.",
                    ),
                  );
                }
              }
            })(),
            12000,
            "POS checkout timed out",
          );
        } catch (err) {
          if (isLikelyOfflineError(err)) {
            shouldQueue = true;
            await enqueueOfflineSale(buildOfflineSalePayload());
            await reloadOfflineQueues();
          } else {
            throw err;
          }
        }
      }

      let assignedBirDocNo: string | null = null;
      let assignedPayRef: string | null = null;
      let pendingBirNumber = shouldQueue;
      if (!shouldQueue && !isLocalPreview) {
        try {
          const birRes = await withOfflineTimeout(
            finalizePosBirDocumentRpc({
              saleId,
              clientTxId: saleId,
              terminalId: state.activeRegisterId ?? null,
              customerRegisteredName: input.customerName?.trim() || attachedCust?.name || null,
              customerTin: taxEval.buyerTaxId ?? null,
              customerAddress: attachedCust?.address?.trim() || null,
              customerBusinessStyle: null,
            }),
            6000,
            "BIR Sales Invoice numbering timed out",
          );
          if (birRes?.document_number) {
            assignedBirDocNo = birRes.document_number;
            assignedPayRef = birRes.payment_reference_no ?? null;
            pendingBirNumber = false;
            removePendingBirFinalization(state.businessId, saleId);
          }
        } catch (birErr) {
          if (!isMissingUnifiedBirRpcError(birErr)) {
            pendingBirNumber = true;
            enqueuePendingBirFinalization({
              saleId,
              businessId: state.businessId,
              clientTxId: saleId,
              terminalId: state.activeRegisterId ?? null,
              customerRegisteredName: input.customerName?.trim() || attachedCust?.name || null,
              customerTin: taxEval.buyerTaxId ?? null,
              customerAddress: attachedCust?.address?.trim() || null,
              customerBusinessStyle: null,
              lastError: birErr instanceof Error ? birErr.message : String(birErr),
            });
            toast.warning("Sale saved. Invoice number queued for FIFO retry when back online.");
          }
        }
      }

      if (input.tableId && (!useCart || (table && table.items.length === 0))) {
        const nextTables = state.tables.map((tb) =>
          tb.id === input.tableId
            ? {
                ...tb,
                status: "Free" as const,
                items: [],
                guests: undefined,
                customerId: undefined,
                customerName: undefined,
                orderType: undefined,
                kitchenNote: "",
                sentToKitchen: false,
                productionStatus: "Idle" as const,
                productionSentAt: undefined,
                productionUpdatedAt: undefined,
                sentByName: undefined,
              }
            : tb,
        );
        if (hasConfiguredSupabaseEnv()) {
          await saveTablesImpl(state.businessId, nextTables).catch(() => {});
        } else {
          setLocalUiOverrides((p) => ({ ...p, tables: nextTables }));
        }
      }
      if (!input.tableId || useCart) {
        setLocalCart([]);
      }
      setLocalDiscount(null);

      // Post immutable tax snapshot, double-entry journal & EIS queue payload (best-effort when online)
      if (!shouldQueue && taxEval.calculation) {
        try {
          const calc = taxEval.calculation;
          const resolvedName = input.customerName?.trim() || attachedCust?.name || "Walk-in";
          const taxCtx = {
            businessId: state.businessId,
            documentType: "pos_sale" as const,
            documentId: saleId,
            documentNumber: cleanInvoiceNo,
            documentDate: saleDate,
            scope: "sales" as const,
            customerId: input.customerId ?? null,
            customerName: resolvedName,
            customerTaxId: taxEval.buyerTaxId,
            shipToState: taxEval.shipToState,
            statutoryDiscountType: taxEval.statutoryDiscountType,
            statutoryBuyerId: taxEval.statutoryBuyerId,
            profile: taxEval.profile,
            countryPack: taxEval.countryPack,
            regimes: taxEval.regimes,
            rules: taxEval.rules,
            withholdingCategories: taxEval.withholdingCategories,
            businessTaxCodes: taxEval.businessTaxCodes,
            overrides: taxEval.overrides,
            receiptPresentation: frozenReceiptSnapshot as unknown as Record<string, unknown>,
          };
          await persistPostedTaxArtifacts({
            ctx: taxCtx,
            lines: taxEval.taxLines,
            calculation: calc,
            eisInput: {
              documentType: "pos_sale",
              documentId: saleId,
              documentNumber: cleanInvoiceNo,
              issuedAtIso: new Date().toISOString(),
              currencyCode: taxEval.countryPack.currencyCode || state.currencyCode || "PHP",
              buyerName: resolvedName,
              buyerTin: taxEval.buyerTaxId,
              statutoryId: taxEval.statutoryBuyerId,
              vatableSales: calc.totals.vatableSales,
              vatAmount: calc.totals.taxAmount,
              vatExemptSales: calc.totals.exemptSales,
              zeroRatedSales: calc.totals.zeroRatedSales,
              statutoryDiscount: calc.totals.statutoryDiscount,
              withholdingTax: calc.totals.withholdingAmount,
              total: calc.totals.total,
              items: calc.lines.map((cl) => ({
                description: cl.description,
                quantity: cl.quantity,
                unitPrice: cl.unitPrice,
                taxCode: cl.taxCode,
                taxRate: cl.rate,
                taxAmount: cl.taxAmount,
                lineTotal: cl.lineTotal,
              })),
            },
          });
          await bumpNextSalesSequence(
            state.businessId,
            taxEval.profile.numberSeriesConfig,
            assignedSeq + 1,
          );
        } catch {
          // Do not block POS checkout if tax snapshot migration has not yet run on host
        }
      }
      writeInvoiceHighWaterMark(state.businessId, assignedSeq);

      const nowTime = new Date().toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit",
      });
      const effectiveReceiptNo = pendingBirNumber
        ? PENDING_INVOICE_LABEL
        : assignedBirDocNo && /^POS\d+-\d+$/i.test(assignedBirDocNo.trim())
          ? assignedBirDocNo.trim().toUpperCase()
          : cleanInvoiceNo;
      const completedSale: ShopSale = {
        id: saleId,
        receiptNo: effectiveReceiptNo,
        ...(assignedBirDocNo ? { birDocumentNumber: assignedBirDocNo } : {}),
        ...(assignedPayRef ? { paymentReferenceNo: assignedPayRef } : {}),
        ...(pendingBirNumber ? { pendingInvoiceNumber: true } : {}),
        reprintCount: 0,
        createdAt: new Date().toISOString(),
        timeLabel: `Today, ${nowTime}`,
        customerId: input.customerId,
        customerName: input.customerName?.trim() || attachedCust?.name || "Walk-in",
        customerEmail: attachedCust?.email?.trim() || undefined,
        cashierName: state.activePosCashier?.name || state.userName || "Cashier",
        method: input.method,
        ...(normalizedSplitLegs && normalizedSplitLegs.length > 0
          ? { paymentBreakdown: normalizedSplitLegs }
          : {}),
        items: resolvedCheckoutLines.map((line, idx) => {
          const code =
            frozenReceiptSnapshot?.itemTaxCodes?.[idx]?.trim() ||
            taxEval.itemTaxCodes[idx] ||
            undefined;
          return code ? { ...line, taxCode: code } : line;
        }),
        subtotal,
        discountLabel: appliedDiscount?.label,
        discountAmount,
        discountIdNumber: appliedDiscount?.idNumber,
        buyerTaxId: taxEval.buyerTaxId ?? undefined,
        total,
        cashGiven: input.method === "Split" ? undefined : input.cashGiven,
        changeGiven:
          input.method === "Cash" && input.cashGiven
            ? Math.max(0, input.cashGiven - total)
            : undefined,
        ...(input.gcashRef?.trim() ? { gcashRef: input.gcashRef.trim() } : {}),
        ...(resolvedWalletAccountId ? { walletAccountId: resolvedWalletAccountId } : {}),
        ...(resolvedWalletAccountName ? { walletAccountName: resolvedWalletAccountName } : {}),
        status: input.method === "Pay later" ? "Pay later" : "Paid",
        queuedOffline: shouldQueue,
        orderType: resolvedOrderType,
        tableLabel: resolvedTableLabel,
        fulfillmentNote: resolvedFulfillmentNote,
        tax: taxEval.taxAmount,
        ...(taxEval.calculation
          ? {
              vatableAmount:
                taxEval.profile.countryCode === "PH" && taxEval.profile.taxStatus === "non_vat"
                  ? 0
                  : taxEval.calculation.totals.vatableSales,
              vatAmount:
                taxEval.profile.countryCode === "PH" && taxEval.profile.taxStatus === "non_vat"
                  ? 0
                  : taxEval.calculation.totals.taxAmount,
              vatExemptAmount: taxEval.calculation.totals.exemptSales,
              zeroRatedAmount: taxEval.calculation.totals.zeroRatedSales,
              nonVatAmount:
                taxEval.profile.countryCode === "PH" && taxEval.profile.taxStatus === "non_vat"
                  ? taxEval.calculation.totals.total
                  : 0,
            }
          : {}),
        receiptSnapshot: frozenReceiptSnapshot,
      };

      if (isLocalPreview) {
        const curShop = loadLocalPreviewShop();
        const prevGrand = Number(
          curShop.lastGrandTotal ??
            curShop.sales
              .filter((s) => s.status !== "Refunded")
              .reduce((sum, s) => sum + Number(s.total ?? 0), 0),
        );
        const nextGrand =
          completedSale.status === "Refunded" ? prevGrand : prevGrand + completedSale.total;
        completedSale.grandTotalBefore = prevGrand;
        completedSale.grandTotalAfter = nextGrand;

        const previewActor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const { nextItems, movements: deductedMovements } = applyPreviewSaleStockDeduction({
          items: curShop.items,
          recipes: curShop.recipes,
          unitConversions: curShop.unitConversions ?? state.unitConversions,
          lines: completedSale.items,
        });
        const previewSaleMovements = deductedMovements.map((m) => ({
          id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
          itemId: m.itemId,
          itemName: m.itemName,
          unit: m.unit,
          ...(m.enteredQuantity !== undefined ? { enteredQuantity: m.enteredQuantity } : {}),
          ...(m.enteredUnit !== undefined ? { enteredUnit: m.enteredUnit } : {}),
          ...(m.unitCost !== undefined ? { unitCost: m.unitCost } : {}),
          ...(m.totalCost !== undefined ? { totalCost: m.totalCost } : {}),
          rawType: m.rawType,
          typeLabel: m.typeLabel,
          direction: m.direction,
          quantity: m.quantity,
          signedQuantity: m.signedQuantity,
          reason: m.reason,
          reference: completedSale.receiptNo,
          date: formatShortDate(completedSale.createdAt),
          createdAt: completedSale.createdAt,
          createdById: state.userId ?? PREVIEW_AUTH_USER.id,
          initiatedBy: previewActor,
        }));
        const soldSerialIdSet = new Set(
          resolvedCheckoutLines.flatMap((l) => l.serialIds ?? []).filter(Boolean),
        );
        const nextPreviewSerials =
          soldSerialIdSet.size > 0
            ? (curShop.serials ?? []).map((s) =>
                soldSerialIdSet.has(s.id) ? { ...s, status: "sold" as const } : s,
              )
            : curShop.serials;
        updateLocalPreviewShop({
          lastGrandTotal: nextGrand,
          items: nextItems,
          sales: [
            {
              ...completedSale,
              method: completedSale.method,
              ...(completedSale.paymentBreakdown
                ? { paymentBreakdown: completedSale.paymentBreakdown }
                : {}),
              status: completedSale.status,
              receiptSnapshot: frozenReceiptSnapshot as unknown as Record<string, unknown>,
            },
            ...curShop.sales,
          ],
          stockMovements: [...previewSaleMovements, ...(curShop.stockMovements ?? [])],
          ...(nextPreviewSerials ? { serials: nextPreviewSerials } : {}),
        });
        void queryClient.invalidateQueries({ queryKey: ["tax-workspace"] });
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();

      return completedSale;
    },
    [state, localCart, localDiscount, refresh, reloadOfflineQueues, queryClient],
  );

  const refundSale = useCallback(
    async (saleId: string, reason = "Customer refund") => {
      if (hasConfiguredSupabaseEnv()) {
        const { error } = await callRpc("void_sale", { _sale_id: saleId, _reason: reason });
        if (error) throw error;
        if (state.businessId) {
          const { data: voidedItems } = await db
            .from("sale_items")
            .select("serial_ids")
            .eq("sale_id", saleId)
            .eq("business_id", state.businessId);
          const refundedIdsFromDb = ((voidedItems ?? []) as Row[])
            .flatMap((r) => (Array.isArray(r.serial_ids) ? r.serial_ids.map(String) : []))
            .filter(Boolean);
          const matchedLocalSale = state.sales.find((s) => s.id === saleId);
          const refundedIds =
            refundedIdsFromDb.length > 0
              ? refundedIdsFromDb
              : (matchedLocalSale?.items.flatMap((l) => l.serialIds ?? []).filter(Boolean) ?? []);
          if (refundedIds.length > 0) {
            await db
              .from("serial_numbers")
              .update({ status: "returned" })
              .in("id", refundedIds)
              .eq("business_id", state.businessId)
              .eq("status", "sold");
          }
        }
      } else {
        const curShop = loadLocalPreviewShop();
        const targetSale = curShop.sales.find((s) => s.id === saleId);
        if (targetSale && targetSale.status !== "Refunded") {
          const matchedMoves = (curShop.stockMovements ?? []).filter(
            (m) => m.reference === targetSale.receiptNo,
          );
          const { nextItems, returnMovements } = applyPreviewSaleRefundStockRestore({
            items: curShop.items,
            saleLines: targetSale.items,
            unitConversions: curShop.unitConversions ?? state.unitConversions,
            recordedSaleMovements: matchedMoves,
            reason,
          });
          const nowIso = new Date().toISOString();
          const previewActor =
            resolveAccountDisplayName({
              fullName: state.userName || PREVIEW_AUTH_USER.name,
              email: state.userEmail || PREVIEW_AUTH_USER.email,
            }) ?? "System";
          const previewReturnMoves = returnMovements.map((m) => ({
            id: `preview-ret-${crypto.randomUUID().slice(0, 8)}`,
            itemId: m.itemId,
            itemName: m.itemName,
            unit: m.unit,
            ...(m.enteredQuantity !== undefined ? { enteredQuantity: m.enteredQuantity } : {}),
            ...(m.enteredUnit !== undefined ? { enteredUnit: m.enteredUnit } : {}),
            ...(m.unitCost !== undefined ? { unitCost: m.unitCost } : {}),
            ...(m.totalCost !== undefined ? { totalCost: m.totalCost } : {}),
            rawType: m.rawType,
            typeLabel: m.typeLabel,
            direction: m.direction,
            quantity: m.quantity,
            signedQuantity: m.signedQuantity,
            reason: m.reason,
            reference: targetSale.receiptNo,
            date: formatShortDate(nowIso),
            createdAt: nowIso,
            createdById: state.userId ?? PREVIEW_AUTH_USER.id,
            initiatedBy: previewActor,
          }));
          const refundedSerialIds = new Set(
            targetSale.items.flatMap((l) => l.serialIds ?? []).filter(Boolean),
          );
          const nextPreviewSerials =
            refundedSerialIds.size > 0
              ? (curShop.serials ?? []).map((s) =>
                  refundedSerialIds.has(s.id) ? { ...s, status: "returned" as const } : s,
                )
              : curShop.serials;
          updateLocalPreviewShop({
            items: nextItems,
            sales: curShop.sales.map((s) =>
              s.id === saleId ? { ...s, status: "Refunded" as const } : s,
            ),
            stockMovements: [...previewReturnMoves, ...(curShop.stockMovements ?? [])],
            ...(nextPreviewSerials ? { serials: nextPreviewSerials } : {}),
          });
        }
      }
      if (state.businessId) {
        const matched = state.sales.find((s) => s.id === saleId);
        await recordDocumentVoidLog({
          businessId: state.businessId,
          documentType: "sale",
          documentNumber: matched?.receiptNo ?? saleId.slice(0, 8),
          documentId: saleId,
          reason,
        });
      }
      if (!hasConfiguredSupabaseEnv()) {
        void queryClient.invalidateQueries({ queryKey: ["tax-workspace"] });
      }
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
    },
    [
      refresh,
      state.businessId,
      state.sales,
      state.userId,
      state.userName,
      state.userEmail,
      queryClient,
    ],
  );

  const collectCustomerBalance = useCallback(
    async (customerId: string, amount: number) => {
      if (!state.businessId) return;
      const cust = state.customers.find((c) => c.id === customerId);
      const nextBal = Math.max(0, (cust?.balanceOwed ?? 0) - amount);
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          customers: curShop.customers.map((c) =>
            c.id === customerId ? { ...c, balanceOwed: nextBal, lastVisit: "Today" } : c,
          ),
        });
        refresh();
        return;
      }
      const queueCollect = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "customer_collect",
          title: cust?.name ?? "Customer collection",
          summary: `Collect ${amount}`,
          payload: {
            customerId,
            customerName: cust?.name ?? "Customer",
            amount,
          },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueCollect();
        return;
      }
      try {
        await db
          .from("customers")
          .update({ balance: nextBal })
          .eq("id", customerId)
          .eq("business_id", state.businessId);
        const { data: openAr } = await db
          .from("accounts_receivable")
          .select("*")
          .eq("business_id", state.businessId)
          .eq("customer_id", customerId)
          .neq("status", "paid")
          .order("created_at");
        let remaining = amount;
        for (const row of (openAr ?? []) as Row[]) {
          if (remaining <= 0) break;
          const owed = Math.max(0, Number(row.amount ?? 0) - Number(row.paid ?? 0));
          const apply = Math.min(owed, remaining);
          const newPaid = Number(row.paid ?? 0) + apply;
          await db
            .from("accounts_receivable")
            .update({
              paid: newPaid,
              status: newPaid >= Number(row.amount ?? 0) ? "paid" : "partially_paid",
            })
            .eq("id", row.id)
            .eq("business_id", state.businessId);
          remaining -= apply;
        }
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueCollect();
          return;
        }
        throw err;
      }
    },
    [state.businessId, state.customers, refresh, reloadOfflineQueues],
  );

  const payBill = useCallback(
    async (
      billId: string,
      options?: {
        paymentMethod?: string;
        paidAt?: string;
        breakdown?: PhWithholdingBreakdown;
        supplierId?: string | null;
        journalEntryId?: string | null;
      },
    ) => {
      if (!state.businessId) return;
      const bill = state.bills.find((b) => b.id === billId);
      if (!bill) return;
      const paidAtIso = options?.paidAt || new Date().toISOString();
      const bd = options?.breakdown;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          bills: (curShop.bills ?? []).map((b) =>
            b.id === billId
              ? {
                  ...b,
                  status: "Paid",
                  paidAt: paidAtIso,
                  paymentMethod: options?.paymentMethod ?? b.paymentMethod ?? "Cash",
                  supplierId: options?.supplierId ?? b.supplierId,
                  subjectToEwt: bd ? bd.subjectToWithholding : b.subjectToEwt,
                  vendorVatRegistered: bd ? bd.isVatRegistered : b.vendorVatRegistered,
                  ewtAtcCode: bd ? bd.atcCode : b.ewtAtcCode,
                  ewtRate: bd ? bd.withholdingRate : b.ewtRate,
                  taxBaseAmount: bd ? bd.taxBase : b.taxBaseAmount,
                  inputVatAmount: bd ? bd.vatAmount : b.inputVatAmount,
                  ewtAmount: bd ? bd.withholdingAmount : b.ewtAmount,
                  netPayableAmount: bd ? bd.netCashAmount : b.netPayableAmount,
                  journalEntryId: options?.journalEntryId ?? b.journalEntryId,
                }
              : b,
          ),
        });
        refresh();
        return;
      }

      const fullPayload: Record<string, any> = {
        paid: bill.grossAmount ?? bill.amount,
        status: "paid",
        paid_at: paidAtIso,
        payment_method: options?.paymentMethod ?? bill.paymentMethod ?? "cash",
      };
      if (options?.supplierId !== undefined) fullPayload.supplier_id = options.supplierId;
      if (options?.journalEntryId !== undefined)
        fullPayload.journal_entry_id = options.journalEntryId;
      if (bd) {
        fullPayload.subject_to_ewt = bd.subjectToWithholding;
        fullPayload.vendor_vat_registered = bd.isVatRegistered;
        fullPayload.ewt_atc_code = bd.atcCode;
        fullPayload.ewt_rate = bd.withholdingRate;
        fullPayload.tax_base_amount = bd.taxBase;
        fullPayload.input_vat_amount = bd.vatAmount;
        fullPayload.ewt_amount = bd.withholdingAmount;
        fullPayload.net_payable_amount = bd.netCashAmount;
      }
      const { error } = await db
        .from("accounts_payable")
        .update(fullPayload)
        .eq("id", billId)
        .eq("business_id", state.businessId);
      if (error) {
        // Fallback if migration columns are not applied yet
        await db
          .from("accounts_payable")
          .update({ paid: bill.grossAmount ?? bill.amount, status: "paid" })
          .eq("id", billId)
          .eq("business_id", state.businessId);
      }
      refresh();
    },
    [state.businessId, state.bills, refresh],
  );

  const markBill2307Issued = useCallback(
    async (billId: string, form2307Number: string) => {
      if (!state.businessId) return;
      const issuedAt = new Date().toISOString();
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          bills: (curShop.bills ?? []).map((b) =>
            b.id === billId ? { ...b, form2307Number, form2307IssuedAt: issuedAt } : b,
          ),
        });
        refresh();
        return;
      }
      try {
        await db
          .from("accounts_payable")
          .update({
            form_2307_number: form2307Number,
            form_2307_issued_at: issuedAt,
          })
          .eq("id", billId)
          .eq("business_id", state.businessId);
      } catch {
        // Non-blocking if migration not applied
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const markExpense2307Issued = useCallback(
    async (expenseId: string, form2307Number: string) => {
      if (!state.businessId) return;
      const issuedAt = new Date().toISOString();
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          expenses: (curShop.expenses ?? []).map((e) =>
            e.id === expenseId ? { ...e, form2307Number, form2307IssuedAt: issuedAt } : e,
          ),
        });
        refresh();
        return;
      }
      try {
        await db
          .from("expenses")
          .update({
            form_2307_number: form2307Number,
            form_2307_issued_at: issuedAt,
          })
          .eq("id", expenseId)
          .eq("business_id", state.businessId);
      } catch {
        // Non-blocking if migration not applied
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!state.businessId) return;
    await db
      .from("notifications")
      .update({ is_read: true })
      .eq("business_id", state.businessId)
      .eq("is_read", false);
    refresh();
  }, [state.businessId, refresh]);

  const syncOfflineQueue = useCallback(
    async (opts?: { onlySaleIds?: string[]; onlyMutationIds?: string[]; onlyQueued?: boolean }) => {
      if (
        !state.businessId ||
        !hasConfiguredSupabaseEnv() ||
        !isNavigatorOnline() ||
        syncInFlightRef.current
      ) {
        return 0;
      }
      const bizId = state.businessId;
      syncInFlightRef.current = true;
      setOfflineSyncing(true);
      let totalSent = 0;
      const customerIdMap = new Map<string, string>();
      try {
        const shouldSyncMutations = !opts?.onlySaleIds || Boolean(opts?.onlyMutationIds?.length);
        const shouldSyncSales = !opts?.onlyMutationIds || Boolean(opts?.onlySaleIds?.length);

        if (shouldSyncMutations) {
          const mutRes = await syncOfflineMutationsQueue({
            businessId: bizId,
            onlyIds: opts?.onlyMutationIds,
            onlyQueued: opts?.onlyQueued,
            customerIdMap,
            onProgress: () => {
              void reloadOfflineQueues();
            },
            replay: async (record, idMap) => {
              const p = record.payload;
              if (record.kind === "category_create") {
                const localId = String(p.id ?? record.id);
                const catName = String(p.name ?? record.title).trim();
                if (!catName) return;
                const { data: existingCat } = await db
                  .from("categories")
                  .select("id")
                  .eq("business_id", bizId)
                  .ilike("name", catName)
                  .limit(1)
                  .maybeSingle();
                if (existingCat?.id) {
                  idMap.set(localId, String(existingCat.id));
                  return;
                }
                const { data: insertedCat, error } = await db
                  .from("categories")
                  .insert({ id: localId, business_id: bizId, name: catName })
                  .select("id")
                  .single();
                if (error && !/duplicate key/i.test(error.message)) throw error;
                idMap.set(localId, String(insertedCat?.id ?? localId));
              } else if (record.kind === "supplier_create") {
                const localId = String(p.id ?? record.id);
                const baseInsert = {
                  id: localId,
                  business_id: bizId,
                  name: String(p.name ?? record.title),
                  contact_person: p.contact ? String(p.contact) : null,
                  phone: p.phone ? String(p.phone) : null,
                  email: p.email ? String(p.email) : null,
                  status: "active",
                };
                const extendedInsert = {
                  ...baseInsert,
                  tax_number: p.tin ? String(p.tin) : null,
                  address: p.address ? String(p.address) : null,
                  vat_registered: p.vatRegistered !== false,
                  taxpayer_classification:
                    p.taxpayerClassification === "individual" ? "individual" : "corporate",
                  default_ewt_atc: p.defaultEwtAtc ? String(p.defaultEwtAtc) : null,
                };
                let { error } = await db.from("suppliers").insert(extendedInsert);
                if (error && (error.code === "42703" || /column/i.test(error.message))) {
                  const retry = await db.from("suppliers").insert({
                    ...baseInsert,
                    tax_number: p.tin ? String(p.tin) : null,
                    address: p.address ? String(p.address) : null,
                  });
                  error = retry.error;
                }
                if (error && !/duplicate key/i.test(error.message)) throw error;
                idMap.set(localId, localId);
              } else if (record.kind === "item_create") {
                const localId = String(p.id ?? record.id);
                const rawCatId = p.categoryId ? String(p.categoryId) : null;
                let catId = rawCatId ? (idMap.get(rawCatId) ?? rawCatId) : null;
                if (!catId && p.categoryName) {
                  const catName = String(p.categoryName).trim();
                  if (catName) {
                    const { data: catRow } = await db
                      .from("categories")
                      .select("id")
                      .eq("business_id", bizId)
                      .ilike("name", catName)
                      .limit(1)
                      .maybeSingle();
                    catId = catRow?.id ? String(catRow.id) : null;
                  }
                }
                const warehouseId = await resolveConcreteWarehouseId(
                  bizId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const imagePath = p.imagePath
                  ? String(p.imagePath)
                  : p.imageUrl
                    ? String(p.imageUrl)
                    : null;
                const { error } = await executeWithMissingColumnFallback(
                  {
                    id: localId,
                    business_id: bizId,
                    name: String(p.name ?? record.title).trim(),
                    sku: p.sku ? String(p.sku) : `ITM-${localId.slice(0, 8).toUpperCase()}`,
                    category_id: catId,
                    unit: String(p.sellBy ?? "pc"),
                    selling_price: Math.max(0, Number(p.price ?? 0)),
                    cost_price: Math.max(0, Number(p.cost ?? 0)),
                    average_cost: Math.max(0, Number(p.cost ?? 0)),
                    reorder_level: Math.max(0, Number(p.lowStockAlert ?? 0)),
                    min_stock: Math.max(0, Number(p.lowStockAlert ?? 0)),
                    barcode: p.barcode ? String(p.barcode).trim() || null : null,
                    track_serial: !!p.trackSerials,
                    track_stock: true,
                    tax_rate: Number(p.taxRate ?? 0),
                    default_tax_type: String(p.defaultTaxType ?? "VAT"),
                    is_sellable: p.isIngredientOnly ? false : p.sellOnline !== false,
                    is_purchasable: true,
                    inventory_model: p.isIngredientOnly ? "raw_material" : "stocked_item",
                    product_type: "standard",
                    item_type: "product",
                    item_subtype: "standard_product",
                    consumption_mode: "on_sale",
                    default_location_id: warehouseId,
                    status: "active",
                    ...(imagePath ? { image_url: imagePath, image_urls: [imagePath] } : {}),
                  },
                  (nextPayload) => db.from("products").insert(nextPayload),
                  {
                    allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                    maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                  },
                );
                const errMsg = error ? extractErrorMessage(error) : "";
                const isDup = Boolean(error && /duplicate key/i.test(errMsg));
                if (error && !isDup) throw error;
                idMap.set(localId, localId);
                const stock = Math.max(0, Number(p.stock ?? 0));
                const cost = Math.max(0, Number(p.cost ?? 0));
                if (stock > 0) {
                  const { data: existingOpening } = await db
                    .from("inventory_movements")
                    .select("id")
                    .eq("business_id", bizId)
                    .eq("product_id", localId)
                    .eq("type", "opening_balance")
                    .limit(1);
                  if (!existingOpening || existingOpening.length === 0) {
                    const { error: moveError } = await db.from("inventory_movements").insert({
                      business_id: bizId,
                      product_id: localId,
                      warehouse_id: warehouseId,
                      type: "opening_balance",
                      quantity: stock,
                      base_quantity: stock,
                      unit_cost: cost,
                      total_cost: stock * cost,
                      reference: "Opening stock",
                      reference_type: "opening",
                      reason: "Initial stock",
                      movement_date: record.createdAt.slice(0, 10) || toLocalIsoDate(),
                      notes: "Initial stock",
                      created_by: state.userId,
                    });
                    if (moveError) throw moveError;
                  }
                }
              } else if (record.kind === "item_bulk_create") {
                const entries = Array.isArray(p.items)
                  ? (p.items as Array<Record<string, unknown>>)
                  : [];
                if (entries.length === 0) return;
                const { data: existingCats } = await db
                  .from("categories")
                  .select("id,name")
                  .eq("business_id", bizId);
                const catIdByName = new Map<string, string>(
                  ((existingCats ?? []) as Row[]).map((c) => [
                    String(c.name ?? "")
                      .trim()
                      .toLowerCase(),
                    String(c.id),
                  ]),
                );
                const missingCatNames: string[] = [];
                const seenMissing = new Set<string>();
                for (const entry of entries) {
                  const cname = String(entry.categoryName ?? "").trim();
                  const key = cname.toLowerCase();
                  if (cname && !catIdByName.has(key) && !seenMissing.has(key)) {
                    seenMissing.add(key);
                    missingCatNames.push(cname);
                  }
                }
                for (let i = 0; i < missingCatNames.length; i += 100) {
                  const slice = missingCatNames.slice(i, i + 100);
                  const { data: insertedCats } = await db
                    .from("categories")
                    .insert(slice.map((name) => ({ business_id: bizId, name })))
                    .select("id,name");
                  for (const c of (insertedCats ?? []) as Row[]) {
                    catIdByName.set(
                      String(c.name ?? "")
                        .trim()
                        .toLowerCase(),
                      String(c.id),
                    );
                  }
                }
                const warehouseId = await resolveConcreteWarehouseId(
                  bizId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const moveDate = record.createdAt.slice(0, 10) || toLocalIsoDate();
                for (const entry of entries) {
                  const localId = String(entry.id ?? crypto.randomUUID());
                  const rawCatId = entry.categoryId ? String(entry.categoryId) : null;
                  const cname = String(entry.categoryName ?? "").trim();
                  const catId =
                    (rawCatId ? (idMap.get(rawCatId) ?? rawCatId) : null) ??
                    (cname ? (catIdByName.get(cname.toLowerCase()) ?? null) : null);
                  const price = Math.max(0, Number(entry.price ?? 0));
                  const cost = Math.max(0, Number(entry.cost ?? 0));
                  const stock = Math.max(0, Number(entry.stock ?? 0));
                  const lowAlert = Math.max(0, Number(entry.lowStockAlert ?? 0));
                  const { error: prodErr } = await executeWithMissingColumnFallback(
                    {
                      id: localId,
                      business_id: bizId,
                      name: String(entry.name ?? "Item").trim(),
                      sku: entry.sku
                        ? String(entry.sku)
                        : `ITM-${localId.slice(0, 8).toUpperCase()}`,
                      barcode: entry.barcode ? String(entry.barcode).trim() || null : null,
                      category_id: catId,
                      unit: String(entry.sellBy ?? "pc"),
                      selling_price: price,
                      cost_price: cost,
                      average_cost: cost,
                      reorder_level: lowAlert,
                      min_stock: lowAlert,
                      track_stock: true,
                      tax_rate: Number(entry.taxRate ?? p.taxRate ?? 0),
                      default_tax_type: String(entry.defaultTaxType ?? p.defaultTaxType ?? "VAT"),
                      negative_stock_mode: "inherit",
                      inventory_model: "stocked_item",
                      product_type: "standard",
                      item_type: "product",
                      item_subtype: "standard_product",
                      consumption_mode: "on_sale",
                      default_location_id: warehouseId,
                      is_sellable: true,
                      is_purchasable: true,
                      status: "active",
                    },
                    (nextPayload) => db.from("products").insert(nextPayload),
                    {
                      allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                      maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                    },
                  );
                  const prodErrMsg = prodErr ? extractErrorMessage(prodErr) : "";
                  const isDup = Boolean(prodErr && /duplicate key/i.test(prodErrMsg));
                  if (prodErr && !isDup) throw prodErr;
                  idMap.set(localId, localId);
                  if (stock > 0 && !isDup) {
                    const { error: moveErr } = await db.from("inventory_movements").insert({
                      business_id: bizId,
                      product_id: localId,
                      warehouse_id: warehouseId,
                      type: "opening_balance",
                      quantity: stock,
                      base_quantity: stock,
                      unit_cost: cost,
                      total_cost: stock * cost,
                      reference: "Opening stock",
                      reference_type: "opening",
                      reason: "Bulk import",
                      movement_date: moveDate,
                      created_by: state.userId,
                    });
                    if (moveErr) throw moveErr;
                  }
                }
              } else if (record.kind === "item_update") {
                const rawItemId = String(p.itemId ?? "");
                const itemId = idMap.get(rawItemId) ?? rawItemId;
                const patch = (p.patch as Record<string, unknown> | undefined) ?? {};
                const dbPatch: Record<string, any> = {};
                if (patch.name !== undefined) dbPatch.name = String(patch.name);
                if (patch.price !== undefined) dbPatch.selling_price = Number(patch.price);
                if (patch.cost !== undefined) dbPatch.cost_price = Number(patch.cost);
                if (patch.lowStockAlert !== undefined) {
                  dbPatch.reorder_level = Number(patch.lowStockAlert);
                  dbPatch.min_stock = Number(patch.lowStockAlert);
                }
                if (patch.barcode !== undefined) {
                  dbPatch.barcode = String(patch.barcode ?? "").trim() || null;
                }
                if (patch.sellBy !== undefined) dbPatch.unit = String(patch.sellBy);
                if (patch.sellOnline !== undefined) dbPatch.is_sellable = Boolean(patch.sellOnline);
                if (patch.categoryId !== undefined) {
                  const cid = patch.categoryId ? String(patch.categoryId) : null;
                  dbPatch.category_id = cid ? (idMap.get(cid) ?? cid) : null;
                }
                if (patch.trackSerials !== undefined) {
                  dbPatch.track_serial = Boolean(patch.trackSerials);
                  if (patch.trackSerials) dbPatch.track_stock = true;
                }
                if (Object.keys(dbPatch).length > 0) {
                  const { error } = await executeWithMissingColumnFallback(
                    dbPatch,
                    (nextPayload) =>
                      db
                        .from("products")
                        .update(nextPayload)
                        .eq("id", itemId)
                        .eq("business_id", bizId),
                    {
                      allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                      maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                    },
                  );
                  if (error) throw error;
                }
                if (patch.stock !== undefined) {
                  const { data: liveProd } = await db
                    .from("products")
                    .select("stock")
                    .eq("id", itemId)
                    .eq("business_id", bizId)
                    .maybeSingle();
                  const curStock = Math.max(0, Number(liveProd?.stock ?? p.previousStock ?? 0));
                  const desiredStock = Math.max(0, Number(patch.stock) || 0);
                  const delta = desiredStock - curStock;
                  if (delta !== 0) {
                    const whId = await resolveConcreteWarehouseId(
                      bizId,
                      state.activeWarehouseId ?? state.defaultWarehouseId,
                    );
                    const unitCost = Number(patch.cost ?? p.unitCost ?? 0);
                    const { error: moveError } = await db.from("inventory_movements").insert({
                      business_id: bizId,
                      product_id: itemId,
                      warehouse_id: whId,
                      type: delta > 0 ? "adjustment_in" : "adjustment_out",
                      quantity: Math.abs(delta),
                      base_quantity: Math.abs(delta),
                      unit_cost: unitCost,
                      total_cost: Math.abs(delta) * unitCost,
                      movement_date: record.createdAt.slice(0, 10) || toLocalIsoDate(),
                      notes: "Stock update",
                      created_by: state.userId,
                    });
                    if (moveError) throw moveError;
                  }
                }
              } else if (record.kind === "item_bulk_barcode") {
                const assignments = Array.isArray(p.assignments)
                  ? (p.assignments as Array<{ itemId?: unknown; barcode?: unknown }>)
                  : [];
                for (const entry of assignments) {
                  const rawId = String(entry.itemId ?? "");
                  const bc = String(entry.barcode ?? "").trim();
                  if (!rawId || !bc) continue;
                  const itemId = idMap.get(rawId) ?? rawId;
                  const { error } = await db
                    .from("products")
                    .update({ barcode: bc })
                    .eq("id", itemId)
                    .eq("business_id", bizId);
                  if (error) throw error;
                }
              } else if (record.kind === "item_delete") {
                const rawId = String(p.itemId ?? "");
                if (!rawId) return;
                const itemId = idMap.get(rawId) ?? rawId;
                const { error } = await db
                  .from("products")
                  .update({ status: "archived" })
                  .eq("id", itemId)
                  .eq("business_id", bizId);
                if (error) throw error;
              } else if (record.kind === "register_open") {
                const localId = String(p.id ?? record.id);
                const registerLocationId = await resolveConcreteWarehouseId(
                  bizId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const { error } = await db.from("cash_registers").insert({
                  id: localId,
                  business_id: bizId,
                  location_id: registerLocationId,
                  name: String(p.name ?? "Main till"),
                  opening_cash: Number(p.openingCash ?? 0),
                  opened_at: String(p.openedAt ?? record.createdAt),
                  status: "open",
                  assigned_user: state.userId,
                  created_by: state.userId,
                });
                if (error && !/duplicate key/i.test(error.message)) throw error;
                idMap.set(localId, localId);
                await db
                  .from("business_settings")
                  .update({ enable_cash_register: true })
                  .eq("business_id", bizId)
                  .then(
                    () => undefined,
                    () => undefined,
                  );
              } else if (record.kind === "cash_txn") {
                const localId = String(p.id ?? record.id);
                const { error } = await db.from("cash_transactions").insert({
                  id: localId,
                  business_id: bizId,
                  type: p.type === "cash_out" ? "cash_out" : "cash_in",
                  amount: Number(p.amount ?? 0),
                  description: String(p.note ?? record.title),
                  transaction_date: String(
                    p.transactionDate ??
                      isoDateKey(record.createdAt, state.timezone || DEFAULT_BUSINESS_TIMEZONE) ??
                      dateInTimeZone(new Date(), state.timezone || DEFAULT_BUSINESS_TIMEZONE),
                  ),
                  created_by: state.userId,
                });
                if (error && !/duplicate key/i.test(error.message)) throw error;
              } else if (record.kind === "x_reading_create") {
                const rawRegId = p.registerId ? String(p.registerId) : null;
                const mappedRegId = rawRegId ? (idMap.get(rawRegId) ?? rawRegId) : null;
                const { error: rpcError } = await db.rpc(POS_READING_RPCS.generateXReading, {
                  _business_id: bizId,
                  _date: String(
                    p.businessDate ??
                      isoDateKey(record.createdAt, state.timezone || DEFAULT_BUSINESS_TIMEZONE) ??
                      dateInTimeZone(new Date(), state.timezone || DEFAULT_BUSINESS_TIMEZONE),
                  ),
                  _register_id: mappedRegId,
                  _since: String(p.periodStart ?? record.createdAt),
                  _opening_cash: Number(p.openingCash ?? 0),
                  _cash_added: Number(p.cashAdded ?? 0),
                  _cash_removed: Number(p.cashRemoved ?? 0),
                  _expected_cash: Number(p.expectedCash ?? 0),
                  _generated_by_name: String(p.generatedByName ?? "Staff"),
                });
                if (rpcError) {
                  if (!isMissingReadingBackendError(rpcError)) throw rpcError;
                  const rec = p.record as XReadingRecord | undefined;
                  if (rec?.id) {
                    const { data: bsRow } = await db
                      .from("business_settings")
                      .select("extra")
                      .eq("business_id", bizId)
                      .maybeSingle();
                    const curExtra = ((bsRow?.extra ?? {}) as Record<string, any>) ?? {};
                    const prevList = Array.isArray(curExtra.x_readings_fallback)
                      ? (curExtra.x_readings_fallback as XReadingRecord[])
                      : [];
                    if (!prevList.some((x) => x.id === rec.id)) {
                      const { error: upErr } = await db.from("business_settings").upsert(
                        {
                          business_id: bizId,
                          extra: {
                            ...curExtra,
                            x_readings_fallback: [{ ...rec, registerId: mappedRegId }, ...prevList],
                          },
                        },
                        { onConflict: "business_id" },
                      );
                      if (upErr) throw upErr;
                    }
                  }
                }
              } else if (record.kind === "customer_create") {
                const localId = String(p.id ?? record.id);
                const baseInsert = {
                  id: localId,
                  business_id: bizId,
                  name: String(p.name ?? "Customer"),
                  phone: p.phone ? String(p.phone) : null,
                  email: p.email ? String(p.email) : null,
                  notes: p.notes ? String(p.notes) : null,
                  type: "individual",
                  status: "active",
                };
                const extendedInsert = {
                  ...baseInsert,
                  tax_id: p.tin ? String(p.tin) : null,
                  address: p.address ? String(p.address) : null,
                  is_withholding_agent: !!p.isWithholdingAgent,
                  default_cwt_atc: p.defaultCwtAtc ? String(p.defaultCwtAtc) : null,
                };
                let { error } = await db.from("customers").insert(extendedInsert);
                if (error && (error.code === "42703" || /column/i.test(error.message))) {
                  const retry = await db.from("customers").insert({
                    ...baseInsert,
                    tax_id: p.tin ? String(p.tin) : null,
                    address: p.address ? String(p.address) : null,
                  });
                  error = retry.error;
                }
                if (error && !/duplicate key/i.test(error.message)) throw error;
                idMap.set(localId, localId);
              } else if (record.kind === "customer_collect") {
                const rawCustId = String(p.customerId ?? "");
                const customerId = idMap.get(rawCustId) ?? rawCustId;
                const amount = Number(p.amount ?? 0);
                const { data: custRow } = await db
                  .from("customers")
                  .select("balance")
                  .eq("id", customerId)
                  .eq("business_id", bizId)
                  .maybeSingle();
                const currentBal = Number(custRow?.balance ?? 0);
                const nextBal = Math.max(0, currentBal - amount);
                await db
                  .from("customers")
                  .update({ balance: nextBal })
                  .eq("id", customerId)
                  .eq("business_id", bizId);
                const { data: openAr } = await db
                  .from("accounts_receivable")
                  .select("*")
                  .eq("business_id", bizId)
                  .eq("customer_id", customerId)
                  .neq("status", "paid")
                  .order("created_at");
                let remaining = amount;
                for (const row of (openAr ?? []) as Row[]) {
                  if (remaining <= 0) break;
                  const owed = Math.max(0, Number(row.amount ?? 0) - Number(row.paid ?? 0));
                  const apply = Math.min(owed, remaining);
                  const newPaid = Number(row.paid ?? 0) + apply;
                  await db
                    .from("accounts_receivable")
                    .update({
                      paid: newPaid,
                      status: newPaid >= Number(row.amount ?? 0) ? "paid" : "partially_paid",
                    })
                    .eq("id", row.id)
                    .eq("business_id", bizId);
                  remaining -= apply;
                }
              } else if (record.kind === "expense_create") {
                const expId = String(p.id ?? record.id);
                const paidWith = String(p.paidWith ?? "Cash");
                const baseInsert = {
                  id: expId,
                  business_id: bizId,
                  description: String(p.title ?? record.title),
                  category: String(p.category ?? "General"),
                  amount: Number(p.amount ?? 0),
                  payment_method:
                    paidWith === "GCash"
                      ? "digital_wallet"
                      : paidWith === "Credit card"
                        ? "card"
                        : paidWith === "Bank"
                          ? "bank_transfer"
                          : "cash",
                  expense_date: String(p.expenseDate ?? toLocalIsoDate()),
                  created_by: state.userId,
                  status: "recorded",
                };
                const extendedInsert = {
                  ...baseInsert,
                  vendor: p.supplierName ?? null,
                  supplier_id: p.supplierId
                    ? (idMap.get(String(p.supplierId)) ?? String(p.supplierId))
                    : null,
                  supplier_tin: p.supplierTin ?? null,
                  subject_to_ewt: !!p.subjectToEwt,
                  vendor_vat_registered: p.vendorVatRegistered !== false,
                  ewt_atc_code: p.ewtAtcCode ?? null,
                  ewt_rate: Number(p.ewtRate ?? 0),
                  tax_base_amount: Number(p.taxBaseAmount ?? 0),
                  input_vat_amount: Number(p.inputVatAmount ?? 0),
                  ewt_amount: Number(p.ewtAmount ?? 0),
                  net_payable_amount: Number(p.netPayableAmount ?? p.amount ?? 0),
                  journal_entry_id: p.journalEntryId ?? null,
                };
                let { error } = await db.from("expenses").insert(extendedInsert);
                if (error && (error.code === "42703" || /column/i.test(error.message))) {
                  const retry = await db.from("expenses").insert(baseInsert);
                  error = retry.error;
                }
                if (error && !/duplicate key/i.test(error.message)) throw error;
              } else if (record.kind === "stock_count") {
                const counts = (p.counts as Record<string, number> | undefined) ?? {};
                const entries = Object.entries(counts).map(
                  ([pid, qty]) => [idMap.get(pid) ?? pid, qty] as const,
                );
                if (entries.length === 0) return;
                const defaultWhId = await resolveConcreteWarehouseId(
                  bizId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const countWhId = state.activeWarehouseId ?? defaultWhId;
                const { data: sc, error } = await db
                  .from("stock_counts")
                  .insert({
                    business_id: bizId,
                    warehouse_id: countWhId,
                    counted_by: state.userId,
                    status: "confirmed",
                    confirmed_at: record.createdAt || new Date().toISOString(),
                  })
                  .select("id")
                  .single();
                if (error) throw error;
                const curItemById = new Map(state.items.map((item) => [item.id, item]));
                const itemsPayload = entries.map(([productId, counted]) => ({
                  business_id: bizId,
                  stock_count_id: sc.id,
                  product_id: productId,
                  expected_quantity: Number(curItemById.get(productId)?.stock ?? 0),
                  counted_quantity: Math.max(0, Number(counted) || 0),
                }));
                const { error: itemsErr } = await db.from("stock_count_items").insert(itemsPayload);
                if (itemsErr) throw itemsErr;
                const moveDate = record.createdAt.slice(0, 10) || toLocalIsoDate();
                const moves = entries.map(([productId, counted]) => {
                  const cleanCounted = Math.max(0, Number(counted) || 0);
                  const unitCost = Number(curItemById.get(productId)?.cost ?? 0);
                  return {
                    business_id: bizId,
                    product_id: productId,
                    warehouse_id: countWhId,
                    type: "stock_count",
                    quantity: cleanCounted,
                    base_quantity: cleanCounted,
                    unit_cost: unitCost,
                    total_cost: cleanCounted * unitCost,
                    reference_type: "stock_count",
                    reference_id: sc.id,
                    movement_date: moveDate,
                    notes: "Physical shelf count",
                    created_by: state.userId,
                  };
                });
                const { error: mvErr } = await db.from("inventory_movements").insert(moves);
                if (mvErr) throw mvErr;
              } else if (record.kind === "stock_wastage") {
                const rawItemId = String(p.itemId ?? "");
                const itemId = idMap.get(rawItemId) ?? rawItemId;
                const whId = await resolveConcreteWarehouseId(
                  bizId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const { error } = await callRpc("record_wastage", {
                  _product_id: itemId,
                  _quantity: Number(p.qty ?? 0),
                  _reason: String(p.reason ?? "Expired"),
                  _variant_id: "",
                  _warehouse_id: whId,
                  _note: p.note ? String(p.note) : undefined,
                });
                if (error) throw error;
              }
            },
          });
          totalSent += mutRes.sent;
        }

        if (shouldSyncSales) {
          const saleRes = await syncOfflineSalesQueue({
            businessId: bizId,
            onlyIds: opts?.onlySaleIds,
            onlyQueued: opts?.onlyQueued,
            onProgress: () => {
              void reloadOfflineQueues();
            },
            postSale: async (rec) => {
              let linesToPost = rec.lines.map((l) => ({
                ...l,
                product_id: customerIdMap.get(l.product_id) ?? l.product_id,
              }));
              const missingSerialProdIds = Array.from(
                new Set(
                  linesToPost
                    .filter((l) => {
                      const it = state.items.find((x) => x.id === l.product_id);
                      return (
                        Boolean(it?.trackSerials) &&
                        (l.serial_ids?.length ?? 0) < Math.round(Number(l.quantity) || 0)
                      );
                    })
                    .map((l) => l.product_id),
                ),
              );
              if (missingSerialProdIds.length > 0) {
                const { data: liveSnRows } = await db
                  .from("serial_numbers")
                  .select("id,product_id,serial_number,warehouse_id,status,created_at")
                  .eq("business_id", bizId)
                  .in("product_id", missingSerialProdIds)
                  .eq("status", "in_stock")
                  .order("created_at", { ascending: true });
                const liveCandidates = ((liveSnRows ?? []) as Row[]).map((s) => ({
                  id: String(s.id),
                  productId: String(s.product_id),
                  serialNumber: String(s.serial_number ?? ""),
                  status: String(s.status ?? "in_stock"),
                  warehouseId: s.warehouse_id ? String(s.warehouse_id) : null,
                  createdAtIso: s.created_at ? String(s.created_at) : null,
                }));
                if (liveCandidates.length > 0) {
                  const alloc = allocateSaleSerials({
                    lines: linesToPost.map((l) => ({
                      itemId: l.product_id,
                      qty: l.quantity,
                      serialIds: l.serial_ids ?? undefined,
                    })),
                    items: state.items,
                    serials: liveCandidates,
                    preferredWarehouseId: rec.locationId ?? state.defaultWarehouseId,
                  });
                  linesToPost = linesToPost.map((l, idx) => {
                    const ids = alloc.lines[idx]?.serialIds;
                    return ids?.length ? { ...l, serial_ids: ids } : l;
                  });
                }
              }
              const mappedCustomerId = rec.customerId
                ? (customerIdMap.get(rec.customerId) ?? rec.customerId)
                : null;
              let resolvedRegisterId = rec.registerId
                ? (customerIdMap.get(rec.registerId) ?? rec.registerId)
                : null;
              if (resolvedRegisterId) {
                const { data: regRow } = await db
                  .from("cash_registers")
                  .select("id,status")
                  .eq("id", resolvedRegisterId)
                  .eq("business_id", bizId)
                  .maybeSingle();
                if (!regRow || regRow.status !== "open") {
                  const { data: fallbackReg } = await db
                    .from("cash_registers")
                    .select("id")
                    .eq("business_id", bizId)
                    .eq("status", "open")
                    .order("opened_at", { ascending: false })
                    .limit(1)
                    .maybeSingle();
                  resolvedRegisterId = fallbackReg?.id ? String(fallbackReg.id) : null;
                }
              }
              const resolvedLocationId = await resolveConcreteWarehouseId(
                bizId,
                rec.locationId ?? state.defaultWarehouseId,
              );
              const result = await createAndCompletePosSale({
                saleId: rec.id,
                businessId: rec.businessId,
                customerId: mappedCustomerId,
                locationId: resolvedLocationId,
                registerId: resolvedRegisterId,
                currency: state.currencyCode,
                taxInclusive: rec.taxInclusive ?? true,
                saleDate: rec.saleDate,
                orderDiscount: rec.orderDiscount,
                orderDiscountType: rec.orderDiscountType,
                statutoryDiscountType: rec.statutoryDiscountType,
                statutoryBuyerName: rec.statutoryBuyerName,
                statutoryBuyerId: rec.statutoryBuyerId,
                statutoryBuyerTin: rec.statutoryBuyerTin,
                statutoryEligibilityConfirmed: rec.statutoryItemsEligible,
                lines: linesToPost,
                payments: rec.payments,
                offline: true,
                pin: null,
                notes:
                  rec.notes ??
                  formatSaleFulfillmentNotes({
                    orderType: rec.orderType,
                    tableLabel: rec.tableLabel,
                    fulfillmentNote: rec.fulfillmentNote,
                  }),
              });
              const offlineSerialIds = linesToPost
                .flatMap((l) => l.serial_ids ?? [])
                .filter(Boolean);
              if (offlineSerialIds.length > 0) {
                await db
                  .from("serial_numbers")
                  .update({ status: "sold" })
                  .in("id", offlineSerialIds)
                  .eq("business_id", bizId)
                  .neq("status", "sold");
              }
              try {
                await finalizePosBirDocumentRpc({
                  saleId: rec.id,
                  clientTxId: rec.id,
                  terminalId: resolvedRegisterId ?? null,
                  customerRegisteredName: rec.statutoryBuyerName || rec.customerName || null,
                  customerTin: rec.statutoryBuyerTin ?? null,
                });
                removePendingBirFinalization(bizId, rec.id);
              } catch (birErr) {
                if (!isMissingUnifiedBirRpcError(birErr)) {
                  enqueuePendingBirFinalization({
                    saleId: rec.id,
                    businessId: bizId,
                    clientTxId: rec.id,
                    terminalId: resolvedRegisterId ?? null,
                    customerRegisteredName: rec.statutoryBuyerName || rec.customerName || null,
                    customerTin: rec.statutoryBuyerTin ?? null,
                    lastError: birErr instanceof Error ? birErr.message : String(birErr),
                  });
                }
              }
              return result;
            },
          });
          totalSent += saleRes.sent;
        }

        // Drain any deferred BIR Sales Invoice finalizations strictly FIFO with backoff
        const birDrain = await drainPendingBirFinalizations({
          businessId: bizId,
          ignoreBackoff: opts?.onlyQueued === false,
          finalize: async (pending) => {
            try {
              return await finalizePosBirDocumentRpc({
                saleId: pending.saleId,
                clientTxId: pending.clientTxId,
                terminalId: pending.terminalId ?? null,
                customerRegisteredName: pending.customerRegisteredName ?? null,
                customerTin: pending.customerTin ?? null,
                customerAddress: pending.customerAddress ?? null,
                customerBusinessStyle: pending.customerBusinessStyle ?? null,
              });
            } catch (birErr) {
              if (isMissingUnifiedBirRpcError(birErr)) {
                return undefined;
              }
              throw birErr;
            }
          },
        });
        totalSent += birDrain.finalized;

        if (totalSent > 0) {
          setOfflineLastSyncedAt(new Date().toISOString());
          refresh();
        }
        return totalSent;
      } finally {
        syncInFlightRef.current = false;
        setOfflineSyncing(false);
        await reloadOfflineQueues();
      }
    },
    [
      state.businessId,
      state.userId,
      state.currencyCode,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.items,
      state.timezone,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const discardOfflineSaleItem = useCallback(
    async (saleId: string) => {
      if (state.businessId) {
        removePendingBirFinalization(state.businessId, saleId);
      }
      await removeOfflineSale(saleId);
      await reloadOfflineQueues();
    },
    [reloadOfflineQueues, state.businessId],
  );

  const discardOfflineMutationItem = useCallback(
    async (mutationId: string) => {
      await removeOfflineMutation(mutationId);
      await reloadOfflineQueues();
    },
    [reloadOfflineQueues],
  );

  const hasQueuedOfflineItems = useMemo(
    () =>
      offlineSales.some((s) => s.status !== "failed") ||
      offlineMutations.some((m) => m.status !== "failed"),
    [offlineSales, offlineMutations],
  );

  useEffect(() => {
    if (!hasConfiguredSupabaseEnv()) return;
    if (!pwaIsOnline) {
      wasOnlineRef.current = false;
    }

    const triggerReconnectSyncOnce = () => {
      wasOnlineRef.current = true;
      if (
        !state.businessId ||
        isSubscriptionReadOnly ||
        !isNavigatorOnline() ||
        offlinePendingCount <= 0 ||
        syncInFlightRef.current
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastReconnectSyncAtRef.current < 1500) return;
      lastReconnectSyncAtRef.current = now;
      startupOfflineRecoveryDoneRef.current = state.businessId;
      void syncOfflineQueue();
    };

    if (!isSubscriptionReadOnly && state.businessId && isNavigatorOnline()) {
      if (!wasOnlineRef.current && pwaIsOnline) {
        triggerReconnectSyncOnce();
      } else if (
        offlinePendingCount > 0 &&
        startupOfflineRecoveryDoneRef.current !== state.businessId &&
        !syncInFlightRef.current
      ) {
        startupOfflineRecoveryDoneRef.current = state.businessId;
        lastReconnectSyncAtRef.current = Date.now();
        void syncOfflineQueue();
      } else if (hasQueuedOfflineItems && !syncInFlightRef.current) {
        void syncOfflineQueue({ onlyQueued: true });
      }
      wasOnlineRef.current = true;
    }

    if (typeof window === "undefined") return;
    const handleOnline = () => {
      triggerReconnectSyncOnce();
    };
    const handleOffline = () => {
      wasOnlineRef.current = false;
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (!isNavigatorOnline() || isSubscriptionReadOnly || !state.businessId) return;
      if (!wasOnlineRef.current && offlinePendingCount > 0) {
        triggerReconnectSyncOnce();
      } else if (hasQueuedOfflineItems && !syncInFlightRef.current) {
        void syncOfflineQueue({ onlyQueued: true });
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [
    state.businessId,
    pwaIsOnline,
    hasQueuedOfflineItems,
    offlinePendingCount,
    isSubscriptionReadOnly,
    syncOfflineQueue,
  ]);

  const adjustStockCount = useCallback(
    async (counts: Record<string, number>) => {
      const entries = Object.entries(counts);
      if (!entries.length) return;

      const curItemById = new Map(state.items.map((item) => [item.id, item]));

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nowIso = new Date().toISOString();
        const nextCountById = new Map(
          entries.map(([productId, counted]) => [productId, Math.max(0, Number(counted) || 0)]),
        );
        const newMovements: StockMovementEntry[] = [];
        const nextItems = curShop.items.map((item) => {
          if (!nextCountById.has(item.id)) return item;
          const nextStock = nextCountById.get(item.id)!;
          const prevStock = Number(item.stock ?? 0);
          if (nextStock !== prevStock) {
            newMovements.push({
              id: `preview-sc-${crypto.randomUUID().slice(0, 8)}`,
              itemId: item.id,
              itemName: item.name,
              unit: item.sellBy ?? "pc",
              rawType: "stock_count",
              typeLabel: "Stock count",
              direction: nextStock >= prevStock ? "in" : "out",
              quantity: Math.abs(nextStock - prevStock),
              signedQuantity: nextStock - prevStock,
              reason: "Physical shelf count",
              reference: "Stock count",
              date: formatShortDate(nowIso),
              createdAt: nowIso,
              createdById: PREVIEW_AUTH_USER.id,
              initiatedBy: PREVIEW_AUTH_USER.name,
            });
          }
          return { ...item, stock: nextStock };
        });
        updateLocalPreviewShop({
          items: nextItems,
          stockMovements: [...newMovements, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return;
      }

      if (!state.businessId) return;

      const queueStockCount = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "stock_count",
          title: `Stock count (${entries.length} items)`,
          summary: `${entries.length} items updated`,
          payload: { counts },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueStockCount();
        return;
      }
      try {
        const defaultWarehouseId = await resolveConcreteWarehouseId(
          state.businessId,
          state.activeWarehouseId ?? state.defaultWarehouseId,
        );
        const countWarehouseId = state.activeWarehouseId ?? defaultWarehouseId;

        const changedEntries = entries.filter(([productId, counted]) => {
          const cur = curItemById.get(productId);
          const cleanCounted = Math.max(0, Number(counted) || 0);
          const expected = Number(cur?.stock ?? 0);
          return cleanCounted !== expected;
        });

        const freshBreakdownByProduct = new Map<string, Map<string, number>>();
        if (!state.activeWarehouseId && changedEntries.length > 0) {
          const changedIds = changedEntries.map(([pid]) => pid);
          const idChunks: string[][] = [];
          for (let i = 0; i < changedIds.length; i += 100) {
            idChunks.push(changedIds.slice(i, i + 100));
          }
          const balResults = await Promise.all(
            idChunks.map((chunk) =>
              db
                .from("inventory_balances")
                .select("product_id,warehouse_id,quantity")
                .eq("business_id", state.businessId!)
                .in("product_id", chunk),
            ),
          );
          for (const res of balResults) {
            for (const b of (res.data ?? []) as Row[]) {
              if (!b.product_id || !b.warehouse_id) continue;
              const pid = String(b.product_id);
              const whId = String(b.warehouse_id);
              const qty = Number(b.quantity ?? 0);
              let map = freshBreakdownByProduct.get(pid);
              if (!map) {
                map = new Map<string, number>();
                freshBreakdownByProduct.set(pid, map);
              }
              map.set(whId, (map.get(whId) ?? 0) + qty);
            }
          }
        }

        const { data: sc, error } = await db
          .from("stock_counts")
          .insert({
            business_id: state.businessId,
            warehouse_id: countWarehouseId,
            counted_by: state.userId,
            status: "confirmed",
            confirmed_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (error) {
          throw new Error(extractErrorMessage(error, "Could not save stock count."));
        }

        const itemsPayload = entries.map(([productId, counted]) => {
          const cur = curItemById.get(productId);
          return {
            business_id: state.businessId!,
            stock_count_id: sc.id,
            product_id: productId,
            expected_quantity: Number(cur?.stock ?? 0),
            counted_quantity: Math.max(0, Number(counted) || 0),
          };
        });
        for (let i = 0; i < itemsPayload.length; i += 200) {
          const chunk = itemsPayload.slice(i, i + 200);
          const { error: itemsError } = await db.from("stock_count_items").insert(chunk);
          if (itemsError) {
            throw new Error(extractErrorMessage(itemsError, "Could not save stock count items."));
          }
        }

        const movementDate = new Date().toISOString().slice(0, 10);
        const changedMovements = changedEntries.flatMap(([productId, counted]) => {
          const cur = curItemById.get(productId);
          const cleanCounted = Math.max(0, Number(counted) || 0);
          const expected = Number(cur?.stock ?? 0);
          const unitCost = Number(cur?.cost ?? 0);
          const cachedRaw = state.productWarehouseStock[productId];
          const fallbackMap = cachedRaw
            ? new Map<string, number>(
                Object.entries(cachedRaw).map(([k, v]) => [k, Number(v) || 0]),
              )
            : undefined;
          const warehouseBreakdown = freshBreakdownByProduct.get(productId) ?? fallbackMap;
          const adjustments = planWarehouseStockTargets({
            desiredTotal: cleanCounted,
            currentTotal: expected,
            activeWarehouseId: state.activeWarehouseId,
            defaultWarehouseId,
            warehouseBreakdown,
          });
          return adjustments.map((adj) => ({
            business_id: state.businessId!,
            product_id: productId,
            warehouse_id: adj.warehouseId,
            type: "stock_count",
            quantity: adj.targetQuantity,
            base_quantity: adj.targetQuantity,
            unit_cost: unitCost,
            total_cost: adj.targetQuantity * unitCost,
            reference_type: "stock_count",
            reference_id: sc.id,
            movement_date: movementDate,
            notes: "Physical shelf count",
            created_by: state.userId,
          }));
        });

        for (let i = 0; i < changedMovements.length; i += 100) {
          const chunk = changedMovements.slice(i, i + 100);
          const { error: moveError } = await db.from("inventory_movements").insert(chunk);
          if (moveError) {
            throw new Error(
              extractErrorMessage(moveError, "Could not post stock count adjustments."),
            );
          }
        }
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueStockCount();
          return;
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.productWarehouseStock,
      state.userId,
      state.items,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const recordWastage = useCallback(
    async (itemId: string, qty: number, reason: string, note?: string) => {
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const target = curShop.items.find((it) => it.id === itemId);
        const deduct = Math.max(0, Number(qty) || 0);
        const nextItems = curShop.items.map((it) =>
          it.id === itemId ? { ...it, stock: Math.max(0, Number(it.stock ?? 0) - deduct) } : it,
        );
        const nowIso = new Date().toISOString();
        const move: StockMovementEntry = {
          id: `preview-waste-${crypto.randomUUID().slice(0, 8)}`,
          itemId,
          itemName: target?.name ?? "Item",
          unit: target?.sellBy ?? "pc",
          rawType: "wastage",
          typeLabel: "Wastage",
          direction: "out",
          quantity: deduct,
          signedQuantity: -deduct,
          reason: reason || "Expired",
          reference: note || reason || "Wastage",
          date: formatShortDate(nowIso),
          createdAt: nowIso,
          createdById: state.userId ?? PREVIEW_AUTH_USER.id,
          initiatedBy: state.userName || "Staff",
        };
        updateLocalPreviewShop({
          items: nextItems,
          stockMovements: [move, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return;
      }
      const targetItem = state.items.find((it) => it.id === itemId);
      const queueWastage = async () => {
        if (!state.businessId) return;
        await enqueueOfflineMutation({
          businessId: state.businessId,
          kind: "stock_wastage",
          title: `Wastage · ${targetItem?.name ?? "Item"}`,
          summary: `-${Math.max(0, Number(qty) || 0)} (${reason || "Expired"})`,
          payload: {
            itemId,
            itemName: targetItem?.name ?? "Item",
            qty: Math.max(0, Number(qty) || 0),
            reason: reason || "Expired",
            note: note ?? null,
          },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueWastage();
        return;
      }
      try {
        const warehouseId = state.businessId
          ? await resolveConcreteWarehouseId(
              state.businessId,
              state.activeWarehouseId ?? state.defaultWarehouseId,
            )
          : undefined;
        const { error } = await callRpc("record_wastage", {
          _product_id: itemId,
          _quantity: qty,
          _reason: reason,
          _variant_id: "",
          _warehouse_id: warehouseId,
          _note: note,
        });
        if (error) throw error;
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueWastage();
          return;
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.items,
      state.userId,
      state.userName,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const upsertExpiryEntry = useCallback(
    async (input: {
      mode: "batch" | "item";
      itemId: string;
      batchId?: string;
      batchNumber?: string;
      expiryDateIso: string;
      quantity?: number;
    }) => {
      if (!state.businessId) return;
      const cleanDate = toIsoDateString(input.expiryDateIso);
      if (!cleanDate) throw new Error("Choose a valid expiration date.");
      const cleanQty = Math.max(1, Math.round(Number(input.quantity) || 1));
      const cleanBatchNo = (input.batchNumber || `LOT-${cleanDate.replace(/-/g, "")}`).trim();

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        if (input.mode === "item") {
          updateLocalPreviewShop({
            items: curShop.items.map((it) =>
              it.id === input.itemId ? { ...it, expirationDate: cleanDate } : it,
            ),
          });
        } else {
          const existing = curShop.batches ?? [];
          const nextBatches = input.batchId
            ? existing.map((b) =>
                b.id === input.batchId
                  ? {
                      ...b,
                      batchNumber: cleanBatchNo,
                      expiryDate: cleanDate,
                      remainingQuantity: cleanQty,
                      quantity: Math.max(b.quantity, cleanQty),
                      status: "active",
                    }
                  : b,
              )
            : [
                ...existing,
                {
                  id: `preview-batch-${crypto.randomUUID().slice(0, 8)}`,
                  productId: input.itemId,
                  warehouseId: state.activeWarehouseId ?? "preview-wh-1",
                  batchNumber: cleanBatchNo,
                  expiryDate: cleanDate,
                  quantity: cleanQty,
                  remainingQuantity: cleanQty,
                  status: "active",
                },
              ];
          updateLocalPreviewShop({ batches: nextBatches });
        }
        refresh();
        return;
      }

      if (input.mode === "item") {
        const { error } = await db
          .from("products")
          .update({ expiration_date: cleanDate })
          .eq("id", input.itemId)
          .eq("business_id", state.businessId);
        if (error) throw error;
      } else if (input.batchId) {
        const { error } = await db
          .from("batches")
          .update({
            batch_number: cleanBatchNo,
            expiry_date: cleanDate,
            remaining_quantity: cleanQty,
            status: "active",
          })
          .eq("id", input.batchId)
          .eq("business_id", state.businessId);
        if (error) throw error;
      } else {
        const item = state.items.find((it) => it.id === input.itemId);
        const batchWarehouseId = await resolveConcreteWarehouseId(
          state.businessId,
          state.activeWarehouseId ?? state.defaultWarehouseId,
        );
        const { error } = await db.from("batches").insert({
          business_id: state.businessId,
          product_id: input.itemId,
          warehouse_id: batchWarehouseId,
          batch_number: cleanBatchNo,
          expiry_date: cleanDate,
          quantity: cleanQty,
          remaining_quantity: cleanQty,
          unit_cost: item?.cost ?? 0,
          status: "active",
        });
        if (error) throw error;
      }

      refresh();
    },
    [state.businessId, state.activeWarehouseId, state.defaultWarehouseId, state.items, refresh],
  );

  const writeOffExpiryEntry = useCallback(
    async (input: {
      source: "batch" | "item";
      itemId: string;
      batchId?: string;
      quantity: number;
      reason?: string;
    }) => {
      if (!state.businessId) return;
      const qty = Math.max(1, Math.round(Number(input.quantity) || 1));
      const reason = (input.reason || "Expired").trim();

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const target = curShop.items.find((it) => it.id === input.itemId);
        const nextStock = Math.max(0, Number(target?.stock ?? 0) - qty);
        const nextItems = curShop.items.map((it) => {
          if (it.id !== input.itemId) return it;
          return {
            ...it,
            stock: nextStock,
            ...(input.source === "item" && nextStock <= 0 ? { expirationDate: null } : {}),
          };
        });
        const nextBatches = (curShop.batches ?? []).map((b) => {
          if (input.source !== "batch" || b.id !== input.batchId) return b;
          const nextRem = Math.max(0, Number(b.remainingQuantity ?? 0) - qty);
          return {
            ...b,
            remainingQuantity: nextRem,
            status: nextRem <= 0 ? "depleted" : "active",
          };
        });
        const nowIso = new Date().toISOString();
        const move: StockMovementEntry = {
          id: `preview-waste-${crypto.randomUUID().slice(0, 8)}`,
          itemId: input.itemId,
          itemName: target?.name ?? "Item",
          unit: target?.sellBy ?? "pc",
          rawType: "wastage",
          typeLabel: "Wastage",
          direction: "out",
          quantity: qty,
          signedQuantity: -qty,
          reason,
          reference: reason,
          date: formatShortDate(nowIso),
          createdAt: nowIso,
          createdById: state.userId ?? PREVIEW_AUTH_USER.id,
          initiatedBy: state.userName || "Staff",
        };
        updateLocalPreviewShop({
          items: nextItems,
          batches: nextBatches,
          stockMovements: [move, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return;
      }

      const targetBatch = input.batchId
        ? state.batches.find((b) => b.id === input.batchId)
        : undefined;
      const note = targetBatch ? `Batch ${targetBatch.batchNumber}` : undefined;
      const warehouseId = await resolveConcreteWarehouseId(
        state.businessId,
        targetBatch?.warehouseId ?? state.activeWarehouseId ?? state.defaultWarehouseId,
      );
      const { error: rpcErr } = await callRpc("record_wastage", {
        _product_id: input.itemId,
        _quantity: qty,
        _reason: reason,
        _variant_id: "",
        _warehouse_id: warehouseId,
        _note: note,
      });
      if (rpcErr) throw rpcErr;

      if (input.source === "batch" && input.batchId && targetBatch) {
        const nextRem = Math.max(0, targetBatch.remainingQuantity - qty);
        const { error: batchErr } = await db
          .from("batches")
          .update({
            remaining_quantity: nextRem,
            status: nextRem <= 0 ? "depleted" : "active",
          })
          .eq("id", input.batchId)
          .eq("business_id", state.businessId);
        if (batchErr) throw batchErr;
      } else if (input.source === "item") {
        const curItem = state.items.find((it) => it.id === input.itemId);
        if (curItem && curItem.stock - qty <= 0) {
          await db
            .from("products")
            .update({ expiration_date: null })
            .eq("id", input.itemId)
            .eq("business_id", state.businessId);
        }
      }

      refresh();
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.batches,
      state.items,
      state.userId,
      state.userName,
      refresh,
    ],
  );

  const clearExpiryEntry = useCallback(
    async (input: { source: "batch" | "item"; itemId: string; batchId?: string }) => {
      if (!state.businessId) return;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        if (input.source === "item") {
          updateLocalPreviewShop({
            items: curShop.items.map((it) =>
              it.id === input.itemId ? { ...it, expirationDate: null } : it,
            ),
          });
        } else if (input.batchId) {
          updateLocalPreviewShop({
            batches: (curShop.batches ?? []).map((b) =>
              b.id === input.batchId ? { ...b, remainingQuantity: 0, status: "cleared" } : b,
            ),
          });
        }
        refresh();
        return;
      }

      if (input.source === "item") {
        const { error } = await db
          .from("products")
          .update({ expiration_date: null })
          .eq("id", input.itemId)
          .eq("business_id", state.businessId);
        if (error) throw error;
      } else if (input.batchId) {
        const { error } = await db
          .from("batches")
          .update({ remaining_quantity: 0, status: "cleared" })
          .eq("id", input.batchId)
          .eq("business_id", state.businessId);
        if (error) throw error;
      }

      refresh();
    },
    [state.businessId, refresh],
  );

  const moveStock = useCallback(
    async (itemId: string, qty: number, toBusinessId: string, notes?: string) => {
      if (!state.businessId) return;
      if (toBusinessId === state.businessId) {
        throw new Error("Select a different destination business.");
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error("Enter a quantity greater than zero.");
      }
      const sourceItem = state.items.find((it) => it.id === itemId);
      if (sourceItem && sourceItem.trackStock !== false && qty > sourceItem.stock) {
        throw new Error(
          `Not enough stock to move (${sourceItem.stock} ${sourceItem.sellBy} available).`,
        );
      }

      if (!hasConfiguredSupabaseEnv()) {
        throw new Error("Connect your database to move stock between businesses.");
      }

      const sourceWarehouseId = await resolveConcreteWarehouseId(
        state.businessId,
        state.defaultWarehouseId,
      );

      const { data: destWarehouses, error: whErr } = await db
        .from("warehouses")
        .select("id")
        .eq("business_id", toBusinessId)
        .or(ACTIVE_WAREHOUSE_FILTER)
        .order("is_default", { ascending: false })
        .order("created_at")
        .limit(1);
      if (whErr) throw whErr;

      let destWarehouseId = destWarehouses?.[0]?.id ? String(destWarehouses[0].id) : "";
      if (!destWarehouseId) {
        const { data: createdWh, error: createWhErr } = await db
          .from("warehouses")
          .insert({
            business_id: toBusinessId,
            name: "Main",
            type: "store",
            is_default: true,
            is_active: true,
          })
          .select("id")
          .single();
        if (createWhErr || !createdWh?.id) {
          throw createWhErr ?? new Error("Could not prepare destination stock store.");
        }
        destWarehouseId = String(createdWh.id);
      }

      const { data: srcProd } = await db
        .from("products")
        .select("name,sku,barcode,unit,cost_price,selling_price,reorder_level,min_stock")
        .eq("id", itemId)
        .eq("business_id", state.businessId)
        .maybeSingle();

      const matchName = String(srcProd?.name ?? sourceItem?.name ?? "").trim();
      const matchSku = srcProd?.sku ? String(srcProd.sku).trim() : "";

      let destProductId = "";
      if (matchSku) {
        const { data: bySku } = await db
          .from("products")
          .select("id")
          .eq("business_id", toBusinessId)
          .or(ACTIVE_NON_ARCHIVED_FILTER)
          .ilike("sku", matchSku)
          .limit(1);
        if (bySku?.[0]?.id) destProductId = String(bySku[0].id);
      }
      if (!destProductId && matchName) {
        const { data: byName } = await db
          .from("products")
          .select("id")
          .eq("business_id", toBusinessId)
          .or(ACTIVE_NON_ARCHIVED_FILTER)
          .ilike("name", matchName)
          .limit(1);
        if (byName?.[0]?.id) destProductId = String(byName[0].id);
      }
      if (!destProductId) {
        const [{ data: destBiz }, { data: destCompliance }] = await Promise.all([
          db.from("businesses").select("country").eq("id", toBusinessId).maybeSingle(),
          db
            .from("business_compliance")
            .select("vat_registration_type")
            .eq("business_id", toBusinessId)
            .maybeSingle(),
        ]);
        const destCountry = resolvePackCountryCode(
          String(destBiz?.country ?? state.country ?? "PH"),
        );
        const destVatType = String(destCompliance?.vat_registration_type ?? "").toLowerCase();
        const destNonVatPh =
          destCountry === "PH" &&
          (destVatType === "non_vat" ||
            destVatType === "non-vat" ||
            (!destVatType && !state.vatRegistered));

        const { data: createdProdRaw, error: prodErr } = await executeWithMissingColumnFallback(
          {
            business_id: toBusinessId,
            name: matchName || "Transferred item",
            sku: matchSku || `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            barcode: srcProd?.barcode ?? (sourceItem?.barcode || null),
            unit: srcProd?.unit ?? sourceItem?.sellBy ?? "pcs",
            cost_price: Number(srcProd?.cost_price ?? sourceItem?.cost ?? 0),
            selling_price: Number(srcProd?.selling_price ?? sourceItem?.price ?? 0),
            reorder_level: Number(srcProd?.reorder_level ?? sourceItem?.lowStockAlert ?? 0),
            min_stock: Number(srcProd?.min_stock ?? sourceItem?.lowStockAlert ?? 0),
            tax_rate: destNonVatPh ? 0 : destCountry === "PH" ? 12 : 0,
            default_tax_type: destNonVatPh ? "VAT_EXEMPT" : "VAT",
            track_stock: true,
            default_location_id: destWarehouseId,
            status: "active",
            is_sellable: true,
            is_purchasable: true,
          },
          (nextPayload) => db.from("products").insert(nextPayload).select("id").single(),
          {
            allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
            maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
          },
        );
        const createdProd = createdProdRaw as { id?: string } | null | undefined;
        if (prodErr || !createdProd?.id) {
          throw prodErr ?? new Error("Could not match item in destination business.");
        }
        destProductId = String(createdProd.id);
      }

      const cleanNote = notes?.trim() || "Business stock transfer";
      const { data: transferId, error } = await callRpc("create_stock_transfer", {
        _source_business_id: state.businessId,
        _dest_business_id: toBusinessId,
        _source_warehouse_id: sourceWarehouseId,
        _dest_warehouse_id: destWarehouseId,
        _items: [{ product_id: itemId, dest_product_id: destProductId, quantity: qty }],
        _notes: cleanNote,
      });
      if (error) throw error;
      if (transferId) {
        const { error: recvError } = await callRpc("receive_stock_transfer", {
          _transfer_id: String(transferId),
        });
        if (recvError) throw recvError;
      }
      refresh();
    },
    [
      state.businessId,
      state.country,
      state.defaultWarehouseId,
      state.items,
      state.vatRegistered,
      refresh,
    ],
  );

  const createItem = useCallback(
    async (input: {
      name: string;
      categoryId?: string | null;
      categoryName?: string;
      sellBy: string;
      price: number;
      cost: number;
      stock: number;
      lowStockAlert: number;
      barcode?: string;
      sku?: string;
      imagePath?: string | null;
      trackSerials?: boolean;
      isIngredientOnly?: boolean;
      sellOnline?: boolean;
    }) => {
      if (!state.businessId) throw new Error("Complete shop setup first.");
      const cleanName = input.name.trim();
      const packCode = resolvePackCountryCode(state.country || "PH");
      const isNonVatPh = packCode === "PH" && !state.vatRegistered;
      const itemTaxRate = isNonVatPh ? 0 : packCode === "PH" ? 12 : 0;
      const itemDefaultTaxType = isNonVatPh ? "VAT_EXEMPT" : "VAT";
      const resolvedDefaultTaxType = isNonVatPh
        ? state.taxStatus === "exempt"
          ? "VAT_EXEMPT"
          : "NON_VAT"
        : itemDefaultTaxType;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const itemId = `preview-item-${crypto.randomUUID().slice(0, 8)}`;
        const nextItem = {
          id: itemId,
          name: cleanName,
          category: input.categoryName || "General",
          categoryId: input.categoryId || "preview-cat-1",
          sellBy: input.sellBy || "pc",
          price: input.price,
          cost: input.cost,
          stock: input.stock,
          lowStockAlert: input.lowStockAlert,
          barcode: input.barcode?.trim() || "",
          sku: input.sku?.trim() || `ITM-${Date.now().toString().slice(-4)}`,
          imageUrl: input.imagePath ?? null,
          trackSerials: !!input.trackSerials,
          taxRate: itemTaxRate,
          defaultTaxType: resolvedDefaultTaxType,
          tone: "blue" as const,
        };
        const nowIso = new Date().toISOString();
        const previewActor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const openingMove =
          input.stock > 0
            ? [
                {
                  id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
                  itemId: nextItem.id,
                  itemName: nextItem.name,
                  unit: nextItem.sellBy,
                  rawType: "opening_balance",
                  typeLabel: "Opening stock",
                  direction: "in" as const,
                  quantity: Math.abs(input.stock),
                  signedQuantity: Math.abs(input.stock),
                  reason: "Initial stock",
                  reference: "Opening stock",
                  date: formatShortDate(nowIso),
                  createdAt: nowIso,
                  createdById: state.userId ?? PREVIEW_AUTH_USER.id,
                  initiatedBy: previewActor,
                },
              ]
            : [];
        updateLocalPreviewShop({
          items: [...curShop.items, nextItem],
          stockMovements: [...openingMove, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return { id: itemId };
      }

      let catId = input.categoryId ?? null;
      if (!catId && input.categoryName) {
        const match = state.categories.find(
          (c) => c.name.toLowerCase() === input.categoryName!.toLowerCase(),
        );
        catId = match?.id ?? null;
      }
      const resolvedCatName =
        input.categoryName?.trim() ||
        state.categories.find((c) => c.id === catId)?.name ||
        "General";
      const itemId = crypto.randomUUID();
      const cleanSku = input.sku?.trim() || `ITM-${itemId.slice(0, 8).toUpperCase()}`;
      const cleanImagePath = input.imagePath?.trim() || null;

      const queueNewItem = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "item_create",
          title: cleanName,
          summary: `${input.stock} ${input.sellBy || "pc"} · ${resolvedCatName}`,
          payload: {
            id: itemId,
            name: cleanName,
            categoryId: catId,
            categoryName: resolvedCatName,
            sellBy: input.sellBy || "pc",
            price: input.price,
            cost: input.cost,
            stock: input.stock,
            lowStockAlert: input.lowStockAlert,
            barcode: input.barcode?.trim() || "",
            sku: cleanSku,
            imageUrl: cleanImagePath,
            imagePath: cleanImagePath,
            trackSerials: !!input.trackSerials,
            isIngredientOnly: !!input.isIngredientOnly,
            sellOnline: input.sellOnline !== false,
            taxRate: itemTaxRate,
            defaultTaxType: itemDefaultTaxType,
          },
        });
        await reloadOfflineQueues();
        return { id: itemId };
      };

      if (!isNavigatorOnline()) {
        return queueNewItem();
      }

      try {
        await withOfflineTimeout(
          (async () => {
            const warehouseId = await resolveConcreteWarehouseId(
              state.businessId!,
              state.activeWarehouseId ?? state.defaultWarehouseId,
            );
            const { data: prod, error } = await executeWithMissingColumnFallback(
              {
                id: itemId,
                business_id: state.businessId,
                name: cleanName,
                sku: cleanSku,
                category_id: catId,
                unit: input.sellBy || "pc",
                selling_price: input.price,
                cost_price: input.cost,
                average_cost: input.cost,
                reorder_level: input.lowStockAlert,
                min_stock: input.lowStockAlert,
                barcode: input.barcode?.trim() || null,
                track_serial: !!input.trackSerials,
                track_stock: true,
                tax_rate: itemTaxRate,
                default_tax_type: itemDefaultTaxType,
                is_sellable: input.isIngredientOnly ? false : input.sellOnline !== false,
                is_purchasable: true,
                inventory_model: input.isIngredientOnly ? "raw_material" : "stocked_item",
                product_type: "standard",
                item_type: "product",
                item_subtype: "standard_product",
                consumption_mode: "on_sale",
                default_location_id: warehouseId,
                status: "active",
                ...(cleanImagePath
                  ? { image_url: cleanImagePath, image_urls: [cleanImagePath] }
                  : {}),
              },
              (nextPayload) => db.from("products").insert(nextPayload).select("id").single(),
              {
                allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
              },
            );
            if (error) throw error;

            if (input.stock > 0 && prod?.id) {
              const { error: moveError } = await db.from("inventory_movements").insert({
                business_id: state.businessId,
                product_id: prod.id,
                warehouse_id: warehouseId,
                type: "opening_balance",
                quantity: input.stock,
                base_quantity: input.stock,
                unit_cost: input.cost,
                total_cost: input.stock * input.cost,
                reference: "Opening stock",
                reference_type: "opening",
                reason: "Initial stock",
                movement_date: new Date().toISOString().slice(0, 10),
                notes: "Initial stock",
                created_by: state.userId,
              });
              if (moveError) {
                await db
                  .from("products")
                  .delete()
                  .eq("id", prod.id)
                  .eq("business_id", state.businessId)
                  .then(
                    () => undefined,
                    () => undefined,
                  );
                throw new Error(extractErrorMessage(moveError, "Could not record opening stock."));
              }
            }
          })(),
          8000,
          "Save item timed out",
        );
        refresh();
        return { id: itemId };
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueNewItem();
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.userName,
      state.userEmail,
      state.categories,
      state.country,
      state.vatRegistered,
      state.taxStatus,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const bulkCreateItems = useCallback(
    async (
      itemsInput: BulkImportItemInput[],
      onProgress?: (progress: { processed: number; total: number }) => void,
    ) => {
      if (!state.businessId) throw new Error("Complete shop setup first.");
      const total = itemsInput.length;
      if (total === 0) {
        return {
          importedCount: 0,
          failedCount: 0,
          createdCategories: [],
          autoSkuCount: 0,
          duplicateSkuAdjustedCount: 0,
          errors: [],
        };
      }

      const ensureUniqueSku = (requested: string, used: Set<string>) => {
        const clean = requested.trim();
        if (!clean) {
          let candidate = `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          while (used.has(candidate.toLowerCase())) {
            candidate = `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          }
          used.add(candidate.toLowerCase());
          return { sku: candidate, auto: true, adjusted: false };
        }
        if (!used.has(clean.toLowerCase())) {
          used.add(clean.toLowerCase());
          return { sku: clean, auto: false, adjusted: false };
        }
        let suffix = 2;
        let candidate = `${clean}-${suffix}`;
        while (used.has(candidate.toLowerCase())) {
          suffix += 1;
          candidate = `${clean}-${suffix}`;
        }
        used.add(candidate.toLowerCase());
        return { sku: candidate, auto: false, adjusted: true };
      };

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const usedSkus = new Set(
          curShop.items.map((it) => (it.sku ?? "").trim().toLowerCase()).filter(Boolean),
        );
        const catIdByName = new Map<string, string>([
          ["coffee", "preview-cat-1"],
          ["cafe", "preview-cat-2"],
          ["bakery", "preview-cat-3"],
        ]);
        for (const existing of curShop.items) {
          if (existing.category && existing.categoryId) {
            catIdByName.set(existing.category.trim().toLowerCase(), existing.categoryId);
          }
        }
        const createdCategories: string[] = [];
        let autoSkuCount = 0;
        let duplicateSkuAdjustedCount = 0;
        const baseCount = curShop.items.length;

        const appended: LocalPreviewShop["items"] = itemsInput.map((input, idx) => {
          const catName = input.categoryName.trim() || "General";
          const catKey = catName.toLowerCase();
          let catId = catIdByName.get(catKey);
          if (!catId) {
            catId = `preview-cat-${catKey.replace(/[^a-z0-9]+/g, "-") || crypto.randomUUID().slice(0, 6)}`;
            catIdByName.set(catKey, catId);
            if (catKey !== "general") createdCategories.push(catName);
          }
          const skuRes = ensureUniqueSku(input.sku, usedSkus);
          if (skuRes.auto || input.skuWasAutoGenerated) autoSkuCount += 1;
          if (skuRes.adjusted || input.skuWasDeduplicated) duplicateSkuAdjustedCount += 1;

          return {
            id: `preview-item-${crypto.randomUUID().slice(0, 8)}`,
            name: input.name.trim(),
            category: catName,
            categoryId: catId,
            sellBy: input.sellBy || "pc",
            price: Math.max(0, Number(input.price) || 0),
            cost: Math.max(0, Number(input.cost) || 0),
            stock: Math.max(0, Number(input.stock) || 0),
            lowStockAlert: Math.max(0, Number(input.lowStockAlert) || 0),
            barcode: input.barcode.trim(),
            sku: skuRes.sku,
            tone: TONES[(baseCount + idx) % TONES.length],
          };
        });

        const nowIso = new Date().toISOString();
        const previewActor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const openingMoves = appended
          .filter((item) => item.stock > 0)
          .map((item) => ({
            id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
            itemId: item.id,
            itemName: item.name,
            unit: item.sellBy,
            rawType: "opening_balance",
            typeLabel: "Opening stock",
            direction: "in" as const,
            quantity: Math.abs(item.stock),
            signedQuantity: Math.abs(item.stock),
            reason: "Bulk import",
            reference: "Opening stock",
            date: formatShortDate(nowIso),
            createdAt: nowIso,
            createdById: state.userId ?? PREVIEW_AUTH_USER.id,
            initiatedBy: previewActor,
          }));
        updateLocalPreviewShop({
          items: [...curShop.items, ...appended],
          stockMovements: [...openingMoves, ...(curShop.stockMovements ?? [])],
        });
        onProgress?.({ processed: total, total });
        refresh();
        return {
          importedCount: appended.length,
          failedCount: 0,
          createdCategories,
          autoSkuCount,
          duplicateSkuAdjustedCount,
          errors: [],
        };
      }

      const businessId = state.businessId;
      const bulkPackCode = resolvePackCountryCode(state.country || "PH");
      const bulkIsNonVatPh = bulkPackCode === "PH" && !state.vatRegistered;
      const bulkTaxRate = bulkIsNonVatPh ? 0 : bulkPackCode === "PH" ? 12 : 0;
      const bulkDefaultTaxType = bulkIsNonVatPh ? "VAT_EXEMPT" : "VAT";

      const queueBulkImport = async () => {
        const usedSkus = new Set(
          state.items.map((it) => (it.sku ?? "").trim().toLowerCase()).filter(Boolean),
        );
        const catByName = new Map(state.categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
        const createdCategories: string[] = [];
        const seenMissing = new Set<string>();
        let autoSkuCount = 0;
        let duplicateSkuAdjustedCount = 0;

        const queuedEntries = itemsInput.map((item) => {
          const cname = item.categoryName.trim() || "General";
          const ckey = cname.toLowerCase();
          if (cname !== "General" && !catByName.has(ckey) && !seenMissing.has(ckey)) {
            seenMissing.add(ckey);
            createdCategories.push(cname);
          }
          const skuRes = ensureUniqueSku(item.sku, usedSkus);
          if (skuRes.auto || item.skuWasAutoGenerated) autoSkuCount += 1;
          if (skuRes.adjusted || item.skuWasDeduplicated) duplicateSkuAdjustedCount += 1;
          return {
            id: crypto.randomUUID(),
            name: item.name.trim(),
            categoryId: catByName.get(ckey) ?? null,
            categoryName: cname,
            sellBy: item.sellBy || "pc",
            price: Math.max(0, Number(item.price) || 0),
            cost: Math.max(0, Number(item.cost) || 0),
            stock: Math.max(0, Number(item.stock) || 0),
            lowStockAlert: Math.max(0, Number(item.lowStockAlert) || 0),
            barcode: item.barcode.trim(),
            sku: skuRes.sku,
            taxRate: bulkTaxRate,
            defaultTaxType: bulkDefaultTaxType,
          };
        });

        await enqueueOfflineMutation({
          businessId,
          kind: "item_bulk_create",
          title: `Import ${queuedEntries.length} items`,
          summary: `${queuedEntries.length} queued offline`,
          payload: {
            items: queuedEntries,
            taxRate: bulkTaxRate,
            defaultTaxType: bulkDefaultTaxType,
          },
        });
        await reloadOfflineQueues();
        onProgress?.({ processed: total, total });
        return {
          importedCount: queuedEntries.length,
          failedCount: 0,
          createdCategories,
          autoSkuCount,
          duplicateSkuAdjustedCount,
          errors: [],
        };
      };

      if (!isNavigatorOnline()) {
        return queueBulkImport();
      }

      try {
        const [{ data: existingCats }, existingProdSkus] = await withOfflineTimeout(
          Promise.all([
            db.from("categories").select("id,name").eq("business_id", businessId),
            fetchAllQueryRows<Row>((from, to) =>
              db
                .from("products")
                .select("sku")
                .eq("business_id", businessId)
                .not("sku", "is", null)
                .range(from, to),
            ),
          ]),
          7000,
          "Bulk import preparation timed out",
        );

        const catIdByName = new Map<string, string>(
          ((existingCats ?? []) as Row[]).map((c) => [
            String(c.name ?? "")
              .trim()
              .toLowerCase(),
            String(c.id),
          ]),
        );
        const usedSkus = new Set(
          existingProdSkus
            .map((p) =>
              String(p.sku ?? "")
                .trim()
                .toLowerCase(),
            )
            .filter(Boolean),
        );

        // Resolve or batch-create any missing categories
        const missingCatNames: string[] = [];
        const seenMissingCat = new Set<string>();
        for (const item of itemsInput) {
          const cleanCat = item.categoryName.trim();
          if (!cleanCat) continue;
          const key = cleanCat.toLowerCase();
          if (!catIdByName.has(key) && !seenMissingCat.has(key)) {
            seenMissingCat.add(key);
            missingCatNames.push(cleanCat);
          }
        }

        const createdCategories: string[] = [];
        const CAT_CHUNK = 100;
        for (let i = 0; i < missingCatNames.length; i += CAT_CHUNK) {
          const batchNames = missingCatNames.slice(i, i + CAT_CHUNK);
          const { data: insertedCats, error: catErr } = await db
            .from("categories")
            .insert(batchNames.map((name) => ({ business_id: businessId, name })))
            .select("id,name");
          if (!catErr && Array.isArray(insertedCats)) {
            for (const c of insertedCats as Row[]) {
              const cname = String(c.name ?? "").trim();
              catIdByName.set(cname.toLowerCase(), String(c.id));
              createdCategories.push(cname);
            }
          }
        }

        const warehouseId = await resolveConcreteWarehouseId(
          businessId,
          state.activeWarehouseId ?? state.defaultWarehouseId,
        );

        const today = new Date().toISOString().slice(0, 10);
        const CHUNK_SIZE = 150;
        let importedCount = 0;
        let failedCount = 0;
        let autoSkuCount = 0;
        let duplicateSkuAdjustedCount = 0;
        const errors: string[] = [];

        for (let start = 0; start < itemsInput.length; start += CHUNK_SIZE) {
          const slice = itemsInput.slice(start, start + CHUNK_SIZE);
          const prepared = slice.map((item) => {
            const catKey = item.categoryName.trim().toLowerCase();
            const categoryId = catKey ? (catIdByName.get(catKey) ?? null) : null;
            const skuRes = ensureUniqueSku(item.sku, usedSkus);
            if (skuRes.auto || item.skuWasAutoGenerated) autoSkuCount += 1;
            if (skuRes.adjusted || item.skuWasDeduplicated) duplicateSkuAdjustedCount += 1;

            const price = Math.max(0, Number(item.price) || 0);
            const cost = Math.max(0, Number(item.cost) || 0);
            const stock = Math.max(0, Number(item.stock) || 0);
            const lowAlert = Math.max(0, Number(item.lowStockAlert) || 0);

            return {
              stock,
              cost,
              payload: {
                business_id: businessId,
                name: item.name.trim(),
                sku: skuRes.sku,
                barcode: item.barcode.trim() || null,
                category_id: categoryId,
                unit: item.sellBy || "pc",
                selling_price: price,
                cost_price: cost,
                average_cost: cost,
                reorder_level: lowAlert,
                min_stock: lowAlert,
                track_stock: true,
                tax_rate: bulkTaxRate,
                default_tax_type: bulkDefaultTaxType,
                negative_stock_mode: "inherit",
                inventory_model: "stocked_item",
                product_type: "standard",
                item_type: "product",
                item_subtype: "standard_product",
                consumption_mode: "on_sale",
                default_location_id: warehouseId,
                is_sellable: true,
                is_purchasable: true,
                status: "active",
              },
            };
          });

          const { data: insertedProds, error: prodErr } =
            prepared.length > 0
              ? await executeWithMissingColumnFallback(
                  prepared[0].payload,
                  (templatePayload) => {
                    const allowedKeys = Object.keys(templatePayload);
                    const batchRows = prepared.map((p) => {
                      const row: Record<string, unknown> = {};
                      for (const key of allowedKeys) {
                        if (Object.prototype.hasOwnProperty.call(p.payload, key)) {
                          row[key] = (p.payload as Record<string, unknown>)[key];
                        }
                      }
                      return row;
                    });
                    return db.from("products").insert(batchRows).select("id");
                  },
                  {
                    allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                    maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                  },
                )
              : { data: [], error: null };

          const openingMovements: Record<string, any>[] = [];

          const productNameById = new Map<string, string>();
          if (!prodErr && Array.isArray(insertedProds)) {
            importedCount += insertedProds.length;
            insertedProds.forEach((row: Row, idx: number) => {
              const meta = prepared[idx];
              if (row?.id && meta) {
                productNameById.set(String(row.id), meta.payload.name);
              }
              if (meta && meta.stock > 0 && warehouseId && row?.id) {
                openingMovements.push({
                  business_id: businessId,
                  product_id: String(row.id),
                  warehouse_id: warehouseId,
                  type: "opening_balance",
                  quantity: meta.stock,
                  base_quantity: meta.stock,
                  unit_cost: meta.cost,
                  total_cost: meta.stock * meta.cost,
                  reference: "Opening stock",
                  reference_type: "opening",
                  reason: "Bulk import",
                  movement_date: today,
                  created_by: state.userId,
                });
              }
            });
          } else {
            // Chunk fallback: isolate any failing row without blocking valid rows
            for (const entry of prepared) {
              const { data: singleProdRaw, error: singleErr } =
                await executeWithMissingColumnFallback(
                  entry.payload,
                  (nextPayload) => db.from("products").insert(nextPayload).select("id").single(),
                  {
                    allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                    maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                  },
                );
              const singleProd = singleProdRaw as { id?: string } | null | undefined;
              if (singleErr || !singleProd?.id) {
                failedCount += 1;
                if (errors.length < 10) {
                  errors.push(
                    `${entry.payload.name}: ${singleErr ? extractErrorMessage(singleErr) : "insert failed"}`,
                  );
                }
                continue;
              }
              importedCount += 1;
              productNameById.set(String(singleProd.id), entry.payload.name);
              if (entry.stock > 0 && warehouseId) {
                openingMovements.push({
                  business_id: businessId,
                  product_id: String(singleProd.id),
                  warehouse_id: warehouseId,
                  type: "opening_balance",
                  quantity: entry.stock,
                  base_quantity: entry.stock,
                  unit_cost: entry.cost,
                  total_cost: entry.stock * entry.cost,
                  reference: "Opening stock",
                  reference_type: "opening",
                  reason: "Bulk import",
                  movement_date: today,
                  created_by: state.userId,
                });
              }
            }
          }

          if (openingMovements.length > 0) {
            for (let mStart = 0; mStart < openingMovements.length; mStart += 100) {
              const moveChunk = openingMovements.slice(mStart, mStart + 100);
              const { error: moveErr } = await db.from("inventory_movements").insert(moveChunk);
              if (moveErr) {
                for (const m of moveChunk) {
                  const { error: singleMoveErr } = await db.from("inventory_movements").insert(m);
                  if (singleMoveErr) {
                    failedCount += 1;
                    importedCount = Math.max(0, importedCount - 1);
                    if (errors.length < 10) {
                      const label =
                        productNameById.get(String(m.product_id)) ?? String(m.product_id);
                      errors.push(
                        `${label} (opening stock): ${extractErrorMessage(singleMoveErr, "Could not record opening stock.")}`,
                      );
                    }
                  }
                }
              }
            }
          }

          onProgress?.({
            processed: Math.min(start + slice.length, total),
            total,
          });
        }

        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
          queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
          queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
        ]);
        refresh();

        return {
          importedCount,
          failedCount,
          createdCategories,
          autoSkuCount,
          duplicateSkuAdjustedCount,
          errors,
        };
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueBulkImport();
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.userName,
      state.userEmail,
      state.country,
      state.vatRegistered,
      state.items,
      state.categories,
      queryClient,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const updateItem = useCallback(
    async (itemId: string, patch: Partial<ShopItem>) => {
      if (!state.businessId) return;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextItems = curShop.items.map((it) => {
          if (it.id !== itemId) return it;
          const nextBarcode =
            patch.barcode !== undefined ? patch.barcode.trim() : (it.barcode ?? "");
          return {
            ...it,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.price !== undefined ? { price: patch.price } : {}),
            ...(patch.cost !== undefined ? { cost: patch.cost } : {}),
            ...(patch.stock !== undefined ? { stock: Math.max(0, patch.stock) } : {}),
            ...(patch.lowStockAlert !== undefined ? { lowStockAlert: patch.lowStockAlert } : {}),
            ...(patch.sellBy !== undefined ? { sellBy: patch.sellBy } : {}),
            ...(patch.sellOnline !== undefined ? { sellOnline: patch.sellOnline } : {}),
            ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId ?? "" } : {}),
            ...(patch.trackSerials !== undefined ? { trackSerials: patch.trackSerials } : {}),
            ...(patch.barcode !== undefined
              ? {
                  barcode: nextBarcode,
                  hasDedicatedBarcode: Boolean(nextBarcode),
                }
              : {}),
          };
        });
        updateLocalPreviewShop({ items: nextItems });
        refresh();
        return;
      }

      const cur = state.items.find((i) => i.id === itemId);
      const resolvedCatName =
        patch.category ??
        (patch.categoryId !== undefined
          ? state.categories.find((c) => c.id === patch.categoryId)?.name
          : undefined);

      const queueUpdate = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "item_update",
          title: `Update ${patch.name ?? cur?.name ?? "item"}`,
          summary:
            patch.stock !== undefined
              ? `Stock -> ${Math.max(0, Number(patch.stock) || 0)}`
              : patch.price !== undefined
                ? `Price -> ${patch.price}`
                : "Item changes queued",
          payload: {
            itemId,
            patch: {
              ...patch,
              ...(resolvedCatName ? { categoryName: resolvedCatName } : {}),
            },
            previousStock: cur?.stock ?? 0,
            unitCost: patch.cost ?? cur?.cost ?? 0,
          },
        });
        await reloadOfflineQueues();
      };

      if (!isNavigatorOnline()) {
        await queueUpdate();
        return;
      }

      try {
        await withOfflineTimeout(
          (async () => {
            const dbPatch: Record<string, any> = {};
            if (patch.name !== undefined) dbPatch.name = patch.name;
            if (patch.price !== undefined) dbPatch.selling_price = patch.price;
            if (patch.cost !== undefined) dbPatch.cost_price = patch.cost;
            if (patch.lowStockAlert !== undefined) {
              dbPatch.reorder_level = patch.lowStockAlert;
              dbPatch.min_stock = patch.lowStockAlert;
            }
            if (patch.barcode !== undefined) dbPatch.barcode = patch.barcode.trim() || null;
            if (patch.sellBy !== undefined) dbPatch.unit = patch.sellBy;
            if (patch.sellOnline !== undefined) dbPatch.is_sellable = patch.sellOnline;
            if (patch.categoryId !== undefined) dbPatch.category_id = patch.categoryId;
            if (patch.trackSerials !== undefined) {
              dbPatch.track_serial = patch.trackSerials;
              if (patch.trackSerials) dbPatch.track_stock = true;
            }
            if (Object.keys(dbPatch).length > 0) {
              const { error } = await executeWithMissingColumnFallback(
                dbPatch,
                (nextPayload) =>
                  db
                    .from("products")
                    .update(nextPayload)
                    .eq("id", itemId)
                    .eq("business_id", state.businessId),
                {
                  allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
                  maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
                },
              );
              if (error) throw error;
            }
            if (patch.stock !== undefined && state.businessId) {
              const currentTotal = Math.max(0, Number(cur?.stock ?? 0));
              const desiredTotal = Math.max(0, Number(patch.stock) || 0);
              if (desiredTotal !== currentTotal) {
                const defaultWarehouseId = await resolveConcreteWarehouseId(
                  state.businessId,
                  state.activeWarehouseId ?? state.defaultWarehouseId,
                );
                const rawBreakdown = state.productWarehouseStock[itemId];
                const warehouseBreakdown = rawBreakdown
                  ? new Map<string, number>(
                      Object.entries(rawBreakdown).map(([k, v]) => [k, Number(v) || 0]),
                    )
                  : undefined;
                const adjustments = planWarehouseStockTargets({
                  desiredTotal,
                  currentTotal,
                  activeWarehouseId: state.activeWarehouseId,
                  defaultWarehouseId,
                  warehouseBreakdown,
                });
                const moveDate = new Date().toISOString().slice(0, 10);
                const unitCost = patch.cost ?? cur?.cost ?? 0;
                for (const adj of adjustments) {
                  if (adj.delta === 0) continue;
                  const { error: moveError } = await db.from("inventory_movements").insert({
                    business_id: state.businessId,
                    product_id: itemId,
                    warehouse_id: adj.warehouseId,
                    type: adj.delta > 0 ? "adjustment_in" : "adjustment_out",
                    quantity: Math.abs(adj.delta),
                    base_quantity: Math.abs(adj.delta),
                    unit_cost: unitCost,
                    total_cost: Math.abs(adj.delta) * unitCost,
                    movement_date: moveDate,
                    notes: "Stock update",
                    created_by: state.userId,
                  });
                  if (moveError) {
                    throw new Error(extractErrorMessage(moveError, "Could not update item stock."));
                  }
                }
              }
            }
          })(),
          7500,
          "Update item timed out",
        );
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueUpdate();
          return;
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.productWarehouseStock,
      state.userId,
      state.items,
      state.categories,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const bulkAssignBarcodes = useCallback(
    async (assignments: Array<{ itemId: string; barcode: string }>) => {
      const clean = assignments
        .map((entry) => ({
          itemId: entry.itemId,
          barcode: entry.barcode.trim(),
        }))
        .filter((entry) => entry.itemId && entry.barcode);
      if (!state.businessId || clean.length === 0) return 0;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const byId = new Map(clean.map((c) => [c.itemId, c.barcode]));
        const nextItems = curShop.items.map((it) => {
          const assigned = byId.get(it.id);
          if (!assigned) return it;
          return {
            ...it,
            barcode: assigned,
            hasDedicatedBarcode: true,
          };
        });
        updateLocalPreviewShop({ items: nextItems });
        refresh();
        return clean.length;
      }

      const queueBarcodes = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "item_bulk_barcode",
          title: `Assign ${clean.length} barcodes`,
          summary: `${clean.length} item barcode updates`,
          payload: { assignments: clean },
        });
        await reloadOfflineQueues();
        return clean.length;
      };

      if (!isNavigatorOnline()) {
        return queueBarcodes();
      }

      try {
        await withOfflineTimeout(
          (async () => {
            const businessId = state.businessId!;
            for (let i = 0; i < clean.length; i += 25) {
              const batch = clean.slice(i, i + 25);
              await Promise.all(
                batch.map(async (entry) => {
                  const { error } = await db
                    .from("products")
                    .update({ barcode: entry.barcode })
                    .eq("id", entry.itemId)
                    .eq("business_id", businessId);
                  if (error) throw error;
                }),
              );
            }
          })(),
          7500,
          "Barcode assignment timed out",
        );

        refresh();
        return clean.length;
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueBarcodes();
        }
        throw err;
      }
    },
    [state.businessId, refresh, reloadOfflineQueues],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      if (!state.businessId) return;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          items: curShop.items.filter((it) => it.id !== itemId),
        });
        refresh();
        return;
      }
      const cur = state.items.find((i) => i.id === itemId);
      const queueDelete = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "item_delete",
          title: `Remove ${cur?.name ?? "item"}`,
          summary: "Archive product",
          payload: { itemId },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueDelete();
        return;
      }
      try {
        const { error } = await withOfflineTimeout(
          Promise.resolve(
            db
              .from("products")
              .update({ status: "archived" })
              .eq("id", itemId)
              .eq("business_id", state.businessId),
          ),
          6500,
          "Archive item timed out",
        );
        if (error) throw error;
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueDelete();
          return;
        }
        throw err;
      }
    },
    [state.businessId, state.items, refresh, reloadOfflineQueues],
  );

  const addOptionToItem = useCallback(
    async (itemId: string, groupName: string, choiceLabel: string, extraPrice: number) => {
      if (!state.businessId) return;
      const { data: grp, error: gErr } = await db
        .from("addon_groups")
        .insert({ business_id: state.businessId, name: groupName.trim(), rule: "pick1_optional" })
        .select("id")
        .single();
      if (gErr) throw gErr;
      await db.from("addon_options").insert({
        business_id: state.businessId,
        group_id: grp.id,
        name: choiceLabel.trim(),
        extra_price: extraPrice,
        sort: 1,
      });
      await db.from("product_addon_groups").insert({
        business_id: state.businessId,
        product_id: itemId,
        group_id: grp.id,
        sort: 1,
      });
      refresh();
    },
    [state.businessId, refresh],
  );

  const removeOptionChoice = useCallback(
    async (itemId: string, groupId: string, choiceId: string) => {
      if (!state.businessId) return;
      const { error } = await db
        .from("addon_options")
        .delete()
        .eq("business_id", state.businessId)
        .eq("group_id", groupId)
        .eq("id", choiceId);
      if (error) throw error;
      // If no options remain in the group, unlink it from this product so no empty box lingers
      const { data: remaining } = await db
        .from("addon_options")
        .select("id")
        .eq("business_id", state.businessId)
        .eq("group_id", groupId)
        .limit(1);
      if (!remaining || remaining.length === 0) {
        await db
          .from("product_addon_groups")
          .delete()
          .eq("business_id", state.businessId)
          .eq("product_id", itemId)
          .eq("group_id", groupId);
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const removeOptionGroupFromItem = useCallback(
    async (itemId: string, groupId: string) => {
      if (!state.businessId) return;
      const { error } = await db
        .from("product_addon_groups")
        .delete()
        .eq("business_id", state.businessId)
        .eq("product_id", itemId)
        .eq("group_id", groupId);
      if (error) throw error;
      refresh();
    },
    [state.businessId, refresh],
  );

  const createCategory = useCallback(
    async (name: string) => {
      if (!state.businessId) return undefined;
      const cleanName = name.trim();
      if (!cleanName) return undefined;
      const existing = state.categories.find(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase(),
      );
      if (existing) {
        return { id: existing.id, name: existing.name };
      }
      if (!hasConfiguredSupabaseEnv()) {
        const id = `preview-cat-${crypto.randomUUID().slice(0, 8)}`;
        const nextCat = {
          id,
          name: cleanName,
          color: CAT_COLORS[state.categories.length % CAT_COLORS.length],
          count: 0,
        };
        setLocalUiOverrides((prev) => ({
          ...prev,
          categories: [...(prev.categories ?? state.categories), nextCat].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        }));
        return { id, name: cleanName };
      }
      const id = crypto.randomUUID();
      const queueCategory = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "category_create",
          title: cleanName,
          summary: "New category",
          payload: { id, name: cleanName },
        });
        await reloadOfflineQueues();
        return { id, name: cleanName };
      };
      if (!isNavigatorOnline()) {
        return queueCategory();
      }
      try {
        const { data: created, error } = await withOfflineTimeout(
          Promise.resolve(
            db
              .from("categories")
              .insert({ id, business_id: state.businessId, name: cleanName })
              .select("id,name")
              .single(),
          ),
          6500,
          "Save category timed out",
        );
        if (error) throw error;
        refresh();
        return {
          id: String(created?.id ?? id),
          name: String(created?.name ?? cleanName),
        };
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueCategory();
        }
        throw err;
      }
    },
    [state.businessId, state.categories, refresh, reloadOfflineQueues],
  );

  const createUnit = useCallback(
    async (name: string, short: string) => {
      if (!state.businessId) return;
      const { error } = await db.from("units_of_measure").insert({
        business_id: state.businessId,
        name: name.trim(),
        code: short.trim(),
        category: "count",
        is_base: false,
      });
      if (error) throw error;
      refresh();
    },
    [state.businessId, refresh],
  );

  const saveItemUnitConversions = useCallback(
    async (
      productId: string,
      variantId: string | null,
      baseUnit: string,
      rules: Array<{ id?: string; toUnit: string; factor: number }>,
    ) => {
      const normalizedBase = baseUnit.trim() || "pc";
      const sanitized = rules.map((r) => {
        const qty = Number(r.factor);
        // Postgres trigger guard_unit_conversion_capability() requires item conversions
        // to target the item's raw stock unit (to_unit = products.unit) and enforces
        // uniqueness/delete-guards on from_unit. Store 1/qty with 12 significant digits
        // so the UI's "1 base unit = qty conversion unit" format round-trips cleanly.
        const dbFactor = qty > 0 && Number.isFinite(qty) ? Number((1 / qty).toPrecision(12)) : 0;
        return {
          id: r.id,
          from_unit: r.toUnit.trim(),
          to_unit: normalizedBase,
          factor: dbFactor,
        };
      });

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const others = (curShop.unitConversions ?? []).filter(
          (u) => !(u.product_id === productId && (u.variant_id ?? null) === variantId),
        );
        const nextForScope = sanitized.map((r, idx) => ({
          id: r.id || `preview-uc-${productId}-${variantId ?? "all"}-${Date.now()}-${idx}`,
          product_id: productId,
          variant_id: variantId,
          from_unit: r.from_unit,
          to_unit: r.to_unit,
          factor: r.factor,
        }));
        updateLocalPreviewShop({ unitConversions: [...others, ...nextForScope] });
        refresh();
        return;
      }

      if (!state.businessId) return;

      // Load current rows for this exact (product, variant) scope so we only diff what changed
      let existingQuery = db
        .from("unit_conversions")
        .select("id, from_unit, to_unit, factor")
        .eq("business_id", state.businessId)
        .eq("product_id", productId);
      existingQuery = variantId
        ? existingQuery.eq("variant_id", variantId)
        : existingQuery.is("variant_id", null);

      const { data: existingRows, error: loadErr } = await existingQuery;
      if (loadErr) throw loadErr;

      const existingList = (existingRows ?? []) as Array<{
        id: string;
        from_unit: string;
        to_unit: string;
        factor: number;
      }>;
      const existingById = new Map(existingList.map((row) => [row.id, row]));

      // Delete explicitly removed rows first so unique unit names can be re-added cleanly
      const toKeep = new Set(sanitized.map((r) => r.id).filter(Boolean) as string[]);
      for (const row of existingList) {
        if (!toKeep.has(row.id)) {
          const { error: delErr } = await db
            .from("unit_conversions")
            .delete()
            .eq("id", row.id)
            .eq("business_id", state.businessId);
          if (delErr) throw delErr;
        }
      }

      for (const row of sanitized) {
        if (row.id && existingById.has(row.id)) {
          const prev = existingById.get(row.id)!;
          if (
            prev.from_unit !== row.from_unit ||
            prev.to_unit !== row.to_unit ||
            Number(prev.factor) !== row.factor
          ) {
            const { error: updErr } = await db
              .from("unit_conversions")
              .update({
                from_unit: row.from_unit,
                to_unit: row.to_unit,
                factor: row.factor,
              })
              .eq("id", row.id)
              .eq("business_id", state.businessId);
            if (updErr) throw updErr;
          }
        } else {
          const { error: insErr } = await db.from("unit_conversions").insert({
            business_id: state.businessId,
            product_id: productId,
            variant_id: variantId,
            from_unit: row.from_unit,
            to_unit: row.to_unit,
            factor: row.factor,
          });
          if (insErr) throw insErr;
        }
      }

      refresh();
    },
    [state.businessId, refresh],
  );

  const createCustomer = useCallback(
    async (input: {
      name: string;
      phone?: string;
      email?: string;
      notes?: string;
      tin?: string;
      address?: string;
      isWithholdingAgent?: boolean;
      defaultCwtAtc?: string | null;
    }) => {
      if (!state.businessId) return undefined;
      const cleanName = input.name.trim();
      if (!cleanName) return undefined;
      const cleanPhone = input.phone?.trim() || "";
      const cleanEmail = input.email?.trim() || "";
      const cleanNotes = input.notes?.trim() || undefined;
      const cleanTin = input.tin?.trim() || "";
      const cleanAddress = input.address?.trim() || "";
      if (!hasConfiguredSupabaseEnv()) {
        const id = `preview-cust-${crypto.randomUUID().slice(0, 8)}`;
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          customers: [
            ...curShop.customers,
            {
              id,
              name: cleanName,
              phone: cleanPhone,
              email: cleanEmail,
              notes: cleanNotes,
              lastVisit: "Today",
              balanceOwed: 0,
              daysOverdue: 0,
              tin: cleanTin || undefined,
              address: cleanAddress || undefined,
              isWithholdingAgent: !!input.isWithholdingAgent,
              defaultCwtAtc: input.defaultCwtAtc ?? null,
            },
          ],
        });
        refresh();
        return { id, name: cleanName };
      }
      const id = crypto.randomUUID();
      const queueCustomer = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "customer_create",
          title: cleanName,
          summary: cleanPhone || cleanEmail || "New customer",
          payload: {
            id,
            name: cleanName,
            phone: cleanPhone,
            email: cleanEmail,
            notes: cleanNotes,
            tin: cleanTin,
            address: cleanAddress,
            isWithholdingAgent: !!input.isWithholdingAgent,
            defaultCwtAtc: input.defaultCwtAtc ?? null,
          },
        });
        await reloadOfflineQueues();
        return { id, name: cleanName };
      };
      if (!isNavigatorOnline()) {
        return queueCustomer();
      }
      try {
        const baseInsert = {
          id,
          business_id: state.businessId,
          name: cleanName,
          phone: cleanPhone || null,
          email: cleanEmail || null,
          notes: cleanNotes || null,
          type: "individual",
          status: "active",
        };
        const extendedInsert = {
          ...baseInsert,
          tax_id: cleanTin || null,
          address: cleanAddress || null,
          is_withholding_agent: !!input.isWithholdingAgent,
          default_cwt_atc: input.defaultCwtAtc || null,
        };
        let { error } = await db.from("customers").insert(extendedInsert);
        if (error && (error.code === "42703" || /column/i.test(error.message))) {
          const retry = await db.from("customers").insert({
            ...baseInsert,
            tax_id: cleanTin || null,
            address: cleanAddress || null,
          });
          error = retry.error;
        }
        if (error) throw error;
        const createdCustomer: ShopCustomer = {
          id,
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          notes: cleanNotes,
          lastVisit: "Today",
          balanceOwed: 0,
          daysOverdue: 0,
          tin: cleanTin || undefined,
          address: cleanAddress || undefined,
          isWithholdingAgent: !!input.isWithholdingAgent,
          defaultCwtAtc: input.defaultCwtAtc ?? null,
        };
        queryClient.setQueriesData<ShopState>({ queryKey: ["shop-workspace"] }, (prev) => {
          if (!prev || prev.businessId !== state.businessId) return prev;
          if (prev.customers.some((c) => c.id === id)) return prev;
          return {
            ...prev,
            customers: [...prev.customers, createdCustomer].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          };
        });
        refresh();
        return { id, name: cleanName };
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueCustomer();
        }
        throw err;
      }
    },
    [state.businessId, queryClient, refresh, reloadOfflineQueues],
  );

  const updateCustomer = useCallback(
    async (
      customerId: string,
      patch: {
        name?: string;
        phone?: string;
        email?: string;
        notes?: string;
        tin?: string;
        address?: string;
        isWithholdingAgent?: boolean;
        defaultCwtAtc?: string | null;
      },
    ) => {
      if (!state.businessId) return;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          customers: curShop.customers.map((c) =>
            c.id === customerId
              ? {
                  ...c,
                  ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
                  ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
                  ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
                  ...(patch.notes !== undefined ? { notes: patch.notes.trim() || undefined } : {}),
                  ...(patch.tin !== undefined ? { tin: patch.tin.trim() || undefined } : {}),
                  ...(patch.address !== undefined
                    ? { address: patch.address.trim() || undefined }
                    : {}),
                  ...(patch.isWithholdingAgent !== undefined
                    ? { isWithholdingAgent: patch.isWithholdingAgent }
                    : {}),
                  ...(patch.defaultCwtAtc !== undefined
                    ? { defaultCwtAtc: patch.defaultCwtAtc }
                    : {}),
                }
              : c,
          ),
        });
        refresh();
        return;
      }
      const updatePayload: Record<string, any> = {};
      if (patch.name !== undefined) updatePayload.name = patch.name.trim();
      if (patch.phone !== undefined) updatePayload.phone = patch.phone.trim() || null;
      if (patch.email !== undefined) updatePayload.email = patch.email.trim() || null;
      if (patch.notes !== undefined) updatePayload.notes = patch.notes.trim() || null;
      if (patch.tin !== undefined) updatePayload.tax_id = patch.tin.trim() || null;
      if (patch.address !== undefined) updatePayload.address = patch.address.trim() || null;
      if (patch.isWithholdingAgent !== undefined) {
        updatePayload.is_withholding_agent = patch.isWithholdingAgent;
      }
      if (patch.defaultCwtAtc !== undefined) {
        updatePayload.default_cwt_atc = patch.defaultCwtAtc || null;
      }
      const { error } = await db
        .from("customers")
        .update(updatePayload)
        .eq("id", customerId)
        .eq("business_id", state.businessId);
      if (error && (error.code === "42703" || /column/i.test(error.message))) {
        const fallbackPayload = { ...updatePayload };
        delete fallbackPayload.is_withholding_agent;
        delete fallbackPayload.default_cwt_atc;
        const retry = await db
          .from("customers")
          .update(fallbackPayload)
          .eq("id", customerId)
          .eq("business_id", state.businessId);
        if (retry.error) throw retry.error;
      } else if (error) {
        throw error;
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const updateCustomerEmail = useCallback(
    async (customerId: string, email: string) => {
      if (!state.businessId) return;
      const cleanEmail = email.trim();
      const { error } = await db
        .from("customers")
        .update({ email: cleanEmail || null })
        .eq("id", customerId)
        .eq("business_id", state.businessId);
      if (error) throw error;
      refresh();
    },
    [state.businessId, refresh],
  );

  const createSupplier = useCallback(
    async (input: {
      name: string;
      contact?: string;
      phone?: string;
      email?: string;
      tin?: string;
      address?: string;
      vatRegistered?: boolean;
      taxpayerClassification?: "individual" | "corporate";
      defaultEwtAtc?: string | null;
    }) => {
      if (!state.businessId) return;
      const cleanName = input.name.trim();
      const cleanTin = input.tin?.trim() || "";
      const cleanAddress = input.address?.trim() || "";
      const cleanEmail = input.email?.trim() || "";
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          suppliers: [
            ...curShop.suppliers,
            {
              id: `preview-sup-${crypto.randomUUID().slice(0, 8)}`,
              name: cleanName,
              contact: input.contact?.trim() || "",
              phone: input.phone?.trim() || "",
              email: cleanEmail || undefined,
              balanceOwed: 0,
              lastOrder: "No orders yet",
              tin: cleanTin || undefined,
              address: cleanAddress || undefined,
              vatRegistered: input.vatRegistered !== false,
              taxpayerClassification: input.taxpayerClassification ?? "corporate",
              defaultEwtAtc: input.defaultEwtAtc ?? null,
            },
          ],
        });
        refresh();
        return;
      }
      const id = crypto.randomUUID();
      const queueSupplier = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "supplier_create",
          title: cleanName,
          summary: input.contact?.trim() || input.phone?.trim() || "New supplier",
          payload: {
            id,
            name: cleanName,
            contact: input.contact?.trim() || "",
            phone: input.phone?.trim() || "",
            email: cleanEmail,
            tin: cleanTin,
            address: cleanAddress,
            vatRegistered: input.vatRegistered !== false,
            taxpayerClassification: input.taxpayerClassification ?? "corporate",
            defaultEwtAtc: input.defaultEwtAtc ?? null,
          },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueSupplier();
        return;
      }
      try {
        await withOfflineTimeout(
          (async () => {
            const baseInsert = {
              id,
              business_id: state.businessId,
              name: cleanName,
              contact_person: input.contact?.trim() || null,
              phone: input.phone?.trim() || null,
              email: cleanEmail || null,
              status: "active",
            };
            const extendedInsert = {
              ...baseInsert,
              tax_number: cleanTin || null,
              address: cleanAddress || null,
              vat_registered: input.vatRegistered !== false,
              taxpayer_classification: input.taxpayerClassification ?? "corporate",
              default_ewt_atc: input.defaultEwtAtc || null,
            };
            let { error } = await db.from("suppliers").insert(extendedInsert);
            if (error && (error.code === "42703" || /column/i.test(error.message))) {
              const retry = await db.from("suppliers").insert({
                ...baseInsert,
                tax_number: cleanTin || null,
                address: cleanAddress || null,
              });
              error = retry.error;
            }
            if (error) throw error;
          })(),
          6500,
          "Save supplier timed out",
        );
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueSupplier();
          return;
        }
        throw err;
      }
    },
    [state.businessId, refresh, reloadOfflineQueues],
  );

  const updateSupplier = useCallback(
    async (
      supplierId: string,
      patch: {
        name?: string;
        contact?: string;
        phone?: string;
        email?: string;
        tin?: string;
        address?: string;
        vatRegistered?: boolean;
        taxpayerClassification?: "individual" | "corporate";
        defaultEwtAtc?: string | null;
      },
    ) => {
      if (!state.businessId) return;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          suppliers: curShop.suppliers.map((s) =>
            s.id === supplierId
              ? {
                  ...s,
                  ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
                  ...(patch.contact !== undefined ? { contact: patch.contact.trim() } : {}),
                  ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
                  ...(patch.email !== undefined ? { email: patch.email.trim() || undefined } : {}),
                  ...(patch.tin !== undefined ? { tin: patch.tin.trim() || undefined } : {}),
                  ...(patch.address !== undefined
                    ? { address: patch.address.trim() || undefined }
                    : {}),
                  ...(patch.vatRegistered !== undefined
                    ? { vatRegistered: patch.vatRegistered }
                    : {}),
                  ...(patch.taxpayerClassification !== undefined
                    ? { taxpayerClassification: patch.taxpayerClassification }
                    : {}),
                  ...(patch.defaultEwtAtc !== undefined
                    ? { defaultEwtAtc: patch.defaultEwtAtc }
                    : {}),
                }
              : s,
          ),
        });
        refresh();
        return;
      }
      const updatePayload: Record<string, any> = {};
      if (patch.name !== undefined) updatePayload.name = patch.name.trim();
      if (patch.contact !== undefined) updatePayload.contact_person = patch.contact.trim() || null;
      if (patch.phone !== undefined) updatePayload.phone = patch.phone.trim() || null;
      if (patch.email !== undefined) updatePayload.email = patch.email.trim() || null;
      if (patch.tin !== undefined) updatePayload.tax_number = patch.tin.trim() || null;
      if (patch.address !== undefined) updatePayload.address = patch.address.trim() || null;
      if (patch.vatRegistered !== undefined) updatePayload.vat_registered = patch.vatRegistered;
      if (patch.taxpayerClassification !== undefined) {
        updatePayload.taxpayer_classification = patch.taxpayerClassification;
      }
      if (patch.defaultEwtAtc !== undefined) {
        updatePayload.default_ewt_atc = patch.defaultEwtAtc || null;
      }
      const { error } = await db
        .from("suppliers")
        .update(updatePayload)
        .eq("id", supplierId)
        .eq("business_id", state.businessId);
      if (error && (error.code === "42703" || /column/i.test(error.message))) {
        const fallbackPayload = { ...updatePayload };
        delete fallbackPayload.vat_registered;
        delete fallbackPayload.taxpayer_classification;
        delete fallbackPayload.default_ewt_atc;
        const retry = await db
          .from("suppliers")
          .update(fallbackPayload)
          .eq("id", supplierId)
          .eq("business_id", state.businessId);
        if (retry.error) throw retry.error;
      } else if (error) {
        throw error;
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const createPurchaseOrder = useCallback(
    async (
      input:
        | {
            supplierId: string;
            items: Array<{ itemId: string; qty: number; unit?: string; unitCost: number }>;
            expectedDate?: string | null;
            notes?: string | null;
          }
        | { supplierId: string; itemId: string; qty: number; unitCost: number },
    ): Promise<string | null> => {
      if (!state.businessId) return null;
      const rawLines =
        "items" in input
          ? input.items
          : [{ itemId: input.itemId, qty: input.qty, unitCost: input.unitCost }];
      const validLines = rawLines.filter((l) => l.itemId && Number(l.qty) > 0);
      if (validLines.length === 0) {
        throw new Error("Add at least one item with a positive quantity.");
      }

      const itemLookup = new Map(state.items.map((it) => [it.id, it]));
      const preparedLines = validLines.map((line) => {
        const prod = itemLookup.get(line.itemId);
        const stockUnit = prod?.sellBy || "pcs";
        const orderedUnit = line.unit?.trim() || stockUnit;
        const factor =
          resolveUnitConversionFactor(orderedUnit, stockUnit, state.unitConversions, line.itemId) ??
          1;
        const qty = roundQty4(Math.max(0.0001, Number(line.qty)));
        const unitCost = Math.max(0, Number(line.unitCost) || 0);
        const stockOrdered = roundQty4(qty * factor);
        const stockUnitCost = factor > 0 ? Number((unitCost / factor).toFixed(4)) : unitCost;
        const lineTotal = roundMoney2(qty * unitCost);
        return {
          itemId: line.itemId,
          name: prod?.name ?? "Item",
          unit: orderedUnit,
          stockUnit,
          qty,
          stockOrdered,
          unitCost: roundMoney2(unitCost),
          stockUnitCost,
          lineTotal,
        };
      });

      const total = roundMoney2(preparedLines.reduce((sum, l) => sum + l.lineTotal, 0));
      const expectedDate = "expectedDate" in input ? input.expectedDate || null : null;
      const notes = "notes" in input ? input.notes?.trim() || null : null;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existingPos = curShop.purchaseOrders ?? [];
        const poId = `preview-po-${crypto.randomUUID().slice(0, 8)}`;
        const poNumber = `PO-${String(existingPos.length + 1).padStart(4, "0")}`;
        const todayIso = new Date().toISOString().slice(0, 10);
        const sup = curShop.suppliers.find((s) => s.id === input.supplierId);
        const newOrder = {
          id: poId,
          poNumber,
          supplierId: input.supplierId,
          supplierName: sup?.name ?? "Supplier",
          date: formatShortDate(todayIso),
          rawDate: todayIso,
          expectedDate,
          notes,
          total,
          rawStatus: "pending_approval" as const,
          approvedAt: null,
          approvedBy: null,
          sentAt: null,
          closedAt: null,
          cancelReason: null,
          items: preparedLines.map((l, idx) => ({
            poItemId: `${poId}-item-${idx + 1}`,
            itemId: l.itemId,
            name: l.name,
            unit: l.unit,
            stockUnit: l.stockUnit,
            ordered: l.qty,
            stockOrdered: l.stockOrdered,
            received: 0,
            damaged: 0,
            rejected: 0,
            unitCost: l.unitCost,
          })),
        };
        updateLocalPreviewShop({
          purchaseOrders: [newOrder, ...existingPos],
        });
        refresh();
        return poId;
      }

      const poWarehouseId = await resolveConcreteWarehouseId(
        state.businessId,
        state.activeWarehouseId ?? state.defaultWarehouseId,
      );
      const { data: poNumber } = await callRpc("next_doc_number", {
        _business_id: state.businessId,
        _prefix: "PO",
      });
      const { data: po, error } = await db
        .from("purchase_orders")
        .insert({
          business_id: state.businessId,
          supplier_id: input.supplierId,
          warehouse_id: poWarehouseId,
          po_number:
            typeof poNumber === "string" ? poNumber : `PO-${Date.now().toString().slice(-5)}`,
          status: "pending_approval",
          expected_date: expectedDate,
          notes,
          subtotal: total,
          total,
          created_by: state.userId,
        })
        .select("id")
        .single();
      if (error) throw error;

      const { error: lineErr } = await db.from("purchase_order_items").insert(
        preparedLines.map((l) => ({
          business_id: state.businessId!,
          purchase_order_id: po.id,
          product_id: l.itemId,
          quantity: l.stockOrdered,
          entered_quantity: l.qty,
          entered_unit: l.unit,
          unit: l.stockUnit,
          unit_cost: l.stockUnitCost,
          total: l.lineTotal,
        })),
      );
      if (lineErr) throw lineErr;
      refresh();
      return String(po.id);
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.items,
      state.unitConversions,
      refresh,
    ],
  );

  const approvePurchaseOrder = useCallback(
    async (poId: string) => {
      if (!state.businessId) return;
      if (!canApprovePurchaseOrders(state.businessRole)) {
        throw new Error("Only an owner, admin, or manager can approve purchase orders.");
      }
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) throw new Error("Purchase order not found.");
      if (po.rawStatus !== "pending_approval" && po.rawStatus !== "draft") {
        throw new Error("This purchase order has already been reviewed.");
      }
      const nowIso = new Date().toISOString();
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          purchaseOrders: (curShop.purchaseOrders ?? []).map((p) =>
            p.id === poId
              ? { ...p, rawStatus: "approved", approvedAt: nowIso, approvedBy: state.userId }
              : p,
          ),
        });
        refresh();
        return;
      }
      const { error } = await db
        .from("purchase_orders")
        .update({
          status: "approved",
          approved_at: nowIso,
          approved_by: state.userId,
        })
        .eq("id", poId)
        .eq("business_id", state.businessId);
      if (error) throw error;
      refresh();
    },
    [state.businessId, state.businessRole, state.purchaseOrders, state.userId, refresh],
  );

  const confirmPurchaseOrderWithSupplier = useCallback(
    async (poId: string, input?: { expectedDate?: string | null; notes?: string | null }) => {
      if (!state.businessId) return;
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) throw new Error("Purchase order not found.");
      if (!isPoOutreachUnlocked(po.rawStatus)) {
        throw new Error(
          "Approve this purchase order before confirming availability with the supplier.",
        );
      }
      const nowIso = new Date().toISOString();
      const nextStatus = po.rawStatus === "approved" ? "sent" : po.rawStatus;
      const nextSentAt = po.sentAt ?? nowIso;
      const nextExpected =
        input?.expectedDate !== undefined ? input.expectedDate || null : (po.expectedDate ?? null);
      const nextNotes =
        input?.notes !== undefined ? input.notes?.trim() || null : (po.notes ?? null);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          purchaseOrders: (curShop.purchaseOrders ?? []).map((p) =>
            p.id === poId
              ? {
                  ...p,
                  rawStatus: nextStatus,
                  sentAt: nextSentAt,
                  expectedDate: nextExpected,
                  notes: nextNotes,
                }
              : p,
          ),
        });
        refresh();
        return;
      }

      const { error } = await db
        .from("purchase_orders")
        .update({
          status: nextStatus,
          sent_at: nextSentAt,
          expected_date: nextExpected,
          notes: nextNotes,
        })
        .eq("id", poId)
        .eq("business_id", state.businessId);
      if (error) throw error;
      refresh();
    },
    [state.businessId, state.purchaseOrders, refresh],
  );

  const cancelPurchaseOrder = useCallback(
    async (poId: string, reason?: string) => {
      if (!state.businessId) return;
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) throw new Error("Purchase order not found.");
      if (
        po.rawStatus === "received" ||
        po.rawStatus === "closed" ||
        po.rawStatus === "cancelled"
      ) {
        throw new Error("Finalized purchase orders cannot be cancelled.");
      }
      const nowIso = new Date().toISOString();
      const cleanReason = reason?.trim() || null;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          purchaseOrders: (curShop.purchaseOrders ?? []).map((p) =>
            p.id === poId ? { ...p, rawStatus: "cancelled", cancelReason: cleanReason } : p,
          ),
        });
        refresh();
        return;
      }

      const { error } = await db
        .from("purchase_orders")
        .update({
          status: "cancelled",
          cancelled_at: nowIso,
          cancelled_by: state.userId,
          cancel_reason: cleanReason,
        })
        .eq("id", poId)
        .eq("business_id", state.businessId);
      if (error) throw error;
      refresh();
    },
    [state.businessId, state.purchaseOrders, state.userId, refresh],
  );

  const receivePurchaseOrder = useCallback(
    async (
      poId: string,
      inspectedLines?: ReceivingInspectionLineComputed[],
      options?: {
        closeShort?: boolean;
        receiptNotes?: string;
        invoiceRef?: string;
      },
    ) => {
      if (!state.businessId) return;
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) throw new Error("Purchase order not found.");
      if (!isPoReceivable(po.rawStatus)) {
        throw new Error("Approve this purchase order before receiving delivery.");
      }

      const lines: ReceivingInspectionLineComputed[] =
        inspectedLines && inspectedLines.length > 0
          ? inspectedLines
          : po.items.map((l) => {
              const expectedFactor =
                resolveUnitConversionFactor(l.unit, l.stockUnit, state.unitConversions, l.itemId) ??
                1;
              const remainingStock = Math.max(
                0,
                roundQty4(l.stockOrdered - l.received - l.damaged - l.rejected),
              );
              const remainingOrdered =
                expectedFactor > 0 ? roundQty4(remainingStock / expectedFactor) : remainingStock;
              return computeReceivingLineInspection(
                {
                  poItemId: l.poItemId,
                  itemId: l.itemId,
                  name: l.name,
                  stockUnit: l.stockUnit,
                  orderedQty: l.ordered,
                  previouslyProcessedQty:
                    expectedFactor > 0
                      ? roundQty4((l.received + l.damaged + l.rejected) / expectedFactor)
                      : roundQty4(l.received + l.damaged + l.rejected),
                  remainingExpectedQty: remainingOrdered,
                  expectedUnit: l.unit,
                  expectedUnitCost: l.unitCost,
                  actualDeliveredQty: remainingOrdered,
                  actualRejectedQty: 0,
                  actualUnit: l.unit,
                  actualUnitCost: l.unitCost,
                  qualityStatus: "passed",
                  qualityNotes: "",
                },
                state.unitConversions,
              );
            });

      const summary = computeReceivingSummary(lines);
      if (summary.hasErrors) {
        throw new Error(summary.firstError || "Fix receiving inspection errors before posting.");
      }
      if (summary.totalDeliveredUnits <= 0 && !options?.closeShort) {
        throw new Error("Enter delivered quantities or choose Close Short to finalize this order.");
      }

      const activeLines = lines.filter(
        (l) => Number(l.actualDeliveredQty) > 0 || Number(l.actualRejectedQty) > 0,
      );
      const todayIso = new Date().toISOString().slice(0, 10);
      const nowIso = new Date().toISOString();

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const lineByPoItemId = new Map(lines.map((l) => [l.poItemId || l.itemId, l]));

        const nextItems = curShop.items.map((item) => {
          const matchedLines = lines.filter((l) => l.itemId === item.id && l.acceptedStockQty > 0);
          if (matchedLines.length === 0) return item;
          const addedStock = roundQty4(
            matchedLines.reduce((sum, l) => sum + l.acceptedStockQty, 0),
          );
          const latestCost = roundMoney2(matchedLines[matchedLines.length - 1].stockUnitCost);
          return {
            ...item,
            stock: roundQty4(Number(item.stock ?? 0) + addedStock),
            cost: latestCost,
          };
        });

        const previewMoves = activeLines
          .filter((l) => l.acceptedStockQty > 0)
          .map((l) => ({
            id: `preview-mv-${crypto.randomUUID().slice(0, 8)}`,
            itemId: l.itemId,
            itemName: l.name,
            unit: l.stockUnit,
            rawType: "purchase",
            typeLabel: "Restocked",
            direction: "in" as const,
            quantity: l.acceptedStockQty,
            signedQuantity: l.acceptedStockQty,
            reason: `PO ${po.poNumber}${l.qualityNotes ? ` (${l.qualityNotes})` : ""}`,
            reference: options?.invoiceRef?.trim() || po.poNumber,
            date: formatShortDate(todayIso),
            createdAt: nowIso,
            createdById: state.userId,
            initiatedBy:
              resolveAccountDisplayName({
                fullName: state.userName,
                email: state.userEmail,
              }) ?? "System",
          }));

        let allDone = true;
        let nextSettledTotal = 0;
        const nextPoList = (curShop.purchaseOrders ?? []).map((order) => {
          if (order.id !== poId) return order;
          const updatedLines = order.items.map((oi) => {
            const inspected = lineByPoItemId.get(oi.poItemId || oi.itemId);
            if (!inspected) {
              const rem = Math.max(0, oi.stockOrdered - oi.received - oi.damaged - oi.rejected);
              if (rem > 0.0001) allDone = false;
              nextSettledTotal = roundMoney2(nextSettledTotal + oi.received * oi.unitCost);
              return oi;
            }
            const factor = inspected.conversionFactor ?? 1;
            const addedRejectedStock = roundQty4(Number(inspected.actualRejectedQty || 0) * factor);
            const nextReceived = roundQty4(oi.received + inspected.acceptedStockQty);
            const nextRejected = roundQty4(oi.rejected + addedRejectedStock);
            const rem = Math.max(0, oi.stockOrdered - nextReceived - oi.damaged - nextRejected);
            if (rem > 0.0001) allDone = false;
            const effectiveUnitCost =
              inspected.acceptedStockQty > 0 ? roundMoney2(inspected.actualUnitCost) : oi.unitCost;
            nextSettledTotal = roundMoney2(
              nextSettledTotal +
                (oi.received > 0
                  ? (oi.received / (inspected.expectedUnitFactor || 1)) * oi.unitCost
                  : 0) +
                inspected.actualLineTotal,
            );
            return {
              ...oi,
              received: nextReceived,
              rejected: nextRejected,
              unitCost: effectiveUnitCost,
            };
          });
          const nextRawStatus: PoLifecycleStatus = options?.closeShort
            ? "closed"
            : allDone
              ? "received"
              : "partially_received";
          const finalized = nextRawStatus === "closed" || nextRawStatus === "received";
          return {
            ...order,
            rawStatus: nextRawStatus,
            closedAt: options?.closeShort ? nowIso : (order.closedAt ?? null),
            total: finalized ? roundMoney2(nextSettledTotal) : order.total,
            items: updatedLines,
          };
        });

        const sup = curShop.suppliers.find((s) => s.id === po.supplierId);
        const nextBills =
          summary.actualTotal > 0
            ? [
                {
                  id: `preview-bill-${crypto.randomUUID().slice(0, 8)}`,
                  supplierId: po.supplierId,
                  supplierName: po.supplierName,
                  supplierTin: sup?.tin,
                  supplierAddress: sup?.address,
                  category: `Inventory · ${po.poNumber}`,
                  dueDate: `Due ${formatShortDate(todayIso)}`,
                  rawDueDate: todayIso,
                  amount: summary.actualTotal,
                  status: "Due soon" as const,
                },
                ...(curShop.bills ?? []),
              ]
            : (curShop.bills ?? []);

        const nextSuppliers = curShop.suppliers.map((s) =>
          s.id === po.supplierId
            ? {
                ...s,
                lastOrder: formatShortDate(todayIso),
                balanceOwed: roundMoney2(Number(s.balanceOwed ?? 0) + summary.actualTotal),
              }
            : s,
        );

        updateLocalPreviewShop({
          items: nextItems,
          purchaseOrders: nextPoList,
          bills: nextBills,
          suppliers: nextSuppliers,
          stockMovements: [...previewMoves, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return;
      }

      if (activeLines.length > 0) {
        const receiptWarehouseId = await resolveConcreteWarehouseId(
          state.businessId,
          state.activeWarehouseId ?? state.defaultWarehouseId,
        );
        const { data: recNum } = await callRpc("next_doc_number", {
          _business_id: state.businessId,
          _prefix: "GR",
        });
        const { data: gr, error } = await db
          .from("goods_receipts")
          .insert({
            business_id: state.businessId,
            purchase_order_id: poId,
            supplier_id: po.supplierId || null,
            warehouse_id: receiptWarehouseId,
            receipt_number:
              typeof recNum === "string" ? recNum : `GR-${Date.now().toString().slice(-5)}`,
            received_by: state.userId,
            received_by_name: state.userName,
            reference: options?.invoiceRef?.trim() || null,
            notes: options?.receiptNotes?.trim() || null,
            status: "draft",
          })
          .select("id")
          .single();
        if (error) throw error;

        const grItemRows = activeLines.map((l) => {
          const factor = l.conversionFactor ?? 1;
          const deliveredStock = roundQty4(Number(l.actualDeliveredQty || 0) * factor);
          const rejectedStock = roundQty4(Number(l.actualRejectedQty || 0) * factor);
          const stockUnitCostExact =
            l.acceptedStockQty > 0
              ? Number((l.actualLineTotal / l.acceptedStockQty).toFixed(4))
              : Number(l.stockUnitCost.toFixed(4));
          const noteSummary = [
            `Delivered ${l.actualDeliveredQty} ${l.actualUnit} @ ${l.actualUnitCost}`,
            l.actualRejectedQty > 0 ? `Rejected ${l.actualRejectedQty} ${l.actualUnit}` : "",
            l.qualityNotes.trim(),
          ]
            .filter(Boolean)
            .join(" · ");

          return {
            business_id: state.businessId!,
            receipt_id: gr.id,
            purchase_order_item_id: l.poItemId || null,
            product_id: l.itemId,
            ordered_quantity: roundQty4(l.remainingExpectedInActualUnit * factor),
            entered_unit: l.stockUnit,
            entered_received_quantity: deliveredStock,
            entered_damaged_quantity: 0,
            entered_rejected_quantity: rejectedStock,
            received_quantity: deliveredStock,
            damaged_quantity: 0,
            rejected_quantity: rejectedStock,
            accepted_quantity: l.acceptedStockQty,
            unit: l.stockUnit,
            unit_cost: stockUnitCostExact,
            condition: l.qualityStatus,
            notes: noteSummary || null,
          };
        });

        const { error: itemInsertErr } = await db.from("goods_receipt_items").insert(grItemRows);
        if (itemInsertErr) throw itemInsertErr;

        await callRpc("confirm_goods_receipt", { _receipt_id: gr.id });

        // Ensure item catalog cost reflects accepted actuals immediately even before DB migration runs
        const costUpdates = activeLines.filter((l) => l.acceptedStockQty > 0);
        await Promise.all(
          costUpdates.map((l) =>
            db
              .from("products")
              .update({ cost_price: roundMoney2(l.stockUnitCost) })
              .eq("id", l.itemId)
              .eq("business_id", state.businessId!),
          ),
        );
      }

      // Recompute actual settled value and close short if requested
      const priorReceivedTotal = po.items.reduce((sum, oi) => {
        const expectedFactor =
          resolveUnitConversionFactor(oi.unit, oi.stockUnit, state.unitConversions, oi.itemId) ?? 1;
        const unitQtyAlready = expectedFactor > 0 ? oi.received / expectedFactor : oi.received;
        return roundMoney2(sum + unitQtyAlready * oi.unitCost);
      }, 0);
      const settledTotal = roundMoney2(priorReceivedTotal + summary.actualTotal);
      const isNowComplete =
        Boolean(options?.closeShort) ||
        lines.every(
          (l) => !l.isShortLine && l.remainingExpectedInActualUnit <= l.actualDeliveredQty,
        );

      if (options?.closeShort) {
        const closePatch: Record<string, any> = {
          status: "closed",
          closed_at: nowIso,
          total: settledTotal,
          subtotal: settledTotal,
        };
        if (options.receiptNotes?.trim()) {
          closePatch.notes = po.notes
            ? `${po.notes}\n[Closed Short]: ${options.receiptNotes.trim()}`
            : `[Closed Short]: ${options.receiptNotes.trim()}`;
        }
        const { error: closeErr } = await db
          .from("purchase_orders")
          .update(closePatch)
          .eq("id", poId)
          .eq("business_id", state.businessId);
        if (closeErr) throw closeErr;
      } else if (isNowComplete && Math.abs(settledTotal - po.total) > 0.01) {
        await db
          .from("purchase_orders")
          .update({ total: settledTotal, subtotal: settledTotal })
          .eq("id", poId)
          .eq("business_id", state.businessId);
      }

      refresh();
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.userName,
      state.userEmail,
      state.purchaseOrders,
      state.unitConversions,
      refresh,
    ],
  );

  const applyInvoiceStockDelta = useCallback(
    async (params: {
      invoiceNumber: string;
      lines: InvoiceLineItem[];
      direction: -1 | 1;
      reason: string;
    }) => {
      if (!state.businessId) return;
      const convertedEntries: Array<{
        productId: string;
        item: ShopItem;
        enteredQty: number;
        enteredUnit: string;
        baseQty: number;
        baseUnit: string;
      }> = [];
      const totalBaseQtyByProduct = new Map<string, number>();

      for (const line of params.lines) {
        if (!line.productId) continue;
        const item = state.items.find((it) => it.id === line.productId);
        if (!item || item.trackStock === false) continue;
        const enteredQty = Math.max(0, Number(line.qty) || 0);
        if (enteredQty <= 0) continue;
        const baseUnit = item.sellBy || "pc";
        const enteredUnit = line.unit?.trim() || baseUnit;
        const baseQty = Math.max(
          0,
          toBaseStockQty(enteredQty, enteredUnit, baseUnit, state.unitConversions, item.id),
        );
        if (baseQty <= 0) continue;
        convertedEntries.push({
          productId: line.productId,
          item,
          enteredQty,
          enteredUnit,
          baseQty,
          baseUnit,
        });
        totalBaseQtyByProduct.set(
          line.productId,
          roundQty4((totalBaseQtyByProduct.get(line.productId) ?? 0) + baseQty),
        );
      }
      if (convertedEntries.length === 0) return;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nowIso = new Date().toISOString();
        const actor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const moves: NonNullable<LocalPreviewShop["stockMovements"]> = convertedEntries.map(
          (entry) => {
            const unitCost = Math.max(0, Number(entry.item.cost ?? 0) || 0);
            const hasUnitDiff = !isSameSellingUnit(entry.enteredUnit, entry.baseUnit);
            return {
              id: `preview-inv-${crypto.randomUUID().slice(0, 8)}`,
              itemId: entry.productId,
              itemName: entry.item.name,
              unit: entry.baseUnit,
              enteredQuantity: entry.enteredQty,
              enteredUnit: entry.enteredUnit,
              unitCost,
              totalCost: roundInvoiceMoney(entry.baseQty * unitCost),
              rawType: params.direction < 0 ? "adjustment_out" : "adjustment_in",
              typeLabel: params.direction < 0 ? "Invoice deduction" : "Voided invoice return",
              direction: params.direction < 0 ? "out" : "in",
              quantity: entry.baseQty,
              signedQuantity: params.direction < 0 ? -entry.baseQty : entry.baseQty,
              reason: hasUnitDiff
                ? `${params.reason} (${entry.enteredQty} ${entry.enteredUnit})`
                : params.reason,
              reference: params.invoiceNumber,
              referenceType: "invoice",
              warehouseId: "preview-wh-1",
              date: formatShortDate(nowIso),
              createdAt: nowIso,
              createdById: state.userId ?? PREVIEW_AUTH_USER.id,
              initiatedBy: actor,
            };
          },
        );
        const nextItems = curShop.items.map((it) => {
          const totalBaseQty = totalBaseQtyByProduct.get(it.id);
          if (!totalBaseQty) return it;
          return {
            ...it,
            stock: Math.max(0, roundQty4(Number(it.stock ?? 0) + params.direction * totalBaseQty)),
          };
        });
        updateLocalPreviewShop({
          items: nextItems,
          stockMovements: [...moves, ...(curShop.stockMovements ?? [])],
        });
        return;
      }

      const warehouseId = await resolveConcreteWarehouseId(
        state.businessId,
        state.activeWarehouseId ?? state.defaultWarehouseId,
      );
      const moveDate = new Date().toISOString().slice(0, 10);
      const inserts = convertedEntries.map((entry) => {
        const unitCost = Math.max(0, Number(entry.item.cost ?? 0) || 0);
        const hasUnitDiff = !isSameSellingUnit(entry.enteredUnit, entry.baseUnit);
        return {
          business_id: state.businessId!,
          product_id: entry.productId,
          warehouse_id: warehouseId,
          type: params.direction < 0 ? "adjustment_out" : "adjustment_in",
          quantity: entry.baseQty,
          base_quantity: entry.baseQty,
          entered_quantity: entry.enteredQty,
          entered_unit: entry.enteredUnit,
          unit: entry.baseUnit,
          unit_cost: unitCost,
          total_cost: roundInvoiceMoney(entry.baseQty * unitCost),
          reference: params.invoiceNumber,
          reference_type: "invoice",
          reason: hasUnitDiff
            ? `${params.reason} (${entry.enteredQty} ${entry.enteredUnit})`
            : params.reason,
          movement_date: moveDate,
          created_by: state.userId,
        };
      });
      const { error } = await db.from("inventory_movements").insert(inserts);
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not update stock for invoice."));
      }
    },
    [
      state.businessId,
      state.items,
      state.unitConversions,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.userName,
      state.userEmail,
    ],
  );

  const applyInvoiceCustomerBalanceDelta = useCallback(
    async (customerId: string, delta: number) => {
      if (!state.businessId || !customerId || Math.abs(delta) < 0.005) return;
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          customers: curShop.customers.map((c) =>
            c.id === customerId
              ? {
                  ...c,
                  balanceOwed: Math.max(0, roundInvoiceMoney(Number(c.balanceOwed ?? 0) + delta)),
                }
              : c,
          ),
        });
        return;
      }
      const { data: custRow } = await db
        .from("customers")
        .select("balance")
        .eq("id", customerId)
        .eq("business_id", state.businessId)
        .maybeSingle();
      const curBal = Number(custRow?.balance ?? 0);
      await db
        .from("customers")
        .update({ balance: Math.max(0, roundInvoiceMoney(curBal + delta)) })
        .eq("id", customerId)
        .eq("business_id", state.businessId);
    },
    [state.businessId],
  );

  const addCustomPaymentMethod = useCallback(
    async (methodName: string): Promise<string[]> => {
      const clean = normalizePaymentMethodName(methodName);
      if (!clean) {
        throw new Error("Enter a payment method name.");
      }
      const merged = mergeShopPaymentMethods(state.paymentMethods, [clean]);
      if (!state.businessId) return merged;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextMethods = mergeShopPaymentMethods(curShop.customPaymentMethods, [clean]);
        updateLocalPreviewShop({ customPaymentMethods: nextMethods });
        queryClient.setQueriesData<ShopState>({ queryKey: ["shop-workspace"] }, (prev) =>
          prev && prev.businessId === state.businessId
            ? { ...prev, paymentMethods: nextMethods }
            : prev,
        );
        refresh();
        return nextMethods;
      }

      const { data: settingsRow } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      const currentExtra = (settingsRow?.extra as Record<string, any>) ?? {};
      const nextMethods = mergeShopPaymentMethods(currentExtra.payment_methods, [clean]);
      const { error } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            payment_methods: nextMethods,
          },
        })
        .eq("business_id", state.businessId);
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not save payment method."));
      }
      queryClient.setQueriesData<ShopState>({ queryKey: ["shop-workspace"] }, (prev) =>
        prev && prev.businessId === state.businessId
          ? { ...prev, paymentMethods: nextMethods }
          : prev,
      );
      refresh();
      return nextMethods;
    },
    [state.businessId, state.paymentMethods, queryClient, refresh],
  );

  const createInvoice = useCallback(
    async (input: {
      customerId: string;
      title?: string;
      items?: InvoiceLineItem[];
      amount: number;
      dueDate?: string;
      note?: string;
      initialStatus?: CreateInvoiceStatus;
      paymentMethod?: string | null;
      showEstimatedCwt?: boolean;
      estimatedCwtAtc?: string | null;
      estimatedCwtRate?: number;
      estimatedCwtAmount?: number;
      vatRegisteredSnapshot?: boolean;
    }) => {
      if (!state.businessId) return;
      const cust = state.customers.find((c) => c.id === input.customerId);
      const todayIso = new Date().toISOString().slice(0, 10);
      const nowIso = new Date().toISOString();
      const initialStatus: CreateInvoiceStatus = input.initialStatus ?? "Unpaid";
      const isQuotation = initialStatus === "Quotation";
      const isPaidNow = initialStatus === "Paid";
      const rawLines = input.items?.length
        ? input.items
        : [
            {
              name: (input.title || "Invoice items").trim(),
              qty: 1,
              price: roundInvoiceMoney(input.amount),
              isCustom: true,
            },
          ];
      const normalizedLines: InvoiceLineItem[] = rawLines.map((line, idx) => {
        const qty = Number(line.qty ?? 1);
        const price = roundInvoiceMoney(Number(line.price ?? 0));
        const isCustom = line.isCustom ?? !line.productId;
        return {
          id: line.id ?? `inv-line-${idx}-${crypto.randomUUID().slice(0, 4)}`,
          productId: line.productId ?? null,
          name: line.name.trim(),
          qty,
          price,
          lineTotal: computeInvoiceLineTotal(qty, price),
          unit: line.unit,
          sku: line.sku,
          isCustom,
          stockDeducted: !isQuotation && !isCustom && Boolean(line.productId),
        };
      });
      const totalAmount =
        normalizedLines.length > 0
          ? computeInvoiceSubtotal(normalizedLines)
          : roundInvoiceMoney(input.amount);
      const summaryTitle =
        input.title?.trim() || summarizeInvoiceItems(normalizedLines, "Invoice items");
      const cleanNote = input.note?.trim() || null;
      const cleanMethod = isPaidNow
        ? normalizePaymentMethodName(input.paymentMethod || "Cash") || "Cash"
        : null;
      const paidAtIso = isPaidNow ? nowIso : null;
      const paidAmount = isPaidNow ? totalAmount : 0;

      if (
        cleanMethod &&
        !state.paymentMethods.some((m) => m.toLowerCase() === cleanMethod.toLowerCase())
      ) {
        await addCustomPaymentMethod(cleanMethod).catch(() => {});
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existingNumbers = (curShop.invoices ?? []).map((x) => x.invoiceNumber);
        const invNum = computeNextSequentialDocNumber(isQuotation ? "QT" : "INV", existingNumbers);
        if (!isQuotation) {
          await applyInvoiceStockDelta({
            invoiceNumber: invNum,
            lines: normalizedLines,
            direction: -1,
            reason: `Invoice ${invNum}`,
          });
        }
        if (initialStatus === "Unpaid") {
          await applyInvoiceCustomerBalanceDelta(input.customerId, totalAmount);
        }
        const latestShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          invoices: [
            {
              id: `preview-inv-${crypto.randomUUID().slice(0, 8)}`,
              invoiceNumber: invNum,
              customerId: input.customerId,
              customerName: cust?.name ?? "Customer",
              customerTin: cust?.tin,
              customerAddress: cust?.address,
              issuedDate: formatShortDate(todayIso),
              rawIssuedDate: todayIso,
              dueDate: input.dueDate ? formatShortDate(input.dueDate) : "—",
              amount: totalAmount,
              paid: isQuotation ? 0 : paidAmount,
              status: initialStatus,
              quotationStatus: isQuotation ? "Draft" : null,
              paymentMethod: isQuotation ? null : cleanMethod,
              paidAt: isQuotation ? null : paidAtIso,
              note: cleanNote,
              showEstimatedCwt: !!input.showEstimatedCwt,
              estimatedCwtAtc: input.estimatedCwtAtc ?? null,
              estimatedCwtRate: input.estimatedCwtRate ?? 0,
              estimatedCwtAmount: input.estimatedCwtAmount ?? 0,
              vatRegisteredSnapshot: input.vatRegisteredSnapshot,
              items: normalizedLines,
            },
            ...(latestShop.invoices ?? []),
          ],
        });
        refresh();
        return;
      }

      const prefix: "QT" | "INV" = isQuotation ? "QT" : "INV";
      let resolvedInvNum = computeNextSequentialDocNumber(
        prefix,
        state.invoices.map((x) => x.invoiceNumber),
      );
      try {
        const { data: invNum, error: numErr } = await callRpc("next_doc_number", {
          _business_id: state.businessId,
          _prefix: prefix,
        });
        if (!numErr && typeof invNum === "string" && invNum.trim().startsWith(`${prefix}-`)) {
          resolvedInvNum = invNum.trim();
        }
      } catch {
        // Fallback sequential document number used; database trigger assigns authoritative sequence when present.
      }
      const termsEncoded = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: isQuotation ? "quotation" : "invoice",
        quotationStatus: isQuotation ? "Draft" : null,
        paymentMethod: isQuotation ? null : cleanMethod,
        paidAt: isQuotation ? null : paidAtIso,
        note: cleanNote,
        stockDeducted: !isQuotation,
        items: normalizedLines.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: isQuotation ? false : l.stockDeducted,
        })),
      });
      const dbStatus = isQuotation ? "quotation" : isPaidNow ? "paid" : "unpaid";
      const insertPayload = {
        business_id: state.businessId,
        customer_id: input.customerId,
        customer_name_snapshot: cust?.name ?? null,
        invoice_number: resolvedInvNum,
        issue_date: todayIso,
        due_date: input.dueDate || null,
        subtotal: totalAmount,
        total: totalAmount,
        paid: isQuotation ? 0 : paidAmount,
        notes: summaryTitle,
        terms: termsEncoded,
        status: dbStatus,
        payment_method: isQuotation ? null : cleanMethod,
        paid_at: isQuotation ? null : paidAtIso,
        invoice_lines: normalizedLines,
        customer_tin_snapshot: cust?.tin ?? null,
        show_estimated_cwt: !!input.showEstimatedCwt,
        estimated_cwt_atc: input.estimatedCwtAtc ?? null,
        estimated_cwt_rate: input.estimatedCwtRate ?? 0,
        estimated_cwt_amount: input.estimatedCwtAmount ?? 0,
        vat_registered_snapshot: !!input.vatRegisteredSnapshot,
      };
      const { error } = await runInvoiceWriteWithColumnRetry(insertPayload, (candidate) =>
        db.from("invoices").insert(candidate),
      );
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not save invoice."));
      }

      if (!isQuotation) {
        await applyInvoiceStockDelta({
          invoiceNumber: resolvedInvNum,
          lines: normalizedLines,
          direction: -1,
          reason: `Invoice ${resolvedInvNum}`,
        });
      }
      if (initialStatus === "Unpaid") {
        await applyInvoiceCustomerBalanceDelta(input.customerId, totalAmount);
      }
      refresh();
    },
    [
      state.businessId,
      state.customers,
      state.invoices,
      state.paymentMethods,
      addCustomPaymentMethod,
      applyInvoiceStockDelta,
      applyInvoiceCustomerBalanceDelta,
      refresh,
    ],
  );

  const markInvoicePaid = useCallback(
    async (invoiceId: string, paidAmount?: number, paymentMethod?: string | null) => {
      if (!state.businessId) return;
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv || inv.status === "Void") return;
      if (inv.status === "Quotation" || isQuotationDocumentNumber(inv.invoiceNumber)) {
        throw new Error(
          "Quotations cannot receive payments directly. Convert the quotation to a Sales Invoice first.",
        );
      }
      const prevPaid = Number(inv.paid ?? 0);
      const finalPaid = paidAmount !== undefined ? paidAmount : inv.amount;
      const nowIso = new Date().toISOString();
      const cleanMethod = paymentMethod
        ? normalizePaymentMethodName(paymentMethod)
        : inv.paymentMethod || "Cash";
      const settledDelta = Math.max(0, roundInvoiceMoney(finalPaid - prevPaid));

      const isFullyPaid = finalPaid + 0.009 >= inv.amount;
      const nextPreviewStatus: InvoiceLifecycleStatus = isFullyPaid ? "Paid" : "Partially Paid";

      if (!hasConfiguredSupabaseEnv()) {
        if (inv.status === "Unpaid" || inv.status === "Partially Paid" || inv.status === "Late") {
          await applyInvoiceCustomerBalanceDelta(inv.customerId, -settledDelta);
        }
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          invoices: (curShop.invoices ?? []).map((item) =>
            item.id === invoiceId
              ? {
                  ...item,
                  paid: finalPaid,
                  status: nextPreviewStatus,
                  paymentMethod: cleanMethod,
                  paidAt: nowIso,
                }
              : item,
          ),
        });
        refresh();
        return;
      }

      const termsEncoded = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: "invoice",
        sourceQuotationId: inv.sourceQuotationId ?? null,
        sourceQuotationNumber: inv.sourceQuotationNumber ?? null,
        paymentMethod: cleanMethod,
        paidAt: nowIso,
        note: inv.note ?? null,
        stockDeducted: true,
        items: inv.items.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: l.stockDeducted,
        })),
      });

      const fullUpdate = {
        paid: finalPaid,
        status: isFullyPaid ? "paid" : "unpaid",
        payment_method: cleanMethod,
        paid_at: nowIso,
        terms: termsEncoded,
      };
      const { error } = await runInvoiceWriteWithColumnRetry(fullUpdate, (candidate) =>
        db
          .from("invoices")
          .update(candidate)
          .eq("id", invoiceId)
          .eq("business_id", state.businessId),
      );
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not record invoice payment."));
      }

      if (inv.status === "Unpaid" || inv.status === "Partially Paid" || inv.status === "Late") {
        await applyInvoiceCustomerBalanceDelta(inv.customerId, -settledDelta);
      }
      refresh();
    },
    [state.businessId, state.invoices, applyInvoiceCustomerBalanceDelta, refresh],
  );

  const updateQuotationStatus = useCallback(
    async (invoiceId: string, nextStatus: EditableQuotationStatus) => {
      if (!state.businessId) return;
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv || inv.status !== "Quotation") return;
      if (inv.quotationStatus === "Invoiced") {
        throw new Error("Invoiced quotations are locked and cannot change status.");
      }
      const nextAcceptedAt =
        nextStatus === "Accepted"
          ? (inv.acceptedAt ?? new Date().toISOString())
          : (inv.acceptedAt ?? null);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          invoices: (curShop.invoices ?? []).map((item) =>
            item.id === invoiceId
              ? {
                  ...item,
                  status: "Quotation",
                  quotationStatus: nextStatus,
                  acceptedAt: nextAcceptedAt,
                  paid: 0,
                  paymentMethod: null,
                  paidAt: null,
                }
              : item,
          ),
        });
        refresh();
        return;
      }

      const termsEncoded = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: "quotation",
        quotationStatus: nextStatus,
        acceptedAt: nextAcceptedAt,
        paymentMethod: null,
        paidAt: null,
        note: inv.note ?? null,
        stockDeducted: false,
        items: inv.items.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: false,
        })),
      });

      const { error } = await runInvoiceWriteWithColumnRetry(
        {
          status: "quotation",
          paid: 0,
          payment_method: null,
          paid_at: null,
          terms: termsEncoded,
        },
        (candidate) =>
          db
            .from("invoices")
            .update(candidate)
            .eq("id", invoiceId)
            .eq("business_id", state.businessId),
      );
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not update quotation status."));
      }
      refresh();
    },
    [state.businessId, state.invoices, refresh],
  );

  const convertQuotationToInvoice = useCallback(
    async (
      invoiceId: string,
      options?: {
        initialStatus?: "Unpaid" | "Paid";
        paymentMethod?: string | null;
        repairLegacy?: boolean;
      },
    ): Promise<{ invoiceId: string; invoiceNumber: string } | null> => {
      if (!state.businessId) return null;
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv || (inv.status !== "Quotation" && !isQuotationDocumentNumber(inv.invoiceNumber))) {
        return null;
      }
      if (inv.quotationStatus === "Invoiced" || inv.convertedInvoiceId) {
        throw new Error(
          `This quotation was already converted to ${inv.convertedInvoiceNumber || "an invoice"}.`,
        );
      }

      const isLegacyRepair = Boolean(options?.repairLegacy && inv.legacyContaminated);
      const targetStatus: "Unpaid" | "Paid" = isLegacyRepair
        ? inv.legacyHasPayment && (inv.legacyPaidAmount ?? 0) + 0.009 >= inv.amount
          ? "Paid"
          : (options?.initialStatus ?? (inv.legacyHasPayment ? "Paid" : "Unpaid"))
        : (options?.initialStatus ?? "Unpaid");
      const isPaidNow = targetStatus === "Paid";
      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);
      const preservedIssueDateIso =
        isLegacyRepair && inv.rawIssuedDate && /^\d{4}-\d{2}-\d{2}/.test(inv.rawIssuedDate)
          ? inv.rawIssuedDate.slice(0, 10)
          : todayIso;
      const cleanMethod = isPaidNow
        ? normalizePaymentMethodName(options?.paymentMethod || inv.legacyPaymentMethod || "Cash") ||
          "Cash"
        : null;
      const paidAtIso = isPaidNow
        ? isLegacyRepair
          ? `${preservedIssueDateIso}T12:00:00.000Z`
          : nowIso
        : null;
      const finalPaid = isPaidNow ? Math.max(inv.legacyPaidAmount ?? 0, inv.amount) : 0;

      if (
        cleanMethod &&
        !state.paymentMethods.some((m) => m.toLowerCase() === cleanMethod.toLowerCase())
      ) {
        await addCustomPaymentMethod(cleanMethod).catch(() => {});
      }

      const nextItems: InvoiceLineItem[] = inv.items.map((line) => ({
        ...line,
        id: line.id ? `${line.id}-inv` : undefined,
        stockDeducted: !line.isCustom && Boolean(line.productId),
      }));
      const cleanQuoteItems: InvoiceLineItem[] = inv.items.map((line) => ({
        ...line,
        stockDeducted: false,
      }));
      const shouldDeductStock = !(isLegacyRepair && inv.legacyHasStockDeduction);
      const shouldAdjustAr = targetStatus === "Unpaid" && !isLegacyRepair;
      const cust = state.customers.find((c) => c.id === inv.customerId);
      const summaryTitle = summarizeInvoiceItems(nextItems, "Invoice items");

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextNumber = computeNextSequentialDocNumber(
          "INV",
          (curShop.invoices ?? []).map((x) => x.invoiceNumber),
        );
        const newInvoiceId = `preview-inv-${crypto.randomUUID().slice(0, 8)}`;

        if (shouldDeductStock) {
          await applyInvoiceStockDelta({
            invoiceNumber: nextNumber,
            lines: nextItems,
            direction: -1,
            reason: `Converted quotation ${inv.invoiceNumber} to ${nextNumber}`,
          });
        }
        if (shouldAdjustAr) {
          await applyInvoiceCustomerBalanceDelta(inv.customerId, inv.amount);
        }

        const newInvoice: ShopInvoice = {
          id: newInvoiceId,
          invoiceNumber: nextNumber,
          customerId: inv.customerId,
          customerName: inv.customerName,
          customerTin: inv.customerTin ?? cust?.tin,
          customerAddress: inv.customerAddress ?? cust?.address,
          issuedDate: formatShortDate(preservedIssueDateIso),
          rawIssuedDate: preservedIssueDateIso,
          dueDate: inv.dueDate,
          amount: inv.amount,
          paid: finalPaid,
          status: targetStatus,
          sourceQuotationId: inv.id,
          sourceQuotationNumber: inv.invoiceNumber,
          paymentMethod: cleanMethod,
          paidAt: paidAtIso,
          note: inv.note ?? null,
          showEstimatedCwt: Boolean(inv.showEstimatedCwt),
          estimatedCwtAtc: inv.estimatedCwtAtc ?? null,
          estimatedCwtRate: inv.estimatedCwtRate ?? 0,
          estimatedCwtAmount: inv.estimatedCwtAmount ?? 0,
          vatRegisteredSnapshot: inv.vatRegisteredSnapshot,
          items: nextItems,
        };

        const latestShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          invoices: [
            newInvoice,
            ...(latestShop.invoices ?? []).map((item) =>
              item.id === invoiceId
                ? {
                    ...item,
                    status: "Quotation" as const,
                    quotationStatus: "Invoiced" as const,
                    acceptedAt: item.acceptedAt ?? nowIso,
                    convertedInvoiceId: newInvoiceId,
                    convertedInvoiceNumber: nextNumber,
                    convertedAt: nowIso,
                    paid: 0,
                    paymentMethod: null,
                    paidAt: null,
                    legacyContaminated: false,
                    legacyHasPayment: false,
                    legacyHasStockDeduction: false,
                    legacyPaidAmount: 0,
                    legacyPaymentMethod: null,
                    items: cleanQuoteItems,
                  }
                : item,
            ),
          ],
          movements: isLegacyRepair
            ? (latestShop.movements ?? []).map((m) =>
                m.reference === inv.invoiceNumber
                  ? {
                      ...m,
                      reference: nextNumber,
                      reason: `${m.reason || "Migrated from"} (${inv.invoiceNumber} → ${nextNumber})`,
                    }
                  : m,
              )
            : latestShop.movements,
        });
        refresh();
        return { invoiceId: newInvoiceId, invoiceNumber: nextNumber };
      }

      // Prefer atomic server-side RPCs when the migration has been applied on Supabase.
      // Only fall back to client-side conversion if the RPC is not yet deployed; real server
      // errors must surface so we never silently allocate a second INV- sequence number.
      const rpcName = isLegacyRepair
        ? "repair_legacy_quotation_to_invoice"
        : "convert_quotation_to_invoice";
      let rpcAvailable = true;
      try {
        const { data: rpcRes, error: rpcErr } = await callRpc(rpcName, {
          _business_id: state.businessId,
          _quotation_id: inv.id,
          _initial_status: isPaidNow ? "paid" : "unpaid",
          _payment_method: cleanMethod,
        });
        if (!rpcErr && rpcRes && typeof rpcRes === "object") {
          const rec = rpcRes as { invoice_id?: string; invoice_number?: string };
          if (rec.invoice_id && rec.invoice_number) {
            refresh();
            return { invoiceId: String(rec.invoice_id), invoiceNumber: String(rec.invoice_number) };
          }
          throw new Error(
            `Unexpected response from ${rpcName} while converting ${inv.invoiceNumber}.`,
          );
        }
        if (rpcErr && !isMissingConversionRpcError(rpcErr)) {
          throw new Error(
            extractErrorMessage(rpcErr, `Could not convert quotation ${inv.invoiceNumber}.`),
          );
        }
        rpcAvailable = !rpcErr;
      } catch (err) {
        if (!isMissingConversionRpcError(err)) {
          throw err;
        }
        rpcAvailable = false;
      }

      // Guard against duplicate conversion before allocating a fresh INV- number.
      const existingLinkedInvoice = state.invoices.find(
        (x) =>
          x.status !== "Quotation" &&
          !isQuotationDocumentNumber(x.invoiceNumber) &&
          (x.sourceQuotationId === inv.id ||
            (x.sourceQuotationNumber ?? "").trim().toUpperCase() ===
              inv.invoiceNumber.trim().toUpperCase()),
      );
      if (existingLinkedInvoice) {
        refresh();
        return {
          invoiceId: existingLinkedInvoice.id,
          invoiceNumber: existingLinkedInvoice.invoiceNumber,
        };
      }

      if (rpcAvailable) {
        throw new Error(`Could not confirm conversion result for ${inv.invoiceNumber}.`);
      }

      let nextNumber = computeNextSequentialDocNumber(
        "INV",
        state.invoices.map((x) => x.invoiceNumber),
      );
      try {
        const { data: invNum, error: numErr } = await callRpc("next_doc_number", {
          _business_id: state.businessId,
          _prefix: "INV",
        });
        if (!numErr && typeof invNum === "string" && invNum.trim().startsWith("INV-")) {
          nextNumber = invNum.trim();
        }
      } catch {
        // Fallback sequential INV- number used when RPC is unavailable.
      }

      const newInvoiceId = crypto.randomUUID();
      const newInvoiceTerms = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: "invoice",
        sourceQuotationId: inv.id,
        sourceQuotationNumber: inv.invoiceNumber,
        legacyRepairedAt: isLegacyRepair ? nowIso : null,
        paymentMethod: cleanMethod,
        paidAt: paidAtIso,
        note: inv.note ?? null,
        stockDeducted: true,
        items: nextItems.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: l.stockDeducted,
        })),
      });

      const dueDateIso =
        inv.dueDate && /^\d{4}-\d{2}-\d{2}/.test(inv.dueDate) ? inv.dueDate.slice(0, 10) : null;

      const insertPayload = {
        id: newInvoiceId,
        business_id: state.businessId,
        customer_id: inv.customerId,
        customer_name_snapshot: inv.customerName ?? cust?.name ?? null,
        invoice_number: nextNumber,
        issue_date: preservedIssueDateIso,
        due_date: dueDateIso,
        subtotal: inv.amount,
        total: inv.amount,
        paid: finalPaid,
        notes: summaryTitle,
        terms: newInvoiceTerms,
        status: isPaidNow ? "paid" : "unpaid",
        payment_method: cleanMethod,
        paid_at: paidAtIso,
        invoice_lines: nextItems,
        customer_tin_snapshot: inv.customerTin ?? cust?.tin ?? null,
        show_estimated_cwt: Boolean(inv.showEstimatedCwt),
        estimated_cwt_atc: inv.estimatedCwtAtc ?? null,
        estimated_cwt_rate: inv.estimatedCwtRate ?? 0,
        estimated_cwt_amount: inv.estimatedCwtAmount ?? 0,
        vat_registered_snapshot: Boolean(inv.vatRegisteredSnapshot),
      };

      const { error: insertErr } = await runInvoiceWriteWithColumnRetry(
        insertPayload,
        (candidate) => db.from("invoices").insert(candidate),
      );
      if (insertErr) {
        throw new Error(extractErrorMessage(insertErr, "Could not create linked invoice."));
      }

      const quoteTerms = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: "quotation",
        quotationStatus: "Invoiced",
        acceptedAt: inv.acceptedAt ?? nowIso,
        convertedInvoiceId: newInvoiceId,
        convertedInvoiceNumber: nextNumber,
        convertedAt: nowIso,
        legacyRepairedAt: isLegacyRepair ? nowIso : null,
        paymentMethod: null,
        paidAt: null,
        note: inv.note ?? null,
        stockDeducted: false,
        items: cleanQuoteItems.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: false,
        })),
      });

      const { error: quoteErr } = await runInvoiceWriteWithColumnRetry(
        {
          status: "quotation",
          paid: 0,
          payment_method: null,
          paid_at: null,
          invoice_lines: cleanQuoteItems,
          terms: quoteTerms,
        },
        (candidate) =>
          db
            .from("invoices")
            .update(candidate)
            .eq("id", invoiceId)
            .eq("business_id", state.businessId),
      );
      if (quoteErr) {
        throw new Error(
          extractErrorMessage(
            quoteErr,
            `Created ${nextNumber}, but could not update quotation ${inv.invoiceNumber}.`,
          ),
        );
      }

      if (isLegacyRepair) {
        // Re-associate existing inventory_movements rows from the QT- number to the new INV- number without double-deducting.
        try {
          await db
            .from("inventory_movements")
            .update({ reference: nextNumber })
            .eq("business_id", state.businessId)
            .eq("reference", inv.invoiceNumber);
        } catch {
          // Best-effort re-association when client fallback is used before running the SQL migration.
        }
      } else if (shouldDeductStock) {
        await applyInvoiceStockDelta({
          invoiceNumber: nextNumber,
          lines: nextItems,
          direction: -1,
          reason: `Converted quotation ${inv.invoiceNumber} to ${nextNumber}`,
        });
      }
      if (shouldAdjustAr) {
        await applyInvoiceCustomerBalanceDelta(inv.customerId, inv.amount);
      }
      refresh();
      return { invoiceId: newInvoiceId, invoiceNumber: nextNumber };
    },
    [
      state.businessId,
      state.customers,
      state.invoices,
      state.paymentMethods,
      addCustomPaymentMethod,
      applyInvoiceStockDelta,
      applyInvoiceCustomerBalanceDelta,
      refresh,
    ],
  );

  const voidInvoice = useCallback(
    async (invoiceId: string, reason = "Voided invoice") => {
      if (!state.businessId) return;
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv || inv.status === "Void") return;

      const nowIso = new Date().toISOString();
      const cleanReason = reason.trim() || "Voided invoice";
      const wasQuotation =
        inv.status === "Quotation" || isQuotationDocumentNumber(inv.invoiceNumber);
      const wasStockDeducted =
        !wasQuotation &&
        inv.items.some(
          (line) => !line.isCustom && Boolean(line.productId) && line.stockDeducted !== false,
        );

      if (wasStockDeducted) {
        await applyInvoiceStockDelta({
          invoiceNumber: inv.invoiceNumber,
          lines: inv.items,
          direction: 1,
          reason: `Void ${inv.invoiceNumber}: ${cleanReason}`,
        });
      }
      if (inv.status === "Unpaid" || inv.status === "Partially Paid" || inv.status === "Late") {
        const unpaidBal = Math.max(0, roundInvoiceMoney(inv.amount - Number(inv.paid ?? 0)));
        if (unpaidBal > 0) {
          await applyInvoiceCustomerBalanceDelta(inv.customerId, -unpaidBal);
        }
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          invoices: (curShop.invoices ?? []).map((item) =>
            item.id === invoiceId
              ? {
                  ...item,
                  status: "Void",
                  voidReason: cleanReason,
                  voidedAt: nowIso,
                }
              : item,
          ),
        });
        refresh();
        return;
      }

      const termsEncoded = encodeInvoiceTermsMeta({
        v: 1,
        documentKind: wasQuotation ? "quotation" : "invoice",
        paymentMethod: inv.paymentMethod ?? null,
        paidAt: inv.paidAt ?? null,
        note: inv.note ?? null,
        stockDeducted: false,
        voidReason: cleanReason,
        voidedAt: nowIso,
        items: inv.items.map((l) => ({
          productId: l.productId ?? null,
          name: l.name,
          qty: l.qty,
          price: l.price,
          unit: l.unit,
          sku: l.sku,
          isCustom: l.isCustom,
          stockDeducted: false,
        })),
      });

      const fullUpdate = {
        status: "void",
        document_status: "void",
        void_reason: cleanReason,
        voided_at: nowIso,
        terms: termsEncoded,
      };
      const { error } = await runInvoiceWriteWithColumnRetry(fullUpdate, (candidate) =>
        db
          .from("invoices")
          .update(candidate)
          .eq("id", invoiceId)
          .eq("business_id", state.businessId),
      );
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not void invoice."));
      }

      await recordDocumentVoidLog({
        businessId: state.businessId,
        documentType: "invoice",
        documentNumber: inv.invoiceNumber,
        documentId: invoiceId,
        reason: cleanReason,
      }).catch(() => {});

      refresh();
    },
    [
      state.businessId,
      state.invoices,
      applyInvoiceStockDelta,
      applyInvoiceCustomerBalanceDelta,
      refresh,
    ],
  );

  const createExpense = useCallback(
    async (input: {
      title: string;
      category: string;
      amount: number;
      paidWith: "Cash" | "GCash" | "Bank" | "Credit card";
      expenseDate?: string;
      note?: string;
      supplierId?: string | null;
      supplierName?: string | null;
      supplierTin?: string | null;
      subjectToEwt?: boolean;
      vendorVatRegistered?: boolean;
      ewtAtcCode?: string | null;
      ewtRate?: number;
      taxBaseAmount?: number;
      inputVatAmount?: number;
      ewtAmount?: number;
      netPayableAmount?: number;
      journalEntryId?: string | null;
    }) => {
      if (!state.businessId) return undefined;
      const targetDateIso =
        input.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(input.expenseDate.trim())
          ? input.expenseDate.trim()
          : toLocalIsoDate();
      const id = crypto.randomUUID();
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const sup = input.supplierId
          ? curShop.suppliers.find((s) => s.id === input.supplierId)
          : undefined;
        updateLocalPreviewShop({
          expenses: [
            {
              id,
              title: input.title.trim(),
              category: input.category,
              amount: input.amount,
              paidWith: input.paidWith,
              expenseDate: targetDateIso,
              date: formatShortDate(targetDateIso),
              createdAt: new Date().toISOString(),
              note: input.note,
              supplierId: input.supplierId ?? null,
              supplierName: input.supplierName ?? sup?.name ?? null,
              supplierTin: input.supplierTin ?? sup?.tin ?? null,
              supplierAddress: sup?.address ?? null,
              subjectToEwt: !!input.subjectToEwt,
              vendorVatRegistered: input.vendorVatRegistered !== false,
              ewtAtcCode: input.ewtAtcCode ?? null,
              ewtRate: input.ewtRate ?? 0,
              taxBaseAmount: input.taxBaseAmount ?? 0,
              inputVatAmount: input.inputVatAmount ?? 0,
              ewtAmount: input.ewtAmount ?? 0,
              netPayableAmount: input.netPayableAmount ?? input.amount,
              journalEntryId: input.journalEntryId ?? null,
            },
            ...(curShop.expenses ?? []),
          ],
        });
        refresh();
        return { id };
      }

      const queueExpense = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "expense_create",
          title: input.title.trim(),
          summary: `${input.category} · ${input.amount}`,
          payload: {
            id,
            title: input.title.trim(),
            category: input.category,
            amount: input.amount,
            paidWith: input.paidWith,
            expenseDate: targetDateIso,
            note: input.note,
            supplierId: input.supplierId ?? null,
            supplierName: input.supplierName ?? null,
            supplierTin: input.supplierTin ?? null,
            subjectToEwt: !!input.subjectToEwt,
            vendorVatRegistered: input.vendorVatRegistered !== false,
            ewtAtcCode: input.ewtAtcCode ?? null,
            ewtRate: input.ewtRate ?? 0,
            taxBaseAmount: input.taxBaseAmount ?? 0,
            inputVatAmount: input.inputVatAmount ?? 0,
            ewtAmount: input.ewtAmount ?? 0,
            netPayableAmount: input.netPayableAmount ?? input.amount,
            journalEntryId: input.journalEntryId ?? null,
          },
        });
        await reloadOfflineQueues();
        return { id };
      };
      if (!isNavigatorOnline()) {
        return queueExpense();
      }
      try {
        const baseInsert = {
          id,
          business_id: state.businessId,
          description: input.title.trim(),
          category: input.category,
          amount: input.amount,
          payment_method:
            input.paidWith === "GCash"
              ? "digital_wallet"
              : input.paidWith === "Credit card"
                ? "card"
                : input.paidWith === "Bank"
                  ? "bank_transfer"
                  : "cash",
          expense_date: targetDateIso,
          created_by: state.userId,
          status: "recorded",
        };
        const extendedInsert = {
          ...baseInsert,
          vendor: input.supplierName ?? null,
          supplier_id: input.supplierId ?? null,
          supplier_tin: input.supplierTin ?? null,
          subject_to_ewt: !!input.subjectToEwt,
          vendor_vat_registered: input.vendorVatRegistered !== false,
          ewt_atc_code: input.ewtAtcCode ?? null,
          ewt_rate: input.ewtRate ?? 0,
          tax_base_amount: input.taxBaseAmount ?? 0,
          input_vat_amount: input.inputVatAmount ?? 0,
          ewt_amount: input.ewtAmount ?? 0,
          net_payable_amount: input.netPayableAmount ?? input.amount,
          journal_entry_id: input.journalEntryId ?? null,
        };
        let { error } = await db.from("expenses").insert(extendedInsert);
        if (error && (error.code === "42703" || /column/i.test(error.message))) {
          const retry = await db.from("expenses").insert(baseInsert);
          error = retry.error;
        }
        if (error) throw error;
        refresh();
        return { id };
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          return queueExpense();
        }
        throw err;
      }
    },
    [state.businessId, state.userId, refresh, reloadOfflineQueues],
  );

  const createBill = useCallback(
    async (input: {
      supplierId?: string;
      supplierName: string;
      category: string;
      amount: number;
      dueDate: string;
      subjectToEwt?: boolean;
      vendorVatRegistered?: boolean;
      ewtAtcCode?: string | null;
      ewtRate?: number;
      taxBaseAmount?: number;
      inputVatAmount?: number;
      ewtAmount?: number;
      netPayableAmount?: number;
      journalEntryId?: string | null;
    }) => {
      if (!state.businessId) return undefined;
      const id = crypto.randomUUID();
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const sup = input.supplierId
          ? curShop.suppliers.find((s) => s.id === input.supplierId)
          : undefined;
        updateLocalPreviewShop({
          bills: [
            {
              id,
              supplierId: input.supplierId,
              supplierName: input.supplierName,
              supplierTin: sup?.tin,
              supplierAddress: sup?.address,
              category: input.category,
              rawDueDate: input.dueDate || undefined,
              dueDate: input.dueDate ? `Due ${formatShortDate(input.dueDate)}` : "No due date",
              amount: input.amount,
              status: "Due soon",
              subjectToEwt: !!input.subjectToEwt,
              vendorVatRegistered: input.vendorVatRegistered !== false,
              ewtAtcCode: input.ewtAtcCode ?? null,
              ewtRate: input.ewtRate ?? 0,
              taxBaseAmount: input.taxBaseAmount ?? 0,
              inputVatAmount: input.inputVatAmount ?? 0,
              ewtAmount: input.ewtAmount ?? 0,
              netPayableAmount: input.netPayableAmount ?? input.amount,
              journalEntryId: input.journalEntryId ?? null,
            },
            ...(curShop.bills ?? []),
          ],
        });
        refresh();
        return { id };
      }
      const baseInsert = {
        id,
        business_id: state.businessId,
        supplier_id: input.supplierId || null,
        amount: input.amount,
        due_date: input.dueDate || null,
        notes: `${input.supplierName} · ${input.category}`,
        status: "unpaid",
      };
      const extendedInsert = {
        ...baseInsert,
        subject_to_ewt: !!input.subjectToEwt,
        vendor_vat_registered: input.vendorVatRegistered !== false,
        ewt_atc_code: input.ewtAtcCode ?? null,
        ewt_rate: input.ewtRate ?? 0,
        tax_base_amount: input.taxBaseAmount ?? 0,
        input_vat_amount: input.inputVatAmount ?? 0,
        ewt_amount: input.ewtAmount ?? 0,
        net_payable_amount: input.netPayableAmount ?? input.amount,
        journal_entry_id: input.journalEntryId ?? null,
      };
      let { error } = await db.from("accounts_payable").insert(extendedInsert);
      if (error && (error.code === "42703" || /column/i.test(error.message))) {
        const retry = await db.from("accounts_payable").insert(baseInsert);
        error = retry.error;
      }
      if (error) throw error;
      refresh();
      return { id };
    },
    [state.businessId, refresh],
  );

  const createBranch = useCallback(
    async (input: { name: string; address: string }) => {
      if (!state.businessId) return;
      const primaryId = state.defaultWarehouseId ?? state.branches[0]?.id ?? null;
      if (primaryId) {
        const { error } = await db
          .from("warehouses")
          .update({
            name: input.name.trim(),
            location: input.address.trim() || null,
            is_active: true,
            is_default: true,
          })
          .eq("id", primaryId)
          .eq("business_id", state.businessId);
        if (error) throw error;
      } else {
        const { error } = await db.from("warehouses").insert({
          business_id: state.businessId,
          name: input.name.trim(),
          location: input.address.trim() || null,
          type: "store",
          is_active: true,
          is_default: true,
        });
        if (error) throw error;
      }
      refresh();
    },
    [state.businessId, state.defaultWarehouseId, state.branches, refresh],
  );

  const switchBranch = useCallback((_warehouseId: string | null) => {
    try {
      window.localStorage.removeItem(WAREHOUSE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const addStaffMember = useCallback(
    async (input: {
      name: string;
      employeeCode?: string;
      role: StaffMember["role"];
      phone?: string;
      email?: string;
      dailyRate: number;
      overtimeMode?: OvertimeRateMode;
      overtimeMultiplier?: number;
      overtimeHourlyRate?: number | null;
      defaultAddition?: number;
      defaultDeduction?: number;
      defaultAdjustmentNote?: string | null;
      pin?: string;
      avatarUrl?: string | null;
      defaultAvatar?: StaffDefaultAvatar;
    }) => {
      if (!state.businessId) return;
      const cleanCode = normalizeEmployeeId(input.employeeCode);
      const idErr = validateEmployeeId(cleanCode, state.staff);
      if (idErr) throw new Error(idErr);

      const otConfig = normalizeStaffOvertimeConfig({
        overtimeMode: input.overtimeMode,
        overtimeMultiplier: input.overtimeMultiplier,
        overtimeHourlyRate: input.overtimeHourlyRate,
      });
      const payDefaults = normalizeStaffRecurringPayConfig({
        defaultAddition: input.defaultAddition,
        defaultDeduction: input.defaultDeduction,
        defaultAdjustmentNote: input.defaultAdjustmentNote,
      });
      const profileMedia = normalizeStaffProfileMedia({
        avatarUrl: input.avatarUrl,
        defaultAvatar: input.defaultAvatar,
      });

      const cleanPin = input.pin ? input.pin.trim() : "";
      if (cleanPin) {
        const pinErr = validateStaffPin(cleanPin, { required: true });
        if (pinErr) throw new Error(pinErr);
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const empId = `preview-emp-${crypto.randomUUID().slice(0, 8)}`;
        const nextCredentials = cleanPin
          ? upsertPreviewStaffPinCredential({
              businessId: state.businessId,
              employeeId: empId,
              pin: cleanPin,
              credentials: curShop.staffPinCredentials ?? [],
            })
          : (curShop.staffPinCredentials ?? []);
        const nextStaff = [
          ...(curShop.staff ?? []),
          {
            id: empId,
            employeeCode: cleanCode,
            name: input.name.trim(),
            role: input.role,
            phone: input.phone?.trim() || "",
            email: input.email?.trim() || "",
            dailyRate: input.dailyRate,
            ...otConfig,
            ...payDefaults,
            ...profileMedia,
            status: "Off today" as const,
            hoursThisPeriod: 0,
            salesThisPeriod: 0,
          },
        ];
        updateLocalPreviewShop({
          staff: nextStaff,
          staffPinCredentials: nextCredentials,
        });
        refresh();
        return;
      }

      const { data: inserted, error } = await db
        .from("employees")
        .insert({
          business_id: state.businessId,
          employee_code: cleanCode || null,
          full_name: input.name.trim(),
          position: input.role,
          phone: input.phone?.trim() || null,
          email: input.email?.trim() || null,
          salary: input.dailyRate,
          rate_type: "daily",
          status: "active",
        })
        .select("id")
        .single();
      if (error || !inserted?.id) {
        throw error ?? new Error("Could not add staff member.");
      }

      if (cleanPin) {
        const { error: pinError } = await callRpc("set_staff_pin", {
          _business_id: state.businessId,
          _employee_id: String(inserted.id),
          _pin: cleanPin,
        });
        if (pinError) {
          if (isMissingStaffPinBackendError(pinError)) {
            try {
              await setStaffPinFallback({
                data: {
                  businessId: state.businessId,
                  employeeId: String(inserted.id),
                  pin: cleanPin,
                },
              });
            } catch (fallbackErr) {
              await db
                .from("employees")
                .delete()
                .eq("id", String(inserted.id))
                .eq("business_id", state.businessId);
              throw new Error(extractErrorMessage(fallbackErr, "Could not assign staff PIN."));
            }
          } else {
            // Clean up newly created staff record if PIN failed uniqueness/validation so owner can retry cleanly
            await db
              .from("employees")
              .delete()
              .eq("id", String(inserted.id))
              .eq("business_id", state.businessId);
            throw new Error(extractErrorMessage(pinError, "Could not assign staff PIN."));
          }
        }
      }

      const { data: currentSet } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const currentRates =
        currentExtra.staff_overtime_rates && typeof currentExtra.staff_overtime_rates === "object"
          ? (currentExtra.staff_overtime_rates as Record<string, unknown>)
          : {};
      const currentPayDefaults =
        currentExtra.staff_pay_defaults && typeof currentExtra.staff_pay_defaults === "object"
          ? (currentExtra.staff_pay_defaults as Record<string, unknown>)
          : {};
      const currentProfiles =
        currentExtra.staff_profiles && typeof currentExtra.staff_profiles === "object"
          ? (currentExtra.staff_profiles as Record<string, unknown>)
          : {};
      const { error: settingsErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            staff_overtime_rates: {
              ...currentRates,
              [String(inserted.id)]: otConfig,
            },
            staff_pay_defaults: {
              ...currentPayDefaults,
              [String(inserted.id)]: payDefaults,
            },
            staff_profiles: {
              ...currentProfiles,
              [String(inserted.id)]: profileMedia,
            },
          },
        })
        .eq("business_id", state.businessId);
      if (settingsErr) {
        throw new Error(
          extractErrorMessage(settingsErr, "Could not save staff pay configuration."),
        );
      }
      refresh();
    },
    [state.businessId, state.staff, refresh],
  );

  const setStaffPin = useCallback(
    async (input: { employeeId: string; pin: string | null }) => {
      if (!state.businessId) return;
      const cleanPin = input.pin ? input.pin.trim() : "";
      if (cleanPin) {
        const pinErr = validateStaffPin(cleanPin, { required: true });
        if (pinErr) throw new Error(pinErr);
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextCredentials = upsertPreviewStaffPinCredential({
          businessId: state.businessId,
          employeeId: input.employeeId,
          pin: cleanPin || null,
          credentials: curShop.staffPinCredentials ?? [],
        });
        updateLocalPreviewShop({ staffPinCredentials: nextCredentials });
        refresh();
        return;
      }

      const { error } = await callRpc("set_staff_pin", {
        _business_id: state.businessId,
        _employee_id: input.employeeId,
        _pin: cleanPin,
      });
      if (error) {
        if (isMissingStaffPinBackendError(error)) {
          await setStaffPinFallback({
            data: {
              businessId: state.businessId,
              employeeId: input.employeeId,
              pin: cleanPin || null,
            },
          });
        } else {
          throw new Error(extractErrorMessage(error, "Could not update staff PIN."));
        }
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const updateStaffMember = useCallback(
    async (input: {
      id: string;
      name: string;
      employeeCode?: string;
      role: StaffMember["role"];
      phone?: string;
      email?: string;
      dailyRate: number;
      overtimeMode?: OvertimeRateMode;
      overtimeMultiplier?: number;
      overtimeHourlyRate?: number | null;
      defaultAddition?: number;
      defaultDeduction?: number;
      defaultAdjustmentNote?: string | null;
      pin?: string | null;
      avatarUrl?: string | null;
      defaultAvatar?: StaffDefaultAvatar;
    }) => {
      if (!state.businessId) return;
      const cleanCode =
        input.employeeCode !== undefined ? normalizeEmployeeId(input.employeeCode) : undefined;
      if (cleanCode !== undefined) {
        const idErr = validateEmployeeId(cleanCode, state.staff, input.id);
        if (idErr) throw new Error(idErr);
      }

      const hasOtPatch =
        input.overtimeMode !== undefined ||
        input.overtimeMultiplier !== undefined ||
        input.overtimeHourlyRate !== undefined;
      const hasPayDefaultsPatch =
        input.defaultAddition !== undefined ||
        input.defaultDeduction !== undefined ||
        input.defaultAdjustmentNote !== undefined;
      const hasProfileMediaPatch =
        input.avatarUrl !== undefined || input.defaultAvatar !== undefined;
      const existingMember = state.staff.find((s) => s.id === input.id);
      const otConfig = hasOtPatch
        ? normalizeStaffOvertimeConfig({
            overtimeMode: input.overtimeMode ?? existingMember?.overtimeMode,
            overtimeMultiplier: input.overtimeMultiplier ?? existingMember?.overtimeMultiplier,
            overtimeHourlyRate:
              input.overtimeHourlyRate !== undefined
                ? input.overtimeHourlyRate
                : existingMember?.overtimeHourlyRate,
          })
        : null;
      const payDefaults = hasPayDefaultsPatch
        ? normalizeStaffRecurringPayConfig({
            defaultAddition: input.defaultAddition ?? existingMember?.defaultAddition,
            defaultDeduction: input.defaultDeduction ?? existingMember?.defaultDeduction,
            defaultAdjustmentNote:
              input.defaultAdjustmentNote !== undefined
                ? input.defaultAdjustmentNote
                : existingMember?.defaultAdjustmentNote,
          })
        : null;
      const profileMedia = hasProfileMediaPatch
        ? normalizeStaffProfileMedia({
            avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : existingMember?.avatarUrl,
            defaultAvatar:
              input.defaultAvatar !== undefined
                ? input.defaultAvatar
                : existingMember?.defaultAvatar,
          })
        : null;

      if (input.pin !== undefined) {
        const cleanPin = input.pin ? input.pin.trim() : "";
        if (cleanPin) {
          const pinErr = validateStaffPin(cleanPin, { required: true });
          if (pinErr) throw new Error(pinErr);
        }
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        let nextCredentials = curShop.staffPinCredentials ?? [];
        if (input.pin !== undefined) {
          nextCredentials = upsertPreviewStaffPinCredential({
            businessId: state.businessId,
            employeeId: input.id,
            pin: input.pin ? input.pin.trim() : null,
            credentials: nextCredentials,
          });
        }
        const nextStaff = (curShop.staff ?? []).map((st) =>
          st.id === input.id
            ? {
                ...st,
                ...(cleanCode !== undefined ? { employeeCode: cleanCode } : {}),
                name: input.name.trim(),
                role: input.role,
                phone: input.phone?.trim() || "",
                email: input.email?.trim() || "",
                dailyRate: input.dailyRate,
                ...(otConfig ?? {}),
                ...(payDefaults ?? {}),
                ...(profileMedia ?? {}),
              }
            : st,
        );
        updateLocalPreviewShop({
          staff: nextStaff,
          staffPinCredentials: nextCredentials,
        });
        if (state.activePosCashier?.employeeId === input.id) {
          const updatedCashier: ActivePosCashier = {
            ...state.activePosCashier,
            name: input.name.trim(),
            role: input.role,
          };
          saveActivePosCashier(state.businessId, updatedCashier);
          setSessionCashierByBiz((prev) => ({
            ...prev,
            [state.businessId!]: updatedCashier,
          }));
        }
        refresh();
        return;
      }

      if (input.pin !== undefined) {
        await setStaffPin({
          employeeId: input.id,
          pin: input.pin ? input.pin.trim() : null,
        });
      }

      const updatePayload: Record<string, unknown> = {
        full_name: input.name.trim(),
        position: input.role,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        salary: input.dailyRate,
      };
      if (cleanCode !== undefined) {
        updatePayload.employee_code = cleanCode || null;
      }

      const { error } = await db
        .from("employees")
        .update(updatePayload)
        .eq("id", input.id)
        .eq("business_id", state.businessId);
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not update staff member."));
      }

      if (otConfig || payDefaults || profileMedia) {
        const { data: currentSet } = await db
          .from("business_settings")
          .select("extra")
          .eq("business_id", state.businessId)
          .maybeSingle();
        const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
        const currentRates =
          currentExtra.staff_overtime_rates && typeof currentExtra.staff_overtime_rates === "object"
            ? (currentExtra.staff_overtime_rates as Record<string, unknown>)
            : {};
        const currentPayDefaults =
          currentExtra.staff_pay_defaults && typeof currentExtra.staff_pay_defaults === "object"
            ? (currentExtra.staff_pay_defaults as Record<string, unknown>)
            : {};
        const currentProfiles =
          currentExtra.staff_profiles && typeof currentExtra.staff_profiles === "object"
            ? (currentExtra.staff_profiles as Record<string, unknown>)
            : {};
        const { error: settingsErr } = await db
          .from("business_settings")
          .update({
            extra: {
              ...currentExtra,
              ...(otConfig
                ? {
                    staff_overtime_rates: {
                      ...currentRates,
                      [input.id]: otConfig,
                    },
                  }
                : {}),
              ...(payDefaults
                ? {
                    staff_pay_defaults: {
                      ...currentPayDefaults,
                      [input.id]: payDefaults,
                    },
                  }
                : {}),
              ...(profileMedia
                ? {
                    staff_profiles: {
                      ...currentProfiles,
                      [input.id]: profileMedia,
                    },
                  }
                : {}),
            },
          })
          .eq("business_id", state.businessId);
        if (settingsErr) {
          throw new Error(
            extractErrorMessage(settingsErr, "Could not save staff pay configuration."),
          );
        }
      }

      if (state.activePosCashier?.employeeId === input.id) {
        const updatedCashier: ActivePosCashier = {
          ...state.activePosCashier,
          name: input.name.trim(),
          role: input.role,
        };
        saveActivePosCashier(state.businessId, updatedCashier);
        setSessionCashierByBiz((prev) => ({
          ...prev,
          [state.businessId!]: updatedCashier,
        }));
      }
      refresh();
    },
    [state.businessId, state.staff, state.activePosCashier, setStaffPin, refresh],
  );

  const verifyStaffPin = useCallback(
    async (input: {
      pin: string;
      requiredRoles?: StaffMember["role"][];
      employeeId?: string;
    }): Promise<StaffPinVerifyResult> => {
      if (!state.businessId) {
        return { verified: false, message: "No active business selected." };
      }
      const cleanPin = input.pin.trim();
      const validationErr = validateStaffPin(cleanPin, { required: true });
      if (validationErr) {
        return { verified: false, message: validationErr };
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const { result, nextAttempt } = verifyPreviewStaffPinCredential({
          businessId: state.businessId,
          pin: cleanPin,
          staff: (curShop.staff ?? []).map((st) => ({
            id: st.id,
            name: st.name,
            role: st.role,
          })),
          credentials: curShop.staffPinCredentials ?? [],
          attempt: curShop.staffPinAttempt ?? null,
          requiredRoles: input.requiredRoles ?? null,
          employeeId: input.employeeId ?? null,
        });
        updateLocalPreviewShop({ staffPinAttempt: nextAttempt });
        return result;
      }

      const { data, error } = await callRpc("verify_staff_pin", {
        _business_id: state.businessId,
        _pin: cleanPin,
        _required_roles: input.requiredRoles ?? null,
        _employee_id: input.employeeId ?? null,
      });
      if (error) {
        if (isMissingStaffPinBackendError(error)) {
          return verifyStaffPinFallback({
            data: {
              businessId: state.businessId,
              pin: cleanPin,
              requiredRoles: input.requiredRoles ?? null,
              employeeId: input.employeeId ?? null,
            },
          });
        }
        throw new Error(extractErrorMessage(error, "Could not verify PIN."));
      }
      const res = (data ?? {}) as Record<string, unknown>;
      return {
        verified: Boolean(res.verified),
        employeeId: res.employee_id ? String(res.employee_id) : undefined,
        fullName: res.full_name ? String(res.full_name) : undefined,
        role: res.role ? normalizeStaffRole(String(res.role)) : undefined,
        position: res.position ? String(res.position) : undefined,
        message: res.message ? String(res.message) : undefined,
      };
    },
    [state.businessId],
  );

  const switchPosCashier = useCallback(
    async (pin: string): Promise<ActivePosCashier> => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      const res = await verifyStaffPin({ pin });
      if (!res.verified || !res.fullName) {
        throw new Error(res.message || "Invalid staff PIN.");
      }
      const nextCashier: ActivePosCashier = {
        employeeId: res.employeeId ?? null,
        name: res.fullName,
        role: res.role ?? "Cashier",
        switchedAt: new Date().toISOString(),
      };
      saveActivePosCashier(state.businessId, nextCashier);
      setSessionCashierByBiz((prev) => ({
        ...prev,
        [state.businessId!]: nextCashier,
      }));
      return nextCashier;
    },
    [state.businessId, verifyStaffPin],
  );

  const clearPosCashier = useCallback(() => {
    if (!state.businessId) return;
    saveActivePosCashier(state.businessId, null);
    setSessionCashierByBiz((prev) => ({
      ...prev,
      [state.businessId!]: null,
    }));
  }, [state.businessId]);

  const toggleClockIn = useCallback(
    async (
      employeeId: string,
      options?: { note?: string; source?: "manual" | "scanner" | "pin" },
    ): Promise<ClockToggleOutcome> => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const todayStr = getDateStringInTimezone(nowMs, state.timezone);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const prevLogs = [...(curShop.attendanceLogs ?? [])];
        const openRow =
          prevLogs
            .filter((a) => a.employeeId === employeeId && Boolean(a.timeIn) && !a.timeOut)
            .sort((a, b) => (b.timeIn ?? "").localeCompare(a.timeIn ?? ""))[0] ?? null;
        const staleOpen =
          openRow && isShiftStaleOpen(openRow, nowMs, state.timezone) ? openRow : null;
        const activeOpen = openRow && !staleOpen ? openRow : null;

        let outcome: ClockToggleOutcome;
        let nextLogs: AttendanceShiftRecord[];

        if (activeOpen) {
          const durationMs = computeShiftDurationMs(activeOpen.timeIn, nowIso, nowMs);
          nextLogs = prevLogs.map((row) =>
            row.id === activeOpen.id ? { ...row, timeOut: nowIso } : row,
          );
          outcome = {
            action: "time_out",
            timestampIso: nowIso,
            shiftId: activeOpen.id,
            durationMs,
          };
        } else {
          const newId = `preview-att-${crypto.randomUUID().slice(0, 8)}`;
          const newRow: AttendanceShiftRecord = {
            id: newId,
            employeeId,
            workDate: todayStr,
            timeIn: nowIso,
            timeOut: null,
            status: "present",
            notes: options?.note ?? (options?.source ? `Clocked via ${options.source}` : null),
          };
          nextLogs = [newRow, ...prevLogs];
          outcome = {
            action: "time_in",
            timestampIso: nowIso,
            shiftId: newId,
            staleUnclosedShiftId: staleOpen?.id ?? null,
            staleUnclosedWorkDate: staleOpen?.workDate ?? null,
          };
        }

        const nowTime = new Date(nowIso).toLocaleTimeString("en-PH", {
          hour: "numeric",
          minute: "2-digit",
        });
        const evalOpts = { timeZone: state.timezone, breakPolicy: state.attendancePolicy };
        const nextStaff = (curShop.staff ?? []).map((st) => {
          if (st.id !== employeeId) return st;
          const clockingIn = outcome.action === "time_in";
          return {
            ...st,
            status: clockingIn ? ("On shift" as const) : ("Off today" as const),
            clockedInAt: clockingIn ? `Today, ${nowTime}` : st.clockedInAt,
            hoursThisPeriod: computePeriodHoursForEmployee(employeeId, nextLogs, nowMs, evalOpts),
          };
        });
        updateLocalPreviewShop({ staff: nextStaff, attendanceLogs: nextLogs });
        refresh();
        return outcome;
      }

      const { data: openAtt, error: lookupError } = await db
        .from("attendance")
        .select("*")
        .eq("business_id", state.businessId)
        .eq("employee_id", employeeId)
        .is("time_out", null)
        .order("time_in", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lookupError) {
        throw new Error(extractErrorMessage(lookupError, "Could not load current shift status."));
      }

      const openIsStale =
        openAtt &&
        isShiftStaleOpen(
          {
            workDate: String(openAtt.work_date ?? ""),
            timeIn: openAtt.time_in ? String(openAtt.time_in) : null,
            timeOut: null,
          },
          nowMs,
          state.timezone,
        );

      if (openAtt && !openIsStale) {
        const { error: updateErr } = await db
          .from("attendance")
          .update({ time_out: nowIso })
          .eq("id", openAtt.id)
          .eq("business_id", state.businessId);
        if (updateErr) {
          throw new Error(extractErrorMessage(updateErr, "Could not record time out."));
        }
        refresh();
        return {
          action: "time_out",
          timestampIso: nowIso,
          shiftId: String(openAtt.id),
          durationMs: computeShiftDurationMs(
            openAtt.time_in ? String(openAtt.time_in) : null,
            nowIso,
            nowMs,
          ),
        };
      }

      const { data: insertedAtt, error: insertErr } = await db
        .from("attendance")
        .insert({
          business_id: state.businessId,
          employee_id: employeeId,
          work_date: todayStr,
          time_in: nowIso,
          status: "present",
          notes: options?.note ?? (options?.source ? `Clocked via ${options.source}` : null),
        })
        .select("id")
        .single();
      if (insertErr) {
        throw new Error(extractErrorMessage(insertErr, "Could not record time in."));
      }
      refresh();
      return {
        action: "time_in",
        timestampIso: nowIso,
        shiftId: insertedAtt?.id ? String(insertedAtt.id) : undefined,
        staleUnclosedShiftId: openIsStale && openAtt ? String(openAtt.id) : null,
        staleUnclosedWorkDate:
          openIsStale && openAtt ? String(openAtt.work_date ?? "") || null : null,
      };
    },
    [state.businessId, state.timezone, state.attendancePolicy, refresh],
  );

  const clockByEmployeeId = useCallback(
    async (
      employeeCode: string,
      source: "manual" | "scanner" = "manual",
    ): Promise<EmployeeIdClockOutcome<StaffMember>> => {
      const cleanCode = normalizeEmployeeId(employeeCode);
      if (!cleanCode) {
        throw new Error("Please scan or enter an Employee ID number.");
      }
      if (!canManageTimeClockShifts(state.businessRole)) {
        const ownStaff = resolveCurrentStaffMember({
          staff: state.staff,
          activeCashierEmployeeId: state.activePosCashier?.employeeId,
          userEmail: state.userEmail,
          userId: state.userId,
        });
        const ownKey = canonicalEmployeeIdKey(ownStaff?.employeeCode);
        if (!ownStaff || !ownKey || canonicalEmployeeIdKey(cleanCode) !== ownKey) {
          throw new Error("You can only clock in or out for your own profile.");
        }
      }
      const matched = findStaffByEmployeeId(state.staff, cleanCode);
      if (!matched) {
        throw new Error(`No staff member found with Employee ID "${cleanCode}".`);
      }
      const outcome = await toggleClockIn(matched.id, { source });
      return {
        ...outcome,
        staff: matched,
      };
    },
    [
      state.activePosCashier?.employeeId,
      state.businessRole,
      state.staff,
      state.userEmail,
      state.userId,
      toggleClockIn,
    ],
  );

  const undoAttendanceScan = useCallback(
    async (input: { employeeId: string; action: "time_in" | "time_out"; shiftId?: string }) => {
      if (!state.businessId || !input.shiftId) return;

      if (!hasConfiguredSupabaseEnv()) {
        const nowMs = Date.now();
        const curShop = loadLocalPreviewShop();
        const prevLogs = [...(curShop.attendanceLogs ?? [])];
        const nextLogs =
          input.action === "time_in"
            ? prevLogs.filter((r) => r.id !== input.shiftId)
            : prevLogs.map((r) => (r.id === input.shiftId ? { ...r, timeOut: null } : r));

        const nowOnShift = nextLogs.some(
          (r) =>
            r.employeeId === input.employeeId &&
            Boolean(r.timeIn) &&
            !r.timeOut &&
            !isShiftStaleOpen(r, nowMs, state.timezone),
        );
        const evalOpts = { timeZone: state.timezone, breakPolicy: state.attendancePolicy };
        const nextStaff = (curShop.staff ?? []).map((st) =>
          st.id === input.employeeId
            ? {
                ...st,
                status: nowOnShift ? ("On shift" as const) : ("Off today" as const),
                hoursThisPeriod: computePeriodHoursForEmployee(
                  input.employeeId,
                  nextLogs,
                  nowMs,
                  evalOpts,
                ),
              }
            : st,
        );
        updateLocalPreviewShop({ staff: nextStaff, attendanceLogs: nextLogs });
        refresh();
        return;
      }

      if (input.action === "time_in") {
        const { error } = await db
          .from("attendance")
          .delete()
          .eq("id", input.shiftId)
          .eq("business_id", state.businessId);
        if (error) {
          throw new Error(extractErrorMessage(error, "Could not undo time-in entry."));
        }
      } else {
        const { error } = await db
          .from("attendance")
          .update({ time_out: null })
          .eq("id", input.shiftId)
          .eq("business_id", state.businessId);
        if (error) {
          throw new Error(extractErrorMessage(error, "Could not undo time-out entry."));
        }
      }
      refresh();
    },
    [state.businessId, state.timezone, state.attendancePolicy, refresh],
  );

  const saveAttendanceBreakPolicy = useCallback(
    async (policy: Partial<AttendanceBreakPolicy>) => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      if (!canAdjustShiftOvertime(state.businessRole)) {
        throw new Error(
          "Only business owners, admins, managers, or HR can update attendance break policy.",
        );
      }
      const nextPolicy = normalizeAttendanceBreakPolicy(policy);

      if (!hasConfiguredSupabaseEnv()) {
        updateLocalPreviewShop({ attendancePolicy: nextPolicy });
        refresh();
        return;
      }

      const { data: currentSet, error: setErr } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not load business settings."));
      }
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const { error: updateErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            attendance_policy: nextPolicy,
          },
        })
        .eq("business_id", state.businessId);
      if (updateErr) {
        throw new Error(extractErrorMessage(updateErr, "Could not save break policy."));
      }
      refresh();
    },
    [state.businessId, state.businessRole, refresh],
  );

  const updateAttendanceShift = useCallback(
    async (input: {
      shiftId: string;
      workDate?: string;
      timeIn?: string | null;
      timeOut?: string | null;
      unpaidBreakMinutes?: number | null;
      manualOvertimeMinutes?: number | null;
      notes?: string | null;
    }) => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      if (!canAdjustShiftOvertime(state.businessRole)) {
        throw new Error("Only business owners, admins, managers, or HR can edit shifts.");
      }
      const shiftId = input.shiftId.trim();
      if (!shiftId) {
        throw new Error("Select a valid shift record.");
      }
      if (input.workDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(input.workDate.trim())) {
        throw new Error("Enter a valid shift date (YYYY-MM-DD).");
      }
      if (input.manualOvertimeMinutes !== undefined && input.manualOvertimeMinutes !== null) {
        if (!Number.isFinite(input.manualOvertimeMinutes) || input.manualOvertimeMinutes < 0) {
          throw new Error("Overtime minutes must be 0 or higher.");
        }
      }
      if (input.unpaidBreakMinutes !== undefined && input.unpaidBreakMinutes !== null) {
        if (
          !Number.isFinite(input.unpaidBreakMinutes) ||
          input.unpaidBreakMinutes < 0 ||
          input.unpaidBreakMinutes > 240
        ) {
          throw new Error("Unpaid break minutes must be between 0 and 240.");
        }
      }

      const evalOpts = { timeZone: state.timezone, breakPolicy: state.attendancePolicy };
      const nowMs = Date.now();

      const buildValidatedShift = (base: AttendanceShiftRecord): AttendanceShiftRecord => {
        const nextWorkDate = input.workDate !== undefined ? input.workDate.trim() : base.workDate;
        const nextTimeIn =
          input.timeIn !== undefined ? (input.timeIn ? input.timeIn.trim() : null) : base.timeIn;
        const nextTimeOut =
          input.timeOut !== undefined
            ? input.timeOut
              ? input.timeOut.trim()
              : null
            : base.timeOut;
        if (nextTimeIn && Number.isNaN(Date.parse(nextTimeIn))) {
          throw new Error("Enter a valid clock-in time.");
        }
        if (nextTimeOut && Number.isNaN(Date.parse(nextTimeOut))) {
          throw new Error("Enter a valid clock-out time.");
        }
        if (nextTimeIn && nextTimeOut && Date.parse(nextTimeOut) <= Date.parse(nextTimeIn)) {
          throw new Error("Clock-out time must be later than clock-in time.");
        }
        const nextBreak =
          input.unpaidBreakMinutes !== undefined
            ? input.unpaidBreakMinutes === null
              ? null
              : Math.min(240, Math.max(0, Math.floor(input.unpaidBreakMinutes)))
            : (base.unpaidBreakMinutes ?? null);
        const nextNotes =
          input.notes !== undefined
            ? input.notes && input.notes.trim()
              ? input.notes.trim().slice(0, 300)
              : null
            : (base.notes ?? null);

        const provisional: AttendanceShiftRecord = {
          ...base,
          workDate: nextWorkDate,
          timeIn: nextTimeIn,
          timeOut: nextTimeOut,
          unpaidBreakMinutes: nextBreak,
          notes: nextNotes,
        };
        const { workedMinutes } = resolveAttendanceShiftMinutes(provisional, nowMs, evalOpts);
        const nextManualOt =
          input.manualOvertimeMinutes !== undefined
            ? input.manualOvertimeMinutes === null
              ? null
              : Math.max(0, Math.min(workedMinutes, Math.floor(input.manualOvertimeMinutes)))
            : base.manualOvertimeMinutes !== null && base.manualOvertimeMinutes !== undefined
              ? Math.max(0, Math.min(workedMinutes, Math.floor(base.manualOvertimeMinutes)))
              : null;
        return {
          ...provisional,
          manualOvertimeMinutes: nextManualOt,
          overtimeHours: nextManualOt === null ? 0 : Math.round((nextManualOt / 60) * 100) / 100,
        };
      };

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const prevLogs = [...(curShop.attendanceLogs ?? [])];
        const target = prevLogs.find((r) => r.id === shiftId);
        if (!target) {
          throw new Error("Shift record not found.");
        }
        const updated = buildValidatedShift(target);
        const nextLogs = prevLogs.map((r) => (r.id === shiftId ? updated : r));
        const nextStaff = (curShop.staff ?? []).map((st) => {
          if (st.id !== updated.employeeId) return st;
          const activeOpen = nextLogs.some(
            (a) =>
              a.employeeId === st.id &&
              Boolean(a.timeIn) &&
              !a.timeOut &&
              !isShiftStaleOpen(a, nowMs, state.timezone),
          );
          return {
            ...st,
            status: activeOpen ? ("On shift" as const) : ("Off today" as const),
            hoursThisPeriod: computePeriodHoursForEmployee(st.id, nextLogs, nowMs, evalOpts),
          };
        });
        updateLocalPreviewShop({ attendanceLogs: nextLogs, staff: nextStaff });
        refresh();
        return;
      }

      let targetShift = state.attendanceLogs.find((r) => r.id === shiftId);
      if (!targetShift) {
        const { data: rowData, error: rowErr } = await db
          .from("attendance")
          .select("*")
          .eq("id", shiftId)
          .eq("business_id", state.businessId)
          .maybeSingle();
        if (rowErr) {
          throw new Error(extractErrorMessage(rowErr, "Could not load shift record."));
        }
        if (!rowData) {
          throw new Error("Shift record not found.");
        }
        const r = rowData as Row;
        const otRef = shiftOvertimeOverridesRef.current.get(state.businessId);
        const brkRef = shiftBreakOverridesRef.current.get(state.businessId);
        targetShift = {
          id: String(r.id),
          employeeId: String(r.employee_id),
          workDate: String(r.work_date ?? ""),
          timeIn: r.time_in ? String(r.time_in) : null,
          timeOut: r.time_out ? String(r.time_out) : null,
          status: String(r.status ?? "present"),
          notes: r.notes ? String(r.notes) : null,
          overtimeHours: Number(r.overtime_hours ?? 0),
          manualOvertimeMinutes: otRef?.get(shiftId) ?? null,
          unpaidBreakMinutes: brkRef?.get(shiftId) ?? null,
        };
      }

      const updated = buildValidatedShift(targetShift);

      const { data: currentSet, error: setErr } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not load business settings."));
      }
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const currentOtOverrides =
        currentExtra.shift_overtime_overrides &&
        typeof currentExtra.shift_overtime_overrides === "object"
          ? { ...(currentExtra.shift_overtime_overrides as Record<string, unknown>) }
          : {};
      if (updated.manualOvertimeMinutes === null || updated.manualOvertimeMinutes === undefined) {
        delete currentOtOverrides[shiftId];
      } else {
        currentOtOverrides[shiftId] = updated.manualOvertimeMinutes;
      }

      const currentBreakOverrides =
        currentExtra.shift_break_overrides && typeof currentExtra.shift_break_overrides === "object"
          ? { ...(currentExtra.shift_break_overrides as Record<string, unknown>) }
          : {};
      if (updated.unpaidBreakMinutes === null || updated.unpaidBreakMinutes === undefined) {
        delete currentBreakOverrides[shiftId];
      } else {
        currentBreakOverrides[shiftId] = updated.unpaidBreakMinutes;
      }

      const { error: updateSettingsErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            shift_overtime_overrides: currentOtOverrides,
            shift_break_overrides: currentBreakOverrides,
          },
        })
        .eq("business_id", state.businessId);
      if (updateSettingsErr) {
        throw new Error(extractErrorMessage(updateSettingsErr, "Could not save shift overrides."));
      }

      const { error: attErr } = await db
        .from("attendance")
        .update({
          work_date: updated.workDate,
          time_in: updated.timeIn,
          time_out: updated.timeOut,
          notes: updated.notes ?? null,
          overtime_hours: updated.overtimeHours ?? 0,
        })
        .eq("id", shiftId)
        .eq("business_id", state.businessId);
      if (attErr) {
        throw new Error(extractErrorMessage(attErr, "Could not update shift record."));
      }

      const otRefMap =
        shiftOvertimeOverridesRef.current.get(state.businessId) ?? new Map<string, number>();
      if (updated.manualOvertimeMinutes === null || updated.manualOvertimeMinutes === undefined) {
        otRefMap.delete(shiftId);
      } else {
        otRefMap.set(shiftId, updated.manualOvertimeMinutes);
      }
      shiftOvertimeOverridesRef.current.set(state.businessId, otRefMap);

      const breakRefMap =
        shiftBreakOverridesRef.current.get(state.businessId) ?? new Map<string, number>();
      if (updated.unpaidBreakMinutes === null || updated.unpaidBreakMinutes === undefined) {
        breakRefMap.delete(shiftId);
      } else {
        breakRefMap.set(shiftId, updated.unpaidBreakMinutes);
      }
      shiftBreakOverridesRef.current.set(state.businessId, breakRefMap);

      refresh();
    },
    [
      state.businessId,
      state.businessRole,
      state.attendanceLogs,
      state.timezone,
      state.attendancePolicy,
      refresh,
    ],
  );

  const setShiftOvertimeOverride = useCallback(
    async (input: { shiftId: string; manualOvertimeMinutes: number | null }) => {
      await updateAttendanceShift({
        shiftId: input.shiftId,
        manualOvertimeMinutes: input.manualOvertimeMinutes,
      });
    },
    [updateAttendanceShift],
  );

  const setPayslipPayAdjustment = useCallback(
    async (input: {
      staffId: string;
      startDate: string;
      endDate: string;
      overrideBasePay: number | null;
      addition: number | null;
      deduction: number | null;
      note?: string | null;
      saveAsRecurringDefault?: boolean;
    }) => {
      if (!state.businessId) return;
      if (!canAdjustPayslipPay(state.businessRole)) {
        throw new Error(
          "Only owners, admins, managers, HR, or accountants can adjust payslip pay.",
        );
      }
      const key = buildPayslipAdjustmentKey({
        staffId: input.staffId,
        startDate: input.startDate,
        endDate: input.endDate,
      });
      const normalized = normalizePayslipPeriodAdjustment({
        overrideBasePay: input.overrideBasePay,
        addition: input.addition,
        deduction: input.deduction,
        note: input.note ?? null,
        updatedAt: new Date().toISOString(),
      });
      const existingMember = state.staff.find((s) => s.id === input.staffId);
      const nextRecurring = input.saveAsRecurringDefault
        ? normalizeStaffRecurringPayConfig({
            defaultAddition: normalized.addition ?? existingMember?.defaultAddition ?? 0,
            defaultDeduction: normalized.deduction ?? existingMember?.defaultDeduction ?? 0,
            defaultAdjustmentNote:
              normalized.note !== null
                ? normalized.note
                : (existingMember?.defaultAdjustmentNote ?? null),
          })
        : null;

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextAdjustments = { ...(curShop.payslipAdjustments ?? {}) };
        if (isPayslipPeriodAdjustmentEmpty(normalized)) {
          delete nextAdjustments[key];
        } else {
          nextAdjustments[key] = normalized;
        }
        const nextStaff = nextRecurring
          ? (curShop.staff ?? []).map((st) =>
              st.id === input.staffId
                ? {
                    ...st,
                    ...nextRecurring,
                  }
                : st,
            )
          : curShop.staff;
        updateLocalPreviewShop({
          payslipAdjustments: nextAdjustments,
          ...(nextStaff ? { staff: nextStaff } : {}),
        });
        refresh();
        return;
      }

      const { data: currentSet, error: setErr } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not load business settings."));
      }
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const currentAdjustments =
        currentExtra.payslip_adjustments && typeof currentExtra.payslip_adjustments === "object"
          ? { ...(currentExtra.payslip_adjustments as Record<string, unknown>) }
          : {};
      if (isPayslipPeriodAdjustmentEmpty(normalized)) {
        delete currentAdjustments[key];
      } else {
        currentAdjustments[key] = normalized;
      }

      const currentPayDefaults =
        currentExtra.staff_pay_defaults && typeof currentExtra.staff_pay_defaults === "object"
          ? { ...(currentExtra.staff_pay_defaults as Record<string, unknown>) }
          : {};
      if (nextRecurring) {
        currentPayDefaults[input.staffId] = nextRecurring;
      }

      const { error: updateErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            payslip_adjustments: currentAdjustments,
            ...(nextRecurring ? { staff_pay_defaults: currentPayDefaults } : {}),
          },
        })
        .eq("business_id", state.businessId);
      if (updateErr) {
        throw new Error(extractErrorMessage(updateErr, "Could not save payslip pay adjustment."));
      }
      refresh();
    },
    [state.businessId, state.businessRole, state.staff, refresh],
  );

  const saveStaffStatutoryConfig = useCallback(
    async (staffId: string, config: Partial<StaffStatutoryConfig>) => {
      if (!state.businessId || !staffId) return;
      if (!canAdjustPayslipPay(state.businessRole)) {
        throw new Error(
          "Only owners, admins, managers, HR, or accountants can update statutory deductions.",
        );
      }
      const clean = normalizeStaffStatutoryConfig(config);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          statutoryConfigs: {
            ...(curShop.statutoryConfigs ?? {}),
            [staffId]: clean,
          },
        });
        refresh();
        return;
      }

      // Ensure a primary employment exists so employees added after the initial
      // payroll backfill can save statutory settings without a manual backfill step.
      const existingCtx = state.payrollContexts?.[staffId];
      let resolvedEmploymentId = existingCtx?.employment?.id ?? null;
      if (!resolvedEmploymentId) {
        const ensured = await ensurePrimaryEmploymentsForEmployees(db, {
          businessId: state.businessId,
          employeeIds: [staffId],
          legalName: state.shopName,
          countryCode: state.country,
          currencyCode: state.currencyCode,
        });
        resolvedEmploymentId = ensured.employmentIdByEmployeeId[staffId] ?? null;
      }

      // Dual-write: persist to public.payroll_profiles and mirror to legacy JSON
      // so rolling back from SHADOW/PACK to LEGACY never reads stale config.
      await savePayrollProfile({
        client: db,
        businessId: state.businessId,
        employeeId: staffId,
        employmentId: resolvedEmploymentId,
        config: clean,
        dualWriteLegacyJson: true,
      });
      refresh();
    },
    [
      state.businessId,
      state.businessRole,
      state.payrollContexts,
      state.shopName,
      state.country,
      state.currencyCode,
      refresh,
    ],
  );

  const bulkSaveStaffStatutoryConfigs = useCallback(
    async (staffIds: string[], patch: Partial<StaffStatutoryConfig>) => {
      if (!state.businessId || staffIds.length === 0) return;
      if (!canAdjustPayslipPay(state.businessRole)) {
        throw new Error(
          "Only owners, admins, managers, HR, or accountants can update statutory deductions.",
        );
      }
      const uniqueIds = Array.from(new Set(staffIds.filter(Boolean)));

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextConfigs = { ...(curShop.statutoryConfigs ?? {}) };
        for (const id of uniqueIds) {
          nextConfigs[id] = normalizeStaffStatutoryConfig({
            ...(nextConfigs[id] ?? {}),
            ...patch,
          });
        }
        updateLocalPreviewShop({ statutoryConfigs: nextConfigs });
        refresh();
        return;
      }

      // Ensure every targeted employee has a primary employment before bulk upsert.
      const missingEmploymentIds = uniqueIds.filter(
        (id) => !state.payrollContexts?.[id]?.employment?.id,
      );
      if (missingEmploymentIds.length > 0) {
        await ensurePrimaryEmploymentsForEmployees(db, {
          businessId: state.businessId,
          employeeIds: missingEmploymentIds,
          legalName: state.shopName,
          countryCode: state.country,
          currencyCode: state.currencyCode,
        });
      }

      // Dual-write: persist to public.payroll_profiles and mirror to legacy JSON
      // so rolling back from SHADOW/PACK to LEGACY never reads stale config.
      await bulkSavePayrollProfiles({
        client: db,
        businessId: state.businessId,
        employeeIds: uniqueIds,
        patch,
        existingContexts: state.payrollContexts,
        dualWriteLegacyJson: true,
      });
      refresh();
    },
    [
      state.businessId,
      state.businessRole,
      state.payrollContexts,
      state.shopName,
      state.country,
      state.currencyCode,
      refresh,
    ],
  );

  const confirmPayrollPayout = useCallback(
    async (input: {
      startDate: string;
      endDate: string;
      payoutDate: string;
      paymentMethod: PayrollPaymentMethod;
      walletAccountId?: string | null;
      walletAccountName?: string | null;
      entryMode: PayrollEntryMode;
      deductFromCashDrawer?: boolean;
      note?: string | null;
      items: PayrollPayoutItem[];
    }): Promise<PayrollPayoutRecord> => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      if (!canConfirmPayrollPayout(state.businessRole)) {
        throw new Error(
          "Only owners, admins, managers, HR, or accountants can confirm payroll payouts.",
        );
      }
      const startDate = input.startDate.trim();
      const endDate = input.endDate.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        throw new Error("Select a valid pay period start and end date.");
      }
      if (startDate > endDate) {
        throw new Error("Pay period start date cannot be after end date.");
      }
      const payoutDate = /^\d{4}-\d{2}-\d{2}$/.test(input.payoutDate.trim())
        ? input.payoutDate.trim()
        : toLocalIsoDate();

      const payableItems = input.items.filter((it) => Number(it.netPay) > 0);
      if (payableItems.length === 0) {
        throw new Error("Select at least one staff member with net pay greater than zero.");
      }

      const roundCents = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;
      const totalAmount = roundCents(payableItems.reduce((sum, it) => sum + it.netPay, 0));
      const cleanNote = input.note?.trim() ? input.note.trim().slice(0, 200) : null;
      const createdAtIso = new Date().toISOString();
      const payoutId = crypto.randomUUID();
      const shouldDeductCashDrawer =
        input.paymentMethod === "Cash" &&
        Boolean(input.deductFromCashDrawer) &&
        state.cashDrawerOpen;

      const resolvedPayoutWalletId =
        input.paymentMethod === "GCash" && input.walletAccountId?.trim()
          ? input.walletAccountId.trim()
          : null;
      const resolvedPayoutWalletName =
        input.paymentMethod === "GCash" && input.walletAccountName?.trim()
          ? input.walletAccountName.trim().slice(0, 80)
          : null;

      const expenseDrafts =
        input.entryMode === "per_staff"
          ? payableItems.map((it) => ({
              id: crypto.randomUUID(),
              title: buildPayrollExpenseTitle({
                entryMode: "per_staff",
                startDate,
                endDate,
                staffCount: 1,
                staffName: it.staffName,
              }),
              amount: roundCents(it.netPay),
              vendorName: it.staffName,
              note: buildPayrollExpenseNote({
                startDate,
                endDate,
                payoutDate,
                staffNames: [it.staffName],
                walletAccountName: resolvedPayoutWalletName,
                userNote: cleanNote,
              }),
            }))
          : [
              {
                id: crypto.randomUUID(),
                title: buildPayrollExpenseTitle({
                  entryMode: "combined",
                  startDate,
                  endDate,
                  staffCount: payableItems.length,
                }),
                amount: totalAmount,
                vendorName: `Staff payroll (${payableItems.length})`,
                note: buildPayrollExpenseNote({
                  startDate,
                  endDate,
                  payoutDate,
                  staffNames: payableItems.map((it) => it.staffName),
                  walletAccountName: resolvedPayoutWalletName,
                  userNote: cleanNote,
                }),
              },
            ];

      const payoutRecord: PayrollPayoutRecord = {
        id: payoutId,
        startDate,
        endDate,
        payoutDate,
        paymentMethod: input.paymentMethod,
        ...(resolvedPayoutWalletId ? { walletAccountId: resolvedPayoutWalletId } : {}),
        ...(resolvedPayoutWalletName ? { walletAccountName: resolvedPayoutWalletName } : {}),
        entryMode: input.entryMode,
        totalAmount,
        staffCount: payableItems.length,
        note: cleanNote,
        expenseIds: expenseDrafts.map((d) => d.id),
        createdAt: createdAtIso,
        createdBy: state.userEmail || null,
        cashDrawerDeducted: shouldDeductCashDrawer,
        cashDrawerAmount: shouldDeductCashDrawer ? totalAmount : 0,
        items: payableItems,
      };

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const newExpenseEntries: NonNullable<LocalPreviewShop["expenses"]> = expenseDrafts.map(
          (d) => ({
            id: d.id,
            title: d.title,
            category: "Payroll",
            amount: d.amount,
            paidWith: input.paymentMethod,
            expenseDate: payoutDate,
            date: formatShortDate(payoutDate),
            createdAt: createdAtIso,
            note: d.note,
            supplierId: null,
            supplierName: d.vendorName,
            netPayableAmount: d.amount,
          }),
        );
        const previewTz = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
        const previewTodayKey = dateInTimeZone(new Date(), previewTz);
        const samePreviewCashDay =
          !curShop.cashDrawerDate || curShop.cashDrawerDate === previewTodayKey;
        const baseRemovedToday = samePreviewCashDay ? Number(curShop.cashRemovedToday ?? 0) : 0;
        updateLocalPreviewShop({
          expenses: [...newExpenseEntries, ...(curShop.expenses ?? [])],
          payrollPayouts: [payoutRecord, ...(curShop.payrollPayouts ?? [])].slice(0, 250),
          ...(shouldDeductCashDrawer && curShop.cashDrawerOpen
            ? {
                cashAddedToday: samePreviewCashDay ? Number(curShop.cashAddedToday ?? 0) : 0,
                cashRemovedToday: roundCents(baseRemovedToday + totalAmount),
                cashDrawerDate: previewTodayKey,
              }
            : {}),
        });
        refresh();
        return payoutRecord;
      }

      const dbMethod =
        input.paymentMethod === "GCash"
          ? "digital_wallet"
          : input.paymentMethod === "Credit card"
            ? "card"
            : input.paymentMethod === "Bank"
              ? "bank_transfer"
              : "cash";

      const baseRows = expenseDrafts.map((draft) => ({
        id: draft.id,
        business_id: state.businessId!,
        description: draft.title,
        category: "Payroll",
        amount: draft.amount,
        payment_method: dbMethod,
        expense_date: payoutDate,
        created_by: state.userId,
        status: "recorded",
      }));
      const extendedRows = expenseDrafts.map((draft, idx) => ({
        ...baseRows[idx]!,
        vendor: draft.vendorName,
        net_payable_amount: draft.amount,
      }));

      let { error: expErr } = await db.from("expenses").insert(extendedRows);
      if (expErr && (expErr.code === "42703" || /column/i.test(expErr.message))) {
        const retry = await db.from("expenses").insert(baseRows);
        expErr = retry.error;
      }
      if (expErr) {
        throw new Error(extractErrorMessage(expErr, "Could not record payroll cashflow entry."));
      }

      const { data: currentSet, error: setErr } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (setErr) {
        await db
          .from("expenses")
          .delete()
          .in(
            "id",
            expenseDrafts.map((d) => d.id),
          )
          .eq("business_id", state.businessId)
          .then(
            () => undefined,
            () => undefined,
          );
        throw new Error(extractErrorMessage(setErr, "Could not load business settings."));
      }
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const existingPayouts = Array.isArray(currentExtra.payroll_payouts)
        ? currentExtra.payroll_payouts
        : [];
      const nextPayouts = [payoutRecord, ...existingPayouts].slice(0, 250);

      const { error: updateErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            payroll_payouts: nextPayouts,
          },
        })
        .eq("business_id", state.businessId);
      if (updateErr) {
        await db
          .from("expenses")
          .delete()
          .in(
            "id",
            expenseDrafts.map((d) => d.id),
          )
          .eq("business_id", state.businessId)
          .then(
            () => undefined,
            () => undefined,
          );
        throw new Error(extractErrorMessage(updateErr, "Could not save payroll payout history."));
      }

      // Best-effort insert into native payroll table (may be restricted for some roles via RLS)
      try {
        await db.from("payroll").insert(
          payableItems.map((it) => ({
            business_id: state.businessId!,
            employee_id: it.staffId,
            period_start: startDate,
            period_end: endDate,
            basic_pay: it.effectiveBasePay,
            overtime_pay: it.overtimePay,
            allowances: it.additionAmount,
            deductions: it.deductionAmount,
            net_pay: it.netPay,
            status: "paid",
          })),
        );
      } catch {
        // Non-fatal; canonical payout log and cashflow expense are saved above
      }

      if (shouldDeductCashDrawer) {
        const { error: cashErr } = await db.from("cash_transactions").insert({
          business_id: state.businessId,
          type: "cash_out",
          amount: totalAmount,
          description: `Payroll payout (${formatDateRangeLabel(startDate, endDate)})`,
          transaction_date: dateInTimeZone(new Date(), state.timezone || DEFAULT_BUSINESS_TIMEZONE),
          created_by: state.userId,
        });
        if (cashErr) {
          throw new Error(
            extractErrorMessage(
              cashErr,
              "Payroll payout saved, but cash register deduction could not be recorded.",
            ),
          );
        }
      }

      refresh();
      return payoutRecord;
    },
    [
      state.businessId,
      state.businessRole,
      state.userId,
      state.userEmail,
      state.timezone,
      state.cashDrawerOpen,
      refresh,
    ],
  );

  const voidPayrollPayout = useCallback(
    async (payoutId: string): Promise<PayrollPayoutRecord> => {
      if (!state.businessId) {
        throw new Error("No active business selected.");
      }
      if (!canConfirmPayrollPayout(state.businessRole)) {
        throw new Error(
          "Only owners, admins, managers, HR, or accountants can void payroll payouts.",
        );
      }
      const cleanId = payoutId.trim();
      if (!cleanId) {
        throw new Error("Missing payroll payout identifier.");
      }

      const roundCents = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;
      const activeTz = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
      const shopToday = dateInTimeZone(new Date(), activeTz);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existingList = (curShop.payrollPayouts ?? [])
          .map((row) => normalizePayrollPayoutRecord(row))
          .filter((row): row is PayrollPayoutRecord => Boolean(row));
        const target = existingList.find((row) => row.id === cleanId);
        if (!target) {
          throw new Error("Payroll payout record not found or already voided.");
        }
        const expenseIdSet = new Set(target.expenseIds);
        const nextExpenses = (curShop.expenses ?? []).filter((e) => !expenseIdSet.has(e.id));
        const nextPayouts = existingList.filter((row) => row.id !== cleanId);
        const paidSameDay =
          target.payoutDate === shopToday || isoDateKey(target.createdAt, activeTz) === shopToday;
        const samePreviewCashDay = !curShop.cashDrawerDate || curShop.cashDrawerDate === shopToday;
        const shouldRestoreCash =
          Boolean(curShop.cashDrawerOpen) &&
          Boolean(target.cashDrawerDeducted) &&
          Number(target.cashDrawerAmount ?? 0) > 0 &&
          paidSameDay &&
          samePreviewCashDay;

        updateLocalPreviewShop({
          expenses: nextExpenses,
          payrollPayouts: nextPayouts,
          ...(shouldRestoreCash
            ? {
                cashRemovedToday: roundCents(
                  Math.max(
                    0,
                    Number(curShop.cashRemovedToday ?? 0) - Number(target.cashDrawerAmount ?? 0),
                  ),
                ),
                cashDrawerDate: shopToday,
              }
            : {}),
        });
        refresh();
        return target;
      }

      const { data: currentSet, error: setErr } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not load business settings."));
      }
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const rawExisting = Array.isArray(currentExtra.payroll_payouts)
        ? currentExtra.payroll_payouts
        : [];
      const existingNormalized = rawExisting
        .map((row) => normalizePayrollPayoutRecord(row))
        .filter((row): row is PayrollPayoutRecord => Boolean(row));
      const target = existingNormalized.find((row) => row.id === cleanId);
      if (!target) {
        throw new Error("Payroll payout record not found or already voided.");
      }

      if (target.expenseIds.length > 0) {
        const { error: delExpErr } = await db
          .from("expenses")
          .delete()
          .in("id", target.expenseIds)
          .eq("business_id", state.businessId);
        if (delExpErr) {
          throw new Error(
            extractErrorMessage(delExpErr, "Could not remove linked payroll expense entries."),
          );
        }
      }

      const nextPayouts = existingNormalized.filter((row) => row.id !== cleanId);
      const { error: updateErr } = await db
        .from("business_settings")
        .update({
          extra: {
            ...currentExtra,
            payroll_payouts: nextPayouts,
          },
        })
        .eq("business_id", state.businessId);
      if (updateErr) {
        throw new Error(extractErrorMessage(updateErr, "Could not update payroll payout history."));
      }

      // Best-effort cleanup in native payroll table
      try {
        const staffIds = target.items.map((it) => it.staffId).filter(Boolean);
        if (staffIds.length > 0) {
          await db
            .from("payroll")
            .delete()
            .eq("business_id", state.businessId)
            .eq("period_start", target.startDate)
            .eq("period_end", target.endDate)
            .in("employee_id", staffIds);
        }
      } catch {
        // Non-fatal if RLS prevents direct delete on payroll table
      }

      const utcToday = new Date().toISOString().slice(0, 10);
      const paidSameDay =
        target.payoutDate === shopToday ||
        isoDateKey(target.createdAt, activeTz) === shopToday ||
        target.createdAt.slice(0, 10) === utcToday;
      if (
        state.cashDrawerOpen &&
        target.cashDrawerDeducted &&
        Number(target.cashDrawerAmount ?? 0) > 0 &&
        paidSameDay
      ) {
        try {
          await db.from("cash_transactions").insert({
            business_id: state.businessId,
            type: "cash_in",
            amount: roundCents(Number(target.cashDrawerAmount)),
            description: `Void payroll payout (${formatDateRangeLabel(target.startDate, target.endDate)})`,
            transaction_date: shopToday,
            created_by: state.userId,
          });
        } catch {
          // Non-fatal
        }
      }

      refresh();
      return target;
    },
    [
      state.businessId,
      state.businessRole,
      state.userId,
      state.cashDrawerOpen,
      state.timezone,
      refresh,
    ],
  );

  const fetchAttendanceHistory = useCallback(
    async (input: {
      startDate: string;
      endDate: string;
      employeeId?: string | null;
    }): Promise<AttendanceShiftRecord[]> => {
      const startDate = input.startDate.trim();
      const endDate = input.endDate.trim();
      if (!startDate || !endDate || !state.businessId) return [];

      const filterByRangeAndStaff = (rows: readonly AttendanceShiftRecord[]) =>
        rows
          .filter((row) => {
            if (!row.workDate) return false;
            if (row.workDate < startDate || row.workDate > endDate) return false;
            if (input.employeeId && input.employeeId !== "all") {
              return row.employeeId === input.employeeId;
            }
            return true;
          })
          .sort((a, b) => {
            const byDate = b.workDate.localeCompare(a.workDate);
            if (byDate !== 0) return byDate;
            return (b.timeIn ?? "").localeCompare(a.timeIn ?? "");
          });

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const previewRows = (curShop.attendanceLogs ?? []) as AttendanceShiftRecord[];
        return filterByRangeAndStaff(previewRows);
      }

      let overrideMap = shiftOvertimeOverridesRef.current.get(state.businessId);
      let breakMap = shiftBreakOverridesRef.current.get(state.businessId);
      if (!overrideMap || !breakMap) {
        const { data: settingsData } = await db
          .from("business_settings")
          .select("extra")
          .eq("business_id", state.businessId)
          .maybeSingle();
        const extraData = (settingsData?.extra as Record<string, any>) ?? {};
        const rawOverrides =
          extraData.shift_overtime_overrides &&
          typeof extraData.shift_overtime_overrides === "object"
            ? (extraData.shift_overtime_overrides as Record<string, unknown>)
            : {};
        overrideMap = new Map<string, number>();
        for (const [sid, mins] of Object.entries(rawOverrides)) {
          const num = Number(mins);
          if (sid && Number.isFinite(num) && num >= 0) {
            overrideMap.set(sid, Math.floor(num));
          }
        }
        shiftOvertimeOverridesRef.current.set(state.businessId, overrideMap);

        const rawBreaks =
          extraData.shift_break_overrides && typeof extraData.shift_break_overrides === "object"
            ? (extraData.shift_break_overrides as Record<string, unknown>)
            : {};
        breakMap = new Map<string, number>();
        for (const [sid, mins] of Object.entries(rawBreaks)) {
          const num = Number(mins);
          if (sid && Number.isFinite(num) && num >= 0) {
            breakMap.set(sid, Math.min(240, Math.floor(num)));
          }
        }
        shiftBreakOverridesRef.current.set(state.businessId, breakMap);
      }

      let query = db
        .from("attendance")
        .select("*")
        .eq("business_id", state.businessId)
        .gte("work_date", startDate)
        .lte("work_date", endDate)
        .order("work_date", { ascending: false })
        .order("time_in", { ascending: false })
        .limit(2000);

      if (input.employeeId && input.employeeId !== "all") {
        query = query.eq("employee_id", input.employeeId);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not load attendance history."));
      }

      const mapped: AttendanceShiftRecord[] = ((data ?? []) as Row[]).map((a) => {
        const shiftId = String(a.id);
        const manualOverride = overrideMap.get(shiftId);
        const manualBreak = breakMap.get(shiftId);
        return {
          id: shiftId,
          employeeId: String(a.employee_id),
          workDate: String(a.work_date ?? ""),
          timeIn: a.time_in ? String(a.time_in) : null,
          timeOut: a.time_out ? String(a.time_out) : null,
          status: String(a.status ?? "present"),
          notes: a.notes ? String(a.notes) : null,
          overtimeHours: Number(a.overtime_hours ?? 0),
          manualOvertimeMinutes: manualOverride !== undefined ? manualOverride : null,
          unpaidBreakMinutes: manualBreak !== undefined ? manualBreak : null,
        };
      });
      return filterByRangeAndStaff(mapped);
    },
    [state.businessId],
  );

  const openRegister = useCallback(
    async (openingCash: number) => {
      if (!state.businessId) return;
      if (!hasConfiguredSupabaseEnv()) {
        updateLocalPreviewShop({
          cashDrawerOpen: true,
          openingCash,
          ...({ cashDrawerOpenedAt: new Date().toISOString() } as Record<string, unknown>),
        });
        refresh();
        return;
      }
      const id = crypto.randomUUID();
      const openedAt = new Date().toISOString();
      const queueOpenRegister = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "register_open",
          title: "Open register",
          summary: `Opening cash ${openingCash.toFixed(2)}`,
          payload: { id, name: "Main till", openingCash, openedAt },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueOpenRegister();
        return;
      }
      try {
        await withOfflineTimeout(
          (async () => {
            const registerLocationId = await resolveConcreteWarehouseId(
              state.businessId!,
              state.activeWarehouseId ?? state.defaultWarehouseId,
            );
            const { error } = await db.from("cash_registers").insert({
              id,
              business_id: state.businessId,
              location_id: registerLocationId,
              name: "Main till",
              opening_cash: openingCash,
              opened_at: openedAt,
              status: "open",
              assigned_user: state.userId,
              created_by: state.userId,
            });
            if (error) throw error;
            await db
              .from("business_settings")
              .update({ enable_cash_register: true })
              .eq("business_id", state.businessId)
              .then(
                () => undefined,
                () => undefined,
              );
          })(),
          6500,
          "Open register timed out",
        );
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueOpenRegister();
          return;
        }
        throw err;
      }
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const updateRegisterMetadata = useCallback(
    async (input: {
      registerId: string;
      machineIdNo?: string | null;
      serialNumber?: string | null;
      posPtuNo?: string | null;
    }) => {
      if (!state.businessId || !input.registerId) return;
      const clean = (val?: string | null) => {
        const t = (val ?? "").trim();
        return t ? t : null;
      };
      const machineIdNo = clean(input.machineIdNo);
      const serialNumber = clean(input.serialNumber);
      const posPtuNo = clean(input.posPtuNo);

      if (!hasConfiguredSupabaseEnv()) {
        updateLocalPreviewShop({
          ...({
            previewRegisterMeta: { machineIdNo, serialNumber, posPtuNo },
          } as Record<string, unknown>),
        });
        refresh();
        return;
      }

      const { error } = await db
        .from("cash_registers")
        .update({
          machine_id_no: machineIdNo,
          serial_number: serialNumber,
          pos_ptu_no: posPtuNo,
        })
        .eq("id", input.registerId)
        .eq("business_id", state.businessId);
      if (error) {
        if (isMissingZReadingRegisterColumnError(error)) {
          throw new Error(REGISTER_OVERRIDE_MIGRATION_MESSAGE);
        }
        throw error;
      }
      refresh();
    },
    [state.businessId, refresh],
  );

  const addCashTransaction = useCallback(
    async (type: "cash_in" | "cash_out", amount: number, note: string) => {
      if (!state.businessId) return;
      const transactionDate = dateInTimeZone(
        new Date(),
        state.timezone || DEFAULT_BUSINESS_TIMEZONE,
      );
      if (!hasConfiguredSupabaseEnv()) {
        const cur = loadLocalPreviewShop();
        const sameDay = !cur.cashDrawerDate || cur.cashDrawerDate === transactionDate;
        const prevAdded = sameDay ? Number(cur.cashAddedToday ?? 0) : 0;
        const prevRemoved = sameDay ? Number(cur.cashRemovedToday ?? 0) : 0;
        updateLocalPreviewShop({
          cashDrawerDate: transactionDate,
          cashAddedToday: type === "cash_in" ? prevAdded + amount : prevAdded,
          cashRemovedToday: type === "cash_out" ? prevRemoved + amount : prevRemoved,
        });
        refresh();
        return;
      }
      const id = crypto.randomUUID();
      const cleanNote = note.trim();
      const queueCashTxn = async () => {
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "cash_txn",
          title: type === "cash_in" ? "Cash added" : "Cash removed",
          summary: cleanNote ? `${amount.toFixed(2)} · ${cleanNote}` : `${amount.toFixed(2)}`,
          payload: { id, type, amount, note: cleanNote, transactionDate },
        });
        await reloadOfflineQueues();
      };
      if (!isNavigatorOnline()) {
        await queueCashTxn();
        return;
      }
      try {
        const { error } = await withOfflineTimeout(
          Promise.resolve(
            db.from("cash_transactions").insert({
              id,
              business_id: state.businessId,
              type,
              amount,
              description: cleanNote,
              transaction_date: transactionDate,
              created_by: state.userId,
            }),
          ),
          6500,
          "Cash transaction timed out",
        );
        if (error) throw error;
        refresh();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          await queueCashTxn();
          return;
        }
        throw err;
      }
    },
    [state.businessId, state.timezone, state.userId, refresh, reloadOfflineQueues],
  );

  const logReadingAudit = useCallback(
    async (input: {
      action: "PRINT" | "REPRINT" | "EXPORT";
      module: string;
      recordId: string;
      details?: Record<string, unknown>;
    }) => {
      if (!state.businessId || !hasConfiguredSupabaseEnv()) return;
      try {
        if (input.action === "EXPORT") {
          await logDocumentEvent(
            state.businessId,
            "EXPORT",
            input.module,
            input.recordId,
            input.details,
          );
        } else {
          await logPrintEvent(state.businessId, input.module, input.recordId, input.details);
        }
      } catch {
        // Do not block browser print/export if audit RPC is temporarily unavailable
      }
    },
    [state.businessId],
  );

  const generateXReading = useCallback(
    async (input?: {
      registerId?: string | null;
      businessDate?: string;
    }): Promise<XReadingRecord> => {
      if (!state.businessId) {
        throw new Error("Select a business first.");
      }
      const businessDate = input?.businessDate || toBusinessDateStr(new Date(), state.timezone);
      const targetRegisterId =
        input?.registerId !== undefined ? input.registerId : state.activeRegisterId;
      const targetReg = state.cashRegisters.find((r) => r.id === targetRegisterId);
      const registerName = targetReg?.name || (targetRegisterId ? "Register" : "All registers");
      const nowIso = new Date().toISOString();

      const priorXToday = state.xReadings
        .filter(
          (x) =>
            x.readingDate === businessDate &&
            (!targetRegisterId || !x.registerId || x.registerId === targetRegisterId),
        )
        .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];

      const periodStart =
        priorXToday?.periodEnd ?? targetReg?.openedAt ?? `${businessDate}T00:00:00.000Z`;

      const gtSummary = computeAccumulatingGrandTotalSummary({
        lastGrandTotal: state.lastGrandTotal,
        sales: state.sales,
        zReadings: state.zReadings,
        businessDate,
        registerId: targetRegisterId,
        timeZone: state.timezone,
      });

      const shiftSales = state.sales.filter((s) => {
        const sDate = toBusinessDateStr(s.createdAt, state.timezone);
        if (sDate !== businessDate) return false;
        if (targetRegisterId && s.registerId && s.registerId !== targetRegisterId) return false;
        return s.createdAt >= periodStart;
      });

      const { cashSales, cashRefunds } = computeCashDrawerTotalsFromSales(shiftSales);
      const expectedCash = computeExpectedDrawerCash({
        openingCash: state.openingCash,
        cashSales,
        cashAdded: state.cashAddedToday,
        cashRemoved: state.cashRemovedToday,
        cashRefunds,
      });

      const buildFallbackXRecord = (): XReadingRecord => {
        const nextXNumber =
          state.xReadings
            .filter((x) =>
              !targetRegisterId ? true : !x.registerId || x.registerId === targetRegisterId,
            )
            .reduce((max, x) => Math.max(max, x.xNumber), 0) + 1;

        const preview = buildReadingPreviewFromSales({
          kind: "x",
          readingDate: businessDate,
          periodStart,
          periodEnd: nowIso,
          nextCounter: nextXNumber,
          beginningGrandTotal: gtSummary.dayOpeningGrandTotal,
          registerId: targetRegisterId ?? null,
          registerName,
          generatedBy: state.userName || state.userEmail || "Staff",
          sales: shiftSales,
          openingCash: state.openingCash,
          cashAdded: state.cashAddedToday,
          cashRemoved: state.cashRemovedToday,
          vatRegistered: state.vatRegistered,
        });

        return {
          id: crypto.randomUUID(),
          xNumber: preview.counter,
          readingDate: businessDate,
          registerId: preview.registerId,
          registerName: preview.registerName,
          periodStart,
          periodEnd: nowIso,
          beginningInvoice: preview.beginningInvoice,
          endingInvoice: preview.endingInvoice,
          transactionCount: preview.transactionCount,
          beginningGrandTotal: preview.beginningGrandTotal,
          endingGrandTotal: Math.max(preview.endingGrandTotal, gtSummary.currentGrandTotal),
          grossSales: preview.grossSales,
          vatableSales: preview.vatableSales,
          vatAmount: preview.vatAmount,
          vatExemptSales: preview.vatExemptSales,
          zeroRatedSales: preview.zeroRatedSales,
          nonVatSales: preview.nonVatSales,
          discounts: preview.discounts,
          statutoryDiscounts: preview.statutoryDiscounts,
          voids: preview.voids,
          voidCount: preview.voidCount,
          refunds: preview.refunds,
          netSales: preview.netSales,
          paymentTotals: preview.paymentTotals,
          openingCash: preview.openingCash,
          cashSales: preview.cashSales,
          cashAdded: preview.cashAdded,
          cashRemoved: preview.cashRemoved,
          cashRefunds: preview.cashRefunds,
          expectedCash: preview.expectedCash,
          generatedByName: preview.generatedBy,
          createdAt: nowIso,
        };
      };

      const queueOfflineXReading = async () => {
        const createdRecord = buildFallbackXRecord();
        await enqueueOfflineMutation({
          businessId: state.businessId!,
          kind: "x_reading_create",
          title: `X-Reading #${createdRecord.xNumber}`,
          summary: `${createdRecord.registerName} · ${createdRecord.transactionCount} sales`,
          payload: {
            record: createdRecord,
            businessDate,
            registerId: targetRegisterId ?? null,
            periodStart,
            openingCash: state.openingCash,
            cashAdded: state.cashAddedToday,
            cashRemoved: state.cashRemovedToday,
            expectedCash,
            generatedByName: state.userName || state.userEmail || "Staff",
          },
        });
        await reloadOfflineQueues();
        return createdRecord;
      };

      if (hasConfiguredSupabaseEnv()) {
        if (!isNavigatorOnline()) {
          return queueOfflineXReading();
        }
        try {
          const { data: rpcData, error: rpcError } = await withOfflineTimeout(
            Promise.resolve(
              db.rpc(POS_READING_RPCS.generateXReading, {
                _business_id: state.businessId,
                _date: businessDate,
                _register_id: targetRegisterId ?? null,
                _since: periodStart,
                _opening_cash: state.openingCash,
                _cash_added: state.cashAddedToday,
                _cash_removed: state.cashRemovedToday,
                _expected_cash: expectedCash,
                _generated_by_name: state.userName || state.userEmail || "Staff",
              }),
            ),
            6500,
            "Generate X-Reading timed out",
          );

          if (!rpcError && rpcData) {
            const xRow = rpcData as Row;
            const record: XReadingRecord = {
              id: String(xRow.id),
              xNumber: Number(xRow.x_number ?? 1),
              readingDate: String(xRow.reading_date ?? businessDate),
              registerId: xRow.register_id ? String(xRow.register_id) : (targetRegisterId ?? null),
              registerName,
              periodStart: String(xRow.period_start ?? periodStart),
              periodEnd: String(xRow.period_end ?? nowIso),
              beginningInvoice: xRow.beginning_invoice ? String(xRow.beginning_invoice) : null,
              endingInvoice: xRow.ending_invoice ? String(xRow.ending_invoice) : null,
              transactionCount: Number(xRow.transaction_count ?? 0),
              beginningGrandTotal: Number(
                xRow.beginning_grand_total ?? gtSummary.currentGrandTotal,
              ),
              endingGrandTotal: Number(xRow.ending_grand_total ?? gtSummary.currentGrandTotal),
              grossSales: Number(xRow.gross_sales ?? 0),
              vatableSales: Number(xRow.vatable_sales ?? 0),
              vatAmount: Number(xRow.vat_amount ?? 0),
              vatExemptSales: Number(xRow.vat_exempt_sales ?? 0),
              zeroRatedSales: Number(xRow.zero_rated_sales ?? 0),
              nonVatSales: Number(xRow.non_vat_sales ?? 0),
              discounts: Number(xRow.discounts ?? 0),
              statutoryDiscounts: parseNumericRecord(xRow.statutory_discounts),
              voids: Number(xRow.voids ?? 0),
              voidCount: Number(xRow.void_count ?? 0),
              refunds: Number(xRow.refunds ?? 0),
              netSales: Number(xRow.net_sales ?? 0),
              paymentTotals: parseNumericRecord(xRow.payment_totals),
              openingCash: Number(xRow.opening_cash ?? state.openingCash),
              cashSales: xRow.cash_sales != null ? Number(xRow.cash_sales) : cashSales,
              cashAdded: Number(xRow.cash_added ?? state.cashAddedToday),
              cashRemoved: Number(xRow.cash_removed ?? state.cashRemovedToday),
              cashRefunds: xRow.cash_refunds != null ? Number(xRow.cash_refunds) : cashRefunds,
              expectedCash: Number(xRow.expected_cash ?? expectedCash),
              generatedByName:
                (typeof xRow.generated_by_name === "string" && xRow.generated_by_name.trim()) ||
                state.userName ||
                "Staff",
              createdAt: String(xRow.created_at ?? nowIso),
            };
            refresh();
            return record;
          }
          if (rpcError && !isMissingReadingBackendError(rpcError)) {
            if (isLikelyOfflineError(rpcError)) {
              return queueOfflineXReading();
            }
            throw rpcError;
          }
        } catch (err) {
          if (isLikelyOfflineError(err)) {
            return queueOfflineXReading();
          }
          throw err;
        }
      }

      // Fallback (unmigrated DB or local preview): compute immutable X-Reading snapshot without resetting
      const createdRecord = buildFallbackXRecord();

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        updateLocalPreviewShop({
          xReadings: [createdRecord, ...(curShop.xReadings ?? [])],
        });
      } else {
        try {
          await withOfflineTimeout(
            (async () => {
              const { data: bsRow } = await db
                .from("business_settings")
                .select("extra")
                .eq("business_id", state.businessId)
                .maybeSingle();
              const curExtra = ((bsRow?.extra ?? {}) as Record<string, any>) ?? {};
              const prevList = Array.isArray(curExtra.x_readings_fallback)
                ? (curExtra.x_readings_fallback as XReadingRecord[])
                : [];
              await db.from("business_settings").upsert(
                {
                  business_id: state.businessId,
                  extra: { ...curExtra, x_readings_fallback: [createdRecord, ...prevList] },
                },
                { onConflict: "business_id" },
              );
            })(),
            6500,
            "Save X-Reading fallback timed out",
          );
        } catch (err) {
          if (isLikelyOfflineError(err)) {
            await enqueueOfflineMutation({
              businessId: state.businessId,
              kind: "x_reading_create",
              title: `X-Reading #${createdRecord.xNumber}`,
              summary: `${createdRecord.registerName} · ${createdRecord.transactionCount} sales`,
              payload: {
                record: createdRecord,
                businessDate,
                registerId: targetRegisterId ?? null,
                periodStart,
                openingCash: state.openingCash,
                cashAdded: state.cashAddedToday,
                cashRemoved: state.cashRemovedToday,
                expectedCash,
                generatedByName: state.userName || state.userEmail || "Staff",
              },
            });
            await reloadOfflineQueues();
            return createdRecord;
          }
          throw err;
        }
      }

      refresh();
      return createdRecord;
    },
    [
      state.businessId,
      state.timezone,
      state.activeRegisterId,
      state.cashRegisters,
      state.xReadings,
      state.zReadings,
      state.lastGrandTotal,
      state.sales,
      state.openingCash,
      state.cashAddedToday,
      state.cashRemovedToday,
      state.vatRegistered,
      state.userName,
      state.userEmail,
      refresh,
      reloadOfflineQueues,
    ],
  );

  const closeDay = useCallback(
    async (
      actualCash: number,
      reason: string,
      options?: { registerId?: string | null; businessDate?: string },
    ): Promise<ZReadingSummary | void> => {
      if (!state.businessId) return;
      const businessDate = options?.businessDate || toBusinessDateStr(new Date(), state.timezone);
      const targetRegisterId =
        options?.registerId !== undefined ? options.registerId : state.activeRegisterId;

      const targetRegister = targetRegisterId
        ? (state.cashRegisters.find((r) => r.id === targetRegisterId) ?? null)
        : null;

      if (
        hasZReadingForDayAndRegister(
          state.zReadings,
          businessDate,
          targetRegisterId,
          targetRegister,
        )
      ) {
        throw new Error(
          targetRegisterId
            ? "This day is already closed for this register. Open a new shift before closing again."
            : "A locked Z-Reading has already been generated for all registers on this business day.",
        );
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const todaysSales = state.sales.filter(
          (s) =>
            toBusinessDateStr(s.createdAt, state.timezone) === businessDate &&
            (!targetRegisterId || !s.registerId || s.registerId === targetRegisterId),
        );
        const gtSummary = computeAccumulatingGrandTotalSummary({
          lastGrandTotal: state.lastGrandTotal,
          sales: state.sales,
          zReadings: state.zReadings,
          businessDate,
          registerId: targetRegisterId,
          timeZone: state.timezone,
        });
        const nextZNumber = getNextZReadingNumber(state.zReadings, targetRegisterId);
        const preview = buildReadingPreviewFromSales({
          kind: "z",
          readingDate: businessDate,
          periodStart: `${businessDate}T00:00:00.000Z`,
          periodEnd: new Date().toISOString(),
          nextCounter: nextZNumber,
          beginningGrandTotal: gtSummary.dayOpeningGrandTotal,
          registerId: targetRegisterId ?? null,
          registerName: targetRegister?.name || "Main till",
          generatedBy: state.userName || "Manager",
          sales: todaysSales,
          openingCash: state.openingCash,
          cashAdded: state.cashAddedToday,
          cashRemoved: state.cashRemovedToday,
          vatRegistered: state.vatRegistered,
          countedCash: actualCash,
        });

        const zRecord: ZReadingSummary = {
          id: crypto.randomUUID(),
          zNumber: preview.counter,
          resetCounter: 0,
          readingDate: businessDate,
          registerId: preview.registerId,
          registerName: preview.registerName,
          beginningInvoice: preview.beginningInvoice,
          endingInvoice: preview.endingInvoice,
          transactionCount: preview.transactionCount,
          beginningGrandTotal: preview.beginningGrandTotal,
          endingGrandTotal: Math.max(preview.endingGrandTotal, gtSummary.currentGrandTotal),
          grossSales: preview.grossSales,
          vatableSales: preview.vatableSales,
          vatAmount: preview.vatAmount,
          vatExemptSales: preview.vatExemptSales,
          zeroRatedSales: preview.zeroRatedSales,
          nonVatSales: preview.nonVatSales,
          discounts: preview.discounts,
          statutoryDiscounts: preview.statutoryDiscounts,
          voids: preview.voids,
          voidCount: preview.voidCount,
          refunds: preview.refunds,
          netSales: preview.netSales,
          paymentTotals: preview.paymentTotals,
          openingCash: preview.openingCash,
          cashSales: preview.cashSales,
          cashAdded: preview.cashAdded,
          cashRemoved: preview.cashRemoved,
          cashRefunds: preview.cashRefunds,
          expectedCash: preview.expectedCash,
          countedCash: actualCash,
          cashVariance: preview.cashVariance,
          generatedByName: preview.generatedBy,
          createdAt: new Date().toISOString(),
        };
        updateLocalPreviewShop({
          zReadings: [zRecord, ...(curShop.zReadings ?? [])],
          lastGrandTotal: zRecord.endingGrandTotal,
          cashDrawerOpen: false,
          cashDrawerDate: businessDate,
          openingCash: 0,
          cashAddedToday: 0,
          cashRemovedToday: 0,
        });
        refresh();
        return zRecord;
      }

      let zRes = await callRpc("close_day_z", {
        _business_id: state.businessId,
        _date: businessDate,
        _register_id: targetRegisterId ?? undefined,
        _counted_cash: actualCash,
      });
      if (zRes.error && isMissingReadingBackendError(zRes.error)) {
        zRes = await callRpc("close_day_z", {
          _business_id: state.businessId,
          _date: businessDate,
          _register_id: targetRegisterId ?? undefined,
        });
      }
      const { data: zId, error: zError } = zRes;
      if (zError) throw zError;

      if (targetRegisterId && targetRegisterId === state.activeRegisterId) {
        const { error: regError } = await callRpc("close_register", {
          _register_id: targetRegisterId,
          _actual: actualCash,
          _reason: reason || "End of day close",
        });
        if (regError) throw regError;
      }

      let createdZ: ZReadingSummary | undefined;
      if (zId) {
        const { data: zRow } = await db
          .from("z_readings")
          .select("*")
          .eq("id", String(zId))
          .maybeSingle();
        if (zRow) {
          createdZ = {
            id: String(zRow.id),
            zNumber: Number(zRow.z_number ?? 1),
            resetCounter: Number(zRow.reset_counter ?? 0),
            readingDate: String(zRow.reading_date),
            registerId: zRow.register_id ? String(zRow.register_id) : null,
            registerName:
              state.cashRegisters.find((r) => r.id === zRow.register_id)?.name || "Main till",
            beginningInvoice: zRow.beginning_invoice ? String(zRow.beginning_invoice) : null,
            endingInvoice: zRow.ending_invoice ? String(zRow.ending_invoice) : null,
            transactionCount: Number(zRow.transaction_count ?? 0),
            beginningGrandTotal: Number(zRow.beginning_grand_total ?? 0),
            endingGrandTotal: Number(zRow.ending_grand_total ?? 0),
            grossSales: Number(zRow.gross_sales ?? 0),
            vatableSales: Number(zRow.vatable_sales ?? 0),
            vatAmount: Number(zRow.vat_amount ?? 0),
            vatExemptSales: Number(zRow.vat_exempt_sales ?? 0),
            zeroRatedSales: Number(zRow.zero_rated_sales ?? 0),
            nonVatSales: Number(zRow.non_vat_sales ?? 0),
            discounts: Number(zRow.discounts ?? 0),
            statutoryDiscounts: parseNumericRecord(zRow.statutory_discounts),
            voids: Number(zRow.voids ?? 0),
            voidCount: Number(zRow.void_count ?? 0),
            refunds: Number(zRow.refunds ?? 0),
            netSales: Number(zRow.net_sales ?? 0),
            paymentTotals: parseNumericRecord(zRow.payment_totals),
            openingCash: Number(zRow.opening_cash ?? state.openingCash),
            cashSales: zRow.cash_sales != null ? Number(zRow.cash_sales) : undefined,
            cashAdded: zRow.cash_added != null ? Number(zRow.cash_added) : undefined,
            cashRemoved: zRow.cash_removed != null ? Number(zRow.cash_removed) : undefined,
            cashRefunds: zRow.cash_refunds != null ? Number(zRow.cash_refunds) : undefined,
            expectedCash: Number(zRow.expected_cash ?? 0),
            countedCash: zRow.counted_cash != null ? Number(zRow.counted_cash) : actualCash,
            cashVariance: zRow.cash_variance != null ? Number(zRow.cash_variance) : null,
            generatedByName:
              (typeof zRow.generated_by_name === "string" && zRow.generated_by_name.trim()) ||
              state.userName ||
              "Manager",
            createdAt: zRow.created_at ? String(zRow.created_at) : new Date().toISOString(),
          };
        }
      }

      refresh();
      return createdZ;
    },
    [
      state.businessId,
      state.timezone,
      state.activeRegisterId,
      state.zReadings,
      state.sales,
      state.lastGrandTotal,
      state.cashRegisters,
      state.userName,
      state.openingCash,
      state.cashAddedToday,
      state.cashRemovedToday,
      state.vatRegistered,
      refresh,
    ],
  );

  const saveRecipe = useCallback(
    async (
      productId: string,
      ingredients: {
        componentProductId: string;
        variantId?: string | null;
        qty: number;
        unit: string;
      }[],
      options?: { consumptionMode?: BomConsumptionMode },
    ) => {
      const parentItem = state.items.find((it) => it.id === productId);
      if (!parentItem) {
        throw new Error("Product not found.");
      }

      const itemsById = new Map<string, BomCatalogItem>(
        state.items.map((it) => [
          it.id,
          {
            id: it.id,
            name: it.name,
            sellBy: it.sellBy,
            price: it.price,
            cost: it.cost,
            stock: it.stock,
            sku: it.sku,
            hasVariants: it.hasVariants,
            variants: it.variants,
            consumptionMode: it.consumptionMode,
          },
        ]),
      );

      const evaluated = evaluateBomDraft(
        productId,
        parentItem.price,
        ingredients.map((ing, idx) => ({
          id: `line-${idx}`,
          componentProductId: ing.componentProductId,
          variantId: ing.variantId ?? null,
          qty: ing.qty,
          unit: ing.unit,
        })),
        itemsById,
        state.unitConversions,
      );

      if (evaluated.hasErrors) {
        throw new Error(evaluated.firstError ?? "Invalid recipe ingredient.");
      }

      const mode: BomConsumptionMode =
        options?.consumptionMode ?? parentItem.consumptionMode ?? "on_sale";

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const nextRecipes = (curShop.recipes ?? []).filter((r) => r.productId !== productId);
        if (evaluated.lines.length > 0) {
          nextRecipes.push({
            id: `rec-${productId}`,
            productId,
            name: parentItem.name,
            sellingPrice: parentItem.price,
            consumptionMode: mode,
            totalCost: evaluated.totalCost,
            ingredients: evaluated.lines.map((l, idx) => ({
              id: `preview-bom-${productId}-${idx}`,
              componentProductId: l.componentProductId,
              variantId: l.variantId,
              variantName: l.variantName,
              name: l.componentName,
              qty: `${l.enteredQty} ${l.enteredUnit}`,
              numericQty: l.enteredQty,
              unit: l.enteredUnit,
              stockQty: l.convertedStockQty ?? l.effectiveStockQty,
              unitCost: l.unitCost,
              cost: l.lineCost,
            })),
          });
        }
        const nextItems = curShop.items.map((it) =>
          it.id === productId
            ? {
                ...it,
                consumptionMode: mode,
                cost: evaluated.lines.length > 0 ? evaluated.totalCost : it.cost,
              }
            : it,
        );
        updateLocalPreviewShop({ recipes: nextRecipes, items: nextItems });
        refresh();
        return;
      }

      if (!state.businessId) return;

      await db
        .from("bundle_components")
        .delete()
        .eq("bundle_product_id", productId)
        .eq("business_id", state.businessId);

      if (evaluated.lines.length > 0) {
        const { error } = await db.from("bundle_components").insert(
          evaluated.lines.map((line) => ({
            business_id: state.businessId!,
            bundle_product_id: productId,
            component_product_id: line.componentProductId,
            variant_id: line.variantId,
            quantity: line.convertedStockQty ?? line.effectiveStockQty,
            entered_quantity: line.enteredQty,
            entered_unit: line.enteredUnit,
            unit_cost: line.unitCost,
            waste_percent: 0,
          })),
        );
        if (error) throw error;
      }

      const { error: prodErr } = await db
        .from("products")
        .update({
          has_bom: evaluated.lines.length > 0,
          consumption_mode: mode,
        })
        .eq("id", productId)
        .eq("business_id", state.businessId);
      if (prodErr) {
        if (isMissingSchemaColumnError(prodErr)) {
          throw new Error(PRODUCTS_MIGRATION_MESSAGE);
        }
        throw prodErr;
      }

      if (evaluated.lines.length > 0) {
        await callRpc("recalc_made_from_cost", { _product_id: productId });
      }
      refresh();
    },
    [state.businessId, state.items, state.unitConversions, refresh],
  );

  const produceBatch = useCallback(
    async (productId: string, batchQty: number) => {
      if (!Number.isFinite(batchQty) || batchQty <= 0) {
        throw new Error("Enter a batch quantity greater than zero.");
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const recipe = (curShop.recipes ?? []).find((r) => r.productId === productId);
        if (!recipe || recipe.ingredients.length === 0) {
          throw new Error("Save recipe ingredients before producing a batch.");
        }
        const itemsById = new Map<string, BomCatalogItem>(
          curShop.items.map((it) => [
            it.id,
            {
              id: it.id,
              name: it.name,
              sellBy: it.sellBy,
              price: it.price,
              cost: it.cost,
              stock: it.stock,
              variants: it.variants,
            },
          ]),
        );
        const evalLines = recipe.ingredients.map((ing) => {
          const stockQty = ing.stockQty ?? ing.numericQty ?? 0;
          const unitCost = ing.unitCost ?? 0;
          return {
            id: ing.id,
            componentProductId: ing.componentProductId,
            componentName: ing.name,
            variantId: ing.variantId ?? null,
            variantName: ing.variantName ?? null,
            stockUnit: ing.unit,
            enteredUnit: ing.unit,
            enteredQty: ing.numericQty,
            convertedStockQty: stockQty,
            effectiveStockQty: roundQty4(stockQty),
            unitCost,
            lineCost: ing.cost,
            error: null,
          };
        });
        const preview = buildBatchProductionRequirements(evalLines, batchQty, itemsById);
        const shortage = preview.rows.find((r) => r.shortageQty > 0);
        if (shortage) {
          throw new Error(
            `Not enough ${shortage.componentName}: need ${shortage.requiredQty} ${shortage.stockUnit}, have ${shortage.availableQty}.`,
          );
        }

        const deductionByItem = new Map<string, number>();
        const deductionByVariant = new Map<string, number>();
        for (const row of preview.rows) {
          deductionByItem.set(
            row.componentProductId,
            (deductionByItem.get(row.componentProductId) ?? 0) + row.requiredQty,
          );
          if (row.variantId) {
            deductionByVariant.set(
              row.variantId,
              (deductionByVariant.get(row.variantId) ?? 0) + row.requiredQty,
            );
          }
        }

        const nextItems = curShop.items.map((it) => {
          let nextStock = it.stock;
          if (it.id === productId) {
            nextStock = roundQty4(nextStock + batchQty);
          }
          const deducted = deductionByItem.get(it.id) ?? 0;
          if (deducted > 0) {
            nextStock = Math.max(0, roundQty4(nextStock - deducted));
          }
          const nextVariants = it.variants?.map((v) => {
            const vDeducted = deductionByVariant.get(v.id) ?? 0;
            return vDeducted > 0 ? { ...v, stock: Math.max(0, roundQty4(v.stock - vDeducted)) } : v;
          });
          return { ...it, stock: nextStock, variants: nextVariants };
        });

        const nowIso = new Date().toISOString();
        const previewActor =
          resolveAccountDisplayName({
            fullName: PREVIEW_AUTH_USER.name,
            email: PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const producedItem = curShop.items.find((it) => it.id === productId);
        const productionMoves = [
          ...(producedItem
            ? [
                {
                  id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
                  itemId: producedItem.id,
                  itemName: producedItem.name,
                  unit: producedItem.sellBy || "pc",
                  rawType: "production_in",
                  typeLabel: "Produced",
                  direction: "in" as const,
                  quantity: Math.abs(batchQty),
                  signedQuantity: Math.abs(batchQty),
                  reason: "Batch production",
                  reference: "",
                  date: formatShortDate(nowIso),
                  createdAt: nowIso,
                  createdById: PREVIEW_AUTH_USER.id,
                  initiatedBy: previewActor,
                },
              ]
            : []),
          ...preview.rows.map((row) => ({
            id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
            itemId: row.componentProductId,
            itemName: row.componentName,
            unit: row.stockUnit || "pc",
            rawType: "production_out",
            typeLabel: "Used in recipe",
            direction: "out" as const,
            quantity: Math.abs(row.requiredQty),
            signedQuantity: -Math.abs(row.requiredQty),
            reason: producedItem ? `For ${producedItem.name}` : "Batch production",
            reference: "",
            date: formatShortDate(nowIso),
            createdAt: nowIso,
            createdById: PREVIEW_AUTH_USER.id,
            initiatedBy: previewActor,
          })),
        ];
        updateLocalPreviewShop({
          items: nextItems,
          stockMovements: [...productionMoves, ...(curShop.stockMovements ?? [])],
        });
        refresh();
        return;
      }

      if (!state.businessId) return;
      const { error } = await callRpc("produce_made_from", {
        _product_id: productId,
        _quantity: batchQty,
      });
      if (error) throw error;
      refresh();
    },
    [state.businessId, refresh],
  );

  const addSerialNumbers = useCallback(
    async (input: {
      productId: string;
      serialNumbers: string[];
      status?: SerialStatus;
      supplierId?: string | null;
      purchaseDateIso?: string | null;
      warrantyExpiryIso?: string | null;
      notes?: string | null;
      syncStock?: boolean;
    }): Promise<number> => {
      if (!state.businessId) return 0;
      const cleanList = Array.from(
        new Set(input.serialNumbers.map((s) => s.trim()).filter(Boolean)),
      );
      if (cleanList.length === 0) return 0;

      const status = normalizeSerialStatus(input.status ?? "in_stock");
      const purchaseDate = toIsoDateString(input.purchaseDateIso);
      const warrantyExpiry = toIsoDateString(input.warrantyExpiryIso);
      const supplierId = input.supplierId?.trim() || null;
      const notes = input.notes?.trim() || null;
      const shouldSyncStock = status === "in_stock" && input.syncStock !== false;
      const targetItem = state.items.find((it) => it.id === input.productId);

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existing = curShop.serials ?? [];
        const existingLower = new Set(
          existing
            .filter((s) => s.productId === input.productId)
            .map((s) => s.serialNumber.trim().toLowerCase()),
        );
        const nowIso = new Date().toISOString();
        const toAdd = cleanList
          .filter((sn) => !existingLower.has(sn.toLowerCase()))
          .map((sn) => ({
            id: `preview-serial-${crypto.randomUUID().slice(0, 8)}`,
            productId: input.productId,
            serialNumber: sn,
            status,
            supplierId,
            purchaseDateIso: purchaseDate,
            warrantyExpiryIso: warrantyExpiry,
            notes,
            warehouseId: state.activeWarehouseId ?? "preview-wh-1",
            createdAtIso: nowIso,
          }));
        if (toAdd.length === 0) {
          throw new Error("All entered serial numbers already exist.");
        }

        let nextItems = curShop.items;
        let nextMoves = curShop.stockMovements ?? [];
        if (shouldSyncStock && targetItem?.trackStock !== false) {
          const existingInStockCount = existing.filter(
            (s) =>
              s.productId === input.productId && normalizeSerialStatus(s.status) === "in_stock",
          ).length;
          const previewItem = curShop.items.find((it) => it.id === input.productId);
          const curStock = Math.max(0, Number(previewItem?.stock ?? targetItem?.stock ?? 0));
          const neededDelta = Math.max(0, existingInStockCount + toAdd.length - curStock);
          if (neededDelta > 0) {
            nextItems = curShop.items.map((it) =>
              it.id === input.productId
                ? { ...it, stock: Math.max(0, Number(it.stock ?? 0)) + neededDelta }
                : it,
            );
            const previewActor =
              resolveAccountDisplayName({
                fullName: state.userName || PREVIEW_AUTH_USER.name,
                email: state.userEmail || PREVIEW_AUTH_USER.email,
              }) ?? "System";
            nextMoves = [
              {
                id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
                itemId: input.productId,
                itemName: targetItem?.name ?? previewItem?.name ?? "Item",
                unit: targetItem?.sellBy ?? previewItem?.sellBy ?? "pc",
                rawType: "adjustment_in",
                typeLabel: "Stock in",
                direction: "in" as const,
                quantity: neededDelta,
                signedQuantity: neededDelta,
                reason: "Serial numbers added",
                reference: "Serial entry",
                date: formatShortDate(nowIso),
                createdAt: nowIso,
                createdById: state.userId ?? PREVIEW_AUTH_USER.id,
                initiatedBy: previewActor,
              },
              ...nextMoves,
            ];
          }
        }

        updateLocalPreviewShop({
          serials: [...toAdd, ...existing],
          items: nextItems,
          stockMovements: nextMoves,
        });
        refresh();
        return toAdd.length;
      }

      const warehouseId = await resolveConcreteWarehouseId(
        state.businessId,
        state.activeWarehouseId ?? state.defaultWarehouseId,
      );

      const rows = cleanList.map((serialNumber) => ({
        business_id: state.businessId!,
        product_id: input.productId,
        warehouse_id: warehouseId,
        serial_number: serialNumber,
        status,
        supplier_id: supplierId,
        purchase_date: purchaseDate,
        warranty_expiry: warrantyExpiry,
        notes,
      }));
      const { error } = await db.from("serial_numbers").insert(rows);
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not save serial numbers."));
      }

      if (shouldSyncStock && targetItem?.trackStock !== false) {
        const [{ data: balRows }, { data: snRows }] = await Promise.all([
          db
            .from("inventory_balances")
            .select("warehouse_id,quantity")
            .eq("business_id", state.businessId)
            .eq("product_id", input.productId),
          db
            .from("serial_numbers")
            .select("warehouse_id")
            .eq("business_id", state.businessId)
            .eq("product_id", input.productId)
            .eq("status", "in_stock"),
        ]);
        const currentWhStock = ((balRows ?? []) as Row[])
          .filter((b) =>
            state.activeWarehouseId ? !b.warehouse_id || b.warehouse_id === warehouseId : true,
          )
          .reduce((sum, b) => sum + Number(b.quantity ?? 0), 0);
        const effectiveStockBaseline =
          !state.activeWarehouseId && ((balRows ?? []) as Row[]).length === 0
            ? Math.max(0, Number(targetItem?.stock ?? 0))
            : currentWhStock;
        const currentWhInStockSerials = ((snRows ?? []) as Row[]).filter((s) =>
          state.activeWarehouseId ? !s.warehouse_id || s.warehouse_id === warehouseId : true,
        ).length;
        const neededDelta = Math.max(0, currentWhInStockSerials - effectiveStockBaseline);
        if (neededDelta > 0) {
          const { error: moveError } = await db.from("inventory_movements").insert({
            business_id: state.businessId,
            product_id: input.productId,
            warehouse_id: warehouseId,
            type: "adjustment_in",
            quantity: neededDelta,
            base_quantity: neededDelta,
            unit_cost: targetItem?.cost ?? 0,
            total_cost: neededDelta * (targetItem?.cost ?? 0),
            reference: "Serial entry",
            reference_type: "serial",
            reason: "Serial numbers added",
            movement_date: new Date().toISOString().slice(0, 10),
            created_by: state.userId ?? null,
          });
          if (moveError) {
            throw new Error(
              extractErrorMessage(
                moveError,
                "Serial numbers saved, but warehouse stock sync failed.",
              ),
            );
          }
        }
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
      return rows.length;
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.items,
      state.userId,
      state.userName,
      state.userEmail,
      queryClient,
      refresh,
    ],
  );

  const addSerialNumber = useCallback(
    async (productId: string, serialNumber: string) => {
      await addSerialNumbers({
        productId,
        serialNumbers: [serialNumber],
      });
    },
    [addSerialNumbers],
  );

  const applySingleSerialStockAdjustment = useCallback(
    async (params: {
      productId: string;
      preferredWarehouseId?: string | null;
      delta: -1 | 1;
      reference: string;
      reason: string;
    }): Promise<number> => {
      if (!state.businessId) return 0;
      const targetItem = state.items.find((it) => it.id === params.productId);
      if (targetItem?.trackStock === false) return 0;

      if (params.delta > 0) {
        const whId = await resolveConcreteWarehouseId(
          state.businessId,
          params.preferredWarehouseId ?? state.activeWarehouseId ?? state.defaultWarehouseId,
        );
        const unitCost = targetItem?.cost ?? 0;
        const { error: moveError } = await db.from("inventory_movements").insert({
          business_id: state.businessId,
          product_id: params.productId,
          warehouse_id: whId,
          type: "adjustment_in",
          quantity: 1,
          base_quantity: 1,
          unit_cost: unitCost,
          total_cost: unitCost,
          reference: params.reference,
          reference_type: "serial",
          reason: params.reason,
          movement_date: new Date().toISOString().slice(0, 10),
          created_by: state.userId ?? null,
        });
        if (moveError) {
          throw new Error(extractErrorMessage(moveError, "Could not restore stock for serial."));
        }
        return 1;
      }

      // Deducting 1 unit: resolve a warehouse that actually holds stock (>= 1)
      const [{ data: balRows }, { data: prodRow }] = await Promise.all([
        db
          .from("inventory_balances")
          .select("warehouse_id,quantity")
          .eq("business_id", state.businessId)
          .eq("product_id", params.productId),
        db
          .from("products")
          .select("stock,cost_price,average_cost,track_stock")
          .eq("business_id", state.businessId)
          .eq("id", params.productId)
          .maybeSingle(),
      ]);
      if (prodRow?.track_stock === false) return 0;
      const whBalances = (balRows ?? []) as Row[];
      const preferredList = [
        params.preferredWarehouseId,
        state.activeWarehouseId,
        state.defaultWarehouseId,
      ].filter((x): x is string => Boolean(x));

      let deductWarehouseId: string | null = null;
      for (const candidateWh of preferredList) {
        const qtyInWh = whBalances
          .filter((b) => String(b.warehouse_id ?? "") === candidateWh)
          .reduce((sum, b) => sum + Number(b.quantity ?? 0), 0);
        if (qtyInWh >= 1) {
          deductWarehouseId = candidateWh;
          break;
        }
      }
      if (!deductWarehouseId) {
        const stockedRow = whBalances.find((b) => b.warehouse_id && Number(b.quantity ?? 0) >= 1);
        if (stockedRow?.warehouse_id) {
          deductWarehouseId = String(stockedRow.warehouse_id);
        }
      }

      // Stock is already 0 across all warehouses (e.g. previously deducted manually) — don't fail
      if (!deductWarehouseId) {
        return 0;
      }

      const unitCost = Number(
        targetItem?.cost ?? prodRow?.average_cost ?? prodRow?.cost_price ?? 0,
      );
      const { error: moveError } = await db.from("inventory_movements").insert({
        business_id: state.businessId,
        product_id: params.productId,
        warehouse_id: deductWarehouseId,
        type: "adjustment_out",
        quantity: 1,
        base_quantity: 1,
        unit_cost: unitCost,
        total_cost: unitCost,
        reference: params.reference,
        reference_type: "serial",
        reason: params.reason,
        movement_date: new Date().toISOString().slice(0, 10),
        created_by: state.userId ?? null,
      });
      if (moveError) {
        throw new Error(extractErrorMessage(moveError, "Could not deduct stock for serial."));
      }
      return -1;
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.items,
      state.userId,
    ],
  );

  const updateSerialNumber = useCallback(
    async (
      serialId: string,
      patch: {
        serialNumber?: string;
        status?: SerialStatus;
        supplierId?: string | null;
        purchaseDateIso?: string | null;
        warrantyExpiryIso?: string | null;
        notes?: string | null;
      },
    ): Promise<{ stockDelta: number }> => {
      if (!state.businessId) return { stockDelta: 0 };
      const cleanSn = patch.serialNumber !== undefined ? patch.serialNumber.trim() : undefined;
      if (patch.serialNumber !== undefined && !cleanSn) {
        throw new Error("Serial number cannot be blank.");
      }

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existing = curShop.serials ?? [];
        const prevSerial = existing.find((s) => s.id === serialId);
        if (!prevSerial) {
          throw new Error("Serial number not found.");
        }
        const nextStatus =
          patch.status !== undefined
            ? normalizeSerialStatus(patch.status)
            : normalizeSerialStatus(prevSerial.status);
        const desiredDelta = computeSerialStatusStockDelta(prevSerial.status, nextStatus);
        const targetItem = curShop.items.find((it) => it.id === prevSerial.productId);
        let appliedDelta = 0;
        let nextItems = curShop.items;
        let nextMoves = curShop.stockMovements ?? [];

        if (desiredDelta !== 0 && targetItem && targetItem.trackStock !== false) {
          const curStock = Math.max(0, Number(targetItem.stock ?? 0));
          if (desiredDelta > 0 || curStock >= 1) {
            appliedDelta = desiredDelta;
            const nextStock = Math.max(0, roundQty4(curStock + desiredDelta));
            nextItems = curShop.items.map((it) =>
              it.id === prevSerial.productId ? { ...it, stock: nextStock } : it,
            );
            const nowIso = new Date().toISOString();
            const previewActor =
              resolveAccountDisplayName({
                fullName: state.userName || PREVIEW_AUTH_USER.name,
                email: state.userEmail || PREVIEW_AUTH_USER.email,
              }) ?? "System";
            const finalSn = cleanSn ?? prevSerial.serialNumber;
            nextMoves = [
              {
                id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
                itemId: prevSerial.productId,
                itemName: targetItem.name,
                unit: targetItem.sellBy || "pc",
                rawType: desiredDelta > 0 ? "adjustment_in" : "adjustment_out",
                typeLabel: desiredDelta > 0 ? "Stock in" : "Stock out",
                direction: desiredDelta > 0 ? ("in" as const) : ("out" as const),
                quantity: 1,
                signedQuantity: desiredDelta,
                reason: `Serial ${finalSn} marked ${SERIAL_STATUS_LABELS[nextStatus]}`,
                reference: "Serial status",
                date: formatShortDate(nowIso),
                createdAt: nowIso,
                createdById: state.userId ?? PREVIEW_AUTH_USER.id,
                initiatedBy: previewActor,
              },
              ...nextMoves,
            ];
          }
        }

        updateLocalPreviewShop({
          serials: existing.map((s) =>
            s.id === serialId
              ? {
                  ...s,
                  ...(cleanSn !== undefined ? { serialNumber: cleanSn } : {}),
                  ...(patch.status !== undefined
                    ? { status: normalizeSerialStatus(patch.status) }
                    : {}),
                  ...(patch.supplierId !== undefined
                    ? { supplierId: patch.supplierId || null }
                    : {}),
                  ...(patch.purchaseDateIso !== undefined
                    ? { purchaseDateIso: toIsoDateString(patch.purchaseDateIso) }
                    : {}),
                  ...(patch.warrantyExpiryIso !== undefined
                    ? { warrantyExpiryIso: toIsoDateString(patch.warrantyExpiryIso) }
                    : {}),
                  ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
                }
              : s,
          ),
          items: nextItems,
          stockMovements: nextMoves,
        });
        void queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
        void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
        refresh();
        return { stockDelta: appliedDelta };
      }

      const { data: prevRow, error: fetchErr } = await db
        .from("serial_numbers")
        .select("id,product_id,warehouse_id,serial_number,status")
        .eq("id", serialId)
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (fetchErr || !prevRow) {
        throw new Error("Serial number not found.");
      }

      const nextStatus =
        patch.status !== undefined
          ? normalizeSerialStatus(patch.status)
          : normalizeSerialStatus(String(prevRow.status ?? "in_stock"));
      const desiredDelta = computeSerialStatusStockDelta(
        String(prevRow.status ?? "in_stock"),
        nextStatus,
      );

      const dbPatch: Record<string, any> = {};
      if (cleanSn !== undefined) dbPatch.serial_number = cleanSn;
      if (patch.status !== undefined) dbPatch.status = nextStatus;
      if (patch.supplierId !== undefined) dbPatch.supplier_id = patch.supplierId || null;
      if (patch.purchaseDateIso !== undefined)
        dbPatch.purchase_date = toIsoDateString(patch.purchaseDateIso);
      if (patch.warrantyExpiryIso !== undefined)
        dbPatch.warranty_expiry = toIsoDateString(patch.warrantyExpiryIso);
      if (patch.notes !== undefined) dbPatch.notes = patch.notes?.trim() || null;

      if (Object.keys(dbPatch).length > 0) {
        const { error } = await db
          .from("serial_numbers")
          .update(dbPatch)
          .eq("id", serialId)
          .eq("business_id", state.businessId);
        if (error) {
          throw new Error(extractErrorMessage(error, "Could not update serial number."));
        }
      }

      let appliedDelta = 0;
      if (desiredDelta !== 0) {
        const finalSn = cleanSn ?? String(prevRow.serial_number ?? "");
        appliedDelta = await applySingleSerialStockAdjustment({
          productId: String(prevRow.product_id),
          preferredWarehouseId: prevRow.warehouse_id ? String(prevRow.warehouse_id) : null,
          delta: desiredDelta,
          reference: "Serial status",
          reason: `Serial ${finalSn} marked ${SERIAL_STATUS_LABELS[nextStatus]}`,
        });
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
      return { stockDelta: appliedDelta };
    },
    [
      state.businessId,
      state.userId,
      state.userName,
      state.userEmail,
      applySingleSerialStockAdjustment,
      queryClient,
      refresh,
    ],
  );

  const deleteSerialNumber = useCallback(
    async (serialId: string): Promise<{ stockDelta: number }> => {
      if (!state.businessId) return { stockDelta: 0 };
      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const existing = curShop.serials ?? [];
        const target = existing.find((s) => s.id === serialId);
        if (!target) {
          throw new Error("Serial number not found.");
        }
        const desiredDelta = computeSerialDeleteStockDelta(target.status);
        const targetItem = curShop.items.find((it) => it.id === target.productId);
        let appliedDelta = 0;
        let nextItems = curShop.items;
        let nextMoves = curShop.stockMovements ?? [];

        if (desiredDelta === -1 && targetItem && targetItem.trackStock !== false) {
          const curStock = Math.max(0, Number(targetItem.stock ?? 0));
          if (curStock >= 1) {
            appliedDelta = -1;
            const nextStock = Math.max(0, roundQty4(curStock - 1));
            nextItems = curShop.items.map((it) =>
              it.id === target.productId ? { ...it, stock: nextStock } : it,
            );
            const nowIso = new Date().toISOString();
            const previewActor =
              resolveAccountDisplayName({
                fullName: state.userName || PREVIEW_AUTH_USER.name,
                email: state.userEmail || PREVIEW_AUTH_USER.email,
              }) ?? "System";
            nextMoves = [
              {
                id: `preview-move-${crypto.randomUUID().slice(0, 8)}`,
                itemId: target.productId,
                itemName: targetItem.name,
                unit: targetItem.sellBy || "pc",
                rawType: "adjustment_out",
                typeLabel: "Stock out",
                direction: "out" as const,
                quantity: 1,
                signedQuantity: -1,
                reason: `Deleted in-stock serial ${target.serialNumber}`,
                reference: "Serial deleted",
                date: formatShortDate(nowIso),
                createdAt: nowIso,
                createdById: state.userId ?? PREVIEW_AUTH_USER.id,
                initiatedBy: previewActor,
              },
              ...nextMoves,
            ];
          }
        }

        updateLocalPreviewShop({
          serials: existing.filter((s) => s.id !== serialId),
          items: nextItems,
          stockMovements: nextMoves,
        });
        void queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
        void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
        refresh();
        return { stockDelta: appliedDelta };
      }

      const { data: prevRow, error: fetchErr } = await db
        .from("serial_numbers")
        .select("id,product_id,warehouse_id,serial_number,status")
        .eq("id", serialId)
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (fetchErr || !prevRow) {
        throw new Error("Serial number not found.");
      }
      const desiredDelta = computeSerialDeleteStockDelta(String(prevRow.status ?? "in_stock"));

      const { error } = await db
        .from("serial_numbers")
        .delete()
        .eq("id", serialId)
        .eq("business_id", state.businessId);
      if (error) {
        throw new Error(extractErrorMessage(error, "Could not delete serial number."));
      }

      let appliedDelta = 0;
      if (desiredDelta === -1) {
        appliedDelta = await applySingleSerialStockAdjustment({
          productId: String(prevRow.product_id),
          preferredWarehouseId: prevRow.warehouse_id ? String(prevRow.warehouse_id) : null,
          delta: -1,
          reference: "Serial deleted",
          reason: `Deleted in-stock serial ${String(prevRow.serial_number ?? "")}`,
        });
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
      return { stockDelta: appliedDelta };
    },
    [
      state.businessId,
      state.userId,
      state.userName,
      state.userEmail,
      applySingleSerialStockAdjustment,
      queryClient,
      refresh,
    ],
  );

  const reconcileSerializedStock = useCallback(
    async (productId?: string): Promise<{ updatedItems: number; totalDelta: number }> => {
      if (!state.businessId) return { updatedItems: 0, totalDelta: 0 };

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const scopedItems = productId
          ? curShop.items.filter((it) => it.id === productId)
          : curShop.items;
        const driftEntries = computeSerializedStockDrift({
          items: scopedItems,
          serials: curShop.serials ?? [],
          movements: curShop.stockMovements ?? [],
          activeWarehouseId: state.activeWarehouseId,
        });
        if (driftEntries.length === 0) return { updatedItems: 0, totalDelta: 0 };

        const targetByPid = new Map(driftEntries.map((d) => [d.productId, d.targetStock]));
        const nowIso = new Date().toISOString();
        const previewActor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const newMoves: StockMovementEntry[] = driftEntries.map((d) => ({
          id: `preview-sync-${crypto.randomUUID().slice(0, 8)}`,
          itemId: d.productId,
          itemName: d.itemName,
          unit: d.sellBy,
          rawType: d.delta > 0 ? "adjustment_in" : "adjustment_out",
          typeLabel: d.delta > 0 ? "Stock in" : "Stock out",
          direction: d.delta > 0 ? ("in" as const) : ("out" as const),
          quantity: Math.abs(d.delta),
          signedQuantity: d.delta,
          reason:
            d.delta > 0
              ? `Synced stock (${d.stockQty} -> ${d.targetStock}) to in-stock serial numbers`
              : `Deducted ${Math.abs(d.delta)} un-deducted sold serial(s) (${d.stockQty} -> ${d.targetStock})`,
          reference: "Serial sync",
          referenceType: "serial",
          date: formatShortDate(nowIso),
          createdAt: nowIso,
          createdById: state.userId ?? PREVIEW_AUTH_USER.id,
          initiatedBy: previewActor,
        }));

        updateLocalPreviewShop({
          items: curShop.items.map((it) =>
            targetByPid.has(it.id) ? { ...it, stock: targetByPid.get(it.id)! } : it,
          ),
          stockMovements: [...newMoves, ...(curShop.stockMovements ?? [])],
        });
        void queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
        void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
        refresh();
        return {
          updatedItems: driftEntries.length,
          totalDelta: driftEntries.reduce((sum, d) => sum + d.delta, 0),
        };
      }

      const candidateItems = (
        productId ? state.items.filter((it) => it.id === productId) : state.items
      ).filter((it) => it.trackStock !== false);
      const driftPreview = computeSerializedStockDrift({
        items: candidateItems,
        serials: state.serials,
        movements: state.stockMovements,
        activeWarehouseId: state.activeWarehouseId,
      });
      const candidateIds = Array.from(
        new Set(productId ? [productId] : driftPreview.map((d) => d.productId)),
      );
      if (candidateIds.length === 0) return { updatedItems: 0, totalDelta: 0 };

      const [{ data: balRows }, { data: snRows }, { data: prodRows }, { data: moveRows }] =
        await Promise.all([
          db
            .from("inventory_balances")
            .select("product_id,warehouse_id,quantity")
            .eq("business_id", state.businessId)
            .in("product_id", candidateIds),
          db
            .from("serial_numbers")
            .select("product_id,warehouse_id,status")
            .eq("business_id", state.businessId)
            .in("product_id", candidateIds),
          db
            .from("products")
            .select("id,name,unit,cost_price,average_cost,stock,track_stock,track_serial")
            .eq("business_id", state.businessId)
            .in("id", candidateIds),
          db
            .from("inventory_movements")
            .select(
              "id,product_id,warehouse_id,type,quantity,base_quantity,reference,reference_type,reason,created_at,movement_date",
            )
            .eq("business_id", state.businessId)
            .in("product_id", candidateIds),
        ]);

      const activeWhId = state.activeWarehouseId;
      const defaultWhId = await resolveConcreteWarehouseId(
        state.businessId,
        state.activeWarehouseId ?? state.defaultWarehouseId,
      );
      const moveDate = new Date().toISOString().slice(0, 10);

      let updatedItems = 0;
      let totalDelta = 0;

      for (const prod of (prodRows ?? []) as Row[]) {
        if (prod.track_stock === false) continue;
        const pid = String(prod.id);
        const prodSerials = ((snRows ?? []) as Row[])
          .filter((s) => String(s.product_id) === pid)
          .map((s) => ({
            productId: pid,
            status: normalizeSerialStatus(String(s.status ?? "in_stock")),
            warehouseId: s.warehouse_id ? String(s.warehouse_id) : null,
          }));
        if (prodSerials.length === 0) continue;

        const prodMoves: SerialMovementLike[] = ((moveRows ?? []) as Row[])
          .filter((m) => String(m.product_id) === pid)
          .map((m) => ({
            id: String(m.id ?? ""),
            itemId: pid,
            rawType: String(m.type ?? ""),
            quantity: Math.abs(Number(m.base_quantity ?? m.quantity ?? 0)),
            reference: m.reference ? String(m.reference) : null,
            referenceType: m.reference_type ? String(m.reference_type) : null,
            reason: m.reason ? String(m.reason) : null,
            warehouseId: m.warehouse_id ? String(m.warehouse_id) : null,
            createdAt: m.created_at
              ? String(m.created_at)
              : m.movement_date
                ? String(m.movement_date)
                : null,
          }));

        const prodBalances = ((balRows ?? []) as Row[]).filter((b) => String(b.product_id) === pid);
        const warehouseBreakdown = new Map<string, number>();
        let balSum = 0;
        for (const b of prodBalances) {
          const wh = b.warehouse_id ? String(b.warehouse_id) : "";
          const qty = Number(b.quantity ?? 0);
          if (activeWhId && wh && wh !== activeWhId) continue;
          balSum += qty;
          if (wh) warehouseBreakdown.set(wh, (warehouseBreakdown.get(wh) ?? 0) + qty);
        }

        const currentTotal =
          prodBalances.length > 0 ? Math.max(0, balSum) : Math.max(0, Number(prod.stock ?? 0));

        const [drift] = computeSerializedStockDrift({
          items: [
            {
              id: pid,
              name: String(prod.name ?? "Item"),
              sellBy: String(prod.unit ?? "pc"),
              stock: currentTotal,
              trackStock: prod.track_stock !== false,
              trackSerials: prod.track_serial !== false,
            },
          ],
          serials: prodSerials,
          movements: prodMoves,
          activeWarehouseId: activeWhId,
        });
        if (!drift || drift.delta === 0) continue;

        const adjustments = planWarehouseStockTargets({
          desiredTotal: drift.targetStock,
          currentTotal,
          activeWarehouseId: activeWhId,
          defaultWarehouseId: defaultWhId,
          warehouseBreakdown,
        });
        const unitCost = Number(prod.average_cost ?? prod.cost_price ?? 0);
        let itemAdjusted = false;

        for (const adj of adjustments) {
          if (adj.delta === 0) continue;
          if (adj.delta < 0 && balSum <= 0) continue;
          const { error: moveError } = await db.from("inventory_movements").insert({
            business_id: state.businessId,
            product_id: pid,
            warehouse_id: adj.warehouseId,
            type: adj.delta > 0 ? "adjustment_in" : "adjustment_out",
            quantity: Math.abs(adj.delta),
            base_quantity: Math.abs(adj.delta),
            unit_cost: unitCost,
            total_cost: Math.abs(adj.delta) * unitCost,
            reference: "Serial sync",
            reference_type: "serial",
            reason:
              drift.delta > 0
                ? `Synced stock (${currentTotal} -> ${drift.targetStock}) to in-stock serial numbers`
                : `Deducted ${Math.abs(drift.delta)} un-deducted sold serial(s) (${currentTotal} -> ${drift.targetStock})`,
            movement_date: moveDate,
            created_by: state.userId ?? null,
          });
          if (moveError) {
            throw new Error(
              extractErrorMessage(
                moveError,
                `Could not sync stock for ${String(prod.name ?? "item")}.`,
              ),
            );
          }
          totalDelta += adj.delta;
          itemAdjusted = true;
        }
        if (itemAdjusted) updatedItems += 1;
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
      return { updatedItems, totalDelta };
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.items,
      state.serials,
      state.stockMovements,
      state.userId,
      state.userName,
      state.userEmail,
      queryClient,
      refresh,
    ],
  );

  const restoreSerialSyncStock = useCallback(
    async (input: {
      productId: string;
      targetStock: number;
      reason?: string;
    }): Promise<{ previousStock: number; newStock: number; delta: number }> => {
      if (!state.businessId) return { previousStock: 0, newStock: 0, delta: 0 };
      const cleanTarget = Math.max(0, roundQty4(Number(input.targetStock) || 0));

      if (!hasConfiguredSupabaseEnv()) {
        const curShop = loadLocalPreviewShop();
        const item = curShop.items.find((it) => it.id === input.productId);
        if (!item) {
          throw new Error("Item not found.");
        }
        const previousStock = Math.max(0, Number(item.stock ?? 0));
        const delta = roundQty4(cleanTarget - previousStock);
        if (delta === 0) {
          return { previousStock, newStock: cleanTarget, delta: 0 };
        }
        const nowIso = new Date().toISOString();
        const previewActor =
          resolveAccountDisplayName({
            fullName: state.userName || PREVIEW_AUTH_USER.name,
            email: state.userEmail || PREVIEW_AUTH_USER.email,
          }) ?? "System";
        const move: StockMovementEntry = {
          id: `preview-sync-restore-${crypto.randomUUID().slice(0, 8)}`,
          itemId: item.id,
          itemName: item.name,
          unit: item.sellBy || "pc",
          rawType: delta > 0 ? "adjustment_in" : "adjustment_out",
          typeLabel: delta > 0 ? "Stock in" : "Stock out",
          direction: delta > 0 ? "in" : "out",
          quantity: Math.abs(delta),
          signedQuantity: delta,
          reason:
            input.reason?.trim() ||
            `Restored stock (${previousStock} -> ${cleanTarget}) after serial sync`,
          reference: "Serial sync restore",
          referenceType: "serial",
          date: formatShortDate(nowIso),
          createdAt: nowIso,
          createdById: state.userId ?? PREVIEW_AUTH_USER.id,
          initiatedBy: previewActor,
        };
        updateLocalPreviewShop({
          items: curShop.items.map((it) =>
            it.id === item.id ? { ...it, stock: cleanTarget } : it,
          ),
          stockMovements: [move, ...(curShop.stockMovements ?? [])],
        });
        void queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
        void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
        refresh();
        return { previousStock, newStock: cleanTarget, delta };
      }

      const [{ data: prodRow }, { data: balRows }, { data: syncMoves }] = await Promise.all([
        db
          .from("products")
          .select("id,name,cost_price,average_cost,stock,track_stock")
          .eq("business_id", state.businessId)
          .eq("id", input.productId)
          .maybeSingle(),
        db
          .from("inventory_balances")
          .select("warehouse_id,quantity")
          .eq("business_id", state.businessId)
          .eq("product_id", input.productId),
        db
          .from("inventory_movements")
          .select("warehouse_id,type,quantity,reference,created_at")
          .eq("business_id", state.businessId)
          .eq("product_id", input.productId)
          .eq("reference", "Serial sync")
          .eq("type", "adjustment_out")
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

      if (!prodRow) {
        throw new Error("Item not found.");
      }

      const activeWhId = state.activeWarehouseId;
      const warehouseBreakdown = new Map<string, number>();
      let balSum = 0;
      for (const b of (balRows ?? []) as Row[]) {
        const wh = b.warehouse_id ? String(b.warehouse_id) : "";
        const qty = Number(b.quantity ?? 0);
        if (activeWhId && wh && wh !== activeWhId) continue;
        balSum += qty;
        if (wh) warehouseBreakdown.set(wh, (warehouseBreakdown.get(wh) ?? 0) + qty);
      }

      const currentTotal =
        (balRows ?? []).length > 0 ? Math.max(0, balSum) : Math.max(0, Number(prodRow.stock ?? 0));
      const delta = roundQty4(cleanTarget - currentTotal);
      if (delta === 0) {
        return { previousStock: currentTotal, newStock: cleanTarget, delta: 0 };
      }

      const lastSyncedWh =
        ((syncMoves ?? []) as Row[]).find((m) => m.warehouse_id)?.warehouse_id ?? null;
      const defaultWhId = await resolveConcreteWarehouseId(
        state.businessId,
        activeWhId ?? (lastSyncedWh ? String(lastSyncedWh) : null) ?? state.defaultWarehouseId,
      );

      // When restoring upward under "All locations", favor the exact warehouse deducted by the previous serial sync.
      const adjustments =
        delta > 0 && !activeWhId
          ? [
              {
                warehouseId: defaultWhId,
                targetQuantity: (warehouseBreakdown.get(defaultWhId) ?? 0) + delta,
                delta,
              },
            ]
          : planWarehouseStockTargets({
              desiredTotal: cleanTarget,
              currentTotal,
              activeWarehouseId: activeWhId,
              defaultWarehouseId: defaultWhId,
              warehouseBreakdown,
            });

      const unitCost = Number(prodRow.average_cost ?? prodRow.cost_price ?? 0);
      const moveDate = new Date().toISOString().slice(0, 10);
      let appliedDelta = 0;

      for (const adj of adjustments) {
        if (adj.delta === 0) continue;
        const { error: moveError } = await db.from("inventory_movements").insert({
          business_id: state.businessId,
          product_id: input.productId,
          warehouse_id: adj.warehouseId,
          type: adj.delta > 0 ? "adjustment_in" : "adjustment_out",
          quantity: Math.abs(adj.delta),
          base_quantity: Math.abs(adj.delta),
          unit_cost: unitCost,
          total_cost: Math.abs(adj.delta) * unitCost,
          reference: "Serial sync restore",
          reference_type: "serial",
          reason:
            input.reason?.trim() ||
            `Restored stock (${currentTotal} -> ${cleanTarget}) after serial sync`,
          movement_date: moveDate,
          created_by: state.userId ?? null,
        });
        if (moveError) {
          throw new Error(extractErrorMessage(moveError, "Could not restore stock."));
        }
        appliedDelta += adj.delta;
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stock-hub"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["resource", "products"] }),
      ]);
      refresh();
      return {
        previousStock: currentTotal,
        newStock: roundQty4(currentTotal + appliedDelta),
        delta: appliedDelta,
      };
    },
    [
      state.businessId,
      state.activeWarehouseId,
      state.defaultWarehouseId,
      state.userId,
      state.userName,
      state.userEmail,
      queryClient,
      refresh,
    ],
  );

  const toggleOnlineChannel = useCallback(
    async (provider: string, handle: string, connected: boolean) => {
      if (!state.businessId) return;
      const { data: existing } = await db
        .from("commerce_connections")
        .select("id")
        .eq("business_id", state.businessId)
        .eq("provider", provider)
        .maybeSingle();
      if (existing) {
        await db
          .from("commerce_connections")
          .update({
            display_name: handle.trim() || provider,
            external_store_id: handle.trim() || provider,
            status: connected ? "connected" : "disconnected",
          })
          .eq("id", existing.id)
          .eq("business_id", state.businessId);
      } else {
        await db.from("commerce_connections").insert({
          business_id: state.businessId,
          provider,
          display_name: handle.trim() || provider,
          external_store_id: handle.trim() || provider,
          status: connected ? "connected" : "disconnected",
          connected_by: state.userId,
        });
      }
      refresh();
    },
    [state.businessId, state.userId, refresh],
  );

  const saveShopSettings = useCallback(
    async (patch: Partial<ShopState>) => {
      if (!hasConfiguredSupabaseEnv()) {
        if (patch.tourCompleted) {
          markLocalPreviewTourCompleted();
        }
        if (state.businessId) {
          const merged = { ...state, ...patch };
          updateLocalPreviewShop({
            shopName: merged.shopName,
            businessLogoUrl: merged.businessLogoUrl,
            userPhone: merged.userPhone,
            currencyCode: merged.currencyCode,
            accountantEmail: merged.accountantEmail,
            useRegisteredAddress: merged.useRegisteredAddress,
            customAddress: merged.customAddress,
            receiptFooter: merged.receiptFooter,
            showVatOnReceipt: merged.showVatOnReceipt,
            receiptMigrationDone: merged.receiptMigrationDone,
            receiptMigrationNoticePending: merged.receiptMigrationNoticePending,
          });
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["memberships"] }),
          queryClient.invalidateQueries({ queryKey: ["shop-workspace"] }),
        ]);
        refresh();
        return;
      }
      if (!state.businessId) return;
      const merged = { ...state, ...patch };
      if (
        patch.shopName !== undefined ||
        patch.userPhone !== undefined ||
        patch.onlineStoreSlug !== undefined ||
        patch.businessLogoUrl !== undefined
      ) {
        const normalizedLogo =
          patch.businessLogoUrl !== undefined
            ? patch.businessLogoUrl
              ? (extractBucketObjectPath(patch.businessLogoUrl) ?? patch.businessLogoUrl)
              : null
            : undefined;
        const { error: bizErr } = await db
          .from("businesses")
          .update({
            name: merged.shopName,
            phone: merged.userPhone || null,
            slug: merged.onlineStoreSlug || null,
            ...(normalizedLogo !== undefined ? { logo_url: normalizedLogo } : {}),
          })
          .eq("id", state.businessId);
        if (bizErr) throw bizErr;
        if (normalizedLogo !== undefined) {
          rawLogoMapRef.current.set(state.businessId, normalizedLogo);
          setLocalUiOverrides((prev) => ({ ...prev, businessLogoUrl: normalizedLogo }));
        }
      }
      const { data: currentSet } = await db
        .from("business_settings")
        .select("extra")
        .eq("business_id", state.businessId)
        .maybeSingle();
      const currentExtra = (currentSet?.extra as Record<string, any>) ?? {};
      const nextPrintSettings =
        patch.showVatOnReceipt !== undefined
          ? {
              ...normalizeReceiptSettings(currentExtra.receipt_print),
              showTaxDetails: merged.showVatOnReceipt,
            }
          : patch.receiptSettings
            ? normalizeReceiptSettings(patch.receiptSettings)
            : undefined;
      const extra = {
        ...currentExtra,
        language: merged.language,
        printer_name: merged.printerName,
        receipt_footer: merged.receiptFooter,
        receipt_migration_done: merged.receiptMigrationDone,
        receipt_migration_notice_pending: merged.receiptMigrationNoticePending,
        show_vat_on_receipt: merged.showVatOnReceipt,
        ...(nextPrintSettings ? { receipt_print: nextPrintSettings } : {}),
        auto_print_receipt: merged.autoPrintReceipt,
        accountant_email: merged.accountantEmail,
        notify_low_stock: merged.notificationPrefs.lowStock,
        notify_daily_summary: merged.notificationPrefs.dailySummary,
        notify_bills_due: merged.notificationPrefs.billsDue,
        notify_customer_paid: merged.notificationPrefs.customerPaid,
        online_store_enabled: merged.onlineStoreEnabled,
        online_store_slug: merged.onlineStoreSlug,
        online_accepts_cash: merged.onlinePaymentAcceptsCash,
        online_accepts_gcash: merged.onlinePaymentAcceptsGcash,
        tour_completed: merged.tourCompleted,
        use_registered_address: merged.useRegisteredAddress,
        custom_address: merged.customAddress,
      };
      await db.from("business_settings").update({ extra }).eq("business_id", state.businessId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memberships"] }),
        queryClient.invalidateQueries({ queryKey: ["shop-workspace"] }),
      ]);
      if (patch.tourCompleted !== undefined) {
        await queryClient.refetchQueries({ queryKey: ["shop-workspace"] }).catch(() => {});
      }
      refresh();
    },
    [state, queryClient, refresh],
  );

  const dismissReceiptMigrationNotice = useCallback(async () => {
    await saveShopSettings({
      receiptMigrationDone: true,
      receiptMigrationNoticePending: false,
    });
  }, [saveShopSettings]);

  async function saveTablesImpl(businessId: string, tables: DiningTable[]) {
    const { data: currentSet } = await db
      .from("business_settings")
      .select("extra")
      .eq("business_id", businessId)
      .maybeSingle();
    const extra = { ...((currentSet?.extra as Record<string, any>) ?? {}), tables };
    await db.from("business_settings").update({ extra }).eq("business_id", businessId);
  }

  const saveTables = useCallback(
    async (tables: DiningTable[]) => {
      setLocalUiOverrides((p) => ({ ...p, tables }));
      queryClient.setQueriesData<ShopState>({ queryKey: ["shop-workspace"] }, (prev) =>
        prev ? { ...prev, tables } : prev,
      );
      if (!state.businessId || !hasConfiguredSupabaseEnv()) return;
      await saveTablesImpl(state.businessId, tables);
      await queryClient.invalidateQueries({ queryKey: ["shop-workspace"] });
      setLocalUiOverrides((p) => {
        if (!("tables" in p)) return p;
        const next = { ...p };
        delete next.tables;
        return next;
      });
    },
    [state.businessId, queryClient],
  );

  const sendCartToTableProduction = useCallback(
    async (input: {
      tableId: string;
      kitchenNote?: string;
      customerId?: string;
      customerName?: string;
      orderType?: OrderFulfillmentType;
    }): Promise<{ table: DiningTable; itemCount: number }> => {
      const target = state.tables.find((tb) => tb.id === input.tableId);
      if (!target) {
        throw new Error("Select a dining table first.");
      }
      if (localCart.length === 0) {
        throw new Error("Add at least one item before sending to production.");
      }
      const nowIso = new Date().toISOString();
      const note = (input.kitchenNote ?? "").trim();
      const mergedItems = mergeTableOrderLines(target.items, localCart);
      const itemCount = localCart.reduce((sum, l) => sum + l.qty, 0);
      const keepActiveSentAt =
        target.productionSentAt &&
        (target.productionStatus === "Preparing" || target.productionStatus === "Ready");
      const cleanCustomerId = input.customerId?.trim() || target.customerId || undefined;
      const cleanCustomerName = input.customerName?.trim() || target.customerName || undefined;
      const updatedTable: DiningTable = {
        ...target,
        status: target.status === "Free" ? "Busy" : target.status,
        items: mergedItems,
        customerId: cleanCustomerId,
        customerName: cleanCustomerName,
        orderType: input.orderType ?? target.orderType ?? "dine_in",
        kitchenNote: note || target.kitchenNote || "",
        sentToKitchen: true,
        productionStatus: "Preparing",
        productionSentAt: keepActiveSentAt ? target.productionSentAt : nowIso,
        productionUpdatedAt: nowIso,
        sentByName: state.activePosCashier?.name || state.userName || state.userEmail || "Staff",
      };
      const nextTables = state.tables.map((tb) => (tb.id === target.id ? updatedTable : tb));
      await saveTables(nextTables);
      setLocalCart([]);
      setLocalDiscount(null);
      return { table: updatedTable, itemCount };
    },
    [
      state.tables,
      state.activePosCashier?.name,
      state.userName,
      state.userEmail,
      localCart,
      saveTables,
    ],
  );

  const updateTableProductionStatus = useCallback(
    async (tableId: string, productionStatus: ProductionStatus) => {
      const target = state.tables.find((tb) => tb.id === tableId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const updatedTable: DiningTable = {
        ...target,
        sentToKitchen: productionStatus !== "Idle",
        productionStatus,
        productionSentAt:
          productionStatus === "Preparing" && !target.productionSentAt
            ? nowIso
            : target.productionSentAt,
        productionUpdatedAt: nowIso,
      };
      const nextTables = state.tables.map((tb) => (tb.id === tableId ? updatedTable : tb));
      await saveTables(nextTables);
    },
    [state.tables, saveTables],
  );

  const completeOnboardingSetup = useCallback(
    async (input: {
      businessType: BusinessTypeOption;
      shopName: string;
      country: string;
      countryName: string;
      packCountryCode: CountryCode;
      taxStatus: TaxStatus;
      currencyCode: string;
      timezone: string;
      city: string;
      multiShop: boolean;
      createNew?: boolean;
    }) => {
      const cleanName = input.shopName.trim();
      if (!cleanName) throw new Error("Enter your shop name.");
      const cleanCountry = input.country.trim().toUpperCase();
      const cleanCurrency = input.currencyCode.trim().toUpperCase();
      const cleanTimezone = input.timezone.trim();
      const cleanCity = input.city.trim();

      if (!hasConfiguredSupabaseEnv()) {
        const previewAuth = getLocalPreviewAuthSession();
        if (!previewAuth.signedIn) {
          throw new Error("Sign in to continue.");
        }
        const result = completeLocalPreviewOnboardingSetup({
          businessType: input.businessType,
          shopName: cleanName,
          country: cleanCountry,
          countryName: input.countryName,
          packCountryCode: input.packCountryCode,
          taxStatus: input.taxStatus,
          currencyCode: cleanCurrency,
          timezone: cleanTimezone,
          city: cleanCity,
          createNew: input.createNew,
        });
        setAuthUser({
          id: previewAuth.userId,
          email: previewAuth.email,
          name: previewAuth.name,
        });
        setLocalCart([]);
        setLocalDiscount(null);
        setLocalUiOverrides({});
        evictTenantCaches(queryClient, result.businessId);
        broadcastBusinessSwitch(result.businessId);
        setSelectedBusinessId(result.businessId);
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ["memberships"] }),
          queryClient.invalidateQueries({ queryKey: ["store-tax-profile"] }),
          queryClient.invalidateQueries({ queryKey: ["tax-workspace"] }),
          queryClient.invalidateQueries({ queryKey: ["subscription"] }),
          queryClient.invalidateQueries({ queryKey: ["billing-plans"] }),
          queryClient.invalidateQueries({ queryKey: ["shop-workspace"] }),
          queryClient.invalidateQueries({ queryKey: ["business-settings"] }),
          queryClient.invalidateQueries({ queryKey: ["business-onboarding"] }),
        ]);
        return;
      }

      let resolvedUserId = authUser?.id ?? null;
      let resolvedUserEmail = authUser?.email ?? null;
      if (!resolvedUserId) {
        const liveUserRes = await withOfflineTimeout(
          supabase.auth.getUser(),
          6000,
          "Auth check timed out. Please try again.",
        ).catch(() => ({ data: { user: null } }));
        let liveUser = liveUserRes?.data?.user ?? null;
        if (!liveUser) {
          const liveSessionRes = await withOfflineTimeout(
            supabase.auth.getSession(),
            4000,
            "Session check timed out. Please try again.",
          ).catch(() => ({ data: { session: null } }));
          liveUser = liveSessionRes?.data?.session?.user ?? null;
        }
        if (liveUser?.id) {
          resolvedUserId = liveUser.id;
          resolvedUserEmail = liveUser.email ?? null;
          setAuthUser({
            id: liveUser.id,
            email: liveUser.email ?? "",
            name: String((liveUser.user_metadata?.full_name ?? liveUser.email ?? "").trim()),
          });
        }
      }
      if (!resolvedUserId) throw new Error("Sign in to continue.");

      const dbType = mapLabelToBusinessType(input.businessType);
      const { readReferralCode } = await import("@/lib/referral-storage");
      const storedRefForSetup = readReferralCode();
      let serverRes:
        | {
            ok: true;
            useClientFallback: false;
            businessId: string;
            createdNew: boolean;
            warnings?: string[];
          }
        | { ok: false; useClientFallback: true } = { ok: false, useClientFallback: true };
      const setupWarnings: string[] = [];

      try {
        serverRes = await withOfflineTimeout(
          completeShopSetup({
            data: {
              dbType,
              shopName: cleanName,
              country: cleanCountry,
              countryName: input.countryName,
              packCountryCode: input.packCountryCode,
              taxStatus: input.taxStatus,
              currencyCode: cleanCurrency,
              timezone: cleanTimezone,
              city: cleanCity,
              multiShop: input.multiShop,
              createNew: input.createNew,
              businessId: !input.createNew ? state.businessId : null,
              referralCode: storedRefForSetup ?? undefined,
            },
          }),
          15_000,
          "Server setup timed out.",
        );
      } catch (err) {
        const msg = extractErrorMessage(err, "Could not save shop setup.");
        if (!isServerSetupUnavailableError(err)) {
          throw new Error(msg);
        }
      }

      let resolvedSetupBizId: string | null = null;
      if (serverRes.ok) {
        resolvedSetupBizId = serverRes.businessId;
        if (serverRes.warnings?.length) {
          setupWarnings.push(...serverRes.warnings);
        }
        if (
          serverRes.createdNew ||
          !state.businessId ||
          state.businessId !== serverRes.businessId
        ) {
          setLocalCart([]);
          setLocalDiscount(null);
          setLocalUiOverrides({});
          evictTenantCaches(queryClient, serverRes.businessId);
          broadcastBusinessSwitch(serverRes.businessId);
          setSelectedBusinessId(serverRes.businessId);
        }
      } else {
        const { taxName, taxRate, taxInclusive, isPhVat, complianceVatType } =
          deriveOnboardingTaxSummary(input.packCountryCode, input.taxStatus);

        let bizId = input.createNew ? null : state.businessId;
        if (!bizId) {
          const sessionRes = await withOfflineTimeout(
            supabase.auth.getSession(),
            5000,
            "Session check timed out. Please try again.",
          ).catch(() => ({ data: { session: null } }));
          const activeSession =
            sessionRes.data.session ??
            (
              await withOfflineTimeout(
                supabase.auth.refreshSession(),
                5000,
                "Session refresh timed out.",
              ).catch(() => ({ data: { session: null } }))
            ).data.session;
          const verifiedUserId = activeSession?.user?.id || resolvedUserId;
          if (!verifiedUserId) {
            throw new Error("Your sign-in session expired. Please sign in again.");
          }

          const createdBizId = await withOfflineTimeout(
            insertBusinessMinimalWithMembership(db, verifiedUserId, {
              name: cleanName,
              type: dbType,
              country: cleanCountry,
              currency: cleanCurrency,
              timezone: cleanTimezone,
              address: cleanCity || null,
            }),
            10_000,
            "Creating your shop took too long. Please try again.",
          );
          bizId = createdBizId;

          await Promise.all([
            withOfflineTimeout(
              Promise.resolve(callRpc("seed_business_defaults", { _business_id: createdBizId })),
              5000,
              "Seed defaults timed out",
            ).catch(() => null),
            withOfflineTimeout(
              ensureBusinessTrialSubscription({ data: { businessId: createdBizId } }),
              5000,
              "Trial setup timed out",
            ).catch(() => null),
          ]);
          setLocalCart([]);
          setLocalDiscount(null);
          setLocalUiOverrides({});
          evictTenantCaches(queryClient, createdBizId);
          broadcastBusinessSwitch(createdBizId);
          setSelectedBusinessId(createdBizId);
        } else {
          const { error: updErr } = await withOfflineTimeout(
            db
              .from("businesses")
              .update({
                name: cleanName,
                type: dbType,
                country: cleanCountry,
                currency: cleanCurrency,
                timezone: cleanTimezone,
                address: cleanCity || null,
              })
              .eq("id", bizId),
            10_000,
            "Updating shop details took too long. Please try again.",
          );
          if (updErr) {
            throw new Error(extractErrorMessage(updErr, "Could not update shop details."));
          }
        }

        const preset = defaultsForType(dbType);
        const upsertSettingsTask = async () => {
          const { data: existingSettings } = await db
            .from("business_settings")
            .select("extra")
            .eq("business_id", bizId)
            .maybeSingle();
          const prevExtra =
            existingSettings?.extra && typeof existingSettings.extra === "object"
              ? (existingSettings.extra as Record<string, unknown>)
              : {};
          const mergedExtra = {
            ...prevExtra,
            tour_completed: existingSettings ? (prevExtra.tour_completed ?? false) : false,
          };

          const { error: settingsErr } = await db.from("business_settings").upsert(
            {
              business_id: bizId,
              ...DEFAULT_SETTINGS,
              ...preset,
              track_locations: false,
              enable_stock_transfers: false,
              tax_name: taxName,
              tax_rate: taxRate,
              tax_inclusive: taxInclusive,
              extra: mergedExtra,
            },
            { onConflict: "business_id" },
          );
          if (settingsErr) {
            throw new Error(extractErrorMessage(settingsErr, "Could not save shop settings."));
          }
        };

        const upsertComplianceTask = async () => {
          const { error: compErr } = await db.from("business_compliance").upsert(
            {
              business_id: bizId,
              jurisdiction: input.packCountryCode,
              legal_name: cleanName,
              is_vat_registered: isPhVat,
              vat_registration_type: complianceVatType,
              business_address: cleanCity || null,
              base_currency: cleanCurrency,
              timezone: cleanTimezone,
            },
            { onConflict: "business_id" },
          );
          if (compErr) {
            if (isMissingSchemaTableError(compErr, "business_compliance")) {
              setupWarnings.push(MISSING_COMPLIANCE_TABLE_WARNING);
            } else {
              throw new Error(extractErrorMessage(compErr, "Could not save compliance settings."));
            }
          }
        };

        const ensureWarehouseTask = async () => {
          const { data: whRows, error: whReadErr } = await db
            .from("warehouses")
            .select("id")
            .eq("business_id", bizId)
            .limit(1);
          if (whReadErr) {
            throw new Error(extractErrorMessage(whReadErr, "Could not verify default location."));
          }
          if (!whRows?.length) {
            const { error: whErr } = await db.from("warehouses").insert({
              business_id: bizId,
              name: cleanName,
              location: cleanCity || null,
              type: "store",
              is_default: true,
              is_active: true,
            });
            if (whErr) {
              throw new Error(extractErrorMessage(whErr, "Could not create default location."));
            }
          }
        };

        const defaultTaxProfile = createDefaultBusinessTaxProfile(bizId, {
          countryCode: input.packCountryCode,
          taxStatus: input.taxStatus,
          legalEntityName: cleanName,
          registeredAddress: cleanCity,
          ...(input.packCountryCode === "XX"
            ? {
                other: {
                  ...createDefaultOtherSettings(),
                  jurisdictionName: input.countryName,
                },
              }
            : {}),
        });

        const markOnboardingTask = async () => {
          const { error: onbErr } = await db.from("business_onboarding").upsert(
            {
              business_id: bizId,
              completed: true,
              completed_at: new Date().toISOString(),
              current_step: 2,
            },
            { onConflict: "business_id" },
          );
          if (onbErr) {
            throw new Error(extractErrorMessage(onbErr, "Could not mark setup complete."));
          }
        };

        await withOfflineTimeout(
          Promise.all([
            upsertSettingsTask(),
            upsertComplianceTask(),
            ensureWarehouseTask(),
            saveBusinessTaxProfile(defaultTaxProfile, null, resolvedUserEmail, {
              currencyCode: cleanCurrency,
              timezone: cleanTimezone,
              skipSubscriptionGuard: true,
            }),
            markOnboardingTask(),
          ]),
          15_000,
          "Saving shop settings took too long. Please check your connection and try again.",
        );

        // Best-effort legal entity sync runs asynchronously so it never blocks navigation.
        void Promise.resolve(
          ensureDefaultLegalEntityFromBusiness(db, {
            businessId: bizId,
            legalName: cleanName,
            countryCode: cleanCountry,
            currencyCode: cleanCurrency,
          }),
        ).catch(() => {});
        resolvedSetupBizId = bizId;
      }

      // Non-blocking referral attribution and cache invalidation so navigation to Dashboard is immediate.
      if (resolvedSetupBizId) {
        const targetBizId = resolvedSetupBizId;
        void (async () => {
          try {
            const [
              { clearReferralCode, readReferralCode: getStoredRef },
              { attachReferralToBusiness },
            ] = await Promise.all([
              import("@/lib/referral-storage"),
              import("@/lib/affiliate.functions"),
            ]);
            const storedRef = getStoredRef() ?? storedRefForSetup;
            if (storedRef) {
              await attachReferralToBusiness({
                data: { businessId: targetBizId, code: storedRef },
              })
                .then(() => clearReferralCode())
                .catch(() => {});
            }
          } catch {
            /* referral attribution must never block shop setup */
          }
        })();
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memberships"] }),
        queryClient.invalidateQueries({ queryKey: ["store-tax-profile"] }),
        queryClient.invalidateQueries({ queryKey: ["tax-workspace"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription"] }),
        queryClient.invalidateQueries({ queryKey: ["billing-plans"] }),
        queryClient.invalidateQueries({ queryKey: ["shop-workspace"] }),
        queryClient.invalidateQueries({ queryKey: ["business-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["business-onboarding"] }),
        ...(resolvedSetupBizId
          ? [queryClient.invalidateQueries({ queryKey: ["legal-entities", resolvedSetupBizId] })]
          : []),
      ]);
      return setupWarnings.length > 0 ? { warnings: setupWarnings } : undefined;
    },
    [authUser?.id, authUser?.email, state.businessId, queryClient],
  );

  const formatPhp = useCallback(
    (amount: number) => {
      const num = Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString("en-US");
      if (!state.currency) return num;
      if (/^[A-Z]{2,}$/.test(state.currency)) return `${state.currency} ${num}`;
      return `${state.currency}${num}`;
    },
    [state.currency],
  );

  const t = useMemo(() => UI_STRINGS[state.language] ?? UI_STRINGS.en, [state.language]);

  const contextValue = useMemo<ShopStoreCtx>(() => {
    const guardAsync = <Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>) => {
      return async (...args: Args): Promise<Result> => {
        if (isSubscriptionReadOnly) {
          throw new SubscriptionReadOnlyError();
        }
        return fn(...args);
      };
    };

    const guardSync = <Args extends unknown[]>(fn: (...args: Args) => void) => {
      return (...args: Args): void => {
        if (isSubscriptionReadOnly) {
          toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
          return;
        }
        fn(...args);
      };
    };

    return {
      state,
      loading,
      t,
      refresh,
      updateState: guardSync(updateState),
      signOut,
      addToCart: guardSync(addToCart),
      setCartQty: guardSync(setCartQty),
      setCartLineUnit: guardSync(setCartLineUnit),
      setCartLineSerials: guardSync(setCartLineSerials),
      removeCartLine: guardSync(removeCartLine),
      clearCart: guardSync(clearCart),
      holdCurrentOrder: guardAsync(holdCurrentOrder),
      resumeHeldOrder: guardAsync(resumeHeldOrder),
      completeSale: guardAsync(completeSale),
      refundSale: guardAsync(refundSale),
      collectCustomerBalance: guardAsync(collectCustomerBalance),
      payBill: guardAsync(payBill),
      markBill2307Issued: guardAsync(markBill2307Issued),
      markExpense2307Issued: guardAsync(markExpense2307Issued),
      markAllNotificationsRead: guardAsync(markAllNotificationsRead),
      offlineSales,
      offlineMutations,
      offlinePendingCount,
      offlineSyncing,
      offlineLastSyncedAt,
      syncOfflineQueue: guardAsync(syncOfflineQueue),
      discardOfflineSaleItem: guardAsync(discardOfflineSaleItem),
      discardOfflineMutationItem: guardAsync(discardOfflineMutationItem),
      adjustStockCount: guardAsync(adjustStockCount),
      recordWastage: guardAsync(recordWastage),
      upsertExpiryEntry: guardAsync(upsertExpiryEntry),
      writeOffExpiryEntry: guardAsync(writeOffExpiryEntry),
      clearExpiryEntry: guardAsync(clearExpiryEntry),
      moveStock: guardAsync(moveStock),
      createItem: guardAsync(createItem),
      bulkCreateItems: guardAsync(bulkCreateItems),
      updateItem: guardAsync(updateItem),
      bulkAssignBarcodes: guardAsync(bulkAssignBarcodes),
      deleteItem: guardAsync(deleteItem),
      addOptionToItem: guardAsync(addOptionToItem),
      removeOptionChoice: guardAsync(removeOptionChoice),
      removeOptionGroupFromItem: guardAsync(removeOptionGroupFromItem),
      createCategory: guardAsync(createCategory),
      createUnit: guardAsync(createUnit),
      saveItemUnitConversions: guardAsync(saveItemUnitConversions),
      createCustomer: guardAsync(createCustomer),
      updateCustomer: guardAsync(updateCustomer),
      updateCustomerEmail: guardAsync(updateCustomerEmail),
      createSupplier: guardAsync(createSupplier),
      updateSupplier: guardAsync(updateSupplier),
      createPurchaseOrder: guardAsync(createPurchaseOrder),
      approvePurchaseOrder: guardAsync(approvePurchaseOrder),
      confirmPurchaseOrderWithSupplier: guardAsync(confirmPurchaseOrderWithSupplier),
      cancelPurchaseOrder: guardAsync(cancelPurchaseOrder),
      receivePurchaseOrder: guardAsync(receivePurchaseOrder),
      createInvoice: guardAsync(createInvoice),
      markInvoicePaid: guardAsync(markInvoicePaid),
      updateQuotationStatus: guardAsync(updateQuotationStatus),
      convertQuotationToInvoice: guardAsync(convertQuotationToInvoice),
      voidInvoice: guardAsync(voidInvoice),
      addCustomPaymentMethod: guardAsync(addCustomPaymentMethod),
      createExpense: guardAsync(createExpense),
      createBill: guardAsync(createBill),
      createBranch: guardAsync(createBranch),
      switchBranch,
      addStaffMember: guardAsync(addStaffMember),
      updateStaffMember: guardAsync(updateStaffMember),
      setStaffPin: guardAsync(setStaffPin),
      verifyStaffPin,
      switchPosCashier: guardAsync(switchPosCashier),
      clearPosCashier: guardSync(clearPosCashier),
      toggleClockIn: guardAsync(toggleClockIn),
      clockByEmployeeId: guardAsync(clockByEmployeeId),
      undoAttendanceScan: guardAsync(undoAttendanceScan),
      setShiftOvertimeOverride: guardAsync(setShiftOvertimeOverride),
      saveAttendanceBreakPolicy: guardAsync(saveAttendanceBreakPolicy),
      updateAttendanceShift: guardAsync(updateAttendanceShift),
      setPayslipPayAdjustment: guardAsync(setPayslipPayAdjustment),
      saveStaffStatutoryConfig: guardAsync(saveStaffStatutoryConfig),
      bulkSaveStaffStatutoryConfigs: guardAsync(bulkSaveStaffStatutoryConfigs),
      confirmPayrollPayout: guardAsync(confirmPayrollPayout),
      voidPayrollPayout: guardAsync(voidPayrollPayout),
      fetchAttendanceHistory,
      openRegister: guardAsync(openRegister),
      updateRegisterMetadata: guardAsync(updateRegisterMetadata),
      addCashTransaction: guardAsync(addCashTransaction),
      generateXReading: guardAsync(generateXReading),
      closeDay: guardAsync(closeDay),
      logReadingAudit: async (input) => {
        if (isSubscriptionReadOnly) return;
        return logReadingAudit(input);
      },
      saveRecipe: guardAsync(saveRecipe),
      produceBatch: guardAsync(produceBatch),
      addSerialNumber: guardAsync(addSerialNumber),
      addSerialNumbers: guardAsync(addSerialNumbers),
      updateSerialNumber: guardAsync(updateSerialNumber),
      deleteSerialNumber: guardAsync(deleteSerialNumber),
      reconcileSerializedStock: guardAsync(reconcileSerializedStock),
      restoreSerialSyncStock: guardAsync(restoreSerialSyncStock),
      toggleOnlineChannel: guardAsync(toggleOnlineChannel),
      saveShopSettings: guardAsync(saveShopSettings),
      dismissReceiptMigrationNotice: guardAsync(dismissReceiptMigrationNotice),
      switchBusiness,
      syncBusinessLogo: guardAsync(syncBusinessLogo),
      completeOnboardingSetup: async (input) => {
        if (!input.createNew && state.businessId && isSubscriptionReadOnly) {
          throw new SubscriptionReadOnlyError();
        }
        return completeOnboardingSetup(input);
      },
      saveTables: guardAsync(saveTables),
      sendCartToTableProduction: guardAsync(sendCartToTableProduction),
      updateTableProductionStatus: guardAsync(updateTableProductionStatus),
      formatPhp,
    };
  }, [
    isSubscriptionReadOnly,
    state,
    loading,
    t,
    refresh,
    updateState,
    signOut,
    addToCart,
    setCartQty,
    setCartLineUnit,
    setCartLineSerials,
    removeCartLine,
    clearCart,
    holdCurrentOrder,
    resumeHeldOrder,
    completeSale,
    refundSale,
    collectCustomerBalance,
    payBill,
    markBill2307Issued,
    markExpense2307Issued,
    markAllNotificationsRead,
    offlineSales,
    offlineMutations,
    offlinePendingCount,
    offlineSyncing,
    offlineLastSyncedAt,
    syncOfflineQueue,
    discardOfflineSaleItem,
    discardOfflineMutationItem,
    adjustStockCount,
    recordWastage,
    upsertExpiryEntry,
    writeOffExpiryEntry,
    clearExpiryEntry,
    moveStock,
    createItem,
    bulkCreateItems,
    updateItem,
    bulkAssignBarcodes,
    deleteItem,
    addOptionToItem,
    removeOptionChoice,
    removeOptionGroupFromItem,
    createCategory,
    createUnit,
    saveItemUnitConversions,
    createCustomer,
    updateCustomer,
    updateCustomerEmail,
    createSupplier,
    updateSupplier,
    createPurchaseOrder,
    approvePurchaseOrder,
    confirmPurchaseOrderWithSupplier,
    cancelPurchaseOrder,
    receivePurchaseOrder,
    createInvoice,
    markInvoicePaid,
    updateQuotationStatus,
    convertQuotationToInvoice,
    voidInvoice,
    addCustomPaymentMethod,
    createExpense,
    createBill,
    createBranch,
    switchBranch,
    addStaffMember,
    updateStaffMember,
    setStaffPin,
    verifyStaffPin,
    switchPosCashier,
    clearPosCashier,
    toggleClockIn,
    clockByEmployeeId,
    undoAttendanceScan,
    setShiftOvertimeOverride,
    saveAttendanceBreakPolicy,
    updateAttendanceShift,
    setPayslipPayAdjustment,
    saveStaffStatutoryConfig,
    bulkSaveStaffStatutoryConfigs,
    confirmPayrollPayout,
    voidPayrollPayout,
    fetchAttendanceHistory,
    openRegister,
    updateRegisterMetadata,
    addCashTransaction,
    generateXReading,
    closeDay,
    logReadingAudit,
    saveRecipe,
    produceBatch,
    addSerialNumber,
    addSerialNumbers,
    updateSerialNumber,
    deleteSerialNumber,
    reconcileSerializedStock,
    restoreSerialSyncStock,
    toggleOnlineChannel,
    saveShopSettings,
    dismissReceiptMigrationNotice,
    switchBusiness,
    syncBusinessLogo,
    completeOnboardingSetup,
    saveTables,
    sendCartToTableProduction,
    updateTableProductionStatus,
    formatPhp,
  ]);

  const posCartValue = useMemo<PosCartCtx>(() => {
    const guardSync = <Args extends unknown[]>(fn: (...args: Args) => void) => {
      return (...args: Args): void => {
        if (isSubscriptionReadOnly) {
          toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
          return;
        }
        fn(...args);
      };
    };
    return {
      cart: localCart,
      activeDiscount: localDiscount,
      addToCart: guardSync(addToCart),
      setCartQty: guardSync(setCartQty),
      setCartLineUnit: guardSync(setCartLineUnit),
      setCartLineSerials: guardSync(setCartLineSerials),
      setActiveDiscount: guardSync(setLocalDiscount),
      removeCartLine: guardSync(removeCartLine),
      clearCart: guardSync(clearCart),
    };
  }, [
    isSubscriptionReadOnly,
    localCart,
    localDiscount,
    addToCart,
    setCartQty,
    setCartLineUnit,
    setCartLineSerials,
    setLocalDiscount,
    removeCartLine,
    clearCart,
  ]);

  return (
    <PosCartContext.Provider value={posCartValue}>
      <ShopStoreContext.Provider value={contextValue}>{children}</ShopStoreContext.Provider>
    </PosCartContext.Provider>
  );
}

export function usePosCart(): PosCartCtx {
  const ctx = useContext(PosCartContext);
  if (!ctx) {
    throw new Error("usePosCart must be used inside ShopStoreProvider");
  }
  return ctx;
}

export function useShopStore() {
  const ctx = useContext(ShopStoreContext);
  if (!ctx) {
    throw new Error("useShopStore must be used inside ShopStoreProvider");
  }
  return ctx;
}
