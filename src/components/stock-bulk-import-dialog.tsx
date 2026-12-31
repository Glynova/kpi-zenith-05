import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import {
  autoDetectColumnMapping,
  buildSampleBulkCsv,
  detectLikelyHeaderRow,
  normalizeBulkImportRows,
  parseBulkImportFile,
  type BulkImportItemInput,
  type ParsedSpreadsheetFile,
} from "@/lib/stock-bulk-import";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { normalizeUnit } from "@/lib/units";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { cn } from "@/lib/utils";

type BulkImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ImportPhase = "pick" | "preview" | "importing" | "done";

type EditableImportRow = BulkImportItemInput & {
  _rowKey: number;
};

const ACCEPTED_FILE_EXTENSIONS = ".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods";

function formatDelimiterLabel(delim: string | null): string {
  if (delim === "\t") return "Tab-delimited (TSV)";
  if (delim === ";") return "Semicolon-delimited";
  if (delim === "|") return "Pipe-delimited";
  return "Comma-delimited (CSV)";
}

function makeFallbackSku(used: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const candidate =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
        : `ITM-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
  const fallback = `ITM-${Date.now().toString(36).toUpperCase()}`;
  used.add(fallback.toLowerCase());
  return fallback;
}

export function StockBulkImportDialog({ open, onOpenChange }: BulkImportDialogProps) {
  const { state, bulkCreateItems } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to import products" : undefined;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nextRowKeyRef = useRef(1);

  const [phase, setPhase] = useState<ImportPhase>("pick");
  const [parsing, setParsing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [parsedFile, setParsedFile] = useState<ParsedSpreadsheetFile | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [editableRows, setEditableRows] = useState<EditableImportRow[]>([]);
  const [importMeta, setImportMeta] = useState({
    skippedEmptyNameCount: 0,
    autoSkuCount: 0,
    duplicateSkuAdjustedCount: 0,
  });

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

  const existingSkus = useMemo(
    () => state.items.map((item) => item.sku ?? "").filter(Boolean),
    [state.items],
  );

  const validRowsCount = useMemo(
    () => editableRows.filter((row) => row.name.trim().length > 0).length,
    [editableRows],
  );

  function toEditableRows(items: BulkImportItemInput[]): EditableImportRow[] {
    return items.map((item) => {
      const key = nextRowKeyRef.current++;
      return { ...item, _rowKey: key };
    });
  }

  function resetAll() {
    setPhase("pick");
    setParsing(false);
    setDragging(false);
    setParseError(null);
    setParsedFile(null);
    setSheetIndex(0);
    setEditableRows([]);
    setImportMeta({
      skippedEmptyNameCount: 0,
      autoSkuCount: 0,
      duplicateSkuAdjustedCount: 0,
    });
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
    const columnMap = autoDetectColumnMapping(rows, likelyHeader);
    const normalized = normalizeBulkImportRows({
      rows,
      hasHeaderRow: likelyHeader,
      columnMap,
      existingSkus,
    });

    setSheetIndex(nextSheetIndex);
    setEditableRows(toEditableRows(normalized.items));
    setImportMeta({
      skippedEmptyNameCount: normalized.skippedEmptyNameCount,
      autoSkuCount: normalized.autoSkuCount,
      duplicateSkuAdjustedCount: normalized.duplicateSkuAdjustedCount,
    });
  }

  async function handleFileSelected(file?: File | null) {
    if (!file || isReadOnly) return;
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

  function updateRow(rowKey: number, patch: Partial<BulkImportItemInput>) {
    setEditableRows((prev) =>
      prev.map((row) => (row._rowKey === rowKey ? { ...row, ...patch } : row)),
    );
  }

  function removeRow(rowKey: number) {
    setEditableRows((prev) => prev.filter((row) => row._rowKey !== rowKey));
  }

  function addBlankRow() {
    const key = nextRowKeyRef.current++;
    setEditableRows((prev) => [
      ...prev,
      {
        _rowKey: key,
        name: "",
        categoryName: "",
        sellBy: "pc",
        price: 0,
        cost: 0,
        stock: 0,
        lowStockAlert: 5,
        sku: "",
        barcode: "",
      },
    ]);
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
    if (isReadOnly) {
      toast.error("Subscription expired. Renew in Billing to import products.");
      return;
    }
    const usedSkus = new Set(existingSkus.map((s) => s.trim().toLowerCase()).filter(Boolean));
    let autoSkuAdded = 0;

    const preparedItems: BulkImportItemInput[] = editableRows
      .filter((row) => row.name.trim().length > 0)
      .map((row) => {
        let sku = row.sku.trim();
        let skuWasAutoGenerated = row.skuWasAutoGenerated;
        if (!sku) {
          sku = makeFallbackSku(usedSkus);
          skuWasAutoGenerated = true;
          autoSkuAdded += 1;
        } else {
          usedSkus.add(sku.toLowerCase());
        }

        const price = Number.isFinite(row.price) && row.price >= 0 ? row.price : 0;
        const cost = Number.isFinite(row.cost) && row.cost >= 0 ? row.cost : 0;
        const stock = Number.isFinite(row.stock) && row.stock >= 0 ? row.stock : 0;
        const lowStockAlert =
          Number.isFinite(row.lowStockAlert) && row.lowStockAlert >= 0 ? row.lowStockAlert : 5;

        return {
          name: row.name.trim(),
          categoryName: row.categoryName.trim(),
          sellBy: row.sellBy.trim() ? normalizeUnit(row.sellBy.trim()) : "pc",
          price,
          cost,
          stock,
          lowStockAlert,
          sku,
          barcode: row.barcode.trim(),
          skuWasAutoGenerated,
          skuWasDeduplicated: row.skuWasDeduplicated,
        };
      });

    const skippedBlankFromEdits = editableRows.length - preparedItems.length;

    if (preparedItems.length === 0) {
      toast.error("No rows have a product name to import.");
      return;
    }

    setPhase("importing");
    setProgress({ processed: 0, total: preparedItems.length });

    try {
      const result = await bulkCreateItems(preparedItems, (p) => setProgress(p));
      setSummary({
        ...result,
        autoSkuCount: result.autoSkuCount || autoSkuAdded,
        skippedEmptyNameCount: importMeta.skippedEmptyNameCount + skippedBlankFromEdits,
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
      <DialogContent
        className={cn(
          "flex max-h-[88dvh] flex-col gap-3 overflow-hidden sm:w-[calc(100vw-2rem)] sm:p-5",
          phase === "preview" ? "sm:max-w-6xl" : "sm:max-w-2xl",
        )}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="font-display text-lg font-bold text-foreground sm:text-xl">
            Bulk import product list
          </DialogTitle>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_FILE_EXTENSIONS}
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />

        <div className="shrink-0 empty:hidden">
          <ReadOnlyUpgradeNotice actionLabel="import products" />
        </div>

        {phase === "pick" && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={parsing || isReadOnly}
              title={readOnlyTitle}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                if (isReadOnly) return;
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (isReadOnly) return;
                void handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-55",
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
              <span className="mt-4 block font-display text-base font-bold text-foreground">
                {parsing ? "Reading file..." : "Choose a spreadsheet or drag it here"}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                CSV, TSV, or Excel (.xlsx, .xls)
              </span>
            </button>

            {parseError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            <div className="flex items-center justify-end border-t border-border pt-3">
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

        {phase === "preview" && parsedFile && (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
            {/* Pinned file metadata summary, worksheet picker & row toolbar */}
            <div className="shrink-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-xs text-muted-foreground">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <FileSpreadsheet className="size-4 shrink-0 text-primary" />
                  <span className="max-w-[260px] truncate font-semibold text-foreground">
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
                    {validRowsCount.toLocaleString()} ready
                  </span>
                  {importMeta.skippedEmptyNameCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {importMeta.skippedEmptyNameCount.toLocaleString()} blank rows skipped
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

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Imported products (
                  <span className="tabular-nums text-foreground">
                    {editableRows.length.toLocaleString()}
                  </span>{" "}
                  {editableRows.length === 1 ? "row" : "rows"}) — click any field to edit
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isReadOnly}
                  title={readOnlyTitle}
                  onClick={addBlankRow}
                  className="h-7 shrink-0 gap-1 px-2.5 text-xs"
                >
                  <Plus className="size-3.5" />
                  Add row
                </Button>
              </div>
            </div>

            {/* Flexible scrollable preview table — all 9 columns fit cleanly on desktop */}
            {editableRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/25 px-4 py-8 text-center text-xs text-muted-foreground">
                No products in the list. Add a row or choose another file.
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-border">
                <table className="w-full min-w-[680px] table-fixed text-left text-xs md:min-w-0">
                  <colgroup>
                    <col className="w-8" />
                    <col />
                    <col className="w-[116px] lg:w-40" />
                    <col className="w-[68px] lg:w-24" />
                    <col className="w-[68px] lg:w-24" />
                    <col className="w-[60px] lg:w-20" />
                    <col className="w-[54px] lg:w-[72px]" />
                    <col className="w-[100px] lg:w-36" />
                    <col className="w-8" />
                  </colgroup>
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/95 text-muted-foreground backdrop-blur-xs">
                    <tr>
                      <th className="px-1 py-2 text-center font-semibold">#</th>
                      <th className="px-1.5 py-2 font-semibold">Product Name</th>
                      <th className="px-1.5 py-2 font-semibold">Category</th>
                      <th className="px-1.5 py-2 text-right font-semibold">Price</th>
                      <th className="px-1.5 py-2 text-right font-semibold">Cost</th>
                      <th className="px-1.5 py-2 text-right font-semibold">Stock</th>
                      <th className="px-1.5 py-2 font-semibold">Unit</th>
                      <th className="px-1.5 py-2 font-semibold">SKU</th>
                      <th className="px-1 py-2 text-center font-semibold">
                        <span className="sr-only">Remove row</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {editableRows.map((row, idx) => (
                      <tr key={row._rowKey} className="hover:bg-muted/25">
                        <td className="px-1 py-1 text-center tabular-nums text-xs text-muted-foreground">
                          {idx + 1}
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) => updateRow(row._rowKey, { name: e.target.value })}
                            placeholder="Product name"
                            aria-label={`Product name row ${idx + 1}`}
                            className={cn(
                              "h-8 w-full min-w-0 rounded-lg border bg-background px-2 text-xs font-semibold text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary",
                              row.name.trim() === "" ? "border-destructive/60" : "border-border",
                            )}
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            value={row.categoryName}
                            onChange={(e) =>
                              updateRow(row._rowKey, { categoryName: e.target.value })
                            }
                            placeholder="General"
                            aria-label={`Category row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={row.price === 0 ? "" : row.price}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const next = raw === "" ? 0 : Math.max(0, Number(raw));
                              updateRow(row._rowKey, {
                                price: Number.isFinite(next) ? next : 0,
                              });
                            }}
                            placeholder="0"
                            aria-label={`Price row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-1.5 text-right text-xs tabular-nums text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={row.cost === 0 ? "" : row.cost}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const next = raw === "" ? 0 : Math.max(0, Number(raw));
                              updateRow(row._rowKey, {
                                cost: Number.isFinite(next) ? next : 0,
                              });
                            }}
                            placeholder="0"
                            aria-label={`Cost row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-1.5 text-right text-xs tabular-nums text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={row.stock === 0 ? "" : row.stock}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const next = raw === "" ? 0 : Math.max(0, Number(raw));
                              updateRow(row._rowKey, {
                                stock: Number.isFinite(next) ? next : 0,
                              });
                            }}
                            placeholder="0"
                            aria-label={`Stock row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-1.5 text-right text-xs tabular-nums text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            value={row.sellBy}
                            onChange={(e) => updateRow(row._rowKey, { sellBy: e.target.value })}
                            placeholder="pc"
                            aria-label={`Unit row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-1.5 text-xs text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="text"
                            value={row.sku}
                            onChange={(e) => updateRow(row._rowKey, { sku: e.target.value })}
                            placeholder="Auto"
                            aria-label={`SKU row ${idx + 1}`}
                            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-1.5 font-mono text-xs text-foreground outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                        </td>
                        <td className="px-1 py-1 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(row._rowKey)}
                            aria-label={`Remove row ${idx + 1}`}
                            title="Remove row"
                            className="mx-auto grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pinned footer */}
            <div className="shrink-0 space-y-2 border-t border-border pt-2.5">
              {(importMeta.autoSkuCount > 0 || importMeta.duplicateSkuAdjustedCount > 0) && (
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {importMeta.autoSkuCount > 0
                    ? `${importMeta.autoSkuCount.toLocaleString()} auto SKUs generated. `
                    : ""}
                  {importMeta.duplicateSkuAdjustedCount > 0
                    ? `${importMeta.duplicateSkuAdjustedCount.toLocaleString()} duplicate SKUs made unique.`
                    : ""}
                </span>
              )}

              <DialogFooter className="gap-2 pt-0">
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
                  disabled={isReadOnly || validRowsCount === 0}
                  title={readOnlyTitle}
                  onClick={handleStartImport}
                  className="whitespace-nowrap"
                >
                  Import {validRowsCount.toLocaleString()} {validRowsCount === 1 ? "item" : "items"}
                </Button>
              </DialogFooter>
            </div>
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
          </div>
        )}

        {phase === "done" && summary && (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
            <div className="shrink-0 flex items-start gap-3 rounded-2xl border border-border bg-muted/30 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1 text-sm">
                <h3 className="font-display font-bold text-foreground tabular-nums">
                  Imported {summary.importedCount.toLocaleString()}{" "}
                  {summary.importedCount === 1 ? "product" : "products"}
                </h3>
                <span className="block text-xs text-muted-foreground tabular-nums">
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
                    .join(" · ") || "All rows saved to Stock."}
                </span>
              </div>
            </div>

            {summary.errors.length > 0 && (
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <span className="block font-semibold tabular-nums">
                  {summary.failedCount.toLocaleString()} rows failed:
                </span>
                <ul className="list-disc space-y-0.5 pl-4">
                  {summary.errors.map((e, idx) => (
                    <li key={idx}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            <DialogFooter className="shrink-0 gap-2 border-t border-border pt-2.5">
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
