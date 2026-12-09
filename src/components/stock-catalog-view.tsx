import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Check,
  CheckSquare,
  ChefHat,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Package,
  Plus,
  Printer,
  Ruler,
  Tags,
  Trash2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import {
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopEmptySearchState,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ImageThumb } from "@/components/image-upload";
import { useShopStore, type ShopItem } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

type StockFilter = "all" | "low" | "out";

export function StockCatalogView() {
  const navigate = useNavigate();
  const { state, loading, createItem, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [filter, setFilter] = useState<StockFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const items = state.items;

  const categoryScoped = useMemo(() => {
    if (categoryFilter === "all") return items;
    if (categoryFilter === "uncategorized") {
      return items.filter((i) => !i.categoryId);
    }
    return items.filter((i) => i.categoryId === categoryFilter);
  }, [items, categoryFilter]);

  const uncategorizedCount = useMemo(() => items.filter((i) => !i.categoryId).length, [items]);
  const activeCategoryName = useMemo(() => {
    if (categoryFilter === "all") return "All";
    if (categoryFilter === "uncategorized") return "Uncategorized";
    return state.categories.find((c) => c.id === categoryFilter)?.name ?? "All";
  }, [categoryFilter, state.categories]);

  const lowCount = categoryScoped.filter((i) => i.stock > 0 && i.stock <= i.lowStockAlert).length;
  const outCount = categoryScoped.filter((i) => i.stock === 0).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryScoped.filter((it) => {
      const matchesSearch =
        !q ||
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q) ||
        (it.sku ?? "").toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (filter === "low") return it.stock > 0 && it.stock <= it.lowStockAlert;
      if (filter === "out") return it.stock === 0;
      return true;
    });
  }, [categoryScoped, search, filter]);

  const selectedItem: ShopItem | null =
    filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;

  if (loading) {
    return <ShopLoadingState label="Loading stock..." />;
  }

  function handleImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length <= 1) {
        toast.info("CSV columns: Name, Category, Price, Cost, Stock");
        return;
      }
      setImporting(true);
      let importedCount = 0;
      try {
        for (const line of lines.slice(1)) {
          const cols = line.split(",").map((c) => c.trim());
          if (!cols[0]) continue;
          const catMatch = state.categories.find(
            (c) => c.name.toLowerCase() === (cols[1] ?? "").toLowerCase(),
          );
          await createItem({
            name: cols[0],
            categoryId: catMatch?.id ?? null,
            sellBy: "pc",
            price: Number(cols[2]) || 0,
            cost: Number(cols[3]) || 0,
            stock: Number(cols[4]) || 0,
            lowStockAlert: 5,
            sellOnline: true,
          });
          importedCount += 1;
        }
        toast.success(`Imported ${importedCount} items!`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not import CSV items.");
      } finally {
        setImporting(false);
      }
    };
    reader.readAsText(file);
  }

  function renderStatusPill(item: ShopItem) {
    if (item.stock === 0) return <StatusPill tone="red">Out</StatusPill>;
    if (item.stock <= item.lowStockAlert)
      return <StatusPill tone="amber">{item.stock} left</StatusPill>;
    return <StatusPill tone="green">{item.stock} left</StatusPill>;
  }

  function renderLeading(item: ShopItem) {
    if (item.imageUrl) {
      return (
        <ImageThumb
          value={item.imageUrl}
          alt={item.name}
          className="size-11 shrink-0 rounded-2xl ring-1 ring-border/70"
        />
      );
    }
    return <IconTile tone={item.tone}>{item.name.slice(0, 2).toUpperCase()}</IconTile>;
  }

  const quickTools = [
    { to: "/stock-counts", label: "Count stock", icon: ClipboardCheck },
    { to: "/restock", label: "Running low", icon: AlertTriangle },
    { to: "/bulk-edit", label: "Bulk edit", icon: CheckSquare },
    { to: "/print-labels", label: "Print labels", icon: Printer },
    { to: "/recipes", label: "Recipes", icon: ChefHat },
    { to: "/wastage", label: "Lost or spoiled", icon: Trash2 },
    { to: "/purchase-orders", label: "Orders to suppliers", icon: ClipboardList },
    { to: "/batches", label: "Expiring soon", icon: Clock },
    { to: "/transfers", label: "Move stock", icon: ArrowLeftRight },
    { to: "/categories", label: "Item groups", icon: Tags },
    { to: "/units", label: "Ways to sell", icon: Ruler },
    { to: "/suppliers", label: "Suppliers", icon: Truck },
    { to: "/inventory", label: "Stock history", icon: Boxes },
  ];

  return (
    <PageStage size="wide">
      {/* Top header: Stock title + Add item */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="shop-title-fluid font-display font-bold text-foreground">Stock</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/stock/add"
            className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[0_8px_20px_-6px_rgba(30,64,255,0.42)] transition hover:opacity-95"
          >
            <Plus className="size-4 stroke-[2.4]" />
            <span>Add item</span>
          </Link>
        </div>
      </div>

      {/* Quick Stock Tools */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
        {quickTools.map((tool) => {
          const Icon = tool.icon;
          return (
            <Link
              key={tool.to}
              to={tool.to}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground shadow-xs ring-1 ring-border/80 transition hover:bg-secondary hover:text-primary"
            >
              <Icon className="size-3.5 text-primary" />
              {tool.label}
            </Link>
          );
        })}
      </div>

      {items.length === 0 ? (
        <div className="shop-card mx-auto max-w-md p-8 text-center">
          <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-secondary text-primary">
            <Package className="size-8" />
          </div>
          <h2 className="mt-5 font-display text-2xl font-bold text-foreground">No items yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Add what you sell or bring in a list from Excel or CSV.
          </p>
          <div className="mt-6 space-y-2.5">
            <PrimaryButton onClick={() => navigate({ to: "/stock/add" })}>
              Add my first item
            </PrimaryButton>
            <label className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-card px-5 font-display text-[15px] font-semibold text-foreground transition hover:bg-muted/60">
              <FileSpreadsheet className="size-4.5 text-emerald-600 dark:text-emerald-400" />
              {importing ? "Importing..." : "Bring in a list from Excel"}
              <input
                type="file"
                accept=".csv"
                className="hidden"
                disabled={importing}
                onChange={handleImportCsv}
              />
            </label>
          </div>
        </div>
      ) : (
        <>
          {/* Search + Status & Category pills */}
          <div className="space-y-3">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search items, SKU, or barcode"
            />

            <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
              <div
                className={cn(
                  "inline-flex min-h-10 max-w-full shrink-0 items-center overflow-hidden rounded-full transition",
                  filter === "all"
                    ? "bg-pill-active text-pill-active-foreground shadow-[0_6px_16px_-6px_rgba(9,27,73,0.45)]"
                    : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (filter !== "all") {
                      setFilter("all");
                    } else {
                      setCategoryMenuOpen((v) => !v);
                    }
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 py-1.5 pl-4 pr-2 text-[clamp(0.8125rem,0.79rem+0.12vw,0.875rem)] font-semibold"
                >
                  <span className="max-w-[160px] truncate">{activeCategoryName}</span>
                  <span className="tabular-nums">{categoryScoped.length}</span>
                </button>
                <DropdownMenu open={categoryMenuOpen} onOpenChange={setCategoryMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Filter by category"
                      className={cn(
                        "inline-flex min-h-10 items-center py-1.5 pl-1.5 pr-3 transition",
                        filter === "all" ? "hover:bg-white/10" : "hover:bg-muted/80",
                      )}
                    >
                      <ChevronDown className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56 rounded-2xl p-1.5">
                    <DropdownMenuItem
                      onSelect={() => {
                        setCategoryFilter("all");
                        setFilter("all");
                      }}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
                    >
                      <span>All categories ({items.length})</span>
                      {categoryFilter === "all" && <Check className="size-4 text-primary" />}
                    </DropdownMenuItem>
                    {state.categories.map((c) => (
                      <DropdownMenuItem
                        key={c.id}
                        onSelect={() => {
                          setCategoryFilter(c.id);
                          setFilter("all");
                        }}
                        className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
                      >
                        <span className="truncate">
                          {c.name} ({c.count})
                        </span>
                        {categoryFilter === c.id && <Check className="size-4 text-primary" />}
                      </DropdownMenuItem>
                    ))}
                    {uncategorizedCount > 0 && (
                      <DropdownMenuItem
                        onSelect={() => {
                          setCategoryFilter("uncategorized");
                          setFilter("all");
                        }}
                        className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
                      >
                        <span>Uncategorized ({uncategorizedCount})</span>
                        {categoryFilter === "uncategorized" && (
                          <Check className="size-4 text-primary" />
                        )}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {(
                [
                  { id: "low", label: `Running low ${lowCount}` },
                  { id: "out", label: `Out ${outCount}` },
                ] as const
              ).map((opt) => {
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilter(opt.id)}
                    className={cn(
                      "inline-flex min-h-10 max-w-full shrink-0 items-center rounded-full px-4 py-1.5 text-[clamp(0.8125rem,0.79rem+0.12vw,0.875rem)] font-semibold transition",
                      active
                        ? "bg-pill-active text-pill-active-foreground shadow-[0_6px_16px_-6px_rgba(9,27,73,0.45)]"
                        : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filtered.length === 0 ? (
            <ShopEmptySearchState
              query={search}
              actionLabel="Add it as a new item"
              onAction={() => navigate({ to: "/stock/add" })}
            />
          ) : (
            <>
              {/* Mobile (< md): Clean grouped card list */}
              <div className="md:hidden">
                <GroupCard>
                  {filtered.map((item) => (
                    <ListRow
                      key={item.id}
                      onClick={() =>
                        navigate({
                          to: "/products/$productId",
                          params: { productId: item.id },
                        })
                      }
                      leading={renderLeading(item)}
                      title={item.name}
                      subtitle={`${item.category} · ${formatPhp(item.price)} / ${item.sellBy}`}
                      trailing={renderStatusPill(item)}
                      showChevron
                    />
                  ))}
                </GroupCard>
              </div>

              {/* Tablet & Desktop (md+): Balanced master-detail split */}
              <div className="hidden gap-5 md:grid md:grid-cols-[minmax(0,1fr)_320px] lg:grid-cols-[minmax(0,1fr)_350px] md:items-start">
                <GroupCard>
                  {filtered.map((item) => {
                    const active = selectedItem?.id === item.id;
                    return (
                      <ListRow
                        key={item.id}
                        onClick={() => setSelectedId(item.id)}
                        className={cn(active && "bg-secondary/70")}
                        leading={renderLeading(item)}
                        title={item.name}
                        subtitle={`${item.category} · ${formatPhp(item.price)} / ${item.sellBy}${
                          item.barcode ? ` · ${item.barcode}` : ""
                        }`}
                        trailing={renderStatusPill(item)}
                      />
                    );
                  })}
                </GroupCard>

                {selectedItem && (
                  <div className="shop-card sticky top-6 space-y-5 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {renderLeading(selectedItem)}
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-lg font-bold text-foreground">
                            {selectedItem.name}
                          </h2>
                          <p className="truncate text-xs font-medium text-muted-foreground">
                            {selectedItem.category} · {selectedItem.sellBy}
                          </p>
                        </div>
                      </div>
                      {renderStatusPill(selectedItem)}
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">In stock</p>
                      <p className="mt-1 font-display text-3xl font-extrabold tracking-tight tabular-nums text-foreground">
                        {selectedItem.stock === 0
                          ? "Out of stock"
                          : `${selectedItem.stock} ${selectedItem.sellBy}`}
                      </p>
                      {selectedItem.lowStockAlert > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Low alert at {selectedItem.lowStockAlert} {selectedItem.sellBy}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-divider pt-4">
                      <div className="rounded-2xl bg-muted/50 p-3 ring-1 ring-border/70">
                        <p className="text-xs font-semibold text-muted-foreground">Selling price</p>
                        <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                          {formatPhp(selectedItem.price)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-muted/50 p-3 ring-1 ring-border/70">
                        <p className="text-xs font-semibold text-muted-foreground">Cost price</p>
                        <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                          {formatPhp(selectedItem.cost)}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      Profit per {selectedItem.sellBy}:{" "}
                      <span className="tabular-nums">
                        {formatPhp(Math.max(0, selectedItem.price - selectedItem.cost))}
                      </span>
                    </div>

                    <div className="space-y-2 pt-1">
                      <PrimaryButton
                        onClick={() =>
                          navigate({
                            to: "/products/$productId",
                            params: { productId: selectedItem.id },
                          })
                        }
                      >
                        Edit item
                      </PrimaryButton>
                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          to="/restock"
                          className="inline-flex h-10 items-center justify-center rounded-full bg-secondary px-3 text-xs font-semibold text-primary hover:bg-accent dark:text-blue-300"
                        >
                          Add stock
                        </Link>
                        <Link
                          to="/wastage"
                          className="inline-flex h-10 items-center justify-center rounded-full bg-card px-3 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
                        >
                          Lost / spoiled
                        </Link>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </PageStage>
  );
}
