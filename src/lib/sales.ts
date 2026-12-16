import type { ChosenAddon } from "@/lib/addons";
/**
 * Universal sales engine.
 *
 * Pure calculation helpers live at the top (no I/O, easy to reason about), and
 * the service layer below wraps the database engine functions. The database is
 * always the authority: `complete_sale()` and `post_sales_return()` are the only
 * paths that touch inventory, so the UI never invents stock or cost maths.
 */
import { callRpc, typedDb, type Row } from "@/lib/db";
import { extractErrorDetails } from "@/lib/setup-helpers";
import type { Json } from "@/integrations/supabase/types";

export const DOCUMENT_TYPES = ["quote", "sales_order", "pos_sale", "sale", "return"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOC_PREFIX: Record<DocumentType, string> = {
  quote: "QT",
  sales_order: "SO",
  pos_sale: "SALE",
  sale: "SALE",
  return: "RET",
};

export const DOC_LABEL: Record<DocumentType, string> = {
  quote: "Quote",
  sales_order: "Sales Order",
  pos_sale: "POS Sale",
  sale: "Sale",
  return: "Sales Return",
};

export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "accepted",
  "rejected",
  "expired",
  "converted",
  "cancelled",
];

export const ORDER_STATUSES = [
  "draft",
  "pending_approval",
  "confirmed",
  "partially_fulfilled",
  "fulfilled",
  "cancelled",
  "closed",
];

export const PAYMENT_STATUSES = [
  "unpaid",
  "partially_paid",
  "paid",
  "refunded",
  "partially_refunded",
  "voided",
];

export const PAYMENT_METHODS = [
  "cash",
  "card",
  "bank_transfer",
  "digital_wallet",
  "credit",
  "other",
];
export const SALES_CHANNELS = [
  "pos",
  "online",
  "website",
  "marketplace",
  "phone",
  "manual",
  "wholesale",
  "other",
];
export const SALES_SOURCES = ["pos", "website", "mobile_app", "marketplace", "api", "manual"];
export const CUSTOMER_TYPES = [
  "walk_in",
  "individual",
  "business",
  "wholesale",
  "corporate",
  "online",
  "other",
];
export const PRICE_TIERS = ["default", "wholesale", "vip", "corporate"];
export const RETURN_CONDITIONS = ["resellable", "damaged", "defective", "expired", "other"];
export const DELIVERY_STATUSES = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
];
export const CUSTOMER_STATUSES = [
  "order_received",
  "processing",
  "ready",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
];
export const INVENTORY_TIMINGS = [
  {
    value: "sale_completed",
    label: "When the sale is completed",
    hint: "Best for POS and counter sales.",
  },
  {
    value: "payment_completed",
    label: "When payment is completed",
    hint: "Stock leaves once the money is in.",
  },
  {
    value: "fulfillment",
    label: "When the order is fulfilled",
    hint: "Best for e-commerce and wholesale.",
  },
];

/** Which order statuses may follow the current one. */
export const ORDER_TRANSITIONS: Record<string, string[]> = {
  draft: ["pending_approval", "confirmed", "cancelled"],
  pending_approval: ["confirmed", "draft", "cancelled"],
  confirmed: ["partially_fulfilled", "fulfilled", "cancelled"],
  partially_fulfilled: ["fulfilled", "cancelled"],
  fulfilled: ["closed"],
  cancelled: [],
  closed: [],
};

export const QUOTE_TRANSITIONS: Record<string, string[]> = {
  draft: ["sent", "cancelled"],
  sent: ["accepted", "rejected", "expired", "cancelled"],
  accepted: ["converted", "cancelled"],
  rejected: [],
  expired: [],
  converted: [],
  cancelled: [],
};

export function canTransition(doc: DocumentType, from: string, to: string) {
  const map = doc === "quote" ? QUOTE_TRANSITIONS : ORDER_TRANSITIONS;
  return (map[from] ?? []).includes(to);
}

/* ------------------------------------------------------------------ maths */

