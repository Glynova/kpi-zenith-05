import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Check,
  CheckSquare,
  ChefHat,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Layers,
  MapPin,
  Package,
  Plus,
  Printer,
  QrCode,
  Ruler,
  ScanBarcode,
  SlidersHorizontal,
  Tags,
  Trash2,
  Truck,
  Upload,
  type LucideIcon,
} from "lucide-react";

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
import { buildPosAvailabilityMap } from "@/lib/pos-availability";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ImageThumb } from "@/components/image-upload";
import { StockBulkImportDialog } from "@/components/stock-bulk-import-dialog";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { TablePagination } from "@/components/table-pagination";
import { usePagination } from "@/lib/pagination";
import { useShopStore, type ShopItem } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

type StockToolId =
  | "stock-counts"
  | "restock"
  | "bulk-edit"
  | "barcode-generator"
  | "print-labels"
  | "wastage"
  | "purchase-orders"
  | "batches"
  | "serials"
  | "transfers"
  | "categories"
  | "units"
  | "recipes"
  | "suppliers"
  | "inventory";

type StockToolDef = {
  id: StockToolId;
  to: string;
  search?: { filter: "low" };
  label: string;
  icon: LucideIcon;
};

const STOCK_TOOL_CATALOG: StockToolDef[] = [
  {
    id: "stock-counts",
    to: "/stock-counts",
    label: "Count stock",
    icon: ClipboardCheck,
  },
  {
    id: "restock",
    to: "/stock",
    search: { filter: "low" },
    label: "Running low",
    icon: AlertTriangle,
  },
  {
    id: "bulk-edit",
    to: "/bulk-edit",
    label: "Bulk edit",
    icon: CheckSquare,
  },
  {
    id: "barcode-generator",
    to: "/barcode-generator",
    label: "Barcode generator",
    icon: QrCode,
  },
  {
    id: "print-labels",
    to: "/print-labels",
    label: "Print labels",
    icon: Printer,
  },
  {
    id: "wastage",
    to: "/wastage",
    label: "Lost or spoiled",
    icon: Trash2,
  },
  {
    id: "purchase-orders",
    to: "/purchase-orders",
    label: "Orders to suppliers",
    icon: ClipboardList,
  },
  {
    id: "batches",
    to: "/batches",
    label: "Expiring soon",
    icon: Clock,
  },
  {
    id: "serials",
    to: "/serials",
    label: "Serial numbers",
    icon: ScanBarcode,
  },
  {
    id: "transfers",
    to: "/transfers",
    label: "Move stock",
    icon: ArrowLeftRight,
  },
  {
    id: "categories",
    to: "/categories",
    label: "Item groups",
    icon: Tags,
  },
  {
    id: "units",
    to: "/units",
    label: "Ways to sell",
    icon: Ruler,
  },
  {
    id: "recipes",
    to: "/recipes",
    label: "Recipes & BOM",
    icon: ChefHat,
  },
  {
    id: "suppliers",
    to: "/suppliers",
    label: "Suppliers",
    icon: Truck,
  },
  {
    id: "inventory",
    to: "/inventory",
    label: "Stock history",
    icon: Boxes,
  },
];

const STOCK_TOOL_BY_ID: Record<StockToolId, StockToolDef> = Object.fromEntries(
  STOCK_TOOL_CATALOG.map((tool) => [tool.id, tool]),
) as Record<StockToolId, StockToolDef>;

const STOCK_TOOL_GROUPS: {
  id: string;
  label: string;
  icon: LucideIcon;
  toolIds: StockToolId[];
}[] = [
  {
    id: "daily-stock",
    label: "Daily Stock",
    icon: Layers,
    toolIds: ["stock-counts", "restock", "wastage", "batches", "serials", "transfers", "inventory"],
  },
  {
    id: "purchasing",
    label: "Purchasing",
    icon: Truck,
    toolIds: ["purchase-orders", "suppliers"],
  },
  {
    id: "catalog-setup",
    label: "Catalog Setup",
    icon: SlidersHorizontal,
    toolIds: ["barcode-generator", "bulk-edit", "print-labels", "categories", "units", "recipes"],
  },
];

