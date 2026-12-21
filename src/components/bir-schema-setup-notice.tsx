import { useState } from "react";
import { Check, Copy, Database, Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import migration000200 from "../../supabase/migrations/20261221000200_unified_sales_pos_invoicing_bir.sql?raw";
import migration000300 from "../../supabase/migrations/20261221000300_pos_bir_finalization_and_void_reversal.sql?raw";
import migration000400 from "../../supabase/migrations/20261221000400_bir_idempotency_and_void_guard.sql?raw";

const COMBINED_BIR_SETUP_SQL = [
  "-- Combined BIR Sales Invoice setup (20261221000200 -> 20261221000300 -> 20261221000400)",
  "-- Paste and run once in your Supabase SQL Editor.",
  "",
  "-- === 1/3: 20261221000200_unified_sales_pos_invoicing_bir.sql ===",
  migration000200.trim(),
  "",
  "-- === 2/3: 20261221000300_pos_bir_finalization_and_void_reversal.sql ===",
  migration000300.trim(),
  "",
  "-- === 3/3: 20261221000400_bir_idempotency_and_void_guard.sql ===",
  migration000400.trim(),
  "",
  "-- Refresh PostgREST schema cache so tables and RPCs appear immediately",
  "NOTIFY pgrst, 'reload schema';",
  "",
].join("\n");

function downloadSqlFile(filename: string, sql: string) {
  const blob = new Blob([sql], { type: "text/sql;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function BirSchemaSetupNotice({
  context,
  onRetry,
  onUseClassicInvoices,
}: {
  context: "invoices" | "settings";
  onRetry: () => void;
  onUseClassicInvoices?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(COMBINED_BIR_SETUP_SQL);
      setCopied(true);
      toast.success("Copied BIR setup SQL. Paste it into your Supabase SQL Editor and click Run.");
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error("Could not copy automatically. Use Download .sql instead.");
    }
  }

  return (
    <GroupCard className="p-5 sm:p-6 space-y-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
          <Database className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">BIR database setup required</h2>
          <p className="text-sm text-muted-foreground">
            {context === "invoices"
              ? "Official BIR Sales Invoice tables aren't installed on your Supabase project yet. Official numbering stays paused until setup finishes."
              : "The BIR invoice series and audit tables aren't installed on your Supabase project yet. Series editing and E-Journal exports unlock once setup finishes."}
          </p>
        </div>
      </div>

      <ol className="space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm text-foreground">
        <li className="flex gap-2.5">
          <span className="font-semibold tabular-nums text-muted-foreground">1.</span>
          <span>
            Tap <strong>Copy SQL</strong> (or download the single <code>.sql</code> file).
          </span>
        </li>
        <li className="flex gap-2.5">
          <span className="font-semibold tabular-nums text-muted-foreground">2.</span>
          <span>
            Open your Supabase project <strong>SQL Editor</strong>, paste the script, and click{" "}
            <strong>Run</strong>.
          </span>
        </li>
        <li className="flex gap-2.5">
          <span className="font-semibold tabular-nums text-muted-foreground">3.</span>
          <span>
            Return here and tap <strong>Retry</strong> — the schema cache reloads automatically.
          </span>
        </li>
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton type="button" onClick={() => void handleCopySql()} className="min-h-[44px]">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied SQL" : "Copy SQL"}
        </PrimaryButton>
        <button
          type="button"
          onClick={() => {
            downloadSqlFile("bir-sales-invoice-setup.sql", COMBINED_BIR_SETUP_SQL);
            toast.success("Downloaded bir-sales-invoice-setup.sql");
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <Download className="h-4 w-4" />
          Download .sql
        </button>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
        {onUseClassicInvoices ? (
          <button
            type="button"
            onClick={onUseClassicInvoices}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium text-primary hover:underline"
          >
            Use Classic Invoices
          </button>
        ) : null}
      </div>
    </GroupCard>
  );
}