export function round2(n: number) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export type CartLine = {
  key: string;
  product_id: string;
  variant_id?: string | null;
  product_name: string;
  sku?: string | null;
  unit?: string | null;
  quantity: number;
  unit_price: number;
  unit_cost?: number;
  discount: number;
  discount_type?: "amount" | "percent";
  tax_rate: number;
  tax_type?: "VAT" | "VAT_EXEMPT" | "ZERO_RATED";
  notes?: string | null;
  condition?: string | null;
  batch_id?: string | null;
  serial_ids?: string[] | null;
  available?: number;
  stock_tracked?: boolean;
  negative_stock_mode?: "inherit" | "allow" | "block";
  addons?: ChosenAddon[];
};

export type LineTotals = {
  gross: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
};

/** Line maths. Handles percentage/fixed discounts and inclusive/exclusive tax. */
export function lineTotals(line: CartLine, taxInclusive: boolean): LineTotals {
  const gross = round2(Number(line.quantity || 0) * Number(line.unit_price || 0));
  const raw = Number(line.discount || 0);
  const discount = round2(
    line.discount_type === "percent"
      ? (gross * Math.min(Math.max(raw, 0), 100)) / 100
      : Math.min(Math.max(raw, 0), gross),
  );
  const after = round2(gross - discount);
  const rate =
    line.tax_type && line.tax_type !== "VAT" ? 0 : Math.max(Number(line.tax_rate || 0), 0) / 100;
  if (taxInclusive) {
    const net = round2(after / (1 + rate));
    return { gross, discount, net, tax: round2(after - net), total: after };
  }
  const tax = round2(after * rate);
  return { gross, discount, net: after, tax, total: round2(after + tax) };
}

export type OrderTotals = {
  subtotal: number;
  itemDiscount: number;
  orderDiscount: number;
  discount: number;
  tax: number;
  shipping: number;
  otherCharges: number;
  total: number;
  cost: number;
};

export function orderTotals(
  lines: CartLine[],
  opts: {
    taxInclusive?: boolean;
    orderDiscount?: number;
    orderDiscountType?: "amount" | "percent";
    shipping?: number;
    otherCharges?: number;
  } = {},
): OrderTotals {
  const inclusive = !!opts.taxInclusive;
  let subtotal = 0;
  let itemDiscount = 0;
  let tax = 0;
  let cost = 0;
  for (const l of lines) {
    const t = lineTotals(l, inclusive);
    subtotal += t.net;
    itemDiscount += t.discount;
    tax += t.tax;
    cost += Number(l.unit_cost || 0) * Number(l.quantity || 0);
  }
  subtotal = round2(subtotal);
  itemDiscount = round2(itemDiscount);
  const rawOrder = Number(opts.orderDiscount || 0);
  const orderDiscount = round2(
    opts.orderDiscountType === "percent"
      ? (subtotal * Math.min(Math.max(rawOrder, 0), 100)) / 100
      : Math.min(Math.max(rawOrder, 0), subtotal),
  );
  // Tax scales with the discounted net so an order discount never creates tax
  // on money the customer did not pay.
  const scale = subtotal > 0 ? (subtotal - orderDiscount) / subtotal : 1;
  const scaledTax = round2(tax * scale);
  const shipping = round2(Number(opts.shipping || 0));
  const otherCharges = round2(Number(opts.otherCharges || 0));
  const discount = round2(itemDiscount + orderDiscount);
  return {
    subtotal,
    itemDiscount,
    orderDiscount,
    discount,
    tax: scaledTax,
    shipping,
    otherCharges,
    total: Math.max(0, round2(subtotal - orderDiscount + scaledTax + shipping + otherCharges)),
    cost: round2(cost),
  };
}

export type VatBreakdown = {
  vatable: number;
  vat: number;
  exempt: number;
  zeroRated: number;
};

/**
 * BIR receipt classification of an order: net sales split by line tax type,
 * scaled by the order discount exactly like orderTotals so the parts add up
 * to the header subtotal − order discount and VAT equals the header tax.
 */
