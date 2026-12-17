/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { parseSaleFulfillmentNotes } from "@/lib/pos-order-details";
import {
  buildReceiptEmailHtml,
  buildReceiptEmailSubject,
  isReceiptEmailAuthorized,
} from "@/lib/receipt-email";
import { buildReceiptPlainText, type ThermalReceiptPayload } from "@/lib/thermal-printer";
import { getCountryPack, reconcileTaxStatusWithCompliance } from "@/lib/tax/packs";
import {
  buildPhPosComplianceFooterLines,
  buildThermalReceiptPayloadFromSaleAndSnapshots,
  parseReceiptPresentationSnapshot,
} from "@/lib/tax/receipt-template";
import { TAX_TABLES } from "@/lib/tax/service";

const ReceiptEmailInputSchema = z.object({
  businessId: z.string().uuid(),
  saleId: z.string().uuid(),
  recipientEmail: z.string().trim().email().max(254),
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
    const { data: sale, error: saleError } = await supabase
      .from("sales")
      .select(
        "id, business_id, customer_id, sale_number, sale_date, created_at, status, inventory_posted, payment_method, subtotal, discount, statutory_discount_type, statutory_buyer_id, statutory_buyer_tin, tax, total, vatable_amount, vat_amount, vat_exempt_amount, zero_rated_amount, non_vat_amount, currency, notes",
      )
      .eq("id", data.saleId)
      .eq("business_id", data.businessId)
      .maybeSingle();

    if (saleError) throw new Error("Could not load this sale receipt.");
    if (!sale || sale.status !== "completed" || sale.inventory_posted !== true) {
      throw new Error("Only completed sales can be emailed as receipts.");
    }

    const { data: role, error: roleError } = await supabase.rpc("business_role", {
      _business_id: sale.business_id,
    });
    if (roleError) throw new Error("You do not have permission to email this receipt.");
    if (!sale.customer_id) throw new Error("This sale has no saved customer email.");

    const [
      { data: business },
      { data: customer },
      { data: compliance },
      { data: taxProfileRow },
      { data: shopSettingsRow },
      { data: saleItems },
      snapshotResult,
    ] = await Promise.all([
      supabase
        .from("businesses")
        .select("id, name, email, phone, address, currency, timezone")
        .eq("id", sale.business_id)
        .maybeSingle(),
      supabase
        .from("customers")
        .select("id, name, email, notes")
        .eq("business_id", sale.business_id)
        .eq("id", sale.customer_id)
        .maybeSingle(),
      supabase
        .from("business_compliance")
        .select(
          "jurisdiction, timezone, legal_name, business_address, tin, invoice_title, base_currency, vat_registration_type, is_vat_registered, pos_accreditation_no, pos_ptu_no, machine_id_no, updated_at",
        )
        .eq("business_id", sale.business_id)
        .maybeSingle(),
      supabase
        .from(TAX_TABLES.businessTaxProfiles)
        .select(
          "country_code, tax_status, statutory_discount_config, eis_config, invoice_template_config, updated_at",
        )
        .eq("business_id", sale.business_id)
        .maybeSingle(),
      supabase
        .from("business_settings")
        .select("extra")
        .eq("business_id", sale.business_id)
        .maybeSingle(),
      supabase
        .from("sale_items")
        .select("product_name, quantity, unit_price, notes, serial_ids")
        .eq("business_id", sale.business_id)
        .eq("sale_id", sale.id)
        .order("created_at"),
      supabase
        .from("document_tax_snapshots")
        .select("inputs_json")
        .eq("business_id", sale.business_id)
        .eq("document_id", sale.id)
        .in("document_type", ["sale", "pos_sale"])
        .order("computed_at")
        .limit(1000),
    ]);
    const savedEmail = typeof customer?.email === "string" ? customer.email.trim() : "";
    if (
      !business ||
      !customer ||
      !isReceiptEmailAuthorized(String(role ?? ""), savedEmail, data.recipientEmail)
    ) {
      throw new Error("Receipt email must match the saved email for this sale's customer.");
    }
    if (!Array.isArray(saleItems) || saleItems.length === 0) {
      throw new Error("This sale has no saved receipt lines.");
    }

    const resendKey = readServerEnv("RESEND_API_KEY");
    if (!resendKey) {
      return {
        sent: false,
        reason: "not_configured",
        message: "Server email service is not configured yet.",
      };
    }

    const createdAt = String(sale.created_at ?? sale.sale_date);
    const parsedFulfillment = parseSaleFulfillmentNotes(
      typeof sale.notes === "string" ? sale.notes : null,
    );
    const extra = ((shopSettingsRow as any)?.extra ?? {}) as Record<string, any>;
    const shopShowVat =
      typeof extra.show_vat_on_receipt === "boolean"
        ? extra.show_vat_on_receipt
        : extra.receipt_print && typeof extra.receipt_print.showTaxDetails === "boolean"
          ? Boolean(extra.receipt_print.showTaxDetails)
          : true;
    const customerTaxId =
      (typeof sale.statutory_buyer_tin === "string" && sale.statutory_buyer_tin.trim()) ||
      (typeof customer.notes === "string"
        ? customer.notes.match(/(?:TIN|UEN|EIN|VAT|GST|TAX ID)[:\s#]*([A-Z0-9-]{4,})/i)?.[1]
        : undefined);
    const buyerIdNo =
      typeof sale.statutory_buyer_id === "string" && sale.statutory_buyer_id.trim()
        ? sale.statutory_buyer_id.trim()
        : undefined;
    const legacyInv = ((taxProfileRow as any)?.invoice_template_config ?? {}) as Record<
      string,
      any
    >;
    const legacyCountry = resolvePackCountryCode(
      String((taxProfileRow as any)?.country_code ?? compliance?.jurisdiction ?? "PH"),
    );
    const resolvedTaxStatus = reconcileTaxStatusWithCompliance({
      countryCode: legacyCountry,
      profileRow: taxProfileRow as any,
      complianceRow: compliance as any,
    });
    const resolvedVatRegistered =
      legacyCountry === "PH"
        ? resolvedTaxStatus === "vat_registered"
        : Boolean(compliance?.is_vat_registered);
    const eightPercentOption = Boolean(
      (taxProfileRow as any)?.statutory_discount_config?.eightPercentIncomeTaxOption,
    );
    const legacyComplianceLines =
      legacyCountry === "PH"
        ? buildPhPosComplianceFooterLines({
            countryCode: "PH",
            fields: {
              posSupplierName: legacyInv.posSupplierName,
              posSupplierAddress: legacyInv.posSupplierAddress,
              posSupplierTin: legacyInv.posSupplierTin,
              posAccreditationNo: legacyInv.posAccreditationNo ?? compliance?.pos_accreditation_no,
              posAccreditationDateIssued: legacyInv.posAccreditationDateIssued,
              posAccreditationValidUntil: legacyInv.posAccreditationValidUntil,
              posPtuNo: legacyInv.posPtuNo ?? compliance?.pos_ptu_no,
              posPtuDateIssued: legacyInv.posPtuDateIssued,
              posPtuValidUntil: legacyInv.posPtuValidUntil,
              machineIdNo: legacyInv.machineIdNo ?? compliance?.machine_id_no,
            },
          })
        : [];
    const resolvedCurrency = String(
      sale.currency ?? compliance?.base_currency ?? business.currency ?? "PHP",
    );
    const shopTimezone =
      (typeof business.timezone === "string" && business.timezone.trim()) ||
      (typeof compliance?.timezone === "string" && compliance.timezone.trim()) ||
      getCountryPack(legacyCountry).timezone;
    const saleItemSerialIds = Array.from(
      new Set(
        saleItems.flatMap((item: any) =>
          Array.isArray(item.serial_ids) ? item.serial_ids.map(String).filter(Boolean) : [],
        ),
      ),
    );
    const serialNumberById = new Map<string, string>();
    if (saleItemSerialIds.length > 0) {
      const { data: serialRows } = await supabase
        .from("serial_numbers")
        .select("id, serial_number")
        .eq("business_id", sale.business_id)
        .in("id", saleItemSerialIds);
      for (const row of (serialRows ?? []) as Array<{ id?: unknown; serial_number?: unknown }>) {
        if (row.id && typeof row.serial_number === "string" && row.serial_number.trim()) {
          serialNumberById.set(String(row.id), row.serial_number.trim());
        }
      }
    }

    const receiptItems = saleItems.map((item: any) => {
      const serialIds = Array.isArray(item.serial_ids)
        ? item.serial_ids.map(String).filter(Boolean)
        : [];
      const serialNumbers = serialIds
        .map((id: string) => serialNumberById.get(id))
        .filter(
          (sn: string | undefined): sn is string => typeof sn === "string" && sn.trim().length > 0,
        );
      return {
        name: String(item.product_name ?? "Item"),
        qty: Number(item.quantity ?? 0),
        price: Number(item.unit_price ?? 0),
        ...(item.notes ? { note: String(item.notes) } : {}),
        ...(serialIds.length > 0 ? { serialIds } : {}),
        ...(serialNumbers.length > 0 ? { serialNumbers } : {}),
      };
    });
    const legacyLegalWording =
      typeof legacyInv.legalWording === "string" && legacyInv.legalWording.trim()
        ? legacyInv.legalWording.trim()
        : undefined;
    // Older deployments may not have the snapshot table yet; never recompute their saved tax.
    if (
      snapshotResult.error &&
      snapshotResult.error.code !== "42P01" &&
      snapshotResult.error.code !== "PGRST205"
    ) {
      throw new Error("Could not load this sale's saved tax receipt.");
    }
    const frozen = (snapshotResult.data ?? [])
      .map((row: any) => parseReceiptPresentationSnapshot(row.inputs_json?.receiptPresentation))
      .find((snapshot: unknown) => snapshot != null);
    const builtPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: String(sale.id),
        receiptNo: String(sale.sale_number),
        createdAt,
        timezone: shopTimezone,
        customerName: String(customer.name),
        buyerTaxId: customerTaxId,
        orderType: parsedFulfillment.orderType,
        orderTypeLabel: parsedFulfillment.orderTypeLabel,
        tableLabel: parsedFulfillment.tableLabel,
        fulfillmentNote: parsedFulfillment.fulfillmentNote,
        method: String(sale.payment_method ?? "Cash"),
        items: receiptItems,
        subtotal: Number(sale.subtotal ?? 0),
        discountLabel:
          typeof sale.statutory_discount_type === "string"
            ? sale.statutory_discount_type
            : undefined,
        discountAmount: Number(sale.discount ?? 0),
        discountIdNumber: buyerIdNo,
        total: Number(sale.total ?? 0),
        tax: Number(sale.tax ?? 0),
        vatableAmount: sale.vatable_amount != null ? Number(sale.vatable_amount) : undefined,
        vatAmount: sale.vat_amount != null ? Number(sale.vat_amount) : undefined,
        vatExemptAmount:
          sale.vat_exempt_amount != null ? Number(sale.vat_exempt_amount) : undefined,
        zeroRatedAmount:
          sale.zero_rated_amount != null ? Number(sale.zero_rated_amount) : undefined,
        nonVatAmount: sale.non_vat_amount != null ? Number(sale.non_vat_amount) : undefined,
        receiptSnapshot: frozen ?? null,
      },
      shopFallback: {
        shopName: String(business.name),
        address: compliance?.business_address ?? business.address ?? undefined,
        tin: compliance?.tin ?? undefined,
        phone: business.phone ?? undefined,
        currencyCode: resolvedCurrency,
        timezone: shopTimezone,
        showVat: shopShowVat,
        countryCode: legacyCountry,
        taxStatus: resolvedTaxStatus,
        vatRegistered: resolvedVatRegistered,
        eightPercentIncomeTaxOption: eightPercentOption,
      },
      serialLookupById: serialNumberById,
    });
    const receiptPayload: ThermalReceiptPayload = frozen
      ? builtPayload
      : {
          ...builtPayload,
          invoiceTitle: compliance?.invoice_title ?? builtPayload.invoiceTitle,
          legalEntityName: compliance?.legal_name ?? builtPayload.legalEntityName,
          legalWording: legacyLegalWording ?? builtPayload.legalWording,
          ...(legacyComplianceLines.length > 0 ? { complianceLines: legacyComplianceLines } : {}),
          ...(legacyCountry !== "PH" &&
          legacyCountry !== "SG" &&
          shopShowVat &&
          Number(sale.tax ?? 0) > 0 &&
          (!builtPayload.taxBreakdown || builtPayload.taxBreakdown.length === 0)
            ? {
                taxBreakdown: [
                  {
                    label: "Taxable sales",
                    amount: Number(sale.total ?? 0) - Number(sale.tax ?? 0),
                  },
                  { label: "Tax", amount: Number(sale.tax ?? 0) },
                ],
              }
            : {}),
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
        to: [savedEmail],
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
