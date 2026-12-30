/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type {
  BirAuditLogEntry,
  DocumentSeriesRecord,
  SalesDocumentChannel,
  SalesTaxType,
  UnifiedPaymentMethod,
  UnifiedPaymentRecord,
  UnifiedPaymentTerms,
  UnifiedSalesDocument,
  UnifiedSalesLineItem,
} from "@/lib/unified-sales";

const sb = supabase as any;

export async function listDocumentSeries(businessId: string): Promise<DocumentSeriesRecord[]> {
  const { data, error } = await sb
    .from("document_series")
    .select("*")
    .eq("business_id", businessId)
    .order("channel", { ascending: true })
    .order("terminal_id", { ascending: true });
  if (error) throw new Error(error.message || "Could not load document series.");
  return (data ?? []) as DocumentSeriesRecord[];
}

export async function upsertDocumentSeries(input: {
  businessId: string;
  id?: string;
  channel: SalesDocumentChannel;
  terminalId?: string | null;
  prefix: string;
  currentNumber: number;
  padding?: number;
  ptuOrCasPermitNo?: string | null;
  dateIssued?: string | null;
  validUntil?: string | null;
}): Promise<DocumentSeriesRecord> {
  const payload = {
    business_id: input.businessId,
    channel: input.channel,
    terminal_id: input.terminalId?.trim() || null,
    prefix: input.prefix.trim(),
    current_number: Math.max(0, Math.floor(Number(input.currentNumber) || 0)),
    padding: input.padding ?? 6,
    ptu_or_cas_permit_no: input.ptuOrCasPermitNo?.trim() || null,
    date_issued: input.dateIssued?.trim() || null,
    valid_until: input.validUntil?.trim() || null,
    updated_at: new Date().toISOString(),
  };

  const query = input.id
    ? sb
        .from("document_series")
        .update(payload)
        .eq("id", input.id)
        .eq("business_id", input.businessId)
    : sb.from("document_series").insert(payload);

  const { data, error } = await query.select("*").single();
  if (error) throw new Error(error.message || "Could not save document series.");
  return data as DocumentSeriesRecord;
}

