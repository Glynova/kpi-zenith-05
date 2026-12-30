import { useEffect, useState } from "react";
import { Download, FileCheck2, Save } from "lucide-react";
import { toast } from "sonner";

import { BirSchemaSetupNotice } from "@/components/bir-schema-setup-notice";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import {
  buildBirEJournalCsv,
  buildBirSalesSummaryCsv,
  formatDocumentNumber,
  isMissingUnifiedBirSchemaError,
  type BirAuditLogEntry,
  type DocumentSeriesRecord,
  type SalesDocumentChannel,
  type UnifiedSalesDocument,
} from "@/lib/unified-sales";
import {
  listBirEJournal,
  listDocumentSeries,
  listUnifiedSalesDocuments,
  upsertDocumentSeries,
} from "@/lib/unified-sales.service";

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type SeriesDraft = {
  id?: string;
  channel: SalesDocumentChannel;
  terminalId: string;
  prefix: string;
  currentNumber: string;
  ptuOrCasPermitNo: string;
  dateIssued: string;
  validUntil: string;
};

function toDraft(channel: SalesDocumentChannel, existing?: DocumentSeriesRecord): SeriesDraft {
  return {
    id: existing?.id,
    channel,
    terminalId: existing?.terminal_id ?? "",
    prefix: existing?.prefix ?? (channel === "POS" ? "POS01-SI-" : "INV-SI-"),
    currentNumber: String(existing?.current_number ?? 0),
    ptuOrCasPermitNo: existing?.ptu_or_cas_permit_no ?? "",
    dateIssued: existing?.date_issued ?? "",
    validUntil: existing?.valid_until ?? "",
  };
}

