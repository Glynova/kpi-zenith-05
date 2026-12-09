/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";
import { buildReceiptEmailHtml, buildReceiptEmailSubject } from "@/lib/receipt-email";
import { buildReceiptPlainText, type ThermalReceiptPayload } from "@/lib/thermal-printer";

const ReceiptEmailInputSchema = z.object({
  businessId: z.string().uuid(),
  recipientEmail: z.string().trim().email().max(254),
  receiptNo: z.string().trim().min(1).max(80),
  countryCode: z.string().trim().max(10).optional(),
  invoiceTitle: z.string().trim().max(120).optional(),
  shopName: z.string().trim().max(160),
  legalEntityName: z.string().trim().max(200).optional(),
  shopAddress: z.string().trim().max(300).optional(),
  addressLines: z.array(z.string().trim().max(300)).max(6).optional(),
  shopPhone: z.string().trim().max(60).optional(),
  tin: z.string().trim().max(60).optional(),
  taxIdLines: z
    .array(z.object({ label: z.string().trim().max(60), value: z.string().trim().max(120) }))
    .max(8)
    .optional(),
  taxBreakdown: z
    .array(
      z.object({
        label: z.string().trim().max(120),
        amount: z.number().finite(),
        emphasis: z.boolean().optional(),
      }),
    )
    .max(12)
    .optional(),
  createdAt: z.string().trim().max(80),
  timeLabel: z.string().trim().max(80).optional(),
  cashierName: z.string().trim().max(120).optional(),
  customerName: z.string().trim().max(160).optional(),
  paymentMethod: z.string().trim().min(1).max(60),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        qty: z.number().finite().positive(),
        price: z.number().finite().nonnegative(),
        note: z.string().trim().max(200).optional(),
      }),
    )
    .min(1)
    .max(300),
  subtotal: z.number().finite().nonnegative(),
  discountLabel: z.string().trim().max(120).optional(),
  discountAmount: z.number().finite().nonnegative(),
  total: z.number().finite().nonnegative(),
  cashGiven: z.number().finite().nonnegative().optional(),
  changeGiven: z.number().finite().nonnegative().optional(),
  gcashRef: z.string().trim().max(120).optional(),
  currencyCode: z.string().trim().min(3).max(6).optional(),
  showVat: z.boolean().optional(),
  footer: z.string().trim().max(240).optional(),
});

export type SendReceiptEmailResult =
  | { sent: true; provider: "resend"; messageId: string | null }
  | { sent: false; reason: "not_configured" | "provider_error"; message: string };

/** Sends an itemized digital receipt to the customer email via Resend when configured on the server. */
export const sendReceiptEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => ReceiptEmailInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<SendReceiptEmailResult> => {
    const supabase = context.supabase as any;
    const { data: business, error: bizError } = await supabase
      .from("businesses")
      .select("id, email")
      .eq("id", data.businessId)
      .maybeSingle();

    if (bizError) {
      throw new Error(bizError.message);
    }
    if (!business) {
      throw new Error("Unauthorized: you do not have access to this business");
    }

    const resendKey = readServerEnv("RESEND_API_KEY");
    if (!resendKey) {
      return {
        sent: false,
        reason: "not_configured",
        message: "Server email service is not configured yet.",
      };
    }

    const receiptPayload: ThermalReceiptPayload = {
      receiptNo: data.receiptNo,
      countryCode: data.countryCode,
      invoiceTitle: data.invoiceTitle,
      shopName: data.shopName,
      legalEntityName: data.legalEntityName,
      shopAddress: data.shopAddress,
      addressLines: data.addressLines,
      shopPhone: data.shopPhone,
      tin: data.tin,
      taxIdLines: data.taxIdLines,
      taxBreakdown: data.taxBreakdown,
      createdAt: data.createdAt,
      timeLabel: data.timeLabel,
      cashierName: data.cashierName,
      customerName: data.customerName,
      paymentMethod: data.paymentMethod,
      items: data.items,
      subtotal: data.subtotal,
      discountLabel: data.discountLabel,
      discountAmount: data.discountAmount,
      total: data.total,
      cashGiven: data.cashGiven,
      changeGiven: data.changeGiven,
      gcashRef: data.gcashRef,
      currencyCode: data.currencyCode ?? "PHP",
      showVat: data.showVat,
      footer: data.footer,
    };

    const fromAddress =
      readServerEnv("RECEIPT_FROM_EMAIL") ?? "Daraven Receipts <onboarding@resend.dev>";
    const replyTo =
      typeof business.email === "string" && business.email.includes("@")
        ? business.email.trim()
        : undefined;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [data.recipientEmail],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject: buildReceiptEmailSubject(receiptPayload.receiptNo, receiptPayload.shopName),
        html: buildReceiptEmailHtml(receiptPayload),
        text: buildReceiptPlainText(receiptPayload),
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      id?: string;
      message?: string;
      name?: string;
    } | null;

    if (!res.ok) {
      return {
        sent: false,
        reason: "provider_error",
        message: json?.message || "Email provider could not deliver this receipt.",
      };
    }

    return {
      sent: true,
      provider: "resend",
      messageId: json?.id ?? null,
    };
  });
