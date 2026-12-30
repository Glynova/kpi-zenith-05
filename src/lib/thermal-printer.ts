import { formatCurrency, formatExactReceiptDateTime } from "@/lib/format";
import {
  getPaymentMethodDisplayLabel,
  getSinglePaymentReferenceLabel,
} from "@/lib/pos-split-payment";
import { printHtmlDocument } from "@/lib/print-frame";
import {
  normalizeReceiptSettings,
  receiptFontPt,
  receiptMarginsMm,
  receiptWidthMm,
  type ReceiptSettings,
} from "@/lib/receipt-settings";
import { resolveImageSrc } from "@/lib/storage-images";

export type ThermalReceiptItem = {
  name: string;
  qty: number;
  price: number;
  note?: string;
  taxCode?: string;
  serialNumbers?: string[];
};

export function normalizeReceiptSerialNumbers(
  serials?: ReadonlyArray<string | null | undefined> | null,
): string[] {
  if (!Array.isArray(serials) || serials.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of serials) {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function formatReceiptSerialSubline(
  serials?: ReadonlyArray<string | null | undefined> | null,
): string | null {
  const normalized = normalizeReceiptSerialNumbers(serials);
  if (normalized.length === 0) return null;
  return `SN: ${normalized.join(", ")}`;
}

export type ThermalReceiptTaxIdEntry = {
  label: string;
  value: string;
};

export type ThermalReceiptTaxBreakdownLine = {
  label: string;
  amount: number;
  taxCode?: string;
  emphasis?: boolean;
};

export type ThermalReceiptPaymentEntry = {
  method: string;
  amount: number;
  reference?: string;
  walletAccountName?: string;
};

export type ThermalReceiptPayload = {
  receiptNo: string;
  countryCode?: string;
  taxStatus?: string;
  taxStatusLabel?: string;
  isVatRegistered?: boolean;
  invoiceTitle?: string;
  legalWording?: string;
  complianceLines?: string[];
  shopName: string;
  legalEntityName?: string;
  shopAddress?: string;
  addressLines?: string[];
  shopPhone?: string;
  shopEmail?: string;
  tin?: string;
  taxIdLines?: ThermalReceiptTaxIdEntry[];
  taxBreakdown?: ThermalReceiptTaxBreakdownLine[];
  logoUrl?: string | null;
  createdAt: string;
  timezone?: string;
  timeLabel?: string;
  cashierName?: string;
  customerName?: string;
  buyerTaxId?: string;
  orderTypeLabel?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
  paymentMethod: string;
  paymentBreakdown?: ThermalReceiptPaymentEntry[];
  items: ThermalReceiptItem[];
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  gcashRef?: string;
  currencyCode?: string;
  showVat?: boolean;
  footer?: string;
  reprintCount?: number;
  pendingInvoiceNumber?: boolean;
};

function resolveDisplayAddressLines(receipt: ThermalReceiptPayload): string[] {
  if (Array.isArray(receipt.addressLines) && receipt.addressLines.length > 0) {
    return receipt.addressLines.map((l) => l.trim()).filter(Boolean);
  }
  return receipt.shopAddress?.trim() ? [receipt.shopAddress.trim()] : [];
}

function resolveDistinctLegalName(receipt: ThermalReceiptPayload): string | null {
  const legal = receipt.legalEntityName?.trim();
  if (!legal) return null;
  const display = (receipt.shopName || "").trim();
  return legal.toLowerCase() !== display.toLowerCase() ? legal : null;
}

export function resolveReceiptDateTimeLabel(
  receipt: Pick<ThermalReceiptPayload, "createdAt" | "timeLabel" | "timezone">,
): string {
  const exact = formatExactReceiptDateTime(receipt.createdAt, receipt.timezone);
  if (exact) return exact;
  const fallbackLabel = receipt.timeLabel?.trim();
  if (fallbackLabel) return fallbackLabel;
  return formatExactReceiptDateTime(new Date(), receipt.timezone);
}

const NON_VAT_SIGNAL_RE = /non[\s-]*vat|exempt|non[\s-]*gst|not[\s-]*(collecting|registered)/i;

function resolveTaxIdLines(receipt: ThermalReceiptPayload): string[] {
  if (Array.isArray(receipt.taxIdLines) && receipt.taxIdLines.length > 0) {
    return receipt.taxIdLines
      .filter((entry) => entry.value?.trim())
      .map((entry) => `${entry.label}: ${entry.value.trim()}`);
  }
  if (!receipt.tin?.trim()) return [];
  const status = receipt.taxStatus?.trim().toLowerCase();
  const statusLabel = receipt.taxStatusLabel?.trim() ?? "";
  const titleText = receipt.invoiceTitle?.trim() ?? "";
  const isExempt = status === "exempt" || /exempt/i.test(statusLabel);
  const isNonVat =
    status === "non_vat" ||
    receipt.isVatRegistered === false ||
    NON_VAT_SIGNAL_RE.test(statusLabel) ||
    NON_VAT_SIGNAL_RE.test(titleText);
  const label = isExempt
    ? "VAT-Exempt TIN"
    : isNonVat
      ? "Non-VAT TIN"
      : status === "vat_registered"
        ? "VAT Reg TIN"
        : "TIN";
  return [`${label}: ${receipt.tin.trim()}`];
}

export function resolveReceiptTaxBreakdownLines(
  receipt: ThermalReceiptPayload,
  showVat = receipt.showVat !== false,
): ThermalReceiptTaxBreakdownLine[] {
  if (!showVat || receipt.showVat === false) return [];
  if (Array.isArray(receipt.taxBreakdown) && receipt.taxBreakdown.length > 0) {
    return receipt.taxBreakdown;
  }
  const normalizedStatus = receipt.taxStatus?.trim().toLowerCase() ?? "";
  const normalizedLabel = receipt.taxStatusLabel?.trim() ?? "";
  const normalizedTitle = receipt.invoiceTitle?.trim() ?? "";
  const hasNonVatTaxId =
    Array.isArray(receipt.taxIdLines) &&
    receipt.taxIdLines.some((entry) => NON_VAT_SIGNAL_RE.test(entry.label ?? ""));
  const hasNonVatSignal =
    receipt.isVatRegistered === false ||
    normalizedStatus !== "vat_registered" ||
    NON_VAT_SIGNAL_RE.test(normalizedLabel) ||
    NON_VAT_SIGNAL_RE.test(normalizedTitle) ||
    hasNonVatTaxId;
  const canUseLegacyPhVatFallback =
    (!receipt.countryCode || receipt.countryCode === "PH") &&
    normalizedStatus === "vat_registered" &&
    !hasNonVatSignal;
  if (!canUseLegacyPhVatFallback) return [];
  const vatable = Math.round(receipt.total / 1.12);
  const vat = receipt.total - vatable;
  return [
    { label: "VATable sales", amount: vatable },
    { label: "12% VAT", amount: vat },
  ];
}

function resolveTaxBreakdownLines(
  receipt: ThermalReceiptPayload,
  showVat: boolean,
): ThermalReceiptTaxBreakdownLine[] {
  return resolveReceiptTaxBreakdownLines(receipt, showVat);
}

export function formatReceiptTaxBreakdownLabel(line: ThermalReceiptTaxBreakdownLine): string {
  const code = line.taxCode?.trim();
  const base = line.label.trim();
  if (!code) return base;
  if (base.toUpperCase().includes(code.toUpperCase())) return base;
  return `${base} (${code})`;
}

export function formatReceiptItemLabelWithTaxCode(item: ThermalReceiptItem): string {
  const base = `${item.qty}x ${item.name}`;
  const code = item.taxCode?.trim();
  return code ? `${base} [${code}]` : base;
}

function resolveTaxStatusLine(receipt: ThermalReceiptPayload): string | null {
  const label = receipt.taxStatusLabel?.trim();
  if (label) return label;
  const raw = receipt.taxStatus?.trim();
  if (!raw) return null;
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

type BluetoothCharacteristicLike = {
  properties?: { write?: boolean; writeWithoutResponse?: boolean };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
};

type BluetoothServiceLike = {
  getCharacteristics: () => Promise<BluetoothCharacteristicLike[]>;
};

type BluetoothGattLike = {
  connected: boolean;
  connect: () => Promise<BluetoothGattLike>;
  disconnect: () => void;
  getPrimaryServices?: () => Promise<BluetoothServiceLike[]>;
  getPrimaryService: (uuid: string) => Promise<BluetoothServiceLike>;
};

type BluetoothDeviceLike = {
  id?: string;
  name?: string;
  gatt?: BluetoothGattLike;
};

type UsbEndpointLike = {
  direction: "in" | "out";
  type?: string;
  endpointNumber: number;
};

type UsbInterfaceLike = {
  interfaceNumber: number;
  alternate?: { endpoints?: UsbEndpointLike[] };
  alternates?: Array<{ alternateSetting: number; endpoints?: UsbEndpointLike[] }>;
};

type UsbDeviceLike = {
  productName?: string;
  manufacturerName?: string;
  opened?: boolean;
  configuration?: { interfaces?: UsbInterfaceLike[] } | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
};

const PRINTER_BLUETOOTH_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "0000ae30-0000-1000-8000-00805f9b34fb",
];

let activeBluetoothDevice: BluetoothDeviceLike | null = null;
let activeUsbDevice: UsbDeviceLike | null = null;

function escHtml(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );
}

/** Converts Unicode currency/punctuation into clean 7-bit ASCII for universal ESC/POS thermal printers. */
export function sanitizeEscPosText(input: string, currencyCode = "PHP"): string {
  return input
    .replace(/₱/g, `${currencyCode} `)
    .replace(/×/g, "x")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/·/g, " | ")
    .replace(/[^\x20-\x7E\n]/g, " ")
    .replace(/ {2,}/g, " ");
}

