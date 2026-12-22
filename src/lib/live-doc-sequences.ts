/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";

export type LiveSequenceSource =
  "pos_terminal_sequences" | "doc_sequences" | "document_series" | "derived";

export type LiveSequenceRow = {
  id: string;
  channel: "POS" | "INVOICING" | "QUOTATION";
  label: string;
  prefix: string;
  lastNumber: number;
  padding: number;
  nextFormatted: string;
  terminalId?: number | null;
  source: LiveSequenceSource;
  sourceLabel: string;
  updatedAt?: string | null;
};

const sb = supabase as any;

export function normalizeSequencePrefix(
  prefix: string | null | undefined,
  fallback = "INV-",
): string {
  const cleaned = String(prefix ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!cleaned) return fallback;
  return cleaned.endsWith("-") ? cleaned : `${cleaned}-`;
}

export function formatSequencePreview(prefix: string, nextNum: number, padding = 6): string {
  const safePrefix = normalizeSequencePrefix(prefix, "");
  const safeNext = Math.max(1, Math.floor(Number(nextNum) || 1));
  const padded = String(safeNext).padStart(padding, "0");
  return `${safePrefix}${padded}`;
}

export function extractTrailingSequence(docNo: string | null | undefined): number {
  if (!docNo) return 0;
  const match = String(docNo)
    .trim()
    .match(/(\d+)$/);
  if (!match) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function deriveMaxFromNumbers(
  numbers: Array<string | null | undefined>,
  matcher: (value: string) => boolean,
): number {
  let max = 0;
  for (const raw of numbers) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!matcher(trimmed)) continue;
    const seq = extractTrailingSequence(trimmed);
    if (seq > max) max = seq;
  }
  return max;
}

