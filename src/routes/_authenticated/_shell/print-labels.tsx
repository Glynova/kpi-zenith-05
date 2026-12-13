import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Check, Printer } from "lucide-react";
import { toast } from "sonner";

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
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/print-labels")({
  component: PrintLabelsPage,
});

type LabelSize = "small" | "medium" | "large";

function PrintLabelsPage() {
  const { state, loading, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [size, setSize] = useState<LabelSize>("medium");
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

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Print price labels" backTo="/stock" />
        <ShopLoadingState label="Loading items..." />
      </PageStage>
    );
  }

  const selectedEntries = state.items
    .map((it) => ({ item: it, qty: counts[it.id] ?? 0 }))
    .filter((entry) => entry.qty > 0);
  const totalLabels = selectedEntries.reduce((s, e) => s + e.qty, 0);

  function toggleItem(id: string) {
    setCounts((prev) => ({
      ...prev,
      [id]: (prev[id] ?? 0) > 0 ? 0 : 1,
    }));
  }

  async function handlePrint() {
    if (selectedEntries.length === 0) {
      toast.error("Select at least one item to print labels for.");
      return;
    }
    setPrinting(true);
    try {
      const esc = (v: string) =>
        v.replace(
          /[&<>"]/g,
          (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
        );

      const dims =
        size === "small"
          ? { w: "145px", p: "8px", title: "11px", price: "15px" }
          : size === "large"
            ? { w: "240px", p: "14px", title: "14px", price: "22px" }
            : { w: "185px", p: "10px", title: "12px", price: "18px" };

      const labelsHtml = selectedEntries
        .flatMap(({ item, qty }) =>
          Array.from(
            { length: qty },
            (_, idx) =>
              `<div class="lbl" key="${esc(item.id)}-${idx}">
              <div class="shop">${esc(state.shopName || "Daraven")}</div>
              <div class="name">${esc(item.name)}</div>
              <div class="price">${esc(formatPhp(item.price))}</div>
              <div class="code">${esc(item.barcode || item.sku || item.sellBy)}</div>
            </div>`,
          ),
        )
        .join("");

      const ok = await printHtmlDocument(`<!doctype html><html><head><meta charset="utf-8" />
        <title>Price labels</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,400..800;1,400..800&display=swap" />
        <style>
          *{box-sizing:border-box}
          body{font-family:'Montserrat',system-ui,sans-serif;margin:16px;color:#0F172A}
          .grid{display:flex;flex-wrap:wrap;gap:10px}
          .lbl{width:${dims.w};border:1.5px solid #E2E8F0;border-radius:10px;padding:${dims.p};page-break-inside:avoid}
          .shop{font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.04em}
          .name{font-size:${dims.title};font-weight:700;margin-top:3px;line-height:1.25}
          .price{font-size:${dims.price};font-weight:800;margin-top:4px;font-variant-numeric:tabular-nums}
          .code{font-size:10px;font-family:'Montserrat',system-ui,sans-serif;color:#475569;margin-top:4px}
        </style></head><body><div class="grid">${labelsHtml}</div></body></html>`);
      if (ok) {
        toast.success(`Prepared ${totalLabels} labels for printing`);
      } else {
        toast.error("Could not open print preview.");
      }
    } finally {
      setPrinting(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Print price labels"
        backTo="/stock"
        right={
          <StatusPill tone={totalLabels > 0 ? "blue" : "slate"}>
            {totalLabels} label{totalLabels === 1 ? "" : "s"}
          </StatusPill>
        }
      />

      <SearchField value={search} onChange={setSearch} placeholder="Search items" />

      <div className="flex flex-wrap items-center gap-2">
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
              "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
              size === opt.id
                ? "bg-pill-active text-pill-active-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <GroupCard>
        {sellable.length === 0 ? (
          <div className="p-7 text-center text-sm text-muted-foreground">No items found.</div>
        ) : (
          sellable.map((item) => {
            const qty = counts[item.id] ?? 0;
            const checked = qty > 0;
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
                subtitle={`${formatPhp(item.price)}${item.barcode ? ` · ${item.barcode}` : ""}`}
                trailing={
                  checked ? (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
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
