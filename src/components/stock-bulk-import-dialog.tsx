import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import {
  BULK_IMPORT_FIELDS,
  autoDetectColumnMapping,
  buildSampleBulkCsv,
  detectLikelyHeaderRow,
  normalizeBulkImportRows,
  parseBulkImportFile,
  type BulkImportFieldKey,
  type ColumnMappingValue,
  type ParsedSpreadsheetFile,
} from "@/lib/stock-bulk-import";
import { useShopStore } from "@/lib/shop-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type BulkImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ImportPhase = "pick" | "preview" | "importing" | "done";

const ACCEPTED_FILE_EXTENSIONS = ".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods";

function formatDelimiterLabel(delim: string | null): string {
  if (delim === "\t") return "Tab-delimited (TSV)";
  if (delim === ";") return "Semicolon-delimited";
  if (delim === "|") return "Pipe-delimited";
  return "Comma-delimited (CSV)";
}

export function StockBulkImportDialog({ open, onOpenChange }: BulkImportDialogProps) {
  const { state, bulkCreateItems, formatPhp } = useShopStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [phase, setPhase] = useState<ImportPhase>("pick");
  const [parsing, setParsing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [parsedFile, setParsedFile] = useState<ParsedSpreadsheetFile | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [columnMap, setColumnMap] = useState<Record<number, ColumnMappingValue>>({});

  const [progress, setProgress] = useState({ processed: 0, total: 0 });
  const [summary, setSummary] = useState<{
    importedCount: number;
    failedCount: number;
    createdCategories: string[];
    autoSkuCount: number;
    duplicateSkuAdjustedCount: number;
    skippedEmptyNameCount: number;
    errors: string[];
  } | null>(null);

  const activeSheet = parsedFile?.sheets[sheetIndex] ?? parsedFile?.sheets[0] ?? null;
  const activeRows = useMemo(() => activeSheet?.rows ?? [], [activeSheet]);
  const colCount = activeRows[0]?.length ?? 0;

  const existingSkus = useMemo(
    () => state.items.map((item) => item.sku ?? "").filter(Boolean),
    [state.items],
  );

  const hasNameMapping = useMemo(() => Object.values(columnMap).includes("name"), [columnMap]);

  const normalized = useMemo(() => {
    if (!activeRows.length || !hasNameMapping) {
      return {
        items: [],
        totalDataRows: Math.max(0, activeRows.length - (hasHeaderRow ? 1 : 0)),
        skippedEmptyNameCount: 0,
        autoSkuCount: 0,
        duplicateSkuAdjustedCount: 0,
      };
    }
    return normalizeBulkImportRows({
      rows: activeRows,
      hasHeaderRow,
      columnMap,
      existingSkus,
    });
  }, [activeRows, hasHeaderRow, columnMap, hasNameMapping, existingSkus]);

  const previewItems = useMemo(() => normalized.items.slice(0, 5), [normalized.items]);

  function resetAll() {
    setPhase("pick");
    setParsing(false);
    setDragging(false);
    setParseError(null);
    setParsedFile(null);
    setSheetIndex(0);
    setHasHeaderRow(true);
    setColumnMap({});
    setProgress({ processed: 0, total: 0 });
    setSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleOpenChange(nextOpen: boolean) {
    if (phase === "importing") return;
    if (!nextOpen) {
      resetAll();
    }
    onOpenChange(nextOpen);
  }

  function applySheetDefaults(file: ParsedSpreadsheetFile, nextSheetIndex: number) {
    const sheet = file.sheets[nextSheetIndex] ?? file.sheets[0];
    const rows = sheet?.rows ?? [];
    const likelyHeader = detectLikelyHeaderRow(rows);
    setSheetIndex(nextSheetIndex);
    setHasHeaderRow(likelyHeader);
    setColumnMap(autoDetectColumnMapping(rows, likelyHeader));
  }

  async function handleFileSelected(file?: File | null) {
    if (!file) return;
    setParseError(null);
    setParsing(true);
    try {
      const parsed = await parseBulkImportFile(file);
      setParsedFile(parsed);
      applySheetDefaults(parsed, 0);
      setPhase("preview");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not read that file. Try CSV, TSV, TXT, or Excel (.xlsx / .xls).";
      setParseError(msg);
      toast.error(msg);
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleToggleHeaderRow(checked: boolean) {
    setHasHeaderRow(checked);
    if (activeRows.length > 0) {
      setColumnMap(autoDetectColumnMapping(activeRows, checked));
    }
  }

  function handleColumnChange(colIndex: number, nextField: ColumnMappingValue) {
    setColumnMap((prev) => {
      const next: Record<number, ColumnMappingValue> = { ...prev };
      if (nextField !== "ignore") {
        for (const [k, v] of Object.entries(next)) {
          if (Number(k) !== colIndex && v === nextField) {
            next[Number(k)] = "ignore";
          }
        }
      }
      next[colIndex] = nextField;
      return next;
    });
  }

  function handleDownloadSample() {
    const csv = buildSampleBulkCsv();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "daraven-products-sample.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleStartImport() {
    if (!hasNameMapping) {
      toast.error("Select which column contains the Product Name.");
      return;
    }
    if (normalized.items.length === 0) {
      toast.error("No rows have a product name to import.");
      return;
    }

    setPhase("importing");
    setProgress({ processed: 0, total: normalized.items.length });

    try {
      const result = await bulkCreateItems(normalized.items, (p) => setProgress(p));
      setSummary({
        ...result,
        skippedEmptyNameCount: normalized.skippedEmptyNameCount,
      });
      setPhase("done");
      toast.success(`Imported ${result.importedCount.toLocaleString()} products`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bulk import failed.";
      toast.error(msg);
      setPhase("preview");
    }
  }

  const progressPct =
    progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold text-foreground">
            Bulk import product list
          </DialogTitle>
          <DialogDescription>
            Upload CSV, TSV, semicolon-delimited text, or Excel (.xlsx / .xls) files of any size.
            Rows only need a product name.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_FILE_EXTENSIONS}
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />

        {phase === "pick" && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={parsing}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
                dragging
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted/30 hover:border-primary/50 hover:bg-muted/50",
              )}
            >
              <span className="grid size-13 place-items-center rounded-2xl bg-secondary text-primary">
                {parsing ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <Upload className="size-6" />
                )}
              </span>
              <p className="mt-4 font-display text-base font-bold text-foreground">
                {parsing ? "Reading file..." : "Choose a spreadsheet or drag it here"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                CSV, TSV, semicolon text, or Excel (.xlsx, .xls) · No row limit
              </p>
            </button>

            {parseError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <p className="text-xs text-muted-foreground">
                Different column names are fine — you can match them in the next step.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadSample}
                className="shrink-0 whitespace-nowrap"
              >
                <Download className="size-3.5" />
                Sample CSV
              </Button>
            </div>
          </div>
        )}

        {phase === "preview" && parsedFile && activeSheet && (
          <div className="space-y-4">
            {/* File metadata summary (plain text with typographic separators) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-xs text-muted-foreground">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <FileSpreadsheet className="size-4 shrink-0 text-primary" />
                <span className="max-w-[220px] truncate font-semibold text-foreground">
                  {parsedFile.fileName}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {parsedFile.fileKind === "excel"
                    ? `Excel (${parsedFile.sheets.length} ${parsedFile.sheets.length === 1 ? "sheet" : "sheets"})`
                    : formatDelimiterLabel(parsedFile.delimiter)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-semibold text-foreground">
                  {normalized.items.length.toLocaleString()} ready
                </span>
                {normalized.skippedEmptyNameCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {normalized.skippedEmptyNameCount.toLocaleString()} blank rows skipped
                    </span>
                  </>
                )}
              </div>

              {parsedFile.sheets.length > 1 && (
                <Select
                  value={String(sheetIndex)}
                  onValueChange={(val) => applySheetDefaults(parsedFile, Number(val))}
                >
                  <SelectTrigger className="h-8 w-44 text-xs">
                    <SelectValue placeholder="Worksheet" />
                  </SelectTrigger>
                  <SelectContent>
                    {parsedFile.sheets.map((s, idx) => (
                      <SelectItem key={s.name} value={String(idx)}>
                        {s.name} ({s.rows.length.toLocaleString()})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Header toggle */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">First row is column headers</p>
                <p className="text-xs text-muted-foreground">
                  Turn off if your file starts directly with product names.
                </p>
              </div>
              <Switch
                checked={hasHeaderRow}
                onCheckedChange={handleToggleHeaderRow}
                aria-label="First row is column headers"
              />
            </div>

            {/* Column mapping grid */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">
                Column mapping (Product Name required; all others optional)
              </p>
              <div className="grid max-h-48 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {Array.from({ length: colCount }).map((_, colIdx) => {
                  const headerLabel = hasHeaderRow
                    ? activeRows[0]?.[colIdx] || `Column ${colIdx + 1}`
                    : `Column ${colIdx + 1}`;
                  const sampleCell = hasHeaderRow
                    ? activeRows[1]?.[colIdx] || ""
                    : activeRows[0]?.[colIdx] || "";
                  const mapped = columnMap[colIdx] ?? "ignore";

                  return (
                    <div
                      key={colIdx}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-foreground">
                          {headerLabel}
                        </p>
                        {sampleCell && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            e.g. {sampleCell}
                          </p>
                        )}
                      </div>
                      <Select
                        value={mapped}
                        onValueChange={(val) =>
                          handleColumnChange(colIdx, val as ColumnMappingValue)
                        }
                      >
                        <SelectTrigger
                          aria-label={`Map ${headerLabel}`}
                          className={cn(
                            "h-8 w-40 shrink-0 text-xs font-medium",
                            mapped === "name" && "border-primary text-primary",
                          )}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ignore">Ignore column</SelectItem>
                          {BULK_IMPORT_FIELDS.map((field) => (
                            <SelectItem key={field.key} value={field.key}>
                              {field.label}
                              {field.required ? " *" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>

            {!hasNameMapping && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                <AlertCircle className="size-4 shrink-0" />
                <span>Map at least one column to Product Name to continue.</span>
              </div>
            )}

            {/* Preview first 5 normalized rows */}
            {previewItems.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">
                  Preview (first {previewItems.length} of{" "}
                  <span className="tabular-nums">{normalized.items.length.toLocaleString()}</span>{" "}
                  items)
                </p>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Product Name</th>
                        <th className="px-3 py-2 font-semibold">Category</th>
                        <th className="px-3 py-2 text-right font-semibold">Price</th>
                        <th className="px-3 py-2 text-right font-semibold">Cost</th>
                        <th className="px-3 py-2 text-right font-semibold">Stock</th>
                        <th className="px-3 py-2 font-semibold">SKU</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {previewItems.map((item, idx) => (
                        <tr key={`${item.sku}-${idx}`} className="hover:bg-muted/30">
                          <td className="max-w-[180px] truncate px-3 py-2 font-semibold text-foreground">
                            {item.name}
                          </td>
                          <td className="max-w-[120px] truncate px-3 py-2 text-muted-foreground">
                            {item.categoryName || "General"}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-foreground">
                            {formatPhp(item.price)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                            {formatPhp(item.cost)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-foreground">
                            {item.stock} {item.sellBy}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                            {item.sku}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(normalized.autoSkuCount > 0 || normalized.duplicateSkuAdjustedCount > 0) && (
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {normalized.autoSkuCount > 0
                      ? `${normalized.autoSkuCount.toLocaleString()} items without a SKU will get an automatic SKU. `
                      : ""}
                    {normalized.duplicateSkuAdjustedCount > 0
                      ? `${normalized.duplicateSkuAdjustedCount.toLocaleString()} duplicate SKUs will be made unique automatically.`
                      : ""}
                  </p>
                )}
              </div>
            )}

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={resetAll}
                className="whitespace-nowrap"
              >
                Choose another file
              </Button>
              <Button
                type="button"
                disabled={!hasNameMapping || normalized.items.length === 0}
                onClick={handleStartImport}
                className="whitespace-nowrap"
              >
                Import {normalized.items.length.toLocaleString()}{" "}
                {normalized.items.length === 1 ? "item" : "items"}
              </Button>
            </DialogFooter>
          </div>
        )}

        {phase === "importing" && (
          <div className="space-y-4 py-6">
            <div className="flex items-center justify-between text-sm font-semibold text-foreground">
              <span className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin text-primary" />
                Importing products...
              </span>
              <span className="tabular-nums">
                {progress.processed.toLocaleString()} / {progress.total.toLocaleString()} (
                {progressPct}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Writing items and opening stock in batches. Keep this window open until finished.
            </p>
          </div>
        )}

        {phase === "done" && summary && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/30 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1 text-sm">
                <p className="font-display font-bold text-foreground tabular-nums">
                  Imported {summary.importedCount.toLocaleString()}{" "}
                  {summary.importedCount === 1 ? "product" : "products"}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {[
                    summary.createdCategories.length > 0
                      ? `${summary.createdCategories.length} new categories created`
                      : null,
                    summary.autoSkuCount > 0
                      ? `${summary.autoSkuCount.toLocaleString()} auto-generated SKUs`
                      : null,
                    summary.duplicateSkuAdjustedCount > 0
                      ? `${summary.duplicateSkuAdjustedCount.toLocaleString()} duplicate SKUs adjusted`
                      : null,
                    summary.skippedEmptyNameCount > 0
                      ? `${summary.skippedEmptyNameCount.toLocaleString()} blank-name rows skipped`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "All rows saved to your Stock catalog."}
                </p>
              </div>
            </div>

            {summary.errors.length > 0 && (
              <div className="space-y-1 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <p className="font-semibold tabular-nums">
                  {summary.failedCount.toLocaleString()} rows could not be saved:
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {summary.errors.map((e, idx) => (
                    <li key={idx}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={resetAll}
                className="whitespace-nowrap"
              >
                Import another file
              </Button>
              <Button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="whitespace-nowrap"
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
