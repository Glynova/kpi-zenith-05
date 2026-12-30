import { useEffect, useState } from "react";
import { Download, FileCheck2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { BirSchemaSetupNotice } from "@/components/bir-schema-setup-notice";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import {
  buildBirEJournalCsv,
  buildBirSalesSummaryCsv,
  isMissingUnifiedBirSchemaError,
  type BirAuditLogEntry,
  type UnifiedSalesDocument,
} from "@/lib/unified-sales";
import { listBirEJournal, listUnifiedSalesDocuments } from "@/lib/unified-sales.service";
import { cn } from "@/lib/utils";

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const ACTION_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "ISSUE_INVOICE", label: "Issued" },
  { id: "RECORD_PAYMENT", label: "Paid" },
  { id: "VOID_INVOICE", label: "Voided" },
  { id: "REPRINT", label: "Reprints" },
] as const;

export function EJournalAuditPanel({ businessId }: { businessId: string | null }) {
  const [docs, setDocs] = useState<UnifiedSalesDocument[]>([]);
  const [logs, setLogs] = useState<BirAuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function loadAll() {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [journalRows, salesDocs] = await Promise.all([
        listBirEJournal(businessId),
        listUnifiedSalesDocuments(businessId),
      ]);
      setLogs(journalRows);
      setDocs(salesDocs);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load audit trail.";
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

  const visibleLogs =
    actionFilter === "ALL" ? logs : logs.filter((entry) => entry.action === actionFilter);

  const schemaMissing = Boolean(loadError && isMissingUnifiedBirSchemaError(loadError));

  return (
    <div className="space-y-4">
      {!loading && !schemaMissing && !loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCsvFile("sales-summary.csv", buildBirSalesSummaryCsv(docs))}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Download className="size-4" />
            Export Sales Summary CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsvFile("e-journal-audit.csv", buildBirEJournalCsv(logs))}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Download className="size-4" />
            Export E-Journal CSV
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-3.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </button>
        </div>
      )}

      {loading ? (
        <GroupCard className="p-6 text-sm text-muted-foreground">Loading audit trail...</GroupCard>
      ) : schemaMissing ? (
        <BirSchemaSetupNotice context="settings" onRetry={() => void loadAll()} />
      ) : loadError ? (
        <GroupCard className="space-y-3 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">Could not load audit trail.</p>
          <p className="text-xs text-muted-foreground">{loadError}</p>
          <PrimaryButton type="button" onClick={() => void loadAll()} className="min-h-[44px]">
            Retry
          </PrimaryButton>
        </GroupCard>
      ) : (
        <GroupCard className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-border pb-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <FileCheck2 className="size-4 text-primary" />
              <h2 className="text-base font-semibold text-foreground">
                E-Journal &amp; Series Audit Trail (Read-only)
              </h2>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto rounded-xl bg-muted p-1">
              {ACTION_FILTERS.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setActionFilter(act.id)}
                  className={cn(
                    "min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors",
                    actionFilter === act.id
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>

          {visibleLogs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No audit entries yet. Actions appear here as invoices are issued, paid, voided, or
              reprinted.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {visibleLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-1 py-3 text-sm sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {entry.document_number || "—"}
                    </span>
                    <span className="mx-2 text-muted-foreground" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-foreground">{entry.action.replace(/_/g, " ")}</span>
                  </div>
                  <div className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                    {new Date(entry.created_at).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GroupCard>
      )}
    </div>
  );
}