export function orderVatBreakdown(
  lines: CartLine[],
  opts: {
    taxInclusive?: boolean;
    orderDiscount?: number;
    orderDiscountType?: "amount" | "percent";
  } = {},
): VatBreakdown {
  const totals = orderTotals(lines, opts);
  const scale =
    totals.subtotal > 0 ? (totals.subtotal - totals.orderDiscount) / totals.subtotal : 1;
  let vatable = 0;
  let exempt = 0;
  let zeroRated = 0;
  for (const l of lines) {
    const t = lineTotals(l, !!opts.taxInclusive);
    const type = (l.tax_type ?? "VAT").toUpperCase();
    if (type === "ZERO_RATED") zeroRated += t.net;
    else if (type === "VAT_EXEMPT" || type === "EXEMPT") exempt += t.net;
    else if (t.tax > 0) vatable += t.net;
    else exempt += t.net;
  }
  const z = round2(zeroRated * scale);
  const e = round2(exempt * scale);
  // Vatable absorbs rounding so the parts always reconcile to the header.
  const v = round2(totals.subtotal - totals.orderDiscount - z - e);
  return {
    vatable: vatable > 0 || v > 0.02 ? Math.max(v, 0) : 0,
    vat: totals.tax,
    exempt: e,
    zeroRated: z,
  };
}

export function paymentStatusFor(total: number, paid: number, refunded = 0) {
  if (refunded > 0 && paid <= 0.009) return "refunded";
  if (refunded > 0) return "partially_refunded";
  if (paid <= 0.009) return "unpaid";
  if (paid + 0.009 >= total) return "paid";
  return "partially_paid";
}

export type StatutoryDiscountRule = {
  rate: number;
  vat_treatment: string;
  require_tin?: boolean;
};

export function validateStatutoryDiscount(input: {
  type: string | null | undefined;
  buyerName: string;
  buyerId: string;
  buyerTin: string;
  rule: StatutoryDiscountRule | null | undefined;
  orderDiscount: number;
  orderDiscountType: "amount" | "percent";
  eligibleConfirmed: boolean;
  lines: CartLine[];
}): string | null {
  if (!input.type) return null;
  if (!input.buyerName.trim() || !input.buyerId.trim()) {
    return "Statutory discounts require the buyer name and ID number";
  }
  if (input.rule?.require_tin !== false && !input.buyerTin.trim()) {
    return "This statutory discount requires the buyer TIN";
  }
  if (!input.rule || input.rule.rate <= 0 || input.rule.vat_treatment === "manual_review") {
    return "Configure and verify this statutory discount rate and VAT treatment first";
  }
  if (input.orderDiscountType !== "percent" || input.orderDiscount !== input.rule.rate) {
    return "The applied statutory discount must match the configured percentage";
  }
  if (!input.eligibleConfirmed) {
    return "Confirm the sale items qualify for this statutory discount";
  }
  if (
    input.rule.vat_treatment === "eligible_items_exempt" &&
    input.lines.some((line) => line.tax_type !== "VAT_EXEMPT")
  ) {
    return "All eligible items must use the configured VAT-exempt tax type";
  }
  return null;
}

export function grossProfit(revenue: number, cogs: number) {
  const profit = round2(Number(revenue || 0) - Number(cogs || 0));
  const margin = Number(revenue || 0) > 0 ? (profit / Number(revenue)) * 100 : 0;
  return { revenue: round2(Number(revenue || 0)), cogs: round2(Number(cogs || 0)), profit, margin };
}

export function availableCredit(customer: Row | null | undefined) {
  const limit = Number(customer?.credit_limit ?? 0);
  const balance = Number(customer?.balance ?? 0);
  return { limit, balance, available: Math.max(round2(limit - balance), 0) };
}

/**
 * Price priority: customer-specific -> customer tier -> product/variant price.
 */
