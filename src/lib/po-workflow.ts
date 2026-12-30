import { formatCurrency } from "@/lib/format";
import { buildGmailWebComposeUrl as buildSharedGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { roundMoney2, roundQty4 } from "@/lib/recipes-bom";
import { normalizeUnit, toStockUnit, type UnitConversionRule } from "@/lib/units";

export type PoLifecycleStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "sent"
  | "partially_received"
  | "received"
  | "closed"
  | "cancelled";

export type PoFilterBucket =
  "all" | "pending_approval" | "approved" | "sent" | "partially_received" | "received";

export type ReceivingQualityStatus = "passed" | "partial_issue" | "rejected";

export type PurchaseOrderLineSummary = {
  poItemId?: string;
  itemId: string;
  name: string;
  unit: string;
  stockUnit: string;
  ordered: number;
  received: number;
  damaged: number;
  rejected: number;
  unitCost: number;
};

export type PurchaseOrderPrintable = {
  poNumber: string;
  status: string;
  date: string;
  expectedDate?: string | null;
  approvedAt?: string | null;
  sentAt?: string | null;
  notes?: string | null;
  supplierName: string;
  supplierContact?: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierAddress?: string;
  total: number;
  items: Array<{
    name: string;
    ordered: number;
    unit?: string;
    unitCost: number;
  }>;
};

export type ReceivingInspectionLineInput = {
  poItemId?: string;
  itemId: string;
  name: string;
  stockUnit: string;
  orderedQty: number;
  previouslyProcessedQty: number;
  remainingExpectedQty: number;
  expectedUnit: string;
  expectedUnitCost: number;
  actualDeliveredQty: number;
  actualRejectedQty: number;
  actualUnit: string;
  actualUnitCost: number;
  qualityStatus: ReceivingQualityStatus;
  qualityNotes: string;
};

export type ReceivingInspectionLineComputed = ReceivingInspectionLineInput & {
  conversionFactor: number | null;
  expectedUnitFactor: number;
  remainingExpectedInActualUnit: number;
  expectedCostInActualUnit: number;
  acceptedGoodQty: number;
  acceptedStockQty: number;
  stockUnitCost: number;
  qtyVariance: number;
  costVariancePerUnit: number;
  expectedLineTotal: number;
  actualLineTotal: number;
  totalVariance: number;
  isShortLine: boolean;
  hasVariance: boolean;
  validationError: string | null;
};

export type ReceivingSummary = {
  expectedTotal: number;
  actualTotal: number;
  totalVariance: number;
  totalDeliveredUnits: number;
  totalAcceptedUnits: number;
  totalRejectedUnits: number;
  totalAcceptedStockUnits: number;
  hasAnyVariance: boolean;
  hasShortDelivery: boolean;
  hasErrors: boolean;
  firstError: string | null;
};

export function normalizePoStatus(rawStatus: string | null | undefined): PoLifecycleStatus {
  const s = String(rawStatus ?? "")
    .trim()
    .toLowerCase();
  if (s === "draft") return "draft";
  if (s === "pending_approval") return "pending_approval";
  if (s === "approved") return "approved";
  if (s === "sent" || s === "ordered") return "sent";
  if (s === "partially_received") return "partially_received";
  if (s === "received" || s === "completed") return "received";
  if (s === "closed") return "closed";
  if (s === "cancelled") return "cancelled";
  return "pending_approval";
}

export function poStatusLabel(rawStatus: string | null | undefined): string {
  switch (normalizePoStatus(rawStatus)) {
    case "draft":
      return "Draft";
    case "pending_approval":
      return "Pending approval";
    case "approved":
      return "Approved";
    case "sent":
      return "Confirmed";
    case "partially_received":
      return "Partial";
    case "received":
    case "closed":
      return "Received";
    case "cancelled":
      return "Cancelled";
  }
}

export function poStatusTone(
  rawStatus: string | null | undefined,
): "amber" | "blue" | "green" | "red" {
  switch (normalizePoStatus(rawStatus)) {
    case "pending_approval":
    case "draft":
    case "partially_received":
      return "amber";
    case "approved":
    case "sent":
      return "blue";
    case "received":
    case "closed":
      return "green";
    case "cancelled":
      return "red";
  }
}

export function poFilterMatches(
  rawStatus: string | null | undefined,
  bucket: PoFilterBucket,
): boolean {
  if (bucket === "all") return true;
  const s = normalizePoStatus(rawStatus);
  if (bucket === "pending_approval") return s === "pending_approval" || s === "draft";
  if (bucket === "received") return s === "received" || s === "closed";
  return s === bucket;
}

export function isPoOutreachUnlocked(rawStatus: string | null | undefined): boolean {
  const s = normalizePoStatus(rawStatus);
  return (
    s === "approved" ||
    s === "sent" ||
    s === "partially_received" ||
    s === "received" ||
    s === "closed"
  );
}

export function isPoReceivable(rawStatus: string | null | undefined): boolean {
  const s = normalizePoStatus(rawStatus);
  return s === "approved" || s === "sent" || s === "partially_received";
}

export function resolveUnitConversionFactor(
  fromUnit: string,
  stockUnit: string,
  rules: UnitConversionRule[] = [],
  productId?: string | null,
): number | null {
  const converted = toStockUnit(1, fromUnit, stockUnit, rules, productId);
  if (converted == null || !Number.isFinite(converted) || converted <= 0) return null;
  return converted;
}

export function computeReceivingLineInspection(
  line: ReceivingInspectionLineInput,
  unitConversions: UnitConversionRule[] = [],
): ReceivingInspectionLineComputed {
  const stockUnit = normalizeUnit(line.stockUnit || "pcs");
  const expectedUnit = normalizeUnit(line.expectedUnit || stockUnit);
  const actualUnit = normalizeUnit(line.actualUnit || expectedUnit);

  const expectedUnitFactor =
    resolveUnitConversionFactor(expectedUnit, stockUnit, unitConversions, line.itemId) ?? 1;
  const conversionFactor = resolveUnitConversionFactor(
    actualUnit,
    stockUnit,
    unitConversions,
    line.itemId,
  );

  const delivered = Number(line.actualDeliveredQty);
  const rejected = Number(line.actualRejectedQty);
  const actualCost = Number(line.actualUnitCost);

  let validationError: string | null = null;
  if (!Number.isFinite(delivered) || delivered < 0) {
    validationError = `${line.name}: Delivered quantity cannot be negative.`;
  } else if (!Number.isFinite(rejected) || rejected < 0) {
    validationError = `${line.name}: Rejected/damaged quantity cannot be negative.`;
  } else if (rejected > delivered) {
    validationError = `${line.name}: Rejected quantity cannot exceed delivered quantity.`;
  } else if (!Number.isFinite(actualCost) || actualCost < 0) {
    validationError = `${line.name}: Actual unit cost cannot be negative.`;
  } else if (conversionFactor === null) {
    validationError = `${line.name}: No conversion rule from "${actualUnit}" to "${stockUnit}".`;
  }

  const safeDelivered = Number.isFinite(delivered) && delivered > 0 ? roundQty4(delivered) : 0;
  const safeRejected =
    Number.isFinite(rejected) && rejected > 0 ? Math.min(safeDelivered, roundQty4(rejected)) : 0;
  const safeActualCost =
    Number.isFinite(actualCost) && actualCost >= 0 ? roundMoney2(actualCost) : 0;

  const acceptedGoodQty = roundQty4(Math.max(0, safeDelivered - safeRejected));
  const activeFactor = conversionFactor ?? 1;
  const acceptedStockQty = roundQty4(acceptedGoodQty * activeFactor);
  const stockUnitCost =
    activeFactor > 0 ? roundMoney2(safeActualCost / activeFactor) : safeActualCost;

  const remainingStockExpected = roundQty4(
    Math.max(0, Number(line.remainingExpectedQty || 0)) * expectedUnitFactor,
  );
  const remainingExpectedInActualUnit =
    activeFactor > 0
      ? roundQty4(remainingStockExpected / activeFactor)
      : roundQty4(Math.max(0, Number(line.remainingExpectedQty || 0)));

  const expectedStockUnitCost =
    expectedUnitFactor > 0
      ? Number(line.expectedUnitCost || 0) / expectedUnitFactor
      : Number(line.expectedUnitCost || 0);
  const expectedCostInActualUnit = roundMoney2(expectedStockUnitCost * activeFactor);

  const expectedLineTotal = roundMoney2(
    Math.max(0, Number(line.remainingExpectedQty || 0)) * Number(line.expectedUnitCost || 0),
  );
  const actualLineTotal = roundMoney2(acceptedGoodQty * safeActualCost);

  const qtyVariance = roundQty4(acceptedGoodQty - remainingExpectedInActualUnit);
  const costVariancePerUnit = roundMoney2(safeActualCost - expectedCostInActualUnit);
  const totalVariance = roundMoney2(actualLineTotal - expectedLineTotal);

  const isShortLine = roundQty4(safeDelivered) < roundQty4(remainingExpectedInActualUnit);
  const hasVariance =
    Math.abs(qtyVariance) > 0.0001 ||
    Math.abs(costVariancePerUnit) > 0.009 ||
    safeRejected > 0 ||
    normalizeUnit(actualUnit) !== normalizeUnit(expectedUnit);

  return {
    ...line,
    stockUnit,
    expectedUnit,
    actualUnit,
    conversionFactor,
    expectedUnitFactor,
    remainingExpectedInActualUnit,
    expectedCostInActualUnit,
    acceptedGoodQty,
    acceptedStockQty,
    stockUnitCost,
    qtyVariance,
    costVariancePerUnit,
    expectedLineTotal,
    actualLineTotal,
    totalVariance,
    isShortLine,
    hasVariance,
    validationError,
  };
}

export function computeReceivingSummary(
  lines: ReceivingInspectionLineComputed[],
): ReceivingSummary {
  const expectedTotal = roundMoney2(lines.reduce((sum, l) => sum + l.expectedLineTotal, 0));
  const actualTotal = roundMoney2(lines.reduce((sum, l) => sum + l.actualLineTotal, 0));
  const totalVariance = roundMoney2(actualTotal - expectedTotal);
  const totalDeliveredUnits = roundQty4(
    lines.reduce((sum, l) => sum + Math.max(0, Number(l.actualDeliveredQty || 0)), 0),
  );
  const totalAcceptedUnits = roundQty4(lines.reduce((sum, l) => sum + l.acceptedGoodQty, 0));
  const totalRejectedUnits = roundQty4(
    lines.reduce((sum, l) => sum + Math.max(0, Number(l.actualRejectedQty || 0)), 0),
  );
  const totalAcceptedStockUnits = roundQty4(lines.reduce((sum, l) => sum + l.acceptedStockQty, 0));
  const firstError = lines.find((l) => l.validationError)?.validationError ?? null;

  return {
    expectedTotal,
    actualTotal,
    totalVariance,
    totalDeliveredUnits,
    totalAcceptedUnits,
    totalRejectedUnits,
    totalAcceptedStockUnits,
    hasAnyVariance: lines.some((l) => l.hasVariance),
    hasShortDelivery: lines.some((l) => l.isShortLine),
    hasErrors: Boolean(firstError),
    firstError,
  };
}

export function buildSupplierTelHref(phone: string | null | undefined): string | null {
  const raw = String(phone ?? "").trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d+]/g, "");
  const digitCount = cleaned.replace(/\D/g, "").length;
  if (digitCount < 5) return null;
  return `tel:${cleaned}`;
}