function formatEscPosMoney(amount: number, currencyCode = "PHP"): string {
  const formatted = Number.isFinite(amount)
    ? amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  return `${currencyCode} ${formatted}`;
}

function padColumns(left: string, right: string, width: number): string {
  const l = left.trim();
  const r = right.trim();
  if (l.length + r.length + 1 <= width) {
    return `${l}${" ".repeat(width - l.length - r.length)}${r}`;
  }
  const maxLeft = Math.max(4, width - r.length - 1);
  const clippedLeft = l.length > maxLeft ? `${l.slice(0, maxLeft - 1)}.` : l;
  const spaces = Math.max(1, width - clippedLeft.length - r.length);
  return `${clippedLeft}${" ".repeat(spaces)}${r}`;
}

function wrapLines(text: string, width: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const out: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word.length > width ? word.slice(0, width) : word;
    } else if (line.length + 1 + word.length <= width) {
      line = `${line} ${word}`;
    } else {
      out.push(line);
      line = word.length > width ? word.slice(0, width) : word;
    }
  }
  if (line) out.push(line);
  return out;
}

export function getReceiptColumns(settings: ReceiptSettings): number {
  const mm = receiptWidthMm(settings);
  if (mm <= 60) return 32;
  if (mm <= 84) return 48;
  return Math.min(64, Math.max(32, Math.round(mm * 0.58)));
}