export function resolvePrice(
  product: Row,
  variant: Row | null | undefined,
  customer: Row | null | undefined,
  priceLists: Row[],
  quantity = 1,
): number {
  const matches = priceLists.filter(
    (p) =>
      p.product_id === product.id &&
      (p.variant_id ?? null) === (variant?.id ?? null) &&
      Number(p.min_quantity ?? 0) <= quantity,
  );
  const specific = matches
    .filter((p) => customer?.id && p.customer_id === customer.id)
    .sort((a, b) => Number(b.min_quantity ?? 0) - Number(a.min_quantity ?? 0))[0];
  if (specific) return Number(specific.price);
  const tier =
    customer?.price_tier && customer.price_tier !== "default" ? customer.price_tier : null;
  if (tier) {
    const tiered = matches
      .filter((p) => !p.customer_id && p.tier === tier)
      .sort((a, b) => Number(b.min_quantity ?? 0) - Number(a.min_quantity ?? 0))[0];
    if (tiered) return Number(tiered.price);
  }
  return Number(variant?.selling_price ?? product.selling_price ?? 0);
}

export function stockLabel(available: number, reorder = 0) {
  if (available <= 0) return { label: "Out of stock", tone: "destructive" as const };
  if (reorder > 0 && available <= reorder)
    return { label: "Low stock", tone: "secondary" as const };
  return { label: "Available", tone: "outline" as const };
}

/* --------------------------------------------------------------- services */

export async function nextDocNumber(businessId: string, prefix: string) {
  const { data, error } = await callRpc("next_doc_number", {
    _business_id: businessId,
    _prefix: prefix,
  });
  if (error) throw error;
  return data as string;
}

export type SaleDraft = {
  businessId: string;
  documentType: DocumentType;
  customerId?: string | null;
  locationId?: string | null;
  registerId?: string | null;
  channel?: string;
  source?: string;
  currency?: string;
  exchangeRate?: number;
  taxInclusive?: boolean;
  saleDate?: string;
  dueDate?: string | null;
  expectedDate?: string | null;
  expiresOn?: string | null;
  paymentTerms?: string | null;
  salespersonId?: string | null;
  paymentMethod?: string | null;
  notes?: string | null;
  status?: string;
  orderDiscount?: number;
  orderDiscountType?: "amount" | "percent";
  shipping?: number;
  otherCharges?: number;
  shippingAddress?: string | null;
  billingAddress?: string | null;
  shippingMethod?: string | null;
  quoteId?: string | null;
  salesOrderId?: string | null;
  originalSaleId?: string | null;
  returnReason?: string | null;
  statutoryDiscountType?: string | null;
  statutoryBuyerName?: string | null;
  statutoryBuyerId?: string | null;
  statutoryBuyerTin?: string | null;
  statutoryDiscountAmount?: number;
  statutoryEligibilityConfirmed?: boolean;
  createdBy?: string | null;
  payments?: Array<{
    method: string;
    amount: number;
    tendered?: number | null;
    reference?: string | null;
    notes?: string | null;
  }>;
  lines: CartLine[];
};