export async function listUnifiedSalesDocuments(
  businessId: string,
  options?: { channel?: SalesDocumentChannel },
): Promise<UnifiedSalesDocument[]> {
  let q = sb
    .from("sales_documents")
    .select("*")
    .eq("business_id", businessId)
    .order("issue_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (options?.channel) {
    q = q.eq("channel", options.channel);
  }

  const { data: docs, error } = await q.limit(200);
  if (error) throw new Error(error.message || "Could not load sales documents.");
  const rows = (docs ?? []) as UnifiedSalesDocument[];
  if (rows.length === 0) return [];

  const ids = rows.map((d) => d.id);
  const [itemsRes, paymentsRes] = await Promise.all([
    sb
      .from("sales_document_items")
      .select("*")
      .eq("business_id", businessId)
      .in("sales_document_id", ids),
    sb
      .from("payments")
      .select("*")
      .eq("business_id", businessId)
      .in("sales_document_id", ids)
      .order("payment_date", { ascending: true }),
  ]);

  const itemsByDoc = new Map<string, UnifiedSalesLineItem[]>();
  for (const row of (itemsRes.data ?? []) as any[]) {
    const list = itemsByDoc.get(row.sales_document_id) ?? [];
    list.push({
      id: row.id,
      product_id: row.product_id ?? null,
      description: row.description,
      quantity: Number(row.quantity),
      unit_price: Number(row.unit_price),
      tax_type: (row.tax_type as SalesTaxType) || "VATABLE",
      line_total: Number(row.line_total),
    });
    itemsByDoc.set(row.sales_document_id, list);
  }

  const paymentsByDoc = new Map<string, UnifiedPaymentRecord[]>();
  for (const row of (paymentsRes.data ?? []) as any[]) {
    const list = paymentsByDoc.get(row.sales_document_id) ?? [];
    list.push({
      id: row.id,
      payment_reference_no: row.payment_reference_no ?? null,
      sales_document_id: row.sales_document_id,
      payment_date: row.payment_date,
      payment_method: (row.payment_method as UnifiedPaymentMethod) || "CASH",
      amount_tendered: Number(row.amount_tendered),
      change_amount: Number(row.change_amount),
      amount_applied: Number(row.amount_applied),
      ewt_withheld_amount: Number(row.ewt_withheld_amount ?? 0),
      ewt_certificate_no: row.ewt_certificate_no ?? null,
      notes: row.notes ?? null,
    });
    paymentsByDoc.set(row.sales_document_id, list);
  }

  return rows.map((d) => ({
    ...d,
    issue_date: d.issue_date ?? "",
    payment_terms: d.payment_terms ?? "DUE_ON_RECEIPT",
    subtotal: Number(d.subtotal ?? 0),
    discount: Number(d.discount ?? 0),
    vatable_sales: Number(d.vatable_sales ?? 0),
    vat_exempt_sales: Number(d.vat_exempt_sales ?? 0),
    zero_rated_sales: Number(d.zero_rated_sales ?? 0),
    vat_amount: Number(d.vat_amount ?? 0),
    ewt_rate: Number(d.ewt_rate ?? 0),
    ewt_amount: Number(d.ewt_amount ?? 0),
    total_amount: Number(d.total_amount ?? 0),
    amount_paid: Number(d.amount_paid ?? 0),
    balance_due: Number(d.balance_due ?? 0),
    reprint_count: Number(d.reprint_count ?? 0),
    items: itemsByDoc.get(d.id) ?? [],
    payments: paymentsByDoc.get(d.id) ?? [],
  }));
}

export async function listBirEJournal(businessId: string): Promise<BirAuditLogEntry[]> {
  const { data, error } = await sb
    .from("audit_logs")
    .select("id, business_id, user_id, action, document_number, payload_snapshot, created_at")
    .eq("business_id", businessId)
    .eq("module", "bir_sales_journal")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message || "Could not load BIR E-Journal.");
  return (data ?? []) as BirAuditLogEntry[];
}

export async function saveSalesInvoiceDraftRpc(payload: {
  businessId: string;
  salesDocumentId?: string;
  customerId?: string | null;
  customerRegisteredName?: string | null;
  customerTin?: string | null;
  customerAddress?: string | null;
  customerBusinessStyle?: string | null;
  issueDate: string;
  dueDate: string;
  paymentTerms: UnifiedPaymentTerms;
  subtotal: number;
  discount: number;
  vatableSales: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  vatAmount: number;
  ewtRate: number;
  ewtAmount: number;
  totalAmount: number;
  notes?: string | null;
  items: UnifiedSalesLineItem[];
}): Promise<{ sales_document_id: string; status: "DRAFT" }> {
  const { data, error } = await sb.rpc("save_sales_invoice_draft", {
    _payload: {
      business_id: payload.businessId,
      sales_document_id: payload.salesDocumentId ?? null,
      customer_id: payload.customerId ?? null,
      customer_registered_name: payload.customerRegisteredName ?? null,
      customer_tin: payload.customerTin ?? null,
      customer_address: payload.customerAddress ?? null,
      customer_business_style: payload.customerBusinessStyle ?? null,
      issue_date: payload.issueDate,
      due_date: payload.dueDate,
      payment_terms: payload.paymentTerms,
      subtotal: payload.subtotal,
      discount: payload.discount,
      vatable_sales: payload.vatableSales,
      vat_exempt_sales: payload.vatExemptSales,
      zero_rated_sales: payload.zeroRatedSales,
      vat_amount: payload.vatAmount,
      ewt_rate: payload.ewtRate,
      ewt_amount: payload.ewtAmount,
      total_amount: payload.totalAmount,
      notes: payload.notes ?? null,
      items: payload.items,
    },
  });
  if (error) throw new Error(error.message || "Could not save draft invoice.");
  return data;
}

