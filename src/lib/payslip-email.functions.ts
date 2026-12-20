/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";
import {
  buildEmployeePayslipEmailHtml,
  buildEmployeePayslipPlainText,
  type EnrichedPayslipRow,
} from "@/lib/payroll-statutory";
import { formatDateRangeLabel } from "@/lib/payslip";

const PAYSLIP_SENDER_ROLES = new Set(["owner", "admin", "manager", "hr", "accountant"]);

const PayslipEmailInputSchema = z.object({
  businessId: z.string().uuid(),
  staffId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recipientEmail: z.string().trim().email().max(254),
  payslip: z.object({
    name: z.string().trim().min(1).max(160),
    role: z.string().trim().min(1).max(80),
    employeeCode: z.string().trim().max(40).optional().default(""),
    taxStatus: z.string().trim().max(24).optional().default("Regular"),
    refCode: z.string().trim().min(1).max(60),
    regularPay: z.number().finite().min(0),
    overtimePay: z.number().finite().min(0),
    overtimeMinutes: z.number().finite().min(0),
    effectiveBasePay: z.number().finite().min(0),
    isBasePayOverridden: z.boolean(),
    additionAmount: z.number().finite().min(0),
    allowanceLabel: z.string().trim().max(60).optional().default("Allowance / Additions"),
    grossEarnings: z.number().finite().min(0),
    sssEmployee: z.number().finite().min(0),
    philHealthEmployee: z.number().finite().min(0),
    pagIbigEmployee: z.number().finite().min(0),
    withholdingTax: z.number().finite().min(0),
    otherDeductions: z.number().finite().min(0),
    otherDeductionLabel: z.string().trim().max(60).optional().default("Other Deductions"),
    totalDeductions: z.number().finite().min(0),
    netTakeHomePay: z.number().finite().min(0),
  }),
});

export type SendPayslipEmailResult =
  | { sent: true; provider: "resend"; messageId: string | null }
  | { sent: false; reason: "not_configured" | "provider_error"; message: string };

/**
 * Sends a formatted employee payslip email via Resend.
 * Requires an authenticated business member with payroll permissions and verifies
 * that the recipient matches the employee's saved email address on record.
 */
export const sendPayslipEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => PayslipEmailInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<SendPayslipEmailResult> => {
    const supabase = context.supabase as any;

    const { data: role, error: roleError } = await supabase.rpc("business_role", {
      _business_id: data.businessId,
    });
    if (roleError || !PAYSLIP_SENDER_ROLES.has(String(role ?? "").toLowerCase())) {
      throw new Error("You do not have permission to email payslips for this workspace.");
    }

    const [
      { data: business, error: bizError },
      { data: employee, error: empError },
      { data: compliance },
    ] = await Promise.all([
      supabase
        .from("businesses")
        .select("id, name, email, address, currency")
        .eq("id", data.businessId)
        .maybeSingle(),
      supabase
        .from("employees")
        .select("id, name, email, employee_code")
        .eq("business_id", data.businessId)
        .eq("id", data.staffId)
        .maybeSingle(),
      supabase
        .from("business_compliance")
        .select("business_address, tin, base_currency")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);

    if (bizError || !business) {
      throw new Error("Could not load business details for this payslip.");
    }
    if (empError || !employee) {
      throw new Error("Employee record not found in this workspace.");
    }

    const savedEmail =
      typeof employee.email === "string" ? employee.email.trim().toLowerCase() : "";
    if (!savedEmail || savedEmail !== data.recipientEmail.trim().toLowerCase()) {
      throw new Error("Payslip email must match the employee's saved email address.");
    }

    const resendKey = readServerEnv("RESEND_API_KEY");
    if (!resendKey) {
      return {
        sent: false,
        reason: "not_configured",
        message:
          "Email service is not configured yet. Download the PDF or configure RESEND_API_KEY.",
      };
    }

    const currency =
      (typeof compliance?.base_currency === "string" && compliance.base_currency.trim()) ||
      (typeof business.currency === "string" && business.currency.trim()) ||
      "PHP";

    const businessName = String(business.name || "Daraven");
    const periodLabel = formatDateRangeLabel(data.startDate, data.endDate);

    const rowForEmail = {
      staffId: String(employee.id),
      name: String(employee.name || data.payslip.name),
      employeeCode: String(employee.employee_code || data.payslip.employeeCode || ""),
      role: data.payslip.role,
      email: savedEmail,
      phone: "",
      regularPay: data.payslip.regularPay,
      overtimePay: data.payslip.overtimePay,
      overtimeMinutes: data.payslip.overtimeMinutes,
      effectiveBasePay: data.payslip.effectiveBasePay,
      isBasePayOverridden: data.payslip.isBasePayOverridden,
      additionAmount: data.payslip.additionAmount,
      allowanceLabel: data.payslip.allowanceLabel,
      otherDeductions: data.payslip.otherDeductions,
      otherDeductionLabel: data.payslip.otherDeductionLabel,
      grossEarnings: data.payslip.grossEarnings,
      totalDeductions: data.payslip.totalDeductions,
      netTakeHomePay: data.payslip.netTakeHomePay,
      refCode: data.payslip.refCode,
      statutory: {
        mode: "auto",
        taxStatus: data.payslip.taxStatus,
        sssEmployee: data.payslip.sssEmployee,
        sssEmployer: 0,
        philHealthEmployee: data.payslip.philHealthEmployee,
        philHealthEmployer: 0,
        pagIbigEmployee: data.payslip.pagIbigEmployee,
        pagIbigEmployer: 0,
        withholdingTax: data.payslip.withholdingTax,
        totalEmployeeStatutory:
          data.payslip.sssEmployee +
          data.payslip.philHealthEmployee +
          data.payslip.pagIbigEmployee +
          data.payslip.withholdingTax,
        totalEmployerStatutory: 0,
        activeTags: [],
      },
    } as unknown as EnrichedPayslipRow;

    const fromAddress =
      readServerEnv("RECEIPT_FROM_EMAIL") ?? "Daraven Payroll <onboarding@resend.dev>";
    const replyTo =
      typeof business.email === "string" && business.email.includes("@")
        ? business.email.trim()
        : undefined;

    const html = buildEmployeePayslipEmailHtml({
      row: rowForEmail,
      businessName,
      businessAddress: compliance?.business_address || business.address || null,
      businessTin: compliance?.tin || null,
      currency,
      startDate: data.startDate,
      endDate: data.endDate,
    });
    const text = buildEmployeePayslipPlainText({
      row: rowForEmail,
      businessName,
      currency,
      startDate: data.startDate,
      endDate: data.endDate,
    });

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
        subject: `Payslip (${periodLabel}) — ${businessName}`,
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
        message: json?.message || "Email provider could not deliver this payslip.",
      };
    }

    return {
      sent: true,
      provider: "resend",
      messageId: json?.id ?? null,
    };
  });