export function StockCatalogView() {
  const navigate = useNavigate();
  const routeSearch = useSearch({ strict: false }) as { filter?: string; tab?: string };
  const urlStockFilter: "all" | "low" =
    (routeSearch?.filter ?? routeSearch?.tab) === "low" ? "low" : "all";
  const { state, loading, formatPhp, switchBranch } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to add or import items" : undefined;
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "low">(urlStockFilter);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [mobileToolGroupId, setMobileToolGroupId] = useState<string | null>(null);

  useEffect(() => {
    setStockFilter(urlStockFilter);
  }, [urlStockFilter]);

  function handleStockFilterChange(next: "all" | "low") {
    setStockFilter(next);
    pagination.resetPage();
    navigate({
      to: "/stock",
      search: next === "low" ? { filter: "low" } : {},
      replace: true,
    });
  }

  function handleCategoryChange(next: string) {
    setCategoryFilter(next);
    pagination.resetPage();
  }

  function handleSearchChange(next: string) {
    setSearch(next);
    pagination.resetPage();
  }

  const activeMobileGroup = useMemo(
    () => STOCK_TOOL_GROUPS.find((g) => g.id === mobileToolGroupId) ?? null,
    [mobileToolGroupId],
  );

  const items = state.items;
  const availabilityByItemId = useMemo(
    () => buildPosAvailabilityMap(items, state.recipes, []),
    [items, state.recipes],
  );

  const lowStockCount = useMemo(
    () =>
      items.filter((i) => {
        const avail = availabilityByItemId.get(i.id);
        if (avail?.untracked) return false;
        const effectiveQty = avail ? avail.totalAvailable : i.stock;
        return effectiveQty <= i.lowStockAlert;
      }).length,
    [items, availabilityByItemId],
  );

  const statusScoped = useMemo(() => {
    if (stockFilter === "low") {
      return items.filter((i) => {
        const avail = availabilityByItemId.get(i.id);
        if (avail?.untracked) return false;
        const effectiveQty = avail ? avail.totalAvailable : i.stock;
        return effectiveQty <= i.lowStockAlert;
      });
    }
    return items;
  }, [items, stockFilter, availabilityByItemId]);

  const categoryScoped = useMemo(() => {
    if (categoryFilter === "all") return statusScoped;
    if (categoryFilter === "uncategorized") {
      return statusScoped.filter((i) => !i.categoryId);
    }
    return statusScoped.filter((i) => i.categoryId === categoryFilter);
  }, [statusScoped, categoryFilter]);

  const uncategorizedCount = useMemo(
    () => statusScoped.filter((i) => !i.categoryId).length,
    [statusScoped],
  );
  const activeCategoryName = useMemo(() => {
    if (categoryFilter === "all") return "All";
    if (categoryFilter === "uncategorized") return "Uncategorized";
    return state.categories.find((c) => c.id === categoryFilter)?.name ?? "All";
  }, [categoryFilter, state.categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categoryScoped;
    return categoryScoped.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q) ||
        (it.sku ?? "").toLowerCase().includes(q),
    );
  }, [categoryScoped, search]);

  const pagination = usePagination(filtered, 50);

  const selectedItem: ShopItem | null =
    filtered.find((i) => i.id === selectedId) ?? pagination.items[0] ?? filtered[0] ?? null;

  const selectedRecipe = useMemo(
    () =>
      selectedItem
        ? (state.recipes.find((rec) => rec.productId === selectedItem.id) ?? null)
        : null,
    [selectedItem, state.recipes],
  );

  const selectedAvail = selectedItem ? (availabilityByItemId.get(selectedItem.id) ?? null) : null;
  const usingRecipeCost = Boolean(
    selectedRecipe &&
    selectedItem &&
    selectedItem.consumptionMode !== "on_production" &&
    selectedRecipe.consumptionMode !== "on_production" &&
    selectedRecipe.ingredients.length > 0,
  );
  const effectiveSelectedCost =
    usingRecipeCost && selectedRecipe ? selectedRecipe.totalCost : (selectedItem?.cost ?? 0);

  if (loading) {
    return <ShopLoadingState label="Loading stock..." />;
  }

  function renderStatusPill(item: ShopItem) {
    const avail = availabilityByItemId.get(item.id);
    if (avail?.untracked) {
      return <StatusPill tone="green">Available</StatusPill>;
    }
    const effectiveQty = avail ? avail.totalAvailable : item.stock;
    if (effectiveQty <= 0) return <StatusPill tone="red">Out</StatusPill>;
    const label = avail?.isMadeToOrder
      ? `${effectiveQty} ${effectiveQty === 1 ? "serving" : "servings"}`
      : `${effectiveQty} left`;
    if (effectiveQty <= item.lowStockAlert) {
      return <StatusPill tone="amber">{label}</StatusPill>;
    }
    return <StatusPill tone="green">{label}</StatusPill>;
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

  return (
    <PageStage size="wide">
      {/* Top header: Stock title + Bulk import + Add item */}
      <div className="flex flex-nowrap items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <h1 className="shop-title-fluid truncate font-display font-bold text-foreground">
            Stock
          </h1>
        </div>
        <div className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={isReadOnly}
            title={readOnlyTitle}
            onClick={() => setBulkImportOpen(true)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:gap-1.5 sm:px-4 sm:text-sm"
          >
            <Upload className="size-3.5 text-primary sm:size-4" />
            Bulk import
          </button>
          {isReadOnly ? (
            <button
              type="button"
              disabled
              title={readOnlyTitle}
              className="inline-flex h-9 shrink-0 cursor-not-allowed items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground opacity-50 sm:h-11 sm:gap-1.5 sm:px-4 sm:text-sm"
            >
              <Plus className="size-3.5 stroke-[2.4] sm:size-4" />
              Add item
            </button>
          ) : (
            <Link
              to="/stock/add"
              className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-[0_10px_24px_-8px_rgba(52,70,212,0.42)] transition hover:opacity-95 sm:h-11 sm:gap-1.5 sm:px-4 sm:text-sm"
            >
              <Plus className="size-3.5 stroke-[2.4] sm:size-4" />
              Add item
            </Link>
          )}
        </div>
      </div>

      <ReadOnlyUpgradeNotice actionLabel="add, edit, or import stock items" />

      {/* Mobile (< md): Organized workflow shortcut groups + category dropdown */}
      <div
        className="flex flex-wrap items-center gap-2 rounded-[18px] border border-border/85 bg-card p-2 shadow-[var(--shadow-card)] md:hidden"
        role="group"
        aria-label="Stock tool categories"
      >
        {STOCK_TOOL_GROUPS.map((group) => {
          const GroupIcon = group.icon;
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => setMobileToolGroupId(group.id)}
              className="inline-flex h-11 min-w-0 flex-1 basis-[calc(50%-0.25rem)] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border/80 bg-muted/45 px-3 text-[13px] font-semibold text-foreground transition hover:border-primary/35 hover:bg-secondary/70 hover:text-primary active:scale-[0.98]"
            >
              <GroupIcon className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{group.label}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          );
        })}

        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Filter by category"
              className={cn(
                "group inline-flex h-11 min-w-0 flex-1 basis-[calc(50%-0.25rem)] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]",
                categoryFilter !== "all"
                  ? "border-primary/40 bg-secondary text-primary"
                  : "border-border/80 bg-muted/45 text-foreground hover:border-primary/35 hover:bg-secondary/70 hover:text-primary",
              )}
            >
              <Tags className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">
                {activeCategoryName === "All" ? "All categories" : activeCategoryName}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" collisionPadding={12} className="w-56 rounded-2xl p-1.5">
            <DropdownMenuItem
              onSelect={() => handleCategoryChange("all")}
              className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
            >
              <span>All categories ({items.length})</span>
              {categoryFilter === "all" && <Check className="size-4 text-primary" />}
            </DropdownMenuItem>
            {state.categories.map((c) => (
              <DropdownMenuItem
                key={c.id}
                onSelect={() => handleCategoryChange(c.id)}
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
                onSelect={() => handleCategoryChange("uncategorized")}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
              >
                <span>Uncategorized ({uncategorizedCount})</span>
                {categoryFilter === "uncategorized" && <Check className="size-4 text-primary" />}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Tablet & Desktop (md+): Search + Grouped workflow & category dropdowns */}
      <div className="hidden flex-wrap items-center gap-2 md:flex xl:gap-2.5">
        {items.length > 0 && (
          <div className="min-w-[140px] flex-1">
            <SearchField
              value={search}
              onChange={handleSearchChange}
              placeholder="Search items, SKU, or barcode"
              className="h-10 gap-1.5 rounded-xl border-border/80 bg-card px-2.5 shadow-xs xl:gap-2 xl:px-3"
            />
          </div>
        )}

        <div
          className="flex min-w-0 shrink-0 flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Stock tool categories"
        >
          {STOCK_TOOL_GROUPS.map((group) => {
            const GroupIcon = group.icon;
            return (
              <DropdownMenu key={group.id} modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="group inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-border/80 bg-card px-2 text-xs font-semibold text-foreground shadow-xs transition hover:border-primary/35 hover:bg-secondary/70 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary data-[state=open]:border-primary/40 data-[state=open]:bg-secondary data-[state=open]:text-primary xl:gap-1.5 xl:px-3 xl:text-[13px]"
                  >
                    <GroupIcon className="size-3.5 shrink-0 text-primary" />
                    <span>{group.label}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  collisionPadding={12}
                  className="w-72 rounded-2xl border-border/90 p-1.5 shadow-lg"
                >
                  <DropdownMenuLabel className="px-2.5 py-1.5 text-xs font-bold text-foreground">
                    {group.label}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="my-1" />
                  {group.toolIds.map((toolId) => {
                    const tool = STOCK_TOOL_BY_ID[toolId];
                    const ToolIcon = tool.icon;
                    return (
                      <DropdownMenuItem
                        key={tool.id}
                        onSelect={() => {
                          if (tool.search?.filter === "low") {
                            handleStockFilterChange("low");
                            return;
                          }
                          navigate({ to: tool.to });
                        }}
                        className="cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-semibold text-foreground focus:bg-secondary/80"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-secondary/80 text-primary">
                          <ToolIcon className="size-4" />
                        </span>
                        {tool.label}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            );
          })}

          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Filter by category"
                className={cn(
                  "group inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 text-xs font-semibold shadow-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary data-[state=open]:border-primary/40 data-[state=open]:bg-secondary data-[state=open]:text-primary xl:gap-1.5 xl:px-3 xl:text-[13px]",
                  categoryFilter !== "all"
                    ? "border-primary/40 bg-secondary text-primary"
                    : "border-border/80 bg-card text-foreground hover:border-primary/35 hover:bg-secondary/70 hover:text-primary",
                )}
              >
                <Tags className="size-3.5 shrink-0 text-primary" />
                <span className="max-w-[84px] truncate xl:max-w-[150px]">
                  {activeCategoryName === "All" ? "All categories" : activeCategoryName}
                </span>
                <span className="text-[11px] text-muted-foreground tabular-nums xl:text-xs">
                  {categoryScoped.length}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              collisionPadding={12}
              className="w-56 rounded-2xl p-1.5 shadow-lg"
            >
              <DropdownMenuItem
                onSelect={() => handleCategoryChange("all")}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
              >
                <span>All categories ({items.length})</span>
                {categoryFilter === "all" && <Check className="size-4 text-primary" />}
              </DropdownMenuItem>
              {state.categories.map((c) => (
                <DropdownMenuItem
                  key={c.id}
                  onSelect={() => handleCategoryChange(c.id)}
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
                  onSelect={() => handleCategoryChange("uncategorized")}
                  className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium"
                >
                  <span>Uncategorized ({uncategorizedCount})</span>
                  {categoryFilter === "uncategorized" && <Check className="size-4 text-primary" />}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {state.branches.length > 1 && (
            <div className="relative inline-flex h-10 shrink-0 items-center rounded-xl border border-border/80 bg-card shadow-xs">
              <MapPin className="pointer-events-none ml-2.5 size-3.5 shrink-0 text-primary" />
              <select
                aria-label="Filter stock by location"
                value={state.activeWarehouseId ?? ""}
                onChange={(e) => {
                  switchBranch(e.target.value || null);
                  pagination.resetPage();
                }}
                className="h-full max-w-[160px] cursor-pointer appearance-none bg-transparent pl-1.5 pr-7 text-xs font-semibold text-foreground focus:outline-none xl:text-[13px]"
              >
                <option value="">All locations</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-muted-foreground" />
            </div>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="shop-card mx-auto max-w-md p-8 text-center">
          <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-secondary text-primary">
            <Package className="size-8" />
          </div>
          <h2 className="mt-5 font-display text-2xl font-bold text-foreground">No items yet</h2>
          <div className="mt-6 space-y-2.5">
            <PrimaryButton
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => navigate({ to: "/stock/add" })}
            >
              Add my first item
            </PrimaryButton>
            <button
              type="button"
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => setBulkImportOpen(true)}
              className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-card px-5 font-display text-[15px] font-semibold text-foreground transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet className="size-4.5 text-emerald-600 dark:text-emerald-400" />
              Bulk import product list
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Search + Location Switcher */}
          <div className="space-y-2 md:hidden">
            <SearchField
              value={search}
              onChange={handleSearchChange}
              placeholder="Search items, SKU, or barcode"
            />
            {state.branches.length > 1 && (
              <div className="relative flex h-11 items-center rounded-[10px] border border-border bg-card shadow-[var(--shadow-card)]">
                <MapPin className="pointer-events-none ml-3 size-4 shrink-0 text-primary" />
                <select
                  aria-label="Filter stock by location"
                  value={state.activeWarehouseId ?? ""}
                  onChange={(e) => {
                    switchBranch(e.target.value || null);
                    pagination.resetPage();
                  }}
                  className="h-full w-full cursor-pointer appearance-none bg-transparent pl-2 pr-8 text-sm font-semibold text-foreground focus:outline-none"
                >
                  <option value="">All locations</option>
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted-foreground" />
              </div>
            )}
          </div>

          {stockFilter === "low" && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-2">
                <StatusPill tone="amber">Running low ({lowStockCount})</StatusPill>
                <button
                  type="button"
                  onClick={() => handleStockFilterChange("all")}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Show all items
                </button>
              </div>
              {lowStockCount > 0 && (
                <Link
                  to="/purchase-orders"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary transition hover:bg-accent dark:text-blue-300"
                >
                  <ClipboardList className="size-3.5" />
                  Order from suppliers
                </Link>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            stockFilter === "low" && !search.trim() && categoryFilter === "all" ? (
              <div className="shop-card mx-auto max-w-md space-y-3 p-8 text-center">
                <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-success/12 text-success">
                  <Check className="size-6" />
                </div>
                <h2 className="font-display text-lg font-bold text-foreground">All stocked up</h2>
                <div className="pt-1">
                  <PrimaryButton inline onClick={() => handleStockFilterChange("all")}>
                    Show all items
                  </PrimaryButton>
                </div>
              </div>
            ) : (
              <ShopEmptySearchState
                query={search}
                actionLabel="Add it as a new item"
                actionDisabled={isReadOnly}
                actionTitle={readOnlyTitle}
                onAction={() => navigate({ to: "/stock/add" })}
              />
            )
          ) : (
            <>
              {/* Mobile (< md): Clean grouped card list */}
              <div className="md:hidden">
                <GroupCard>
                  {pagination.items.map((item) => (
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
                  {filtered.length > 20 && (
                    <TablePagination
                      total={pagination.total}
                      page={pagination.page}
                      pageSize={pagination.pageSize}
                      onPageChange={pagination.setPage}
                      onPageSizeChange={pagination.setPageSize}
                    />
                  )}
                </GroupCard>
              </div>

              {/* Tablet & Desktop (md+): Balanced master-detail split */}
              <div className="hidden gap-5 md:grid md:grid-cols-[minmax(0,1fr)_320px] lg:grid-cols-[minmax(0,1fr)_350px] md:items-start">
                <GroupCard>
                  {pagination.items.map((item) => {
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
                  {filtered.length > 20 && (
                    <TablePagination
                      total={pagination.total}
                      page={pagination.page}
                      pageSize={pagination.pageSize}
                      onPageChange={pagination.setPage}
                      onPageSizeChange={pagination.setPageSize}
                    />
                  )}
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
                          <span className="block truncate text-xs font-medium text-muted-foreground">
                            {selectedItem.category} · {selectedItem.sellBy}
                          </span>
                        </div>
                      </div>
                      {renderStatusPill(selectedItem)}
                    </div>

                    <dl>
                      <dt className="text-xs font-semibold text-muted-foreground">In stock</dt>
                      <dd className="mt-1 font-display text-3xl font-extrabold tracking-tight tabular-nums text-foreground">
                        {selectedAvail?.untracked
                          ? "Available"
                          : selectedAvail?.isMadeToOrder
                            ? selectedAvail.outOfStock
                              ? "Out of stock"
                              : `${selectedAvail.totalAvailable} ${selectedAvail.totalAvailable === 1 ? "serving" : "servings"}`
                            : selectedItem.stock === 0
                              ? "Out of stock"
                              : `${selectedItem.stock} ${selectedItem.sellBy}`}
                      </dd>
                      {selectedAvail?.isMadeToOrder && selectedAvail.finishedStock > 0 && (
                        <dd className="mt-1 text-xs text-muted-foreground">
                          Includes {selectedAvail.finishedStock} pre-made {selectedItem.sellBy}
                        </dd>
                      )}
                      {!selectedAvail?.untracked && selectedItem.lowStockAlert > 0 && (
                        <dd className="mt-1 text-xs text-muted-foreground">
                          Low alert at {selectedItem.lowStockAlert}{" "}
                          {selectedAvail?.isMadeToOrder ? "servings" : selectedItem.sellBy}
                        </dd>
                      )}
                    </dl>

                    <div className="grid grid-cols-2 gap-3 border-t border-divider pt-4">
                      <dl className="rounded-2xl bg-muted/50 p-3 ring-1 ring-border/70">
                        <dt className="text-xs font-semibold text-muted-foreground">
                          Selling price
                        </dt>
                        <dd className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                          {formatPhp(selectedItem.price)}
                        </dd>
                      </dl>
                      <dl className="rounded-2xl bg-muted/50 p-3 ring-1 ring-border/70">
                        <dt className="text-xs font-semibold text-muted-foreground">
                          Cost price
                          {usingRecipeCost && (
                            <span className="ml-1 font-normal text-muted-foreground/80">
                              · from recipe
                            </span>
                          )}
                        </dt>
                        <dd className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                          {formatPhp(effectiveSelectedCost)}
                        </dd>
                      </dl>
                    </div>

                    <div className="rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      Profit per {selectedAvail?.isMadeToOrder ? "serving" : selectedItem.sellBy}:{" "}
                      <span className="tabular-nums">
                        {formatPhp(Math.max(0, selectedItem.price - effectiveSelectedCost))}
                      </span>
                    </div>

                    <div className="space-y-2.5 rounded-2xl border border-border/80 bg-muted/30 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                          <ChefHat className="size-3.5 text-primary" />
                          Recipe / BOM
                        </span>
                        {selectedRecipe ? (
                          <StatusPill
                            tone={
                              (selectedRecipe.consumptionMode ?? selectedItem.consumptionMode) ===
                              "on_production"
                                ? "amber"
                                : "blue"
                            }
                          >
                            {(selectedRecipe.consumptionMode ?? selectedItem.consumptionMode) ===
                            "on_production"
                              ? "Batch"
                              : "On sale"}
                          </StatusPill>
                        ) : (
                          <StatusPill tone="slate">Not set</StatusPill>
                        )}
                      </div>

                      {selectedRecipe && selectedRecipe.ingredients.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                            <span>
                              {selectedRecipe.ingredients.length}{" "}
                              {selectedRecipe.ingredients.length === 1
                                ? "ingredient"
                                : "ingredients"}
                            </span>
                            <span className="font-semibold text-foreground">
                              BOM{" "}
                              {formatPhp(
                                selectedRecipe.totalCost ??
                                  selectedRecipe.ingredients.reduce(
                                    (sum, ing) => sum + (Number(ing.cost) || 0),
                                    0,
                                  ),
                              )}
                            </span>
                          </div>
                          <ul className="space-y-1 text-xs text-muted-foreground">
                            {selectedRecipe.ingredients.slice(0, 3).map((ing) => (
                              <li
                                key={ing.id}
                                className="flex items-center justify-between gap-2 truncate"
                              >
                                <span className="truncate">
                                  {ing.name}
                                  {ing.variantName ? ` (${ing.variantName})` : ""}
                                </span>
                                <span className="shrink-0 tabular-nums">{ing.qty}</span>
                              </li>
                            ))}
                            {selectedRecipe.ingredients.length > 3 && (
                              <li className="text-[11px] font-medium text-muted-foreground">
                                +{selectedRecipe.ingredients.length - 3} more
                              </li>
                            )}
                          </ul>
                        </div>
                      ) : (
                        <span className="block text-xs text-muted-foreground">
                          No ingredients configured yet.
                        </span>
                      )}

                      <Link
                        to="/recipes"
                        search={{ productId: selectedItem.id }}
                        className="inline-flex h-9 w-full items-center justify-center rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                      >
                        {selectedRecipe && selectedRecipe.ingredients.length > 0
                          ? "Edit BOM"
                          : "Add recipe"}
                      </Link>
                    </div>

                    {(selectedItem.trackSerials ||
                      state.serials.some((s) => s.productId === selectedItem.id)) && (
                      <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/80 bg-muted/30 p-3.5">
                        <div>
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                            <ScanBarcode className="size-3.5 text-primary" />
                            Serial numbers
                          </span>
                          <span className="mt-0.5 block text-xs font-medium text-muted-foreground tabular-nums">
                            {
                              state.serials.filter(
                                (s) => s.productId === selectedItem.id && s.status === "in_stock",
                              ).length
                            }{" "}
                            in stock
                          </span>
                        </div>
                        <Link
                          to="/serials"
                          search={{ productId: selectedItem.id }}
                          className="inline-flex h-9 items-center justify-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                        >
                          Manage
                        </Link>
                      </div>
                    )}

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
                          to="/purchase-orders"
                          className="inline-flex h-10 items-center justify-center rounded-full bg-secondary px-3 text-xs font-semibold text-primary hover:bg-accent dark:text-blue-300"
                        >
                          Order stock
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

      <Sheet
        open={mobileToolGroupId !== null}
        onOpenChange={(open) => {
          if (!open) setMobileToolGroupId(null);
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[82dvh] overflow-y-auto rounded-t-3xl px-5 pb-6 pt-5 md:hidden"
        >
          {activeMobileGroup && (
            <div className="space-y-4">
              <SheetHeader className="pr-8 text-left">
                <SheetTitle className="font-display text-lg font-bold text-foreground">
                  {activeMobileGroup.label}
                </SheetTitle>
              </SheetHeader>

              <div className="flex items-center gap-1.5 rounded-xl bg-muted/60 p-1">
                {STOCK_TOOL_GROUPS.map((group) => {
                  const selected = group.id === activeMobileGroup.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setMobileToolGroupId(group.id)}
                      className={cn(
                        "h-11 flex-1 cursor-pointer truncate rounded-lg px-2 text-xs font-semibold transition",
                        selected
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {group.label}
                    </button>
                  );
                })}
              </div>

              <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {activeMobileGroup.toolIds.map((toolId) => {
                  const tool = STOCK_TOOL_BY_ID[toolId];
                  const ToolIcon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setMobileToolGroupId(null);
                        if (tool.search?.filter === "low") {
                          handleStockFilterChange("low");
                          return;
                        }
                        navigate({ to: tool.to });
                      }}
                      className="flex min-h-[52px] w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-muted/50 active:bg-muted/70"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary/80 text-primary">
                        <ToolIcon className="size-4.5" />
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-semibold leading-tight text-foreground">
                        {tool.label}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <StockBulkImportDialog open={bulkImportOpen} onOpenChange={setBulkImportOpen} />
    </PageStage>
  );
}