/** Atomically creates a sales document, its items, and initial payments. */
export async function createSale(draft: SaleDraft) {
  const lines = draft.lines.filter((l) => l.product_id && Number(l.quantity) > 0);
  if (!lines.length) throw new Error("Add at least one item");

  const totals = orderTotals(lines, {
    taxInclusive: draft.taxInclusive,
    orderDiscount: draft.orderDiscount,
    orderDiscountType: draft.orderDiscountType,
    shipping: draft.shipping,
    otherCharges: draft.otherCharges,
  });

  const header = {
    business_id: draft.businessId,
    document_type: draft.documentType,
    customer_id: draft.customerId || null,
    location_id: draft.locationId || null,
    register_id: draft.registerId || null,
    channel: draft.channel ?? (draft.documentType === "pos_sale" ? "pos" : "manual"),
    source: draft.source ?? null,
    currency: draft.currency ?? null,
    exchange_rate: draft.exchangeRate ?? 1,
    tax_inclusive: !!draft.taxInclusive,
    sale_type: draft.documentType,
    status: draft.status ?? "draft",
    payment_method: draft.paymentMethod ?? "cash",
    payment_status: "unpaid",
    sale_date: draft.saleDate ?? new Date().toISOString().slice(0, 10),
    due_date: draft.dueDate ?? null,
    expected_date: draft.expectedDate ?? null,
    expires_on: draft.expiresOn ?? null,
    payment_terms: draft.paymentTerms ?? null,
    salesperson_id: draft.salespersonId ?? null,
    subtotal: totals.subtotal,
    discount: totals.discount,
    discount_type: draft.orderDiscountType ?? "amount",
    discount_value: draft.orderDiscount ?? 0,
    tax: totals.tax,
    shipping: totals.shipping,
    other_charges: totals.otherCharges,
    total: totals.total,
    paid: 0,
    cost_total: 0,
    base_total: round2(totals.total * (draft.exchangeRate || 1)),
    notes: draft.notes ?? null,
    shipping_address: draft.shippingAddress ?? null,
    billing_address: draft.billingAddress ?? null,
    shipping_method: draft.shippingMethod ?? null,
    delivery_status: draft.shippingMethod ? "pending" : null,
    quote_id: draft.quoteId ?? null,
    sales_order_id: draft.salesOrderId ?? null,
    original_sale_id: draft.originalSaleId ?? null,
    return_reason: draft.returnReason ?? null,
    statutory_discount_type: draft.statutoryDiscountType ?? null,
    statutory_buyer_name: draft.statutoryBuyerName ?? null,
    statutory_buyer_id: draft.statutoryBuyerId ?? null,
    statutory_buyer_tin: draft.statutoryBuyerTin ?? null,
    statutory_discount_amount: draft.statutoryDiscountAmount ?? 0,
    statutory_eligibility_confirmed: draft.statutoryEligibilityConfirmed ?? false,
    created_by: draft.createdBy ?? null,
  };

  const inclusive = !!draft.taxInclusive;
  const itemPayload = lines.map((line) => {
    const totals = lineTotals(line, inclusive);
    return {
      product_id: line.product_id,
      variant_id: line.variant_id ?? null,
      product_name: line.product_name,
      sku: line.sku ?? null,
      unit: line.unit ?? null,
      batch_id: line.batch_id ?? null,
      serial_ids: line.serial_ids ?? null,
      quantity: line.quantity,
      unit_price: line.unit_price,
      unit_cost: line.unit_cost ?? 0,
      discount: Number(line.discount || 0),
      discount_type: line.discount_type ?? "amount",
      tax_rate: line.tax_rate ?? 0,
      tax_type: line.tax_type ?? "VAT",
      tax: totals.tax,
      total: totals.total,
      condition: line.condition ?? null,
      notes: line.notes ?? null,
      addons: (line.addons ?? []).map((addon) => ({
        option_id: addon.option_id,
        group_name: addon.group_name,
        option_name: addon.option_name,
        extra_price: addon.extra_price,
        extra_cost: addon.extra_cost,
      })),
    };
  });
  const paymentPayload = (draft.payments ?? [])
    .filter((payment) => Number(payment.amount) > 0)
    .map((payment) => ({
      method: payment.method,
      amount: round2(Number(payment.amount)),
      tendered: payment.tendered ?? null,
      reference: payment.reference ?? null,
      notes: payment.notes ?? null,
    }));

  const { data: saleId, error } = await callRpc("create_sale", {
    header: header as unknown as Json,
    items: itemPayload as unknown as Json,
    payments: paymentPayload as unknown as Json,
  });
  if (error) throw toSalesError(error, "Could not create sale.");
  if (typeof saleId !== "string" || !saleId) {
    throw new Error("The sale was created without returning its id");
  }
  const { data: sale, error: fetchError } = await typedDb
    .from("sales")
    .select("*")
    .eq("id", saleId)
    .single();
  if (fetchError) throw toSalesError(fetchError, "Could not load created sale.");
  return sale as Row;
}