/** Builds raw ESC/POS commands ready for Bluetooth GATT or WebUSB thermal receipt printers. */
export function buildEscPosReceiptBytes(
  receipt: ThermalReceiptPayload,
  rawSettings?: unknown,
): Uint8Array {
  const settings = normalizeReceiptSettings(rawSettings);
  const cols = getReceiptColumns(settings);
  const currency = receipt.currencyCode || "PHP";
  const divider = "-".repeat(cols);
  const bytes: number[] = [];

  const pushBytes = (...vals: number[]) => {
    for (const v of vals) bytes.push(v & 0xff);
  };
  const pushLine = (line = "") => {
    const clean = sanitizeEscPosText(line, currency);
    for (let i = 0; i < clean.length; i++) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
    bytes.push(0x0a);
  };
  const alignCenter = () => pushBytes(0x1b, 0x61, 0x01);
  const alignLeft = () => pushBytes(0x1b, 0x61, 0x00);
  const boldOn = () => pushBytes(0x1b, 0x45, 0x01);
  const boldOff = () => pushBytes(0x1b, 0x45, 0x00);

  const legalName = resolveDistinctLegalName(receipt);
  const addressLines = resolveDisplayAddressLines(receipt);
  const taxIdLines = resolveTaxIdLines(receipt);

  // ESC @ Initialize printer
  pushBytes(0x1b, 0x40);

  alignCenter();
  boldOn();
  for (const line of wrapLines(receipt.shopName || "My Shop", cols)) {
    pushLine(line);
  }
  boldOff();
  if (legalName) {
    for (const line of wrapLines(legalName, cols)) {
      pushLine(line);
    }
  }
  for (const addrLine of addressLines) {
    for (const line of wrapLines(addrLine, cols)) {
      pushLine(line);
    }
  }
  if (receipt.shopPhone) pushLine(receipt.shopPhone);
  for (const taxIdLine of taxIdLines) {
    for (const line of wrapLines(taxIdLine, cols)) {
      pushLine(line);
    }
  }
  const taxStatusLine = resolveTaxStatusLine(receipt);
  if (taxStatusLine) {
    for (const line of wrapLines(`Tax status: ${taxStatusLine}`, cols)) {
      pushLine(line);
    }
  }
  if (receipt.invoiceTitle?.trim()) {
    boldOn();
    pushLine(receipt.invoiceTitle.trim().toUpperCase());
    boldOff();
  }

  alignLeft();
  pushLine(divider);
  pushLine(padColumns("Receipt:", receipt.receiptNo, cols));
  const dateLineValue = resolveReceiptDateTimeLabel(receipt);
  if ("Date: ".length + dateLineValue.length <= cols) {
    pushLine(padColumns("Date:", dateLineValue, cols));
  } else {
    for (const line of wrapLines(`Date: ${dateLineValue}`, cols)) {
      pushLine(line);
    }
  }
  if (receipt.cashierName) pushLine(padColumns("Cashier:", receipt.cashierName, cols));
  pushLine(padColumns("Customer:", receipt.customerName || "Walk-in", cols));
  if (receipt.buyerTaxId?.trim()) {
    pushLine(padColumns("Buyer Tax ID:", receipt.buyerTaxId.trim(), cols));
  }
  if (receipt.discountIdNumber?.trim()) {
    pushLine(padColumns("Buyer ID No.:", receipt.discountIdNumber.trim(), cols));
  }
  const orderSummary = [receipt.orderTypeLabel, receipt.tableLabel].filter(Boolean).join(" / ");
  if (orderSummary) pushLine(padColumns("Order:", orderSummary, cols));
  if (receipt.fulfillmentNote?.trim()) {
    for (const noteLine of wrapLines(`Order note: ${receipt.fulfillmentNote.trim()}`, cols)) {
      pushLine(noteLine);
    }
  }
  pushLine(padColumns("Payment:", receipt.paymentMethod, cols));
  pushLine(divider);

  for (const item of receipt.items) {
    const lineTotal = formatEscPosMoney(item.qty * item.price, currency);
    pushLine(padColumns(formatReceiptItemLabelWithTaxCode(item), lineTotal, cols));
    if (item.qty > 1) {
      pushLine(`  @ ${formatEscPosMoney(item.price, currency)} each`);
    }
    if (item.note) {
      for (const noteLine of wrapLines(`Note: ${item.note}`, cols - 2)) {
        pushLine(`  ${noteLine}`);
      }
    }
    const serialLine = formatReceiptSerialSubline(item.serialNumbers);
    if (serialLine) {
      for (const sLine of wrapLines(serialLine, Math.max(12, cols - 2))) {
        pushLine(`  ${sLine}`);
      }
    }
  }

  pushLine(divider);
  pushLine(padColumns("Subtotal", formatEscPosMoney(receipt.subtotal, currency), cols));
  if (receipt.discountAmount > 0) {
    pushLine(
      padColumns(
        receipt.discountLabel || "Discount",
        `-${formatEscPosMoney(receipt.discountAmount, currency)}`,
        cols,
      ),
    );
  }

  const showVat = receipt.showVat ?? settings.showTaxDetails;
  const breakdownLines = resolveTaxBreakdownLines(receipt, showVat);
  for (const line of breakdownLines) {
    pushLine(
      padColumns(
        formatReceiptTaxBreakdownLabel(line),
        formatEscPosMoney(line.amount, currency),
        cols,
      ),
    );
  }

  boldOn();
  pushLine(padColumns("TOTAL", formatEscPosMoney(receipt.total, currency), cols));
  boldOff();

  if (receipt.paymentBreakdown && receipt.paymentBreakdown.length > 1) {
    for (const part of receipt.paymentBreakdown) {
      const label = getPaymentMethodDisplayLabel(part.method, part.walletAccountName);
      pushLine(padColumns(label, formatEscPosMoney(part.amount, currency), cols));
      if (part.reference?.trim()) {
        pushLine(padColumns(`${label} ref:`, part.reference.trim(), cols));
      }
    }
  }
  if (receipt.cashGiven !== undefined && receipt.cashGiven > 0) {
    pushLine(padColumns("Cash given", formatEscPosMoney(receipt.cashGiven, currency), cols));
  }
  if (receipt.changeGiven !== undefined && receipt.changeGiven > 0) {
    pushLine(padColumns("Change", formatEscPosMoney(receipt.changeGiven, currency), cols));
  }
  if (receipt.gcashRef) {
    const refLabel =
      receipt.paymentMethod.trim().toLowerCase() === "card" ? "Card ref:" : "Ref no.:";
    pushLine(padColumns(refLabel, receipt.gcashRef, cols));
  }

  const complianceLines = (receipt.complianceLines ?? []).map((l) => l.trim()).filter(Boolean);
  if (complianceLines.length > 0) {
    pushLine(divider);
    alignCenter();
    for (const cLine of complianceLines) {
      for (const line of wrapLines(cLine, cols)) {
        pushLine(line);
      }
    }
  }

  const legalWordingText = (receipt.legalWording ?? "").trim();
  if (legalWordingText) {
    pushLine(divider);
    alignCenter();
    for (const line of wrapLines(legalWordingText, cols)) {
      pushLine(line);
    }
  }

  const footerText = (receipt.footer ?? settings.footer ?? "").trim();
  if (footerText) {
    pushLine(divider);
    alignCenter();
    for (const line of wrapLines(footerText, cols)) {
      pushLine(line);
    }
  }

  // Feed 3 lines & partial cut (GS V 66 0)
  pushBytes(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(bytes);
}

/** Builds clean thermal-paper-width HTML for browser system print / thermal OS printer drivers. */
export async function buildThermalReceiptHtml(
  receipt: ThermalReceiptPayload,
  rawSettings?: unknown,
): Promise<string> {
  const settings = normalizeReceiptSettings(rawSettings);
  const paperWidth = receiptWidthMm(settings);
  const margins = receiptMarginsMm(settings);
  const fontSize = receiptFontPt(settings.fontSize);
  const currency = receipt.currencyCode || "PHP";
  const money = (amount: number) => escHtml(formatCurrency(amount, currency));
  const logoSrc = settings.showBusinessLogo ? await resolveImageSrc(receipt.logoUrl) : null;

  const showVat = receipt.showVat ?? settings.showTaxDetails;
  const legalName = resolveDistinctLegalName(receipt);
  const addressLines = resolveDisplayAddressLines(receipt);
  const taxIdLines = resolveTaxIdLines(receipt);
  const breakdownLines = resolveTaxBreakdownLines(receipt, showVat);
  const footerText = (receipt.footer ?? settings.footer ?? "").trim();

  const taxStatusLine = resolveTaxStatusLine(receipt);

  const itemRows = receipt.items
    .map((item) => {
      const serialLine = formatReceiptSerialSubline(item.serialNumbers);
      return `<tr>
        <td>
          <div>${escHtml(item.qty)}x ${escHtml(item.name)}${
            item.taxCode?.trim()
              ? ` <span class="tax-code">[${escHtml(item.taxCode.trim())}]</span>`
              : ""
          }</div>
          ${item.qty > 1 ? `<div class="muted">${money(item.price)} each</div>` : ""}
          ${item.note ? `<div class="muted">${escHtml(item.note)}</div>` : ""}
          ${serialLine ? `<div class="muted">${escHtml(serialLine)}</div>` : ""}
        </td>
        <td class="num">${money(item.qty * item.price)}</td>
      </tr>`;
    })
    .join("");

  const breakdownHtml = breakdownLines
    .map(
      (line) =>
        `<div class="kv muted"><span>${escHtml(formatReceiptTaxBreakdownLabel(line))}</span><span>${money(line.amount)}</span></div>`,
    )
    .join("");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Receipt ${escHtml(receipt.receiptNo)}</title>
<style>
  @page { size: ${paperWidth}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    color: #111;
    margin: 0 auto;
    padding: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;
    width: ${paperWidth}mm;
    font-size: ${fontSize}pt;
    line-height: 1.38;
  }
  .center { text-align: center; }
  h1 { font-size: ${fontSize + 3}pt; margin: 0 0 2px; font-weight: 800; }
  .title-badge { margin-top: 6px; font-size: ${fontSize}pt; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
  .muted { color: #444; font-size: ${Math.max(7, fontSize - 1.5)}pt; }
  hr { border: none; border-top: 1px dashed #666; margin: 7px 0; }
  .kv { display: flex; justify-content: space-between; gap: 8px; padding: 1.5px 0; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  td { padding: 2.5px 0; vertical-align: top; overflow-wrap: anywhere; font-size: ${fontSize}pt; }
  .num { text-align: right; white-space: nowrap; font-weight: 700; width: 34%; }
  .grand { font-weight: 800; font-size: ${fontSize + 2}pt; border-top: 1px solid #111; margin-top: 4px; padding-top: 4px; }
  .footer { margin-top: 8px; white-space: pre-wrap; text-align: center; }
</style>
</head>
<body>
  ${
    logoSrc
      ? `<img src="${escHtml(logoSrc)}" alt="Business logo" style="display:block;max-width:100%;max-height:18mm;margin:0 auto 6px;object-fit:contain;" />`
      : ""
  }
  <div class="center">
    <h1>${escHtml(receipt.shopName || "My Shop")}</h1>
    ${legalName ? `<div class="muted">${escHtml(legalName)}</div>` : ""}
    ${addressLines.map((line) => `<div class="muted">${escHtml(line)}</div>`).join("")}
    ${receipt.shopPhone ? `<div class="muted">${escHtml(receipt.shopPhone)}</div>` : ""}
    ${taxIdLines.map((line) => `<div class="muted">${escHtml(line)}</div>`).join("")}
    ${taxStatusLine ? `<div class="muted">Tax status: ${escHtml(taxStatusLine)}</div>` : ""}
    ${receipt.invoiceTitle?.trim() ? `<div class="title-badge">${escHtml(receipt.invoiceTitle.trim())}</div>` : ""}
    ${(receipt.reprintCount ?? 0) > 0 ? `<div class="title-badge">REPRINT #${escHtml(receipt.reprintCount)}</div>` : ""}
    ${receipt.pendingInvoiceNumber ? `<div class="muted">Pending Invoice No. — assigns on sync</div>` : ""}
  </div>
  <hr />
  <div class="kv"><span>${receipt.pendingInvoiceNumber ? "Invoice:" : "Receipt:"}</span><span>${escHtml(receipt.receiptNo)}</span></div>
  <div class="kv"><span>Date &amp; time:</span><span>${escHtml(resolveReceiptDateTimeLabel(receipt))}</span></div>
  ${receipt.cashierName ? `<div class="kv"><span>Cashier:</span><span>${escHtml(receipt.cashierName)}</span></div>` : ""}
  <div class="kv"><span>Customer:</span><span>${escHtml(receipt.customerName || "Walk-in")}</span></div>
  ${
    receipt.buyerTaxId?.trim()
      ? `<div class="kv"><span>Buyer Tax ID:</span><span>${escHtml(receipt.buyerTaxId.trim())}</span></div>`
      : ""
  }
  ${
    receipt.discountIdNumber?.trim()
      ? `<div class="kv"><span>Buyer ID No.:</span><span>${escHtml(receipt.discountIdNumber.trim())}</span></div>`
      : ""
  }
  ${
    receipt.orderTypeLabel || receipt.tableLabel
      ? `<div class="kv"><span>Order:</span><span>${escHtml(
          [receipt.orderTypeLabel, receipt.tableLabel].filter(Boolean).join(" · "),
        )}</span></div>`
      : ""
  }
  ${
    receipt.fulfillmentNote?.trim()
      ? `<div class="kv"><span>Note:</span><span>${escHtml(receipt.fulfillmentNote.trim())}</span></div>`
      : ""
  }
  <div class="kv"><span>Payment:</span><span>${escHtml(receipt.paymentMethod)}</span></div>
  <hr />
  <table><tbody>${itemRows}</tbody></table>
  <hr />
  <div class="kv"><span>Subtotal</span><span>${money(receipt.subtotal)}</span></div>
  ${
    receipt.discountAmount > 0
      ? `<div class="kv"><span>${escHtml(receipt.discountLabel || "Discount")}</span><span>-${money(receipt.discountAmount)}</span></div>`
      : ""
  }
  ${breakdownHtml}
  <div class="kv grand"><span>TOTAL</span><span>${money(receipt.total)}</span></div>
  ${
    receipt.paymentBreakdown && receipt.paymentBreakdown.length > 1
      ? receipt.paymentBreakdown
          .map((part) => {
            const label = getPaymentMethodDisplayLabel(part.method, part.walletAccountName);
            const refRow = part.reference?.trim()
              ? `<div class="kv muted"><span>${escHtml(label)} ref</span><span>${escHtml(part.reference.trim())}</span></div>`
              : "";
            return `<div class="kv"><span>${escHtml(label)}</span><span>${money(part.amount)}</span></div>${refRow}`;
          })
          .join("")
      : ""
  }
  ${
    receipt.cashGiven !== undefined && receipt.cashGiven > 0
      ? `<div class="kv"><span>Cash given</span><span>${money(receipt.cashGiven)}</span></div>`
      : ""
  }
  ${
    receipt.changeGiven !== undefined && receipt.changeGiven > 0
      ? `<div class="kv"><span>Change</span><span>${money(receipt.changeGiven)}</span></div>`
      : ""
  }
  ${
    receipt.gcashRef
      ? `<div class="kv muted"><span>${escHtml(getSinglePaymentReferenceLabel(receipt.paymentMethod))}</span><span>${escHtml(receipt.gcashRef)}</span></div>`
      : ""
  }
  ${
    (receipt.complianceLines ?? []).map((l) => l.trim()).filter(Boolean).length > 0
      ? `<hr /><div class="footer muted">${(receipt.complianceLines ?? [])
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => escHtml(l))
          .join("<br />")}</div>`
      : ""
  }
  ${
    receipt.legalWording?.trim()
      ? `<hr /><div class="footer muted">${escHtml(receipt.legalWording.trim())}</div>`
      : ""
  }
  ${footerText ? `<hr /><div class="footer muted">${escHtml(footerText)}</div>` : ""}
</body>
</html>`;
}

/** Builds clean plain-text receipt summary for email fallback and clipboard sharing. */
export function buildReceiptPlainText(receipt: ThermalReceiptPayload): string {
  const currency = receipt.currencyCode || "PHP";
  const money = (amount: number) => formatCurrency(amount, currency);
  const legalName = resolveDistinctLegalName(receipt);
  const addressLines = resolveDisplayAddressLines(receipt);
  const taxIdLines = resolveTaxIdLines(receipt);
  const breakdownLines = resolveTaxBreakdownLines(receipt, receipt.showVat !== false);

  const taxStatusLine = resolveTaxStatusLine(receipt);

  const lines: string[] = [
    receipt.shopName || "My Shop",
    ...(legalName ? [legalName] : []),
    ...addressLines,
    ...(receipt.shopPhone ? [receipt.shopPhone] : []),
    ...taxIdLines,
    ...(taxStatusLine ? [`Tax status: ${taxStatusLine}`] : []),
    ...(receipt.invoiceTitle?.trim() ? [receipt.invoiceTitle.trim().toUpperCase()] : []),
    "--------------------------------",
    `Receipt: ${receipt.receiptNo}`,
    `Date & time: ${resolveReceiptDateTimeLabel(receipt)}`,
    ...(receipt.cashierName ? [`Cashier: ${receipt.cashierName}`] : []),
    `Customer: ${receipt.customerName || "Walk-in"}`,
    ...(receipt.buyerTaxId?.trim() ? [`Buyer Tax ID: ${receipt.buyerTaxId.trim()}`] : []),
    ...(receipt.discountIdNumber?.trim()
      ? [`Buyer ID No.: ${receipt.discountIdNumber.trim()}`]
      : []),
    ...(receipt.orderTypeLabel || receipt.tableLabel
      ? [`Order: ${[receipt.orderTypeLabel, receipt.tableLabel].filter(Boolean).join(" · ")}`]
      : []),
    ...(receipt.fulfillmentNote?.trim() ? [`Order note: ${receipt.fulfillmentNote.trim()}`] : []),
    `Payment: ${receipt.paymentMethod}`,
    "--------------------------------",
    ...receipt.items.flatMap((item) => {
      const serialLine = formatReceiptSerialSubline(item.serialNumbers);
      return [
        `${formatReceiptItemLabelWithTaxCode(item)} — ${money(item.qty * item.price)}${
          item.note ? ` (${item.note})` : ""
        }`,
        ...(serialLine ? [`  ${serialLine}`] : []),
      ];
    }),
    "--------------------------------",
    `Subtotal: ${money(receipt.subtotal)}`,
    ...(receipt.discountAmount > 0
      ? [`${receipt.discountLabel || "Discount"}: -${money(receipt.discountAmount)}`]
      : []),
    ...breakdownLines.map(
      (line) => `${formatReceiptTaxBreakdownLabel(line)}: ${money(line.amount)}`,
    ),
    `TOTAL: ${money(receipt.total)}`,
    ...(receipt.paymentBreakdown && receipt.paymentBreakdown.length > 1
      ? receipt.paymentBreakdown.flatMap((part) => {
          const label = getPaymentMethodDisplayLabel(part.method, part.walletAccountName);
          return [
            `${label}: ${money(part.amount)}`,
            ...(part.reference?.trim() ? [`${label} ref: ${part.reference.trim()}`] : []),
          ];
        })
      : []),
    ...(receipt.cashGiven !== undefined && receipt.cashGiven > 0
      ? [`Cash given: ${money(receipt.cashGiven)}`]
      : []),
    ...(receipt.changeGiven !== undefined && receipt.changeGiven > 0
      ? [`Change: ${money(receipt.changeGiven)}`]
      : []),
    ...(receipt.gcashRef
      ? [`${getSinglePaymentReferenceLabel(receipt.paymentMethod)}: ${receipt.gcashRef}`]
      : []),
    ...((receipt.complianceLines ?? []).map((l) => l.trim()).filter(Boolean).length > 0
      ? [
          "--------------------------------",
          ...(receipt.complianceLines ?? []).map((l) => l.trim()).filter(Boolean),
        ]
      : []),
    ...(receipt.legalWording?.trim()
      ? ["--------------------------------", receipt.legalWording.trim()]
      : []),
    ...(receipt.footer?.trim() ? ["--------------------------------", receipt.footer.trim()] : []),
  ];
  return lines.join("\n");
}

export async function connectBluetoothThermalPrinter(): Promise<{ label: string }> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: {
        acceptAllDevices?: boolean;
        optionalServices?: string[];
      }) => Promise<BluetoothDeviceLike>;
    };
  };
  if (!nav.bluetooth) {
    throw new Error(
      "Web Bluetooth is not supported in this browser. Tap Print to use thermal system print.",
    );
  }
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: PRINTER_BLUETOOTH_SERVICES,
  });
  activeBluetoothDevice = device;
  const label = device.name?.trim() || `Bluetooth Printer (${device.id?.slice(0, 6) || "BT"})`;
  return { label };
}

export async function connectUsbThermalPrinter(): Promise<{ label: string }> {
  const nav = navigator as Navigator & {
    usb?: {
      requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike>;
    };
  };
  if (!nav.usb) {
    throw new Error(
      "WebUSB is not supported in this browser. Tap Print to use your OS thermal printer.",
    );
  }
  const device = await nav.usb.requestDevice({ filters: [] });
  activeUsbDevice = device;
  const label =
    [device.manufacturerName, device.productName].filter(Boolean).join(" ").trim() ||
    "USB Thermal Printer";
  return { label };
}

export async function disconnectThermalPrinterSession(): Promise<void> {
  if (activeBluetoothDevice?.gatt?.connected) {
    try {
      activeBluetoothDevice.gatt.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
  activeBluetoothDevice = null;
  if (activeUsbDevice?.opened) {
    try {
      await activeUsbDevice.close();
    } catch {
      // ignore close errors
    }
  }
  activeUsbDevice = null;
}

async function writeBluetoothEscPos(
  device: BluetoothDeviceLike,
  payload: Uint8Array,
): Promise<string> {
  if (!device.gatt) throw new Error("Bluetooth printer GATT unavailable");
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();

  const services: BluetoothServiceLike[] = [];
  if (server.getPrimaryServices) {
    const discovered = await server.getPrimaryServices().catch(() => []);
    services.push(...discovered);
  }
  if (services.length === 0) {
    for (const uuid of PRINTER_BLUETOOTH_SERVICES) {
      const svc = await server.getPrimaryService(uuid).catch(() => null);
      if (svc) services.push(svc);
    }
  }

  let writable: BluetoothCharacteristicLike | null = null;
  for (const service of services) {
    const chars = await service.getCharacteristics().catch(() => []);
    const candidate = chars.find((c) => c.properties?.writeWithoutResponse || c.properties?.write);
    if (candidate) {
      writable = candidate;
      break;
    }
  }

  if (!writable) {
    throw new Error("Could not find a writable print characteristic on Bluetooth printer");
  }

  const chunkSize = 100;
  for (let offset = 0; offset < payload.length; offset += chunkSize) {
    const chunk = payload.slice(offset, offset + chunkSize);
    if (writable.properties?.writeWithoutResponse && writable.writeValueWithoutResponse) {
      await writable.writeValueWithoutResponse(chunk);
    } else if (writable.writeValueWithResponse) {
      await writable.writeValueWithResponse(chunk);
    } else if (writable.writeValue) {
      await writable.writeValue(chunk);
    }
  }

  return device.name?.trim() || "Bluetooth Thermal Printer";
}

async function writeUsbEscPos(device: UsbDeviceLike, payload: Uint8Array): Promise<string> {
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }
  const interfaces = device.configuration?.interfaces ?? [];
  let chosenInterface: number | null = null;
  let outEndpoint: number | null = null;

  for (const iface of interfaces) {
    const endpoints = [
      ...(iface.alternate?.endpoints ?? []),
      ...(iface.alternates?.flatMap((a) => a.endpoints ?? []) ?? []),
    ];
    const bulkOut = endpoints.find((ep) => ep.direction === "out");
    if (bulkOut) {
      chosenInterface = iface.interfaceNumber;
      outEndpoint = bulkOut.endpointNumber;
      break;
    }
  }

  if (chosenInterface === null || outEndpoint === null) {
    throw new Error("USB printer has no output endpoint");
  }

  await device.claimInterface(chosenInterface);
  await device.transferOut(outEndpoint, new Uint8Array(payload));
  return (
    [device.manufacturerName, device.productName].filter(Boolean).join(" ").trim() ||
    "USB Thermal Printer"
  );
}

async function resolveUsbSessionDevice(): Promise<UsbDeviceLike | null> {
  if (activeUsbDevice) return activeUsbDevice;
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    usb?: { getDevices?: () => Promise<UsbDeviceLike[]> };
  };
  if (!nav.usb?.getDevices) return null;
  const devices = await nav.usb.getDevices().catch(() => []);
  if (devices.length > 0) {
    activeUsbDevice = devices[0];
    return devices[0];
  }
  return null;
}

/**
 * Prints a receipt using paired Bluetooth/USB ESC/POS hardware when connected,
 * or automatically falls back to printing a clean 58mm/80mm thermal HTML receipt via system print.
 */
export async function printThermalReceipt(
  receipt: ThermalReceiptPayload,
  rawSettings?: unknown,
): Promise<{ mode: "bluetooth" | "usb" | "system"; printerLabel?: string }> {
  const settings = normalizeReceiptSettings(rawSettings);
  const escPosBytes = buildEscPosReceiptBytes(receipt, settings);

  if (activeBluetoothDevice) {
    try {
      const printerLabel = await writeBluetoothEscPos(activeBluetoothDevice, escPosBytes);
      return { mode: "bluetooth", printerLabel };
    } catch {
      // Fall through to USB or system thermal print dialog
    }
  }

  const usbDevice = await resolveUsbSessionDevice();
  if (usbDevice) {
    try {
      const printerLabel = await writeUsbEscPos(usbDevice, escPosBytes);
      return { mode: "usb", printerLabel };
    } catch {
      // Fall through to system thermal print dialog
    }
  }

  const html = await buildThermalReceiptHtml(receipt, settings);
  const ok = await printHtmlDocument(html);
  if (!ok) {
    throw new Error("Could not open system print dialog.");
  }
  return { mode: "system" };
}

/** Encodes pre-formatted plain-text tape lines (X/Z readings, E-Journal) into ESC/POS bytes. */
export function buildEscPosPlainLinesBytes(
  lines: string[],
  currencyCode = "PHP",
  rawSettings?: unknown,
): Uint8Array {
  const settings = normalizeReceiptSettings(rawSettings);
  const cols = settings.paperWidth === "58mm" ? 32 : 48;
  const encoder = new TextEncoder();
  const out: number[] = [0x1b, 0x40]; // ESC @ reset
  const textLines: string[] = [];

  for (const rawLine of lines) {
    const clean = sanitizeEscPosText(rawLine, currencyCode);
    if (!clean) {
      textLines.push("");
      continue;
    }
    if (/^[=-]{4,}$/.test(clean.trim())) {
      const ch = clean.trim()[0] === "=" ? "=" : "-";
      textLines.push(ch.repeat(cols));
      continue;
    }
    if (clean.length <= cols) {
      textLines.push(clean);
    } else {
      textLines.push(...wrapLines(clean, cols));
    }
  }

  for (const line of textLines) {
    out.push(...encoder.encode(`${line}\n`));
  }
  out.push(0x0a, 0x0a, 0x0a);
  out.push(0x1d, 0x56, 0x41, 0x10);
  return new Uint8Array(out);
}

/** Prints pre-formatted plain lines over Bluetooth/USB ESC/POS printer or falls back to system HTML print. */
export async function printThermalLinesDocument(
  lines: string[],
  fallbackHtml: string,
  currencyCode = "PHP",
  rawSettings?: unknown,
): Promise<{ mode: "bluetooth" | "usb" | "system"; printerLabel?: string }> {
  const escPosBytes = buildEscPosPlainLinesBytes(lines, currencyCode, rawSettings);

  if (activeBluetoothDevice) {
    try {
      const printerLabel = await writeBluetoothEscPos(activeBluetoothDevice, escPosBytes);
      return { mode: "bluetooth", printerLabel };
    } catch {
      // Fall through to USB or system print
    }
  }

  const usbDevice = await resolveUsbSessionDevice();
  if (usbDevice) {
    try {
      const printerLabel = await writeUsbEscPos(usbDevice, escPosBytes);
      return { mode: "usb", printerLabel };
    } catch {
      // Fall through to system print
    }
  }

  const ok = await printHtmlDocument(fallbackHtml);
  if (!ok) {
    throw new Error("Could not open system print dialog.");
  }
  return { mode: "system" };
}