export function formatPurchaseOrderSummaryText(
  po: PurchaseOrderPrintable,
  businessName: string,
  currencyCode: string,
): string {
  const lines = [
    `PURCHASE ORDER ${po.poNumber}`,
    `From: ${businessName || "Shop"}`,
    `Supplier: ${po.supplierName}${po.supplierContact ? ` (${po.supplierContact})` : ""}`,
    `Order date: ${po.date}`,
    ...(po.expectedDate ? [`Expected delivery: ${po.expectedDate}`] : []),
    `Status: ${poStatusLabel(po.status)}`,
    "",
    "Requested items:",
    ...po.items.map((it, idx) => {
      const unitLabel = it.unit?.trim() || "pcs";
      const lineTotal = roundMoney2(Number(it.ordered || 0) * Number(it.unitCost || 0));
      return `${idx + 1}. ${it.name} — ${it.ordered} ${unitLabel} @ ${formatCurrency(it.unitCost, currencyCode)} = ${formatCurrency(lineTotal, currencyCode)}`;
    }),
    "",
    `Estimated total: ${formatCurrency(po.total, currencyCode)}`,
    ...(po.notes?.trim() ? ["", `Notes: ${po.notes.trim()}`] : []),
    "",
    "Please reply or confirm stock availability and delivery schedule. Thank you.",
  ];
  return lines.join("\n");
}