export async function recordPayment(input: {
  businessId: string;
  saleId: string;
  method: string;
  amount: number;
  tendered?: number | null;
  registerId?: string | null;
  reference?: string | null;
  isRefund?: boolean;
  createdBy?: string | null;
}) {
  if (!(Number(input.amount) > 0)) throw new Error("Payment amount must be greater than zero");
  const { error } = await typedDb.from("sale_payments").insert({
    business_id: input.businessId,
    sale_id: input.saleId,
    register_id: input.registerId || null,
    method: input.method,
    amount: round2(input.amount),
    tendered: input.tendered ?? null,
    change_given: input.tendered ? Math.max(round2(input.tendered - input.amount), 0) : 0,
    is_refund: !!input.isRefund,
    reference: input.reference ?? null,
    created_by: input.createdBy ?? null,
  });
  if (error) throw toSalesError(error, "Could not record payment.");
}

export async function createAndCompletePosSale(input: {
  saleId: string;
  businessId: string;
  customerId?: string | null;
  locationId?: string | null;
  registerId?: string | null;
  currency: string;
  taxInclusive: boolean;
  saleDate: string;
  orderDiscount: number;
  orderDiscountType: "amount" | "percent";
  statutoryDiscountType?: string | null;
  statutoryDiscountAmount?: number | null;
  statutoryBuyerName?: string | null;
  statutoryBuyerId?: string | null;
  statutoryBuyerTin?: string | null;
  statutoryEligibilityConfirmed?: boolean;
  lines: CartLine[];
  paymentMethod?: string | null;
  payments: Array<{
    method: string;
    amount: number;
    tendered?: number | null;
    reference?: string | null;
  }>;
  offline?: boolean;
  pin?: string | null;
  notes?: string | null;
}) {
  const lines = input.lines.filter((line) => line.product_id && Number(line.quantity) > 0);
  if (!lines.length) throw new Error("Add at least one item");

  const totals = orderTotals(lines, {
    taxInclusive: input.taxInclusive,
    orderDiscount: input.orderDiscount,
    orderDiscountType: input.orderDiscountType,
  });
  const paymentMethod =
    input.paymentMethod ??
    (input.payments.length > 1 ? "split" : (input.payments[0]?.method ?? "cash"));
  const salePayload = {
    id: input.saleId,
    business_id: input.businessId,
    customer_id: input.customerId ?? null,
    location_id: input.locationId ?? null,
    register_id: input.registerId ?? null,
    source: input.offline ? "pos_offline" : "pos",
    currency: input.currency,
    exchange_rate: 1,
    tax_inclusive: input.taxInclusive,
    sale_date: input.saleDate,
    payment_method: paymentMethod,
    discount_type: input.orderDiscountType,
    discount_value: input.orderDiscount,
    statutory_discount_type: input.statutoryDiscountType ?? null,
    statutory_buyer_name: input.statutoryBuyerName ?? null,
    statutory_buyer_id: input.statutoryBuyerId ?? null,
    statutory_buyer_tin: input.statutoryBuyerTin ?? null,
    statutory_discount_amount: input.statutoryDiscountType
      ? round2(Number(input.statutoryDiscountAmount ?? totals.orderDiscount))
      : 0,
    statutory_eligibility_confirmed: input.statutoryEligibilityConfirmed ?? false,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    base_total: totals.total,
    notes: input.notes ?? null,
  };
  const itemPayload = lines.map((line) => {
    const lineAmount = lineTotals(line, input.taxInclusive);
    return {
      product_id: line.product_id,
      variant_id: line.variant_id ?? null,
      product_name: line.product_name,
      sku: line.sku ?? null,
      unit: line.unit ?? null,
      quantity: line.quantity,
      unit_price: line.unit_price,
      unit_cost: line.unit_cost ?? 0,
      discount: lineAmount.discount,
      discount_type: line.discount_type ?? "amount",
      tax_rate: line.tax_rate,
      tax_type: line.tax_type ?? "VAT",
      tax: lineAmount.tax,
      total: lineAmount.total,
      serial_ids: line.serial_ids?.length ? line.serial_ids : null,
      condition: line.condition ?? null,
      notes: line.notes ?? null,
      addons: (line.addons ?? []).map((addon) => ({
        option_id: addon.option_id,
        group_name: addon.group_name,
        option_name: addon.option_name,
        extra_price: addon.extra_price,
        extra_cost: addon.extra_cost,
      })),
    };
  });
  const paymentPayload = input.payments
    .filter((payment) => Number(payment.amount) > 0)
    .map((payment) => ({
      method: payment.method,
      amount: round2(Number(payment.amount)),
      tendered: payment.tendered ?? null,
      reference: payment.reference ?? null,
    }));

  const { data, error } = await callRpc("create_complete_pos_sale", {
    _sale: salePayload as unknown as Json,
    _items: itemPayload as unknown as Json,
    _payments: paymentPayload as unknown as Json,
    _pin: input.pin ?? undefined,
  });
  if (error) throw toSalesError(error, "Could not complete sale.");
  if (!data) {
    throw new Error("POS checkout returned no completed sale record.");
  }
  return data as Row;
}

