import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Printer, QrCode } from "lucide-react";
import { toast } from "sonner";

import { BarcodeGraphic } from "@/components/barcode-preview";
import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  buildBarcodeLabelsPrintHtml,
  detectBarcodeFormat,
  type BarcodeFormatId,
  type LabelPrintSize,
} from "@/lib/barcode";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/print-labels")({
  component: PrintLabelsPage,
});

const MAX_PREVIEW_LABELS = 60;

function PrintLabelsPage() {
  const { state, loading, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [size, setSize] = useState<LabelPrintSize>("medium");
  const [labelMode, setLabelMode] = useState<"auto" | BarcodeFormatId>("auto");
  const [printing, setPrinting] = useState(false);

  const sellable = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.items.filter((it) => {
      if (it.isIngredientOnly) return false;
      return (
        !q ||
        it.name.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q) ||
        (it.sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [state.items, search]);

  const selectedEntries = useMemo(
    () =>
      state.items
        .map((it) => ({ item: it, qty: counts[it.id] ?? 0 }))
        .filter((entry) => entry.qty > 0),
    [state.items, counts],
  );

  const totalLabels = useMemo(
    () => selectedEntries.reduce((s, e) => s + e.qty, 0),
    [selectedEntries],
  );

  const previewCards = useMemo(() => {
    const cards: Array<{
      key: string;
      name: string;
      priceLabel: string;
      code: string;
      format: BarcodeFormatId;
    }> = [];

    for (const { item, qty } of selectedEntries) {
      const rawCode = (item.barcode || item.sku || "").trim();
      const chosenFormat =
        labelMode === "qr"
          ? "qr"
          : labelMode === "auto"
            ? rawCode
              ? detectBarcodeFormat(rawCode)
              : "code128"
            : labelMode;
      const clampedQty = Math.min(200, Math.max(0, Math.round(qty)));
      for (let copy = 0; copy < clampedQty; copy += 1) {
        if (cards.length >= MAX_PREVIEW_LABELS) break;
        cards.push({
          key: `${item.id}-${copy}`,
          name: item.name,
          priceLabel: formatPhp(item.price),
          code: rawCode,
          format: chosenFormat,
        });
      }
      if (cards.length >= MAX_PREVIEW_LABELS) break;
    }

    return cards;
  }, [selectedEntries, labelMode, formatPhp]);

  if (loading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Print price labels" backTo="/stock" />
        <ShopLoadingState label="Loading items..." />
      </PageStage>
    );
  }

  const overflowCount = Math.max(0, totalLabels - previewCards.length);
  const allVisiblePicked = sellable.length > 0 && sellable.every((it) => (counts[it.id] ?? 0) > 0);

  function toggleItem(id: string) {
    setCounts((prev) => ({
      ...prev,
      [id]: (prev[id] ?? 0) > 0 ? 0 : 1,
    }));
  }

  function toggleAllVisible() {
    if (allVisiblePicked) {
      setCounts((prev) => {
        const next = { ...prev };
        for (const it of sellable) {
          delete next[it.id];
        }
        return next;
      });
      return;
    }
    setCounts((prev) => {
      const next = { ...prev };
      for (const it of sellable) {
        if ((next[it.id] ?? 0) === 0) {
          next[it.id] = 1;
        }
      }
      return next;
    });
  }

  async function handlePrint() {
    if (selectedEntries.length === 0) {
      toast.error("Select at least one item to print labels for.");
      return;
    }
    setPrinting(true);
    try {
      const html = buildBarcodeLabelsPrintHtml({
        shopName: state.shopName || "Daraven",
        size,
        entries: selectedEntries.map(({ item, qty }) => {
          const rawCode = (item.barcode || item.sku || "").trim();
          const chosenFormat =
            labelMode === "qr"
              ? "qr"
              : labelMode === "auto"
                ? rawCode
                  ? detectBarcodeFormat(rawCode)
                  : "code128"
                : labelMode;
          return {
            id: item.id,
            name: item.name,
            priceLabel: formatPhp(item.price),
            barcodeValue: rawCode,
            format: chosenFormat,
            qty,
          };
        }),
      });

      const ok = await printHtmlDocument(html);
      if (ok) {
        toast.success(`Prepared ${totalLabels} labels for printing`);
      } else {
        toast.error("Could not open print preview.");
      }
    } finally {
      setPrinting(false);
    }
  }

  const sizeStyles =
    size === "small"
      ? {
          card: "w-[146px] p-2",
          shop: "text-[9px]",
          name: "text-[11px]",
          price: "text-sm",
          linear: "h-9 w-full max-w-full",
          qr: "size-14",
        }
      : size === "large"
        ? {
            card: "w-[224px] p-3.5",
            shop: "text-[10px]",
            name: "text-sm",
            price: "text-xl",
            linear: "h-14 w-full max-w-full",
            qr: "size-[88px]",
          }
        : {
            card: "w-[180px] p-2.5",
            shop: "text-[9px]",
            name: "text-xs",
            price: "text-[17px]",
            linear: "h-11 w-full max-w-full",
            qr: "size-16",
          };

  return (
    <PageStage size="wide">
      <BackHeader
        title="Print price labels"
        backTo="/stock"
        right={
          <div className="flex items-center gap-2">
            <Link
              to="/barcode-generator"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted"
            >
              <QrCode className="size-3.5 text-primary" />
              Generator
            </Link>
            <StatusPill tone={totalLabels > 0 ? "blue" : "slate"}>
              {totalLabels} label{totalLabels === 1 ? "" : "s"}
            </StatusPill>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Search, Size/Mode Controls, Item Picker */}
        <div className="space-y-4 lg:col-span-7">
          <SearchField value={search} onChange={setSearch} placeholder="Search items" />

          <div className="flex flex-wrap items-center justify-between gap-2">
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
                  onClick={() => setSize(opt.id)}
                  className={cn(
                    "inline-flex h-10 cursor-pointer items-center rounded-[20px] px-3.5 text-xs font-bold transition",
                    size === opt.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "auto", label: "Auto barcode" },
                  { id: "qr", label: "QR labels" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLabelMode(opt.id)}
                  className={cn(
                    "inline-flex h-10 cursor-pointer items-center rounded-[20px] px-3.5 text-xs font-bold transition",
                    labelMode === opt.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}

              <button
                type="button"
                onClick={toggleAllVisible}
                disabled={sellable.length === 0}
                className="inline-flex h-10 cursor-pointer items-center rounded-[20px] border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50"
              >
                {allVisiblePicked ? "Clear" : "Select all"}
              </button>
            </div>
          </div>

          <GroupCard>
            {sellable.length === 0 ? (
              <div className="p-7 text-center text-sm text-muted-foreground">No items found.</div>
            ) : (
              sellable.map((item) => {
                const qty = counts[item.id] ?? 0;
                const checked = qty > 0;
                const codeDisplay = item.barcode || item.sku || "";
                return (
                  <ListRow
                    key={item.id}
                    onClick={() => toggleItem(item.id)}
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
                    subtitle={`${formatPhp(item.price)}${codeDisplay ? ` · ${codeDisplay}` : " · No barcode"}`}
                    trailing={
                      checked ? (
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={qty}
                            onChange={(e) =>
                              setCounts((prev) => ({
                                ...prev,
                                [item.id]: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            aria-label={`Label count for ${item.name}`}
                            className="h-9 w-16 rounded-xl border border-border bg-input-bg px-2 text-center text-sm font-bold tabular-nums text-foreground"
                          />
                        </div>
                      ) : (
                        <IconTile tone="slate">
                          <Printer className="size-4" />
                        </IconTile>
                      )
                    }
                  />
                );
              })
            )}
          </GroupCard>
        </div>

        {/* Right Column (Desktop Side-by-Side) / Stacked Below (Mobile): Live Sheet Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-5 lg:self-start">
          <GroupCard className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Sheet preview
              </span>
              <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                {totalLabels} {totalLabels === 1 ? "label" : "labels"} ·{" "}
                {size === "small" ? "Small" : size === "large" ? "Large" : "Medium"}
              </span>
            </div>

            <div className="max-h-[64dvh] overflow-y-auto bg-muted/45 p-4">
              {previewCards.length === 0 ? (
                <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-center">
                  <Printer className="size-7 text-muted-foreground/60" />
                  <span className="text-sm font-bold text-foreground">No labels picked</span>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-center gap-2.5 sm:justify-start">
                    {previewCards.map((card) => (
                      <div
                        key={card.key}
                        className={cn(
                          "rounded-[10px] border border-slate-300 bg-white text-slate-900",
                          sizeStyles.card,
                        )}
                      >
                        <div
                          className={cn(
                            "truncate font-bold uppercase tracking-wider text-slate-600",
                            sizeStyles.shop,
                          )}
                        >
                          {state.shopName || "Daraven"}
                        </div>
                        <div
                          className={cn(
                            "mt-0.5 line-clamp-2 font-bold leading-tight text-slate-900",
                            sizeStyles.name,
                          )}
                        >
                          {card.name}
                        </div>
                        <div
                          className={cn(
                            "mt-1 font-extrabold tabular-nums text-slate-900",
                            sizeStyles.price,
                          )}
                        >
                          {card.priceLabel}
                        </div>

                        {card.code ? (
                          <div className="mt-1.5 flex justify-center bg-white">
                            <BarcodeGraphic
                              format={card.format}
                              value={card.code}
                              compact
                              className={card.format === "qr" ? sizeStyles.qr : sizeStyles.linear}
                            />
                          </div>
                        ) : (
                          <div className="mt-1.5 font-mono text-[10px] text-slate-500">
                            No barcode
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {overflowCount > 0 && (
                    <div className="mt-3 text-center text-xs font-semibold tabular-nums text-muted-foreground">
                      +{overflowCount} more on print sheet
                    </div>
                  )}
                </>
              )}
            </div>
          </GroupCard>
        </div>
      </div>

      <ActionBar>
        <PrimaryButton
          inline
          disabled={printing || totalLabels === 0}
          onClick={() => void handlePrint()}
        >
          <Printer className="size-4.5" />
          {printing ? "Preparing..." : `Print ${totalLabels} label${totalLabels === 1 ? "" : "s"}`}
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}
