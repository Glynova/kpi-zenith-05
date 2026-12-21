/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";
import {
  buildInvoiceGmailPayload,
  buildPurchaseOrderGmailPayload,
} from "@/lib/gmail-document-payloads";
import type { PurchaseOrderPrintable } from "@/lib/po-workflow";
import type { ShopInvoice } from "@/lib/shop-store";

const DOCUMENT_SENDER_ROLES = new Set([
  "owner",
  "admin",
  "manager",
  "staff",
  "accountant",
  "cashier",
]);

const InvoiceLineSchema = z.object({
  id: z.string().max(120).optional(),
  name: z.string().trim().min(1).max(200),
  qty: z.number().finite().positive(),
  price: z.number().finite().min(0),
  unit: z.string().trim().max(40).optional(),
});

const PurchaseOrderLineSchema = z.object({
  name: z.string().trim().min(1).max(200),
  ordered: z.number().finite().positive(),
  unit: z.string().trim().max(40).optional(),
  unitCost: z.number().finite().min(0),
});

const DocumentEmailInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("invoice"),
    businessId: z.string().uuid(),
    invoiceId: z.string().uuid(),
    recipientEmail: z.string().trim().email().max(254),
    invoice: z.object({
      customerName: z.string().trim().min(1).max(200),
      customerTin: z.string().trim().max(80).optional(),
      customerAddress: z.string().trim().max(400).optional(),
      customerPhone: z.string().trim().max(80).optional(),
      status: z.enum(["Paid", "Unpaid", "Late", "Quotation", "Void"]),
      issuedDate: z.string().trim().max(40),
      dueDate: z.string().trim().max(40),
      note: z.string().trim().max(1000).optional(),
      items: z.array(InvoiceLineSchema).min(1).max(200),
    }),
  }),
  z.object({
    kind: z.literal("purchase_order"),
    businessId: z.string().uuid(),
    purchaseOrderId: z.string().uuid(),
    recipientEmail: z.string().trim().email().max(254),
    po: z.object({
      date: z.string().trim().max(40),
      expectedDate: z.string().trim().max(40).optional().nullable(),
      approvedAt: z.string().trim().max(60).optional().nullable(),
      sentAt: z.string().trim().max(60).optional().nullable(),
      notes: z.string().trim().max(1000).optional().nullable(),
      supplierName: z.string().trim().min(1).max(200),
      supplierContact: z.string().trim().max(160).optional(),
      supplierPhone: z.string().trim().max(80).optional(),
      supplierEmail: z.string().trim().max(254).optional(),
      supplierAddress: z.string().trim().max(400).optional(),
      items: z.array(PurchaseOrderLineSchema).min(1).max(200),
    }),
  }),
]);

export type SendFormattedDocumentEmailResult =
  | { sent: true; provider: "resend"; messageId: string | null }
  | { sent: false; reason: "not_configured" | "provider_error"; message: string };

/**
 * Sends a formatted HTML Invoice/Quotation or Purchase Order email via Resend.
 * Rebuilds HTML server-side from verified workspace records and validated structured lines
 * rather than accepting raw HTML from the browser.
 */