export class ManagerApprovalRequiredError extends Error {
  constructor(message = "Manager approval is required to complete this sale") {
    super(message);
    this.name = "ManagerApprovalRequiredError";
  }
}

export function toSalesError(err: unknown, fallback = "Could not complete sale."): Error {
  if (err instanceof ManagerApprovalRequiredError) return err;
  const extracted = extractErrorDetails(err, fallback);
  if (extracted.message.toLowerCase().includes("manager approval")) {
    return new ManagerApprovalRequiredError(extracted.message);
  }
  const baseErr =
    err instanceof Error && err.message.trim() === extracted.message
      ? err
      : new Error(extracted.message, err instanceof Error ? { cause: err } : undefined);
  return Object.assign(baseErr, {
    ...(extracted.code ? { code: extracted.code } : {}),
    ...(extracted.details ? { details: extracted.details } : {}),
    ...(extracted.hint ? { hint: extracted.hint } : {}),
  });
}

/** Posts inventory, COGS, receivables and cash for a sale. Idempotent server-side. */
export async function completeSale(saleId: string, opts?: { pin?: string | null }) {
  if (opts?.pin) {
    const { data, error: approvalError } = await callRpc("approve_negative_stock_sale", {
      _sale_id: saleId,
      _pin: opts.pin,
    });
    if (approvalError) throw toSalesError(approvalError, "Manager approval failed.");
    const approval = data as { approved?: boolean; message?: string } | null;
    if (!approval?.approved)
      throw new Error(approval?.message ?? "Manager approval was not granted");
  }

  const { error } = await callRpc("complete_sale", { _sale_id: saleId });
  if (!error) return;
  throw toSalesError(error, "Could not complete sale.");
}

export async function postSalesReturn(returnId: string) {
  const { error } = await callRpc("post_sales_return", { _return_id: returnId });
  if (error) throw toSalesError(error, "Could not post sales return.");
}

export async function closeRegister(registerId: string, actual: number, reason: string) {
  const { data, error } = await callRpc("close_register", {
    _register_id: registerId,
    _actual: actual,
    _reason: reason || "",
  });
  if (error) throw toSalesError(error, "Could not close register.");
  return Number(data ?? 0);
}

export async function reserveInventory(input: {
  businessId: string;
  saleId: string;
  locationId?: string | null;
  lines: CartLine[];
  createdBy?: string | null;
}) {
  const rows = input.lines
    .filter((l) => l.product_id && Number(l.quantity) > 0)
    .map((l) => ({
      business_id: input.businessId,
      product_id: l.product_id,
      variant_id: l.variant_id || null,
      warehouse_id: input.locationId || null,
      sale_id: input.saleId,
      quantity: l.quantity,
      status: "active",
      created_by: input.createdBy ?? null,
    }))
    .sort(
      (a, b) =>
        (a.product_id ?? "").localeCompare(b.product_id ?? "") ||
        (a.variant_id ?? "").localeCompare(b.variant_id ?? "") ||
        (a.warehouse_id ?? "").localeCompare(b.warehouse_id ?? ""),
    );
  if (!rows.length) return;
  const { error } = await typedDb.from("inventory_reservations").insert(rows);
  if (error) throw toSalesError(error, "Could not reserve inventory.");
}