export function BirSeriesSettingsPanel({
  businessId,
  onBack,
}: {
  businessId: string | null;
  onBack: () => void;
}) {
  const [posDraft, setPosDraft] = useState<SeriesDraft>(() => toDraft("POS"));
  const [invDraft, setInvDraft] = useState<SeriesDraft>(() => toDraft("INVOICING"));
  const [docs, setDocs] = useState<UnifiedSalesDocument[]>([]);
  const [logs, setLogs] = useState<BirAuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingChannel, setSavingChannel] = useState<SalesDocumentChannel | null>(null);

  async function loadAll() {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [seriesRows, journalRows, salesDocs] = await Promise.all([
        listDocumentSeries(businessId),
        listBirEJournal(businessId),
        listUnifiedSalesDocuments(businessId),
      ]);
      const posRow = seriesRows.find((r) => r.channel === "POS");
      const invRow = seriesRows.find((r) => r.channel === "INVOICING");
      setPosDraft(toDraft("POS", posRow));
      setInvDraft(toDraft("INVOICING", invRow));
      setLogs(journalRows);
      setDocs(salesDocs);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load BIR settings.";
      setLoadError(message);
      if (!isMissingUnifiedBirSchemaError(err)) {
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  async function handleSave(draft: SeriesDraft) {
    if (!businessId) return;
    if (!draft.prefix.trim()) {
      toast.error("Prefix is required.");
      return;
    }
    setSavingChannel(draft.channel);
    try {
      const saved = await upsertDocumentSeries({
        businessId,
        id: draft.id,
        channel: draft.channel,
        terminalId: draft.terminalId || null,
        prefix: draft.prefix,
        currentNumber: Number(draft.currentNumber) || 0,
        ptuOrCasPermitNo: draft.ptuOrCasPermitNo || null,
        dateIssued: draft.dateIssued || null,
        validUntil: draft.validUntil || null,
      });
      if (draft.channel === "POS") setPosDraft(toDraft("POS", saved));
      else setInvDraft(toDraft("INVOICING", saved));
      toast.success(`${draft.channel === "POS" ? "POS" : "Invoicing"} Sales Invoice series saved.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save series.");
    } finally {
      setSavingChannel(null);
    }
  }

  const visibleLogs =
    actionFilter === "ALL" ? logs : logs.filter((entry) => entry.action === actionFilter);

  function renderSeriesCard(
    title: string,
    draft: SeriesDraft,
    setDraft: (next: SeriesDraft) => void,
  ) {
    const nextNum = Math.max(0, Math.floor(Number(draft.currentNumber) || 0)) + 1;
    const preview = formatDocumentNumber(draft.prefix || "SI-", nextNum, 6);
    const isSaving = savingChannel === draft.channel;

    return (
      <GroupCard className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">{title}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Next number:{" "}
              <span className="font-semibold tabular-nums text-foreground">{preview}</span>
            </p>
          </div>
          <span className="text-xs text-muted-foreground">Sequential · No gaps</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Prefix</span>
            <input
              type="text"
              value={draft.prefix}
              onChange={(e) => setDraft({ ...draft, prefix: e.target.value })}
              placeholder={draft.channel === "POS" ? "POS01-SI-" : "INV-SI-"}
              className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Last used number</span>
            <input
              type="number"
              min={0}
              value={draft.currentNumber}
              onChange={(e) => setDraft({ ...draft, currentNumber: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="block space-y-1 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">PTU or CAS Permit No.</span>
            <input
              type="text"
              value={draft.ptuOrCasPermitNo}
              onChange={(e) => setDraft({ ...draft, ptuOrCasPermitNo: e.target.value })}
              placeholder="e.g. FP-2026-000123"
              className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Date issued</span>
            <input
              type="date"
              value={draft.dateIssued}
              onChange={(e) => setDraft({ ...draft, dateIssued: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Valid until</span>
            <input
              type="date"
              value={draft.validUntil}
              onChange={(e) => setDraft({ ...draft, validUntil: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-input bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
        </div>

        <PrimaryButton
          type="button"
          disabled={isSaving || !businessId}
          onClick={() => void handleSave(draft)}
          className="w-full sm:w-auto min-h-[44px]"
        >
          <Save className="h-4 w-4" />
          {isSaving ? "Saving..." : "Save Series"}
        </PrimaryButton>
      </GroupCard>
    );
  }

  const schemaMissing = Boolean(loadError && isMissingUnifiedBirSchemaError(loadError));

  return (
    <div className="space-y-5">
      <BackHeader title="BIR & Invoice Series" onBack={onBack} />

      {!loading && !schemaMissing && !loadError ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCsvFile("bir-sales-summary.csv", buildBirSalesSummaryCsv(docs))}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export Sales Summary CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsvFile("bir-e-journal.csv", buildBirEJournalCsv(logs))}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export E-Journal CSV
          </button>
        </div>
      ) : null}

      {loading ? (
        <GroupCard className="p-6 text-sm text-muted-foreground">Loading BIR settings...</GroupCard>
      ) : schemaMissing ? (
        <BirSchemaSetupNotice context="settings" onRetry={() => void loadAll()} />
      ) : loadError ? (
        <GroupCard className="p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">Could not load BIR settings.</p>
          <p className="text-xs text-muted-foreground">{loadError}</p>
          <PrimaryButton type="button" onClick={() => void loadAll()} className="min-h-[44px]">
            Retry
          </PrimaryButton>
        </GroupCard>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {renderSeriesCard("POS Sales Invoice Series", posDraft, setPosDraft)}
            {renderSeriesCard("B2B Invoicing Series", invDraft, setInvDraft)}
          </div>

          <GroupCard className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-primary" />
                <h2 className="text-base font-semibold text-foreground">
                  BIR Audit Trail (Read-only)
                </h2>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-muted p-1 overflow-x-auto">
                {["ALL", "ISSUE_INVOICE", "RECORD_PAYMENT", "VOID_INVOICE", "REPRINT"].map(
                  (act) => (
                    <button
                      key={act}
                      type="button"
                      onClick={() => setActionFilter(act)}
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        actionFilter === act
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {act === "ALL"
                        ? "All"
                        : act === "ISSUE_INVOICE"
                          ? "Issued"
                          : act === "RECORD_PAYMENT"
                            ? "Paid"
                            : act === "VOID_INVOICE"
                              ? "Voided"
                              : "Reprints"}
                    </button>
                  ),
                )}
              </div>
            </div>

            {visibleLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">
                No audit entries yet. Actions appear here as soon as invoices are issued, paid,
                voided, or reprinted.
              </p>
            ) : (
              <div className="divide-y divide-border overflow-x-auto">
                {visibleLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-foreground tabular-nums">
                        {entry.document_number || "—"}
                      </span>
                      <span className="mx-2 text-muted-foreground">·</span>
                      <span className="text-foreground">{entry.action.replace(/_/g, " ")}</span>
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {new Date(entry.created_at).toLocaleString("en-PH")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GroupCard>
        </>
      )}
    </div>
  );
}
