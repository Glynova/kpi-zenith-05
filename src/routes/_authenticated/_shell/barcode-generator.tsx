import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Check,
  Download,
  FileCode,
  Layers,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { BarcodeGraphic } from "@/components/barcode-preview";
import {
  ActionBar,
  BackHeader,
  GroupCard,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  BARCODE_FORMATS,
  buildBarcodeLabelsPrintHtml,
  buildBarcodeSvgMarkup,
  detectBarcodeFormat,
  downloadBarcodePng,
  downloadBarcodeSvg,
  generateBarcodeValue,
  normalizeAndValidateBarcode,
  type BarcodeFormatId,
  type LabelPrintSize,
} from "@/lib/barcode";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/barcode-generator")({
  component: BarcodeGeneratorPage,
});

function BarcodeGeneratorPage() {
  const { state, loading, updateItem, bulkAssignBarcodes, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [tab, setTab] = useState<"single" | "batch">("single");

  // Single studio state
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [format, setFormat] = useState<BarcodeFormatId>("code128");
  const [codeValue, setCodeValue] = useState<string>(() => generateBarcodeValue("code128", []));
  const [labelSize, setLabelSize] = useState<LabelPrintSize>("medium");
  const [labelQty, setLabelQty] = useState<number>(1);
  const [showPrice, setShowPrice] = useState<boolean>(true);
  const [savingSingle, setSavingSingle] = useState(false);
  const [printingSingle, setPrintingSingle] = useState(false);

  // Batch assign state
  const [batchFormat, setBatchFormat] = useState<Exclude<BarcodeFormatId, "qr">>("ean13");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchSeed, setBatchSeed] = useState(0);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
  const [savingBatch, setSavingBatch] = useState(false);
  const [lastBatchAssigned, setLastBatchAssigned] = useState<
    Array<{ itemId: string; name: string; priceLabel: string; barcode: string }>
  >([]);

  const existingCodes = useMemo(() => {
    const out: string[] = [];
    for (const item of state.items) {
      if (item.id === selectedItemId) continue;
      if (item.barcode?.trim()) out.push(item.barcode.trim());
      if (item.sku?.trim()) out.push(item.sku.trim());
    }
    return out;
  }, [state.items, selectedItemId]);

  const allExistingCodes = useMemo(() => {
    const out: string[] = [];
    for (const item of state.items) {
      if (item.barcode?.trim()) out.push(item.barcode.trim());
      if (item.sku?.trim()) out.push(item.sku.trim());
    }
    return out;
  }, [state.items]);

  const selectedItem = useMemo(
    () => state.items.find((i) => i.id === selectedItemId) ?? null,
    [state.items, selectedItemId],
  );

  const missingBarcodeItems = useMemo(() => {
    return state.items.filter((item) => {
      if (item.isIngredientOnly) return false;
      if (item.hasDedicatedBarcode !== undefined) {
        return !item.hasDedicatedBarcode;
      }
      return !item.barcode.trim();
    });
  }, [state.items]);

  const filteredMissingItems = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return missingBarcodeItems;
    return missingBarcodeItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.sku ?? "").toLowerCase().includes(q),
    );
  }, [missingBarcodeItems, batchSearch]);

  const batchPreviewCodes = useMemo(() => {
    void batchSeed;
    const used = [...allExistingCodes];
    const map = new Map<string, string>();
    for (const item of missingBarcodeItems) {
      const next = generateBarcodeValue(batchFormat, used);
      used.push(next);
      map.set(item.id, next);
    }
    return map;
  }, [missingBarcodeItems, allExistingCodes, batchFormat, batchSeed]);

  const selectedBatchEntries = useMemo(() => {
    return filteredMissingItems
      .filter((item) => !deselectedIds.has(item.id))
      .map((item) => ({
        item,
        barcode: batchPreviewCodes.get(item.id) ?? "",
      }))
      .filter((entry) => Boolean(entry.barcode));
  }, [filteredMissingItems, deselectedIds, batchPreviewCodes]);

  const validation = useMemo(
    () => normalizeAndValidateBarcode(format, codeValue),
    [format, codeValue],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Barcode generator" backTo="/stock" />
        <ShopLoadingState label="Loading catalog..." />
      </PageStage>
    );
  }

  function handleSelectItem(nextId: string) {
    setSelectedItemId(nextId);
    const target = state.items.find((i) => i.id === nextId);
    if (!target) return;
    const existing = target.hasDedicatedBarcode ? target.barcode.trim() : "";
    if (existing) {
      const detected = detectBarcodeFormat(existing);
      setFormat(detected);
      setCodeValue(existing);
    } else {
      const taken = state.items
        .filter((i) => i.id !== nextId)
        .flatMap((i) => [i.barcode, i.sku ?? ""]);
      setCodeValue(generateBarcodeValue(format, taken));
    }
  }

  function handleFormatChange(nextFormat: BarcodeFormatId) {
    setFormat(nextFormat);
    const current = codeValue.trim();
    if (!current) {
      setCodeValue(generateBarcodeValue(nextFormat, existingCodes));
      return;
    }
    const check = normalizeAndValidateBarcode(nextFormat, current);
    if (check.valid) {
      setCodeValue(check.value);
    }
  }

  function handleGenerateSingle() {
    const next = generateBarcodeValue(format, existingCodes);
    setCodeValue(next);
  }

  async function handleSaveToItem() {
    if (!selectedItem || !validation.valid || isReadOnly) return;
    setSavingSingle(true);
    try {
      await updateItem(selectedItem.id, { barcode: validation.value });
      setCodeValue(validation.value);
      toast.success(`Saved to ${selectedItem.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save barcode");
    } finally {
      setSavingSingle(false);
    }
  }

  function handleDownloadSvg() {
    if (!validation.valid) return;
    const rendered = buildBarcodeSvgMarkup({ format, value: validation.value });
    if (!rendered) return;
    downloadBarcodeSvg(rendered.svg, selectedItem?.name || validation.value);
    toast.success("SVG downloaded");
  }

  async function handleDownloadPng() {
    if (!validation.valid) return;
    const rendered = buildBarcodeSvgMarkup({ format, value: validation.value });
    if (!rendered) return;
    try {
      await downloadBarcodePng(rendered.svg, selectedItem?.name || validation.value);
      toast.success("PNG downloaded");
    } catch {
      toast.error("Could not export PNG");
    }
  }

  async function handlePrintSingle() {
    if (!validation.valid) return;
    setPrintingSingle(true);
    try {
      const html = buildBarcodeLabelsPrintHtml({
        shopName: state.shopName || "Daraven",
        size: labelSize,
        entries: [
          {
            name: selectedItem?.name || validation.value,
            priceLabel: selectedItem && showPrice ? formatPhp(selectedItem.price) : undefined,
            barcodeValue: validation.value,
            format,
            qty: Math.min(200, Math.max(1, labelQty || 1)),
          },
        ],
      });
      const ok = await printHtmlDocument(html);
      if (ok) {
        toast.success(`Prepared ${labelQty} label${labelQty === 1 ? "" : "s"}`);
      } else {
        toast.error("Could not open print preview");
      }
    } finally {
      setPrintingSingle(false);
    }
  }

  function toggleBatchItem(id: string) {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllBatch() {
    if (selectedBatchEntries.length === filteredMissingItems.length) {
      setDeselectedIds(new Set(filteredMissingItems.map((i) => i.id)));
    } else {
      setDeselectedIds(new Set());
    }
  }

  async function handleBulkAssign() {
    if (isReadOnly || selectedBatchEntries.length === 0) return;
    setSavingBatch(true);
    try {
      const count = await bulkAssignBarcodes(
        selectedBatchEntries.map((entry) => ({
          itemId: entry.item.id,
          barcode: entry.barcode,
        })),
      );
      setLastBatchAssigned(
        selectedBatchEntries.map((entry) => ({
          itemId: entry.item.id,
          name: entry.item.name,
          priceLabel: formatPhp(entry.item.price),
          barcode: entry.barcode,
        })),
      );
      setDeselectedIds(new Set());
      toast.success(`Assigned ${count} barcode${count === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not assign barcodes");
    } finally {
      setSavingBatch(false);
    }
  }

  async function handlePrintLastBatch() {
    if (lastBatchAssigned.length === 0) return;
    const html = buildBarcodeLabelsPrintHtml({
      shopName: state.shopName || "Daraven",
      size: "medium",
      entries: lastBatchAssigned.map((entry) => ({
        name: entry.name,
        priceLabel: entry.priceLabel,
        barcodeValue: entry.barcode,
        format: batchFormat,
        qty: 1,
      })),
    });
    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Could not open print preview");
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Barcode generator"
        backTo="/stock"
        right={
          <Link
            to="/print-labels"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted"
          >
            <Printer className="size-3.5 text-primary" />
            Print labels
          </Link>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="save generated barcodes" />

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("single")}
          className={cn(
            "inline-flex h-11 cursor-pointer items-center gap-2 rounded-[22px] px-4.5 text-sm font-bold transition",
            tab === "single"
              ? "bg-pill-active text-pill-active-foreground"
              : "border border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          <QrCode className="size-4" />
          Single code
        </button>

        <button
          type="button"
          onClick={() => setTab("batch")}
          className={cn(
            "inline-flex h-11 cursor-pointer items-center gap-2 rounded-[22px] px-4.5 text-sm font-bold transition",
            tab === "batch"
              ? "bg-pill-active text-pill-active-foreground"
              : "border border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          <Layers className="size-4" />
          Missing barcodes
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums",
              tab === "batch"
                ? "bg-white/20 text-pill-active-foreground"
                : "bg-muted text-foreground",
            )}
          >
            {missingBarcodeItems.length}
          </span>
        </button>
      </div>

      {tab === "single" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Controls Column */}
          <div className="space-y-4 lg:col-span-7">
            <GroupCard className="space-y-4 p-5">
              {/* Format Pills */}
              <div>
                <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
                  Format
                </span>
                <div className="flex flex-wrap gap-2">
                  {BARCODE_FORMATS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleFormatChange(f.id)}
                      className={cn(
                        "inline-flex h-10 cursor-pointer items-center rounded-xl px-3.5 text-xs font-bold transition",
                        format === f.id
                          ? "bg-pill-active text-pill-active-foreground"
                          : "border border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Catalog Item Picker */}
              <div>
                <label
                  htmlFor="barcode-item-select"
                  className="mb-1.5 block text-xs font-extrabold text-muted-foreground"
                >
                  Catalog item
                </label>
                <select
                  id="barcode-item-select"
                  value={selectedItemId}
                  onChange={(e) => handleSelectItem(e.target.value)}
                  className="h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">Custom / unlinked</option>
                  {state.items
                    .filter((i) => !i.isIngredientOnly)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({formatPhp(item.price)})
                        {item.hasDedicatedBarcode ? ` · ${item.barcode}` : " · No barcode"}
                      </option>
                    ))}
                </select>
              </div>

              {/* Code Input + Generate */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="barcode-value-input"
                    className="text-xs font-extrabold text-muted-foreground"
                  >
                    Code value
                  </label>
                  {validation.valid ? (
                    <StatusPill tone="green">
                      {validation.note || `${format.toUpperCase()} valid`}
                    </StatusPill>
                  ) : (
                    <StatusPill tone="red">{validation.error}</StatusPill>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="barcode-value-input"
                    type="text"
                    value={codeValue}
                    onChange={(e) => setCodeValue(e.target.value)}
                    placeholder={BARCODE_FORMATS.find((f) => f.id === format)?.placeholder}
                    className="h-12 flex-1 rounded-xl border border-border bg-input-bg px-3.5 font-mono text-base font-bold text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateSingle}
                    className="inline-flex h-12 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:bg-primary/90"
                  >
                    <Sparkles className="size-4" />
                    Generate
                  </button>
                </div>
              </div>
            </GroupCard>

            {/* Label Settings */}
            <GroupCard className="space-y-3 p-5">
              <span className="block text-xs font-extrabold text-muted-foreground">
                Label print options
              </span>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "small", label: "Small" },
                      { id: "medium", label: "Medium" },
                      { id: "large", label: "Large" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLabelSize(opt.id)}
                      className={cn(
                        "inline-flex h-9 cursor-pointer items-center rounded-xl px-3 text-xs font-bold transition",
                        labelSize === opt.id
                          ? "bg-pill-active text-pill-active-foreground"
                          : "border border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  {selectedItem && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                      <input
                        type="checkbox"
                        checked={showPrice}
                        onChange={(e) => setShowPrice(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                      Price
                    </label>
                  )}

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="barcode-copy-qty"
                      className="text-xs font-bold text-muted-foreground"
                    >
                      Copies
                    </label>
                    <input
                      id="barcode-copy-qty"
                      type="number"
                      min={1}
                      max={200}
                      value={labelQty}
                      onChange={(e) =>
                        setLabelQty(Math.min(200, Math.max(1, Number(e.target.value) || 1)))
                      }
                      className="h-9 w-16 rounded-xl border border-border bg-input-bg px-2 text-center text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
              </div>
            </GroupCard>
          </div>

          {/* Live Scannable Preview Column */}
          <div className="lg:col-span-5">
            <GroupCard className="flex flex-col items-center justify-between gap-4 p-5">
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                  Preview
                </span>
                <span className="font-mono text-xs font-bold text-muted-foreground">
                  {BARCODE_FORMATS.find((f) => f.id === format)?.label}
                </span>
              </div>

              <div className="flex min-h-[210px] w-full flex-col items-center justify-center rounded-2xl border border-border bg-white p-5 text-slate-900">
                {selectedItem && (
                  <div className="mb-3 w-full text-center">
                    <div className="truncate text-sm font-bold text-slate-900">
                      {selectedItem.name}
                    </div>
                    {showPrice && (
                      <div className="text-base font-extrabold tabular-nums text-slate-900">
                        {formatPhp(selectedItem.price)}
                      </div>
                    )}
                  </div>
                )}

                {validation.valid ? (
                  <BarcodeGraphic format={format} value={validation.value} />
                ) : (
                  <span className="text-xs font-bold text-rose-600">{validation.error}</span>
                )}
              </div>

              {/* Actions */}
              <div className="grid w-full grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!validation.valid}
                  onClick={handleDownloadSvg}
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileCode className="size-4 text-primary" />
                  SVG
                </button>
                <button
                  type="button"
                  disabled={!validation.valid}
                  onClick={() => void handleDownloadPng()}
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="size-4 text-primary" />
                  PNG
                </button>
                <button
                  type="button"
                  disabled={!validation.valid || printingSingle}
                  onClick={() => void handlePrintSingle()}
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Printer className="size-4 text-primary" />
                  {printingSingle ? "Preparing..." : `Print (${labelQty})`}
                </button>
                <button
                  type="button"
                  disabled={!selectedItem || !validation.valid || isReadOnly || savingSingle}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => void handleSaveToItem()}
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="size-4" />
                  {savingSingle ? "Saving..." : "Save to item"}
                </button>
              </div>
            </GroupCard>
          </div>
        </div>
      ) : (
        /* Batch Auto-Assign Missing Barcodes */
        <div className="space-y-4">
          {lastBatchAssigned.length > 0 && (
            <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2">
                <StatusPill tone="green">{lastBatchAssigned.length} assigned</StatusPill>
              </div>
              <button
                type="button"
                onClick={() => void handlePrintLastBatch()}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted"
              >
                <Printer className="size-4 text-primary" />
                Print assigned labels
              </button>
            </GroupCard>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ean13", label: "EAN-13" },
                  { id: "upca", label: "UPC-A" },
                  { id: "code128", label: "Code 128" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBatchFormat(opt.id)}
                  className={cn(
                    "inline-flex h-10 cursor-pointer items-center rounded-xl px-3.5 text-xs font-bold transition",
                    batchFormat === opt.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBatchSeed((s) => s + 1)}
                disabled={missingBarcodeItems.length === 0}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className="size-3.5 text-primary" />
                Regenerate
              </button>

              <button
                type="button"
                onClick={toggleSelectAllBatch}
                disabled={filteredMissingItems.length === 0}
                className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50"
              >
                {selectedBatchEntries.length === filteredMissingItems.length &&
                filteredMissingItems.length > 0
                  ? "Clear all"
                  : "Select all"}
              </button>
            </div>
          </div>

          {missingBarcodeItems.length > 0 && (
            <SearchField
              value={batchSearch}
              onChange={setBatchSearch}
              placeholder="Search items missing barcodes"
            />
          )}

          <GroupCard>
            {missingBarcodeItems.length === 0 ? (
              <div className="p-8 text-center">
                <div className="text-sm font-bold text-foreground">All items have barcodes</div>
              </div>
            ) : filteredMissingItems.length === 0 ? (
              <div className="p-7 text-center text-sm text-muted-foreground">No items found.</div>
            ) : (
              filteredMissingItems.map((item) => {
                const checked = !deselectedIds.has(item.id);
                const candidate = batchPreviewCodes.get(item.id) ?? "";
                return (
                  <ListRow
                    key={item.id}
                    onClick={() => toggleBatchItem(item.id)}
                    leading={
                      <span
                        className={cn(
                          "grid size-7 place-items-center rounded-lg border-2 transition",
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card",
                        )}
                      >
                        {checked && <Check className="size-4" />}
                      </span>
                    }
                    title={item.name}
                    subtitle={`${item.category} · ${formatPhp(item.price)}`}
                    trailing={
                      <StatusPill tone={checked ? "blue" : "slate"} className="font-mono">
                        {candidate}
                      </StatusPill>
                    }
                  />
                );
              })
            )}
          </GroupCard>

          {missingBarcodeItems.length > 0 && (
            <ActionBar>
              <PrimaryButton
                inline
                disabled={isReadOnly || savingBatch || selectedBatchEntries.length === 0}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => void handleBulkAssign()}
              >
                <Sparkles className="size-4" />
                {savingBatch
                  ? "Assigning..."
                  : `Assign ${selectedBatchEntries.length} barcode${
                      selectedBatchEntries.length === 1 ? "" : "s"
                    }`}
              </PrimaryButton>
            </ActionBar>
          )}
        </div>
      )}
    </PageStage>
  );
}