export function isValidSupplierEmail(email: string | null | undefined): boolean {
  const clean = String(email ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && !/[\r\n]/.test(clean);
}

export function sanitizeEmailHeaderValue(value: unknown): string {
  return Array.from(String(value ?? ""))
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? " " : ch;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildPurchaseOrderEmailPayload(
  po: PurchaseOrderPrintable,
  businessName: string,
  currencyCode: string,
): {
  to: string;
  subject: string;
  bodyText: string;
} {
  const rawEmail = String(po.supplierEmail ?? "").trim();
  const to = isValidSupplierEmail(rawEmail) ? rawEmail : "";
  const subject = sanitizeEmailHeaderValue(
    `Purchase Order ${po.poNumber} — ${businessName || "Order Request"}`,
  );
  const bodyText = formatPurchaseOrderSummaryText(po, businessName, currencyCode);
  return { to, subject, bodyText };
}

export type PoOutreachDraftAction = "preview" | "direct";

/**
 * Enforces that a supplier has a valid saved email address before opening
 * either the HTML preview modal or a direct Gmail web draft.
 */
export function resolvePoOutreachDraftAction(params: {
  supplierEmail?: string | null;
  action: PoOutreachDraftAction;
}): { kind: "prompt_email" | "proceed"; action: PoOutreachDraftAction } {
  const valid = isValidSupplierEmail(String(params.supplierEmail ?? "").trim());
  return {
    kind: valid ? "proceed" : "prompt_email",
    action: params.action,
  };
}

export function buildPurchaseOrderMailtoUrl(
  po: PurchaseOrderPrintable,
  businessName: string,
  currencyCode: string,
): string {
  const { to, subject, bodyText } = buildPurchaseOrderEmailPayload(po, businessName, currencyCode);
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
}

export function buildGmailWebComposeUrl(
  po: PurchaseOrderPrintable,
  businessName: string,
  currencyCode: string,
): string {
  const { to, subject, bodyText } = buildPurchaseOrderEmailPayload(po, businessName, currencyCode);
  return buildSharedGmailWebComposeUrl({
    to,
    subject,
    body: bodyText,
    truncationNote:
      "... (List truncated for browser link — use Copy PO summary or Print/PDF PO if needed.)",
  });
}

export function buildGmailDraftOpenUrl(draftOrMessageId?: string | null): string {
  const cleanId = String(draftOrMessageId ?? "").trim();
  if (!cleanId || !/^[A-Za-z0-9_-]{4,128}$/.test(cleanId)) {
    return "https://mail.google.com/mail/u/0/#drafts";
  }
  return `https://mail.google.com/mail/u/0/#drafts?compose=${encodeURIComponent(cleanId)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeRfc2047Subject(subject: string): string {
  const clean = sanitizeEmailHeaderValue(subject);
  // Encode non-ASCII subjects cleanly using RFC 2047 UTF-8 Base64 words.
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  return `=?UTF-8?B?${bytesToBase64(bytes)}?=`;
}

export function buildRfc2822MimeMessage(input: {
  to: string;
  subject: string;
  bodyText: string;
  from?: string | null;
}): string {
  const to = sanitizeEmailHeaderValue(input.to);
  if (!isValidSupplierEmail(to)) {
    throw new Error("A valid recipient email address is required.");
  }
  const subject = encodeRfc2047Subject(input.subject);
  const fromClean = sanitizeEmailHeaderValue(input.from);
  const headers = [
    ...(fromClean ? [`From: ${fromClean}`] : []),
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  const bodyB64 = bytesToBase64(new TextEncoder().encode(input.bodyText.replace(/\r?\n/g, "\r\n")));
  const wrappedBody = bodyB64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
  return `${headers.join("\r\n")}\r\n\r\n${wrappedBody}\r\n`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

function safeLogoUrl(rawUrl: string | null | undefined): string | null {
  const clean = String(rawUrl ?? "").trim();
  if (!clean) return null;
  if (
    /^https?:\/\//i.test(clean) ||
    /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(clean)
  ) {
    return clean;
  }
  return null;
}

export function buildPurchaseOrderPrintHtml(input: {
  po: PurchaseOrderPrintable;
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  businessEmail?: string;
  businessLogoUrl?: string | null;
  currencyCode: string;
}): string {
  const { po, currencyCode } = input;
  const logoSrc = safeLogoUrl(input.businessLogoUrl);
  const rowsHtml = po.items
    .map((line, index) => {
      const unit = line.unit?.trim() || "pcs";
      const lineTotal = roundMoney2(Number(line.ordered || 0) * Number(line.unitCost || 0));
      return `<tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(line.name)}</td>
        <td class="num">${escapeHtml(line.ordered)} ${escapeHtml(unit)}</td>
        <td class="num">${escapeHtml(formatCurrency(line.unitCost, currencyCode))}</td>
        <td class="num">${escapeHtml(formatCurrency(lineTotal, currencyCode))}</td>
      </tr>`;
    })
    .join("");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Purchase Order ${escapeHtml(po.poNumber)}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
  <style>
    *{box-sizing:border-box}
    body{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;color:#0f172a;margin:36px;font-size:13px;line-height:1.5}
    .head{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #0f172a;padding-bottom:16px;margin-bottom:20px}
    .logo{display:block;max-width:160px;max-height:60px;object-fit:contain;margin-bottom:8px}
    h1{font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:22px;font-weight:700;margin:0 0 4px}
    h2{font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#475569;margin:0 0 6px}
    .muted{color:#64748b;font-size:12px}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px}
    .box{border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px}
    table{width:100%;border-collapse:collapse;margin-top:8px}
    th,td{padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:left}
    th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#64748b}
    .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
    .totals{margin-top:16px;margin-left:auto;width:260px}
    .totals .row{display:flex;justify-content:space-between;padding:4px 0}
    .totals .grand{border-top:2px solid #0f172a;margin-top:6px;padding-top:8px;font-size:15px;font-weight:700}
    .notes{margin-top:20px;padding:12px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;white-space:pre-wrap}
    .sigs{display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:44px}
    .sig-line{border-top:1px solid #94a3b8;padding-top:6px;font-size:11px;color:#475569}
  </style>
</head>
<body>
  <div class="head">
    <div>
      ${logoSrc ? `<img class="logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(input.businessName)}" />` : ""}
      <h1>${escapeHtml(input.businessName || "Shop")}</h1>
      ${input.businessAddress ? `<div class="muted">${escapeHtml(input.businessAddress)}</div>` : ""}
      ${input.businessPhone || input.businessEmail ? `<div class="muted">${escapeHtml([input.businessPhone, input.businessEmail].filter(Boolean).join(" · "))}</div>` : ""}
    </div>
    <div style="text-align:right">
      <h1>PURCHASE ORDER</h1>
      <div style="font-weight:700;font-size:15px">${escapeHtml(po.poNumber)}</div>
      <div class="muted">Status: ${escapeHtml(poStatusLabel(po.status))}</div>
      <div class="muted">Order date: ${escapeHtml(po.date)}</div>
      ${po.expectedDate ? `<div class="muted">Expected: ${escapeHtml(po.expectedDate)}</div>` : ""}
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <h2>Supplier</h2>
      <div style="font-weight:700">${escapeHtml(po.supplierName)}</div>
      ${po.supplierContact ? `<div class="muted">Contact: ${escapeHtml(po.supplierContact)}</div>` : ""}
      ${po.supplierPhone ? `<div class="muted">Phone: ${escapeHtml(po.supplierPhone)}</div>` : ""}
      ${po.supplierEmail ? `<div class="muted">Email: ${escapeHtml(po.supplierEmail)}</div>` : ""}
      ${po.supplierAddress ? `<div class="muted">${escapeHtml(po.supplierAddress)}</div>` : ""}
    </div>
    <div class="box">
      <h2>Order Verification</h2>
      <div class="muted">Approved: ${escapeHtml(po.approvedAt ? "Yes" : "Pending")}</div>
      <div class="muted">Supplier contacted: ${escapeHtml(po.sentAt ? "Yes" : "Not yet")}</div>
      <div class="muted">Items requested: ${escapeHtml(po.items.length)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:40px">#</th>
        <th>Item</th>
        <th class="num">Requested Qty</th>
        <th class="num">Expected Unit Cost</th>
        <th class="num">Line Total</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="5" class="muted">No items on this purchase order.</td></tr>`}
    </tbody>
  </table>

  <div class="totals">
    <div class="row grand">
      <span>Estimated Total</span>
      <span class="num">${escapeHtml(formatCurrency(po.total, currencyCode))}</span>
    </div>
  </div>

  ${po.notes?.trim() ? `<div class="notes"><strong>Notes / Delivery Instructions</strong><br />${escapeHtml(po.notes.trim())}</div>` : ""}

  <div class="sigs">
    <div class="sig-line">Prepared by / Date</div>
    <div class="sig-line">Manager Approval / Supplier Confirmation</div>
  </div>
</body>
</html>`;
}

/**
 * Gmail-safe, 100% inline-styled HTML Purchase Order email card matching the
 * payslip email layout (no <style> blocks, CSS classes, or flex/grid rules).
 */
export function buildPurchaseOrderEmailHtml(input: {
  po: PurchaseOrderPrintable;
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  businessEmail?: string;
  businessLogoUrl?: string | null;
  currencyCode: string;
}): string {
  const { po, currencyCode } = input;
  const logoSrc = safeLogoUrl(input.businessLogoUrl);
  const fmt = (amount: number) => escapeHtml(formatCurrency(amount, currencyCode));
  const shopName = input.businessName.trim() || "Shop";
  const businessMeta = [input.businessPhone, input.businessEmail].filter(Boolean).join(" · ");

  const rowsHtml =
    po.items.length === 0
      ? `<tr><td colspan="4" style="padding:12px 10px;color:#64748B;font-size:13px;text-align:center;">No items on this purchase order.</td></tr>`
      : po.items
          .map((line) => {
            const unit = line.unit?.trim() || "pcs";
            const lineTotal = roundMoney2(Number(line.ordered || 0) * Number(line.unitCost || 0));
            return `<tr>
              <td style="padding:9px 8px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:600;">${escapeHtml(line.name)}</td>
              <td style="padding:9px 8px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;text-align:right;white-space:nowrap;">${escapeHtml(line.ordered)} ${escapeHtml(unit)}</td>
              <td style="padding:9px 8px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;text-align:right;white-space:nowrap;">${fmt(line.unitCost)}</td>
              <td style="padding:9px 8px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:700;text-align:right;white-space:nowrap;">${fmt(lineTotal)}</td>
            </tr>`;
          })
          .join("");

  const supplierLines = [
    po.supplierContact ? `Contact: ${po.supplierContact}` : "",
    po.supplierPhone ? `Phone: ${po.supplierPhone}` : "",
    po.supplierEmail ? `Email: ${po.supplierEmail}` : "",
    po.supplierAddress || "",
  ].filter(Boolean);

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Purchase Order ${escapeHtml(po.poNumber)}</title></head>
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;border-collapse:separate;">
    <tr>
      <td style="padding:20px 24px;border-bottom:1px solid #E2E8F0;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="vertical-align:top;">
              ${logoSrc ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(shopName)}" style="display:block;max-width:140px;max-height:48px;margin-bottom:8px;border:0;" />` : ""}
              <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#64748B;text-transform:uppercase;">${escapeHtml(shopName)} · Purchase Order</div>
              <div style="margin-top:6px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#0F172A;">${escapeHtml(po.poNumber)}</div>
              <div style="margin-top:4px;font-size:12px;color:#475569;">Status: ${escapeHtml(poStatusLabel(po.status))} · Order date: ${escapeHtml(po.date)}${po.expectedDate ? ` · Expected: ${escapeHtml(po.expectedDate)}` : ""}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E2E8F0;border-radius:10px;margin-bottom:14px;border-collapse:separate;">
          <tr>
            <td style="padding:12px 16px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:4px;">Supplier</div>
              <div style="font-size:14px;font-weight:700;color:#0F172A;">${escapeHtml(po.supplierName)}</div>
              ${supplierLines.map((line) => `<div style="margin-top:2px;font-size:12px;color:#475569;">${escapeHtml(line)}</div>`).join("")}
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E2E8F0;border-radius:10px;margin-bottom:16px;border-collapse:separate;overflow:hidden;">
          <tr>
            <td style="padding:12px 16px 6px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;">Order Items (${escapeHtml(po.items.length)})</div>
            </td>
          </tr>
          <tr>
            <td style="padding:0 8px 8px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
                <thead>
                  <tr>
                    <th style="padding:8px;border-bottom:1px solid #CBD5E1;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:#64748B;">Item</th>
                    <th style="padding:8px;border-bottom:1px solid #CBD5E1;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:#64748B;white-space:nowrap;">Qty</th>
                    <th style="padding:8px;border-bottom:1px solid #CBD5E1;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:#64748B;white-space:nowrap;">Unit Cost</th>
                    <th style="padding:8px;border-bottom:1px solid #CBD5E1;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:#64748B;white-space:nowrap;">Total</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0F172A;border-radius:10px;border-collapse:separate;">
          <tr>
            <td style="padding:14px 18px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#FFFFFF;">Estimated Total</td>
            <td style="padding:14px 18px;text-align:right;font-size:20px;font-weight:700;color:#FFFFFF;white-space:nowrap;">${fmt(po.total)}</td>
          </tr>
        </table>

        ${
          po.notes?.trim()
            ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;border-collapse:separate;">
                <tr>
                  <td style="padding:12px 16px;font-size:12px;color:#334155;line-height:1.5;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;color:#64748B;text-transform:uppercase;margin-bottom:4px;">Notes / Delivery Instructions</div>
                    ${escapeHtml(po.notes.trim()).replace(/\r?\n/g, "<br />")}
                  </td>
                </tr>
              </table>`
            : ""
        }

        ${
          input.businessAddress || businessMeta
            ? `<div style="margin-top:16px;font-size:11px;color:#64748B;line-height:1.5;">${escapeHtml([input.businessAddress, businessMeta].filter(Boolean).join(" · "))}</div>`
            : ""
        }
      </td>
    </tr>
  </table>
</body>
</html>`;
}