export const sendFormattedDocumentEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => DocumentEmailInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<SendFormattedDocumentEmailResult> => {
    const supabase = context.supabase as any;

    const { data: role, error: roleError } = await supabase.rpc("business_role", {
      _business_id: data.businessId,
    });
    if (roleError || !DOCUMENT_SENDER_ROLES.has(String(role ?? "").toLowerCase())) {
      throw new Error("You do not have permission to send document emails for this workspace.");
    }

    const [{ data: business, error: bizError }, { data: compliance }] = await Promise.all([
      supabase
        .from("businesses")
        .select("id, name, email, phone, address, currency")
        .eq("id", data.businessId)
        .maybeSingle(),
      supabase
        .from("business_compliance")
        .select("business_address, tin, base_currency")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);

    if (bizError || !business) {
      throw new Error("Could not load business details for this email.");
    }

    const resendKey = readServerEnv("RESEND_API_KEY");
    if (!resendKey) {
      return {
        sent: false,
        reason: "not_configured",
        message: "Server email service is not configured yet.",
      };
    }

    const businessName = String(business.name || "Daraven");
    const businessAddress = String(compliance?.business_address || business.address || "");
    const businessPhone = String(business.phone || "");
    const businessEmail = String(business.email || "");
    const businessTin = String(compliance?.tin || "");
    const currencyCode = String(
      compliance?.base_currency || business.currency || "PHP",
    ).toUpperCase();

    let subject: string;
    let html: string;
    let text: string;

    if (data.kind === "invoice") {
      const { data: invRow, error: invError } = await supabase
        .from("invoices")
        .select("id, invoice_number, total, paid, status, issue_date, due_date")
        .eq("business_id", data.businessId)
        .eq("id", data.invoiceId)
        .maybeSingle();

      if (invError || !invRow) {
        throw new Error("Invoice or quotation not found in this workspace.");
      }

      const invoiceModel = {
        id: String(invRow.id),
        invoiceNumber: String(invRow.invoice_number),
        customerName: data.invoice.customerName,
        customerTin: data.invoice.customerTin,
        customerAddress: data.invoice.customerAddress,
        status: data.invoice.status,
        issuedDate: String(data.invoice.issuedDate || invRow.issue_date || ""),
        dueDate: String(data.invoice.dueDate || invRow.due_date || ""),
        amount: Number(invRow.total ?? 0),
        paid: Number(invRow.paid ?? 0),
        note: data.invoice.note,
        items: data.invoice.items.map((item, idx) => ({
          id: item.id ?? `line-${idx}`,
          name: item.name,
          qty: item.qty,
          price: item.price,
          unit: item.unit,
        })),
      } as ShopInvoice;

      const payload = buildInvoiceGmailPayload({
        invoice: invoiceModel,
        customerEmail: data.recipientEmail,
        customerAddress: data.invoice.customerAddress,
        customerPhone: data.invoice.customerPhone,
        businessName,
        businessAddress,
        businessPhone,
        businessTin,
        currencyCode,
      });

      subject = payload.subject;
      html = payload.bodyHtml ?? payload.bodyText;
      text = payload.bodyText;
    } else {
      const { data: poRow, error: poError } = await supabase
        .from("purchase_orders")
        .select("id, po_number, status, total, order_date, expected_date, notes")
        .eq("business_id", data.businessId)
        .eq("id", data.purchaseOrderId)
        .maybeSingle();

      if (poError || !poRow) {
        throw new Error("Purchase order not found in this workspace.");
      }

      const poModel: PurchaseOrderPrintable = {
        poNumber: String(poRow.po_number),
        status: String(poRow.status || "draft"),
        date: String(data.po.date || poRow.order_date || ""),
        expectedDate: data.po.expectedDate ?? poRow.expected_date ?? null,
        approvedAt: data.po.approvedAt ?? null,
        sentAt: data.po.sentAt ?? null,
        notes: data.po.notes ?? poRow.notes ?? null,
        supplierName: data.po.supplierName,
        supplierContact: data.po.supplierContact,
        supplierPhone: data.po.supplierPhone,
        supplierEmail: data.po.supplierEmail || data.recipientEmail,
        supplierAddress: data.po.supplierAddress,
        total: Number(poRow.total ?? 0),
        items: data.po.items.map((item) => ({
          name: item.name,
          ordered: item.ordered,
          unit: item.unit,
          unitCost: item.unitCost,
        })),
      };

      const payload = buildPurchaseOrderGmailPayload({
        po: poModel,
        businessName,
        businessAddress,
        businessPhone,
        businessEmail,
        currencyCode,
      });

      subject = payload.subject;
      html = payload.bodyHtml ?? payload.bodyText;
      text = payload.bodyText;
    }

    const fromAddress =
      readServerEnv("RECEIPT_FROM_EMAIL") ?? `${businessName} <onboarding@resend.dev>`;
    const replyTo = businessEmail.includes("@") ? businessEmail.trim() : undefined;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [data.recipientEmail.trim()],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        html,
        text,
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      id?: string;
      message?: string;
    } | null;

    if (!res.ok) {
      return {
        sent: false,
        reason: "provider_error",
        message: json?.message || "Email provider could not deliver this formatted email.",
      };
    }

    return {
      sent: true,
      provider: "resend",
      messageId: json?.id ?? null,
    };
  });