export async function releaseReservation(saleId: string) {
  const { error } = await typedDb
    .from("inventory_reservations")
    .update({ status: "released" })
    .eq("sale_id", saleId)
    .eq("status", "active");
  if (error) throw toSalesError(error, "Could not release inventory reservation.");
}

/** On-hand and reserved quantities for a location (or company-wide). */
export async function fetchAvailability(businessId: string, locationId?: string | null) {
  let query = typedDb
    .from("inventory_balances")
    .select("product_id, variant_id, warehouse_id, quantity, average_cost")
    .eq("business_id", businessId);
  if (locationId) query = query.eq("warehouse_id", locationId);
  const [{ data: balances }, { data: reservations }] = await Promise.all([
    query,
    typedDb
      .from("inventory_reservations")
      .select("product_id, variant_id, warehouse_id, quantity")
      .eq("business_id", businessId)
      .eq("status", "active"),
  ]);

  const key = (p: string, v?: string | null) => `${p}::${v ?? ""}`;
  const map = new Map<string, { onHand: number; reserved: number; cost: number }>();
  for (const b of (balances ?? []) as Row[]) {
    const k = key(b.product_id, b.variant_id);
    const cur = map.get(k) ?? { onHand: 0, reserved: 0, cost: 0 };
    cur.onHand += Number(b.quantity ?? 0);
    cur.cost = Number(b.average_cost ?? cur.cost);
    map.set(k, cur);
  }
  for (const r of (reservations ?? []) as Row[]) {
    if (locationId && r.warehouse_id && r.warehouse_id !== locationId) continue;
    const k = key(r.product_id, r.variant_id);
    const cur = map.get(k) ?? { onHand: 0, reserved: 0, cost: 0 };
    cur.reserved += Number(r.quantity ?? 0);
    map.set(k, cur);
  }
  return {
    key,
    get(productId: string, variantId?: string | null) {
      const v = map.get(key(productId, variantId)) ?? { onHand: 0, reserved: 0, cost: 0 };
      return { ...v, available: round2(v.onHand - v.reserved) };
    },
  };
}

/** Converts an accepted quote into a sales order without duplicating items. */
export async function convertQuoteToOrder(quote: Row, items: Row[], createdBy?: string | null) {
  const lines: CartLine[] = items.map((i, idx) => ({
    key: `${i.id ?? idx}`,
    product_id: i.product_id,
    variant_id: i.variant_id,
    product_name: i.product_name,
    sku: i.sku,
    unit: i.unit,
    quantity: Number(i.quantity),
    unit_price: Number(i.unit_price),
    unit_cost: Number(i.unit_cost ?? 0),
    discount: Number(i.discount ?? 0),
    discount_type: "amount",
    tax_rate: Number(i.tax_rate ?? 0),
    tax_type: i.tax_type ?? "VAT",
  }));
  const order = await createSale({
    businessId: quote.business_id,
    documentType: "sales_order",
    customerId: quote.customer_id,
    locationId: quote.location_id,
    channel: quote.channel,
    currency: quote.currency,
    exchangeRate: Number(quote.exchange_rate ?? 1),
    taxInclusive: !!quote.tax_inclusive,
    paymentTerms: quote.payment_terms,
    notes: quote.notes,
    status: "confirmed",
    quoteId: quote.id,
    shipping: Number(quote.shipping ?? 0),
    otherCharges: Number(quote.other_charges ?? 0),
    createdBy: createdBy ?? null,
    lines,
  });
  await typedDb.from("sales").update({ status: "converted" }).eq("id", quote.id);
  return order;
}