export async function issueSalesInvoiceRpc(saleId: string): Promise<{
  sales_document_id: string;
  document_number: string;
  status: "UNPAID";
  balance_due: number;
}> {
  const { data, error } = await sb.rpc("issue_sales_invoice", { _sale_id: saleId });
  if (error) throw new Error(error.message || "Could not issue sales invoice.");
  return data;
}

export async function recordDocumentPaymentRpc(payload: {
  salesDocumentId: string;
  paymentMethod: UnifiedPaymentMethod;
  paymentDate: string;
  amountApplied: number;
  amountTendered?: number;
  ewtWithheldAmount?: number;
  ewtCertificateNo?: string | null;
  notes?: string | null;
}): Promise<{
  payment_id: string;
  payment_reference_no: string;
  status: "PARTIAL" | "PAID";
  balance_due: number;
}> {
  const { data, error } = await sb.rpc("record_document_payment", {
    _payload: {
      sales_document_id: payload.salesDocumentId,
      payment_method: payload.paymentMethod,
      payment_date: payload.paymentDate,
      amount_applied: payload.amountApplied,
      amount_tendered: payload.amountTendered ?? payload.amountApplied,
      ewt_withheld_amount: payload.ewtWithheldAmount ?? 0,
      ewt_certificate_no: payload.ewtCertificateNo ?? null,
      notes: payload.notes ?? null,
    },
  });
  if (error) throw new Error(error.message || "Could not record payment.");
  return data;
}

export async function voidSalesDocumentRpc(
  saleId: string,
  reason: string,
  approvedBy?: string | null,
): Promise<{
  sales_document_id: string;
  document_number: string;
  status: "VOID";
  approved_by?: string;
}> {
  const { data, error } = await sb.rpc("void_sales_document", {
    _sale_id: saleId,
    _reason: reason.trim(),
    _approved_by: approvedBy?.trim() || null,
  });
  if (error) throw new Error(error.message || "Could not void sales invoice.");
  return data;
}

export async function logDocumentReprintRpc(
  saleId: string,
): Promise<{ sales_document_id: string; document_number: string; reprint_count: number }> {
  const { data, error } = await sb.rpc("log_document_reprint", { _sale_id: saleId });
  if (error) throw new Error(error.message || "Could not log reprint.");
  return data;
}

export interface FinalizePosBirDocumentResult {
  sales_document_id: string;
  document_number: string;
  payment_reference_no: string | null;
  payment_references?: string[];
  journal_entry_id?: string | null;
  status: string;
  client_tx_id?: string | null;
  already_finalized: boolean;
  idempotency_hit?: boolean;
}

export { isMissingUnifiedBirRpcError } from "@/lib/unified-sales";

export async function finalizePosBirDocumentRpc(input: {
  saleId: string;
  terminalId?: string | null;
  customerRegisteredName?: string | null;
  customerTin?: string | null;
  customerAddress?: string | null;
  customerBusinessStyle?: string | null;
  clientTxId?: string | null;
}): Promise<FinalizePosBirDocumentResult> {
  const { data, error } = await sb.rpc("finalize_pos_bir_document", {
    _sale_id: input.saleId,
    _terminal_id: input.terminalId?.trim() || null,
    _customer_registered_name: input.customerRegisteredName?.trim() || null,
    _customer_tin: input.customerTin?.trim() || null,
    _customer_address: input.customerAddress?.trim() || null,
    _customer_business_style: input.customerBusinessStyle?.trim() || null,
    _client_tx_id: input.clientTxId?.trim() || null,
  });
  if (error) throw new Error(error.message || "Could not assign BIR Sales Invoice number.");
  return data as FinalizePosBirDocumentResult;
}