function isMissingRelationError(err: unknown): boolean {
  const msg = String(
    (err as { message?: string; code?: string })?.message ?? err ?? "",
  ).toLowerCase();
  const code = String((err as { code?: string })?.code ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

/**
 * Loads truthful live document sequence counters for a business by checking:
 * 1. `pos_terminal_sequences` (live POS1-000001 counters)
 * 2. `doc_sequences` (live INV-YYYY-000001 & QT-YYYY-000001 counters)
 * 3. `document_series` (custom prefix/legacy fallback)
 * 4. Highest existing sales/invoice document numbers (read-only safety fallback so stores never see a fake `0`).
 */
export async function loadLiveDocumentSequences(
  businessId: string,
  options?: {
    existingPosNumbers?: Array<string | null | undefined>;
    existingInvoiceNumbers?: Array<string | null | undefined>;
    existingQuotationNumbers?: Array<string | null | undefined>;
    defaultPosPrefix?: string;
    defaultInvoicePrefix?: string;
    year?: number;
  },
): Promise<{
  pos: LiveSequenceRow[];
  invoicing: LiveSequenceRow;
  quotation: LiveSequenceRow;
  hasLivePosTable: boolean;
  hasLiveDocTable: boolean;
}> {
  const currentYear = options?.year ?? new Date().getFullYear();
  const defaultPosPrefix = options?.defaultPosPrefix ?? "POS1-";
  const defaultInvoicePrefix = options?.defaultInvoicePrefix ?? `INV-${currentYear}-`;
  const defaultQuotePrefix = `QT-${currentYear}-`;

  let posTableRows: Array<{ terminal_id: number; last_number: number; updated_at?: string }> = [];
  let docSeqRows: Array<Record<string, any>> = [];
  let legacySeriesRows: Array<Record<string, any>> = [];
  let hasLivePosTable = false;
  let hasLiveDocTable = false;

  const [posRes, docRes, legacyRes] = await Promise.all([
    sb
      .from("pos_terminal_sequences")
      .select("terminal_id, last_number, updated_at")
      .eq("business_id", businessId)
      .order("terminal_id", { ascending: true }),
    sb.from("doc_sequences").select("*").eq("business_id", businessId),
    sb
      .from("document_series")
      .select("*")
      .eq("business_id", businessId)
      .order("channel", { ascending: true }),
  ]);

  if (!posRes.error) {
    hasLivePosTable = true;
    posTableRows = (posRes.data ?? []) as Array<{
      terminal_id: number;
      last_number: number;
      updated_at?: string;
    }>;
  } else if (!isMissingRelationError(posRes.error)) {
    // Keep silent fallback; UI still derives from existing records if needed.
    posTableRows = [];
  }

  if (!docRes.error) {
    hasLiveDocTable = true;
    docSeqRows = (docRes.data ?? []) as Array<Record<string, any>>;
  } else if (!isMissingRelationError(docRes.error)) {
    docSeqRows = [];
  }

  if (!legacyRes.error) {
    legacySeriesRows = (legacyRes.data ?? []) as Array<Record<string, any>>;
  }

  const derivedPosMax = deriveMaxFromNumbers(
    options?.existingPosNumbers ?? [],
    (v) => /^POS\d*-/i.test(v) || /^RCPT-/i.test(v) || /^SALE-/i.test(v),
  );
  const derivedInvMax = deriveMaxFromNumbers(options?.existingInvoiceNumbers ?? [], (v) =>
    /^(INV|SI)-/i.test(v),
  );
  const derivedQtMax = deriveMaxFromNumbers(options?.existingQuotationNumbers ?? [], (v) =>
    /^(QT|QUO)-/i.test(v),
  );

  // Build POS rows
  const posRows: LiveSequenceRow[] = [];
  if (posTableRows.length > 0) {
    for (const row of posTableRows) {
      const term = Math.max(1, Number(row.terminal_id) || 1);
      const last = Math.max(0, Number(row.last_number) || 0);
      const prefix = `POS${term}-`;
      const effectiveLast = term === 1 ? Math.max(last, derivedPosMax) : last;
      posRows.push({
        id: `pos-${term}`,
        channel: "POS",
        label: `POS Terminal ${term}`,
        prefix,
        lastNumber: effectiveLast,
        padding: 6,
        nextFormatted: formatSequencePreview(prefix, effectiveLast + 1, 6),
        terminalId: term,
        source: "pos_terminal_sequences",
        sourceLabel: "Live database counter",
        updatedAt: row.updated_at ?? null,
      });
    }
  } else {
    const legacyPos = legacySeriesRows.find((r) => r.channel === "POS");
    const legacyLast = Math.max(0, Number(legacyPos?.current_number) || 0);
    const effectiveLast = Math.max(legacyLast, derivedPosMax);
    const prefix = normalizeSequencePrefix(
      legacyPos?.prefix as string | undefined,
      defaultPosPrefix,
    );
    const padding = Number(legacyPos?.padding) || 6;
    const useDerived = derivedPosMax > legacyLast;
    posRows.push({
      id: "pos-1",
      channel: "POS",
      label: "POS Terminal 1",
      prefix,
      lastNumber: effectiveLast,
      padding,
      nextFormatted: formatSequencePreview(prefix, effectiveLast + 1, padding),
      terminalId: 1,
      source: useDerived ? "derived" : legacyPos ? "document_series" : "derived",
      sourceLabel: useDerived
        ? "Synced from issued POS receipts"
        : legacyPos
          ? "Custom series counter"
          : "No receipts issued yet",
      updatedAt: (legacyPos?.updated_at as string | undefined) ?? null,
    });
  }

  // Helper to resolve INV / QT from doc_sequences
  const findDocSeqRow = (kind: "INV" | "QT") => {
    const matches = docSeqRows.filter((row) => {
      const docType = String(row.doc_type ?? row.prefix ?? row.series_type ?? "").toUpperCase();
      if (kind === "INV")
        return docType.includes("INV") || docType === "SALES_INVOICE" || docType === "SI";
      return docType.includes("QT") || docType.includes("QUO");
    });
    if (matches.length === 0) return null;
    // Prefer matching current year if scope_key/year column exists
    const yearMatch = matches.find((row) => {
      const y = String(row.scope_key ?? row.year ?? row.period_year ?? "");
      return y === String(currentYear);
    });
    return yearMatch ?? matches[0];
  };

  const invSeqRow = findDocSeqRow("INV");
  const legacyInv = legacySeriesRows.find((r) => r.channel === "INVOICING");
  const invTableLast = Math.max(
    0,
    Number(invSeqRow?.last_number ?? invSeqRow?.current_number ?? invSeqRow?.last_seq ?? 0) || 0,
  );
  const invLegacyLast = Math.max(0, Number(legacyInv?.current_number) || 0);
  const invEffectiveLast = Math.max(invTableLast, invLegacyLast, derivedInvMax);
  const invPrefix = normalizeSequencePrefix(
    (invSeqRow?.prefix as string | undefined) || (legacyInv?.prefix as string | undefined),
    defaultInvoicePrefix,
  );
  const invPadding = Number(invSeqRow?.padding ?? legacyInv?.padding) || 6;

  const invoicing: LiveSequenceRow = {
    id: "inv-main",
    channel: "INVOICING",
    label: "Back-Office Invoice Series",
    prefix: invPrefix,
    lastNumber: invEffectiveLast,
    padding: invPadding,
    nextFormatted: formatSequencePreview(invPrefix, invEffectiveLast + 1, invPadding),
    source: invSeqRow
      ? "doc_sequences"
      : derivedInvMax > invLegacyLast
        ? "derived"
        : legacyInv
          ? "document_series"
          : "derived",
    sourceLabel: invSeqRow
      ? "Live database counter"
      : derivedInvMax > invLegacyLast
        ? "Synced from issued invoices"
        : legacyInv
          ? "Custom series counter"
          : "No invoices issued yet",
    updatedAt: (invSeqRow?.updated_at ?? legacyInv?.updated_at ?? null) as string | null,
  };

  const qtSeqRow = findDocSeqRow("QT");
  const qtTableLast = Math.max(
    0,
    Number(qtSeqRow?.last_number ?? qtSeqRow?.current_number ?? qtSeqRow?.last_seq ?? 0) || 0,
  );
  const qtEffectiveLast = Math.max(qtTableLast, derivedQtMax);
  const qtPrefix = normalizeSequencePrefix(
    qtSeqRow?.prefix as string | undefined,
    defaultQuotePrefix,
  );
  const qtPadding = Number(qtSeqRow?.padding) || 6;

  const quotation: LiveSequenceRow = {
    id: "qt-main",
    channel: "QUOTATION",
    label: "Quotation Series",
    prefix: qtPrefix,
    lastNumber: qtEffectiveLast,
    padding: qtPadding,
    nextFormatted: formatSequencePreview(qtPrefix, qtEffectiveLast + 1, qtPadding),
    source: qtSeqRow ? "doc_sequences" : "derived",
    sourceLabel: qtSeqRow
      ? "Live database counter"
      : qtEffectiveLast > 0
        ? "Synced from issued quotations"
        : "No quotations issued yet",
    updatedAt: (qtSeqRow?.updated_at ?? null) as string | null,
  };

  return { pos: posRows, invoicing, quotation, hasLivePosTable, hasLiveDocTable };
}
