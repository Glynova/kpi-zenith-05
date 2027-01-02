import { useState } from "react";
import { Check, Copy, Database, Download, RefreshCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { cn } from "@/lib/utils";
import migration000100 from "../../../supabase/migrations/20261220000100_multi_country_payroll_schema.sql?raw";
import migration000200 from "../../../supabase/migrations/20261220000200_multi_country_payroll_backfill.sql?raw";
import migration000300 from "../../../supabase/migrations/20261220000300_payroll_role_alignment.sql?raw";
import migration000400 from "../../../supabase/migrations/20261220000400_generic_payroll_rulesets.sql?raw";
import migration000500 from "../../../supabase/migrations/20261220000500_shadow_evaluations.sql?raw";

const SETUP_FILENAME = "multi-country-payroll-setup.sql";

export const COMBINED_PAYROLL_SETUP_SQL = [
  "-- Combined Multi-Country Payroll setup (20261220000100 -> 20261220000500)",
  "-- Paste and run once in your Supabase SQL Editor.",
  "-- Note: payroll_backfill_run() is only defined here and is not executed automatically.",
  "",
  "-- === 1/5: 20261220000100_multi_country_payroll_schema.sql ===",
  migration000100.trim(),
  "",
  "-- === 2/5: 20261220000200_multi_country_payroll_backfill.sql ===",
  migration000200.trim(),
  "",
  "-- === 3/5: 20261220000300_payroll_role_alignment.sql ===",
  migration000300.trim(),
  "",
  "-- === 4/5: 20261220000400_generic_payroll_rulesets.sql ===",
  migration000400.trim(),
  "",
  "-- === 5/5: 20261220000500_shadow_evaluations.sql ===",
  migration000500.trim(),
  "",
  "-- Refresh PostgREST schema cache so tables and policies appear immediately",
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

export function PayrollSchemaSetupNotice({
  canManage,
  retrying = false,
  onRetry,
}: {
  canManage: boolean;
  retrying?: boolean;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(COMBINED_PAYROLL_SETUP_SQL);
      setCopied(true);
      toast.success(
        "Copied payroll setup SQL. Paste it into your Supabase SQL Editor and click Run.",
      );
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error("Could not copy automatically. Use Download .sql instead.");
    }
  }

  if (!canManage) {
    return (
      <GroupCard className="space-y-5 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              Payroll database setup required
            </h2>
            <p className="text-sm text-muted-foreground">
              Legal entities and multi-country payroll tables are not installed on your Supabase
              project yet. Ask a business owner or administrator to finish setup in Settings, then
              try again.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={retrying}
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
          >
            <RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} />
            {retrying ? "Checking..." : "Retry"}
          </button>
        </div>
      </GroupCard>
    );
  }

  return (
    <GroupCard className="space-y-5 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
          <Database className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            Payroll database setup required
          </h2>
          <p className="text-sm text-muted-foreground">
            The <code>public.legal_entities</code> table is not available in your Supabase schema
            cache yet. Once you run this one-time setup and tap <strong>Retry</strong>, your default
            legal entity and payroll country will sync automatically from your business setup.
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

      <p className="text-xs leading-relaxed text-muted-foreground">
        Includes all 5 multi-country payroll migrations: legal entities and core payroll tables, the
        optional backfill helper function (defined only, never run automatically), owner/admin role
        policies, generic payroll rulesets, and shadow evaluations.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton
          type="button"
          onClick={() => void handleCopySql()}
          className="min-h-[44px] whitespace-nowrap"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied SQL" : "Copy SQL"}
        </PrimaryButton>
        <button
          type="button"
          onClick={() => {
            downloadSqlFile(SETUP_FILENAME, COMBINED_PAYROLL_SETUP_SQL);
            toast.success(`Downloaded ${SETUP_FILENAME}`);
          }}
          className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Download className="h-4 w-4" />
          Download .sql
        </button>
        <button
          type="button"
          disabled={retrying}
          onClick={onRetry}
          className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
        >
          <RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} />
          {retrying ? "Checking..." : "Retry"}
        </button>
      </div>
    </GroupCard>
  );
}
