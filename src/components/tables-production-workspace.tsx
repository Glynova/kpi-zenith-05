import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChefHat,
  Clock,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  StatusPill,
} from "@/components/shop-ui";
import {
  buildTableProductionBreakdown,
  formatPrepElapsed,
  getTableProductionStatus,
  isTableInProduction,
} from "@/lib/production-bom";
import {
  useShopStore,
  type DiningTable,
  type ProductionStatus,
  type ShopItem,
} from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { cn } from "@/lib/utils";

type WorkspaceTab = "tables" | "production";
type TableGridFilter = "all" | "production" | "busy" | "free";
type ProductionFilter = "active" | "Preparing" | "Ready" | "Served";

function productionStatusLabel(status: ProductionStatus) {
  switch (status) {
    case "Preparing":
      return "Preparing";
    case "Ready":
      return "Ready";
    case "Served":
      return "Served";
    default:
      return "Not sent";
  }
}

function productionStatusTone(status: ProductionStatus): "amber" | "green" | "slate" | "blue" {
  switch (status) {
    case "Preparing":
      return "amber";
    case "Ready":
      return "green";
    case "Served":
      return "slate";
    default:
      return "blue";
  }
}

function formatSentTime(iso?: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function TablesProductionWorkspace({
  backLabel,
  onBack,
  onChargeTable,
  onGoToSell,
  initialTab = "tables",
  initialTableId = null,
}: {
  backLabel?: string;
  onBack: () => void;
  onChargeTable: (table: DiningTable) => void;
  onGoToSell?: () => void;
  initialTab?: WorkspaceTab;
  initialTableId?: string | null;
}) {
  const { state, refresh, saveTables, updateTableProductionStatus, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly
    ? "Renew in Billing to edit tables or send orders to production"
    : undefined;
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  const [tableFilter, setTableFilter] = useState<TableGridFilter>("all");
  const [prodFilter, setProdFilter] = useState<ProductionFilter>("active");
  const [prodSearch, setProdSearch] = useState("");
  const [activeTableId, setActiveTableId] = useState<string | null>(initialTableId);
  const [kitchenNote, setKitchenNote] = useState("");
  const [menuSearch, setMenuSearch] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyTableId, setBusyTableId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialTableId) {
      setActiveTableId(initialTableId);
      const match = state.tables.find((t) => t.id === initialTableId);
      if (match) setKitchenNote(match.kitchenNote ?? "");
    }
  }, [initialTableId, state.tables]);

  const productionTables = useMemo(() => {
    return state.tables
      .filter((t) => isTableInProduction(t))
      .sort((a, b) => {
        const ta = a.productionSentAt ? new Date(a.productionSentAt).getTime() : 0;
        const tb = b.productionSentAt ? new Date(b.productionSentAt).getTime() : 0;
        return ta - tb;
      });
  }, [state.tables]);

  const activeKitchenCount = useMemo(
    () =>
      productionTables.filter((t) => {
        const s = getTableProductionStatus(t);
        return s === "Preparing" || s === "Ready";
      }).length,
    [productionTables],
  );

  // Live 1-second timer tick whenever production orders exist or Production Overview is open
  useEffect(() => {
    if (productionTables.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [productionTables.length]);

  // Periodic background sync on Production Overview so other staff see updates promptly
  useEffect(() => {
    if (tab !== "production") return;
    const id = window.setInterval(() => {
      refresh();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [tab, refresh]);

  const activeTable = useMemo(
    () => (activeTableId ? (state.tables.find((t) => t.id === activeTableId) ?? null) : null),
    [activeTableId, state.tables],
  );

  const sellableItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return state.items.filter((it) => {
      if (it.isIngredientOnly) return false;
      return (
        !q ||
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q)
      );
    });
  }, [state.items, menuSearch]);

  const visibleTables = useMemo(() => {
    return state.tables.filter((t) => {
      if (tableFilter === "busy") return t.status !== "Free";
      if (tableFilter === "free") return t.status === "Free";
      if (tableFilter === "production") {
        const ps = getTableProductionStatus(t);
        return isTableInProduction(t) && (ps === "Preparing" || ps === "Ready");
      }
      return true;
    });
  }, [state.tables, tableFilter]);

  const filteredProductionCards = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return productionTables
      .map((tbl) => ({
        table: tbl,
        status: getTableProductionStatus(tbl),
        breakdown: buildTableProductionBreakdown(tbl.items, state.recipes),
      }))
      .filter(({ table, status, breakdown }) => {
        if (prodFilter === "active") {
          if (status !== "Preparing" && status !== "Ready") return false;
        } else if (status !== prodFilter) {
          return false;
        }
        if (!q) return true;
        if (table.number.toLowerCase().includes(q)) return true;
        if ((table.sentByName ?? "").toLowerCase().includes(q)) return true;
        if ((table.kitchenNote ?? "").toLowerCase().includes(q)) return true;
        if (breakdown.lines.some((l) => l.line.name.toLowerCase().includes(q))) return true;
        if (breakdown.aggregatedIngredients.some((ing) => ing.name.toLowerCase().includes(q))) {
          return true;
        }
        return false;
      });
  }, [productionTables, prodFilter, prodSearch, state.recipes]);

  async function addTable() {
    if (isReadOnly) return;
    const nextNum = state.tables.length + 1;
    const nextTables: DiningTable[] = [
      ...state.tables,
      {
        id: `tbl-${Date.now()}`,
        number: `Table ${nextNum}`,
        seats: 4,
        status: "Free",
        productionStatus: "Idle",
        items: [],
      },
    ];
    await saveTables(nextTables);
    toast.success(`Added Table ${nextNum}`);
  }

  async function updateSingleTable(tableId: string, updater: (t: DiningTable) => DiningTable) {
    if (isReadOnly) return;
    const nextTables = state.tables.map((t) => (t.id === tableId ? updater(t) : t));
    await saveTables(nextTables);
  }

  async function handleAddItemToTable(table: DiningTable, it: ShopItem) {
    if (isReadOnly) return;
    await updateSingleTable(table.id, (tb) => {
      const existing = tb.items.find((l) => l.itemId === it.id && !(l.note ?? "").trim());
      const nextItems = existing
        ? tb.items.map((l) =>
            l.itemId === it.id && !(l.note ?? "").trim() ? { ...l, qty: l.qty + 1 } : l,
          )
        : [...tb.items, { itemId: it.id, name: it.name, qty: 1, price: it.price }];
      return {
        ...tb,
        status: tb.status === "Free" ? "Busy" : tb.status,
        items: nextItems,
      };
    });
  }

  async function handleSendTableToProduction(table: DiningTable, noteText: string) {
    if (isReadOnly) return;
    if (table.items.length === 0) {
      toast.error("Add items to this table before sending to production.");
      return;
    }
    setBusyTableId(table.id);
    try {
      const nowIso = new Date().toISOString();
      const keepStarted =
        table.productionSentAt &&
        (table.productionStatus === "Preparing" || table.productionStatus === "Ready");
      await updateSingleTable(table.id, (tb) => ({
        ...tb,
        status: tb.status === "Free" ? "Busy" : tb.status,
        kitchenNote: noteText.trim(),
        sentToKitchen: true,
        productionStatus: "Preparing",
        productionSentAt: keepStarted ? tb.productionSentAt : nowIso,
        productionUpdatedAt: nowIso,
        sentByName: tb.sentByName || state.userName || state.userEmail || "Staff",
      }));
      toast.success(`${table.number} sent to production`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send to production.");
    } finally {
      setBusyTableId(null);
    }
  }

  async function handleStatusChange(tableId: string, nextStatus: ProductionStatus) {
    if (isReadOnly) return;
    setBusyTableId(tableId);
    try {
      await updateTableProductionStatus(tableId, nextStatus);
      toast.success(`Marked ${productionStatusLabel(nextStatus)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update status.");
    } finally {
      setBusyTableId(null);
    }
  }

  /* Individual Table Detail & Order + Recipe/BOM View */
  if (activeTable) {
    const tblTotal = activeTable.items.reduce((s, l) => s + l.qty * l.price, 0);
    const tblProdStatus = getTableProductionStatus(activeTable);
    const inProd = isTableInProduction(activeTable);
    const breakdown = buildTableProductionBreakdown(activeTable.items, state.recipes);
    const elapsedText = formatPrepElapsed(activeTable.productionSentAt, nowMs);

    return (
      <PageStage size="wide">
        <BackHeader
          title={activeTable.number}
          subtitle={[
            `${activeTable.seats} seats`,
            activeTable.status,
            activeTable.customerName || null,
            inProd ? `${productionStatusLabel(tblProdStatus)} (${elapsedText})` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onBack={() => setActiveTableId(null)}
          right={
            <StatusPill
              tone={
                activeTable.status === "Free"
                  ? "green"
                  : activeTable.status === "Bill asked"
                    ? "blue"
                    : "amber"
              }
            >
              {activeTable.status}
            </StatusPill>
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="edit table orders, update production, or charge tables" />

        <div className="grid gap-5 md:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] md:items-start">
          <div className="min-w-0 space-y-4">
            {/* Customer Order Lines */}
            <GroupCard>
              <div className="flex items-center justify-between border-b border-divider px-4 py-3 sm:px-5">
                <h2 className="font-display text-base font-bold text-foreground">Customer order</h2>
                <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                  {activeTable.items.reduce((s, l) => s + l.qty, 0)} items · {formatPhp(tblTotal)}
                </span>
              </div>
              {activeTable.items.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  No items on this table yet. Tap menu items on the right to add them.
                </div>
              ) : (
                activeTable.items.map((line, i) => (
                  <ListRow
                    key={`${line.itemId}-${line.note ?? ""}-${i}`}
                    title={`${line.qty}× ${line.name}`}
                    subtitle={`${formatPhp(line.price)}${line.note ? ` · ${line.note}` : ""}`}
                    trailing={
                      <div className="flex items-center gap-2">
                        <div className="inline-flex h-8 items-center gap-0.5 rounded-full border border-border bg-muted/45 px-1">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            title={readOnlyTitle}
                            aria-label={`Decrease ${line.name}`}
                            onClick={() =>
                              void updateSingleTable(activeTable.id, (tb) => {
                                const nextLines = tb.items
                                  .map((l, idx) => (idx === i ? { ...l, qty: l.qty - 1 } : l))
                                  .filter((l) => l.qty > 0);
                                return {
                                  ...tb,
                                  items: nextLines,
                                  status: nextLines.length === 0 ? "Free" : tb.status,
                                  sentToKitchen: nextLines.length === 0 ? false : tb.sentToKitchen,
                                  productionStatus:
                                    nextLines.length === 0 ? "Idle" : tb.productionStatus,
                                };
                              })
                            }
                            className="grid size-6 cursor-pointer place-items-center rounded-full text-foreground/80 hover:bg-card disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Minus className="size-3" />
                          </button>
                          <span className="min-w-5 text-center text-xs font-bold tabular-nums text-foreground">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            disabled={isReadOnly}
                            title={readOnlyTitle}
                            aria-label={`Increase ${line.name}`}
                            onClick={() =>
                              void updateSingleTable(activeTable.id, (tb) => ({
                                ...tb,
                                items: tb.items.map((l, idx) =>
                                  idx === i ? { ...l, qty: l.qty + 1 } : l,
                                ),
                              }))
                            }
                            className="grid size-6 cursor-pointer place-items-center rounded-full text-foreground/80 hover:bg-card disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Plus className="size-3" />
                          </button>
                        </div>
                        <span className="min-w-[54px] text-right font-display text-sm font-bold tabular-nums text-foreground">
                          {formatPhp(line.qty * line.price)}
                        </span>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={readOnlyTitle}
                          aria-label={`Remove ${line.name}`}
                          onClick={() =>
                            void updateSingleTable(activeTable.id, (tb) => {
                              const nextLines = tb.items.filter((_, idx) => idx !== i);
                              return {
                                ...tb,
                                items: nextLines,
                                status: nextLines.length === 0 ? "Free" : tb.status,
                                sentToKitchen: nextLines.length === 0 ? false : tb.sentToKitchen,
                                productionStatus:
                                  nextLines.length === 0 ? "Idle" : tb.productionStatus,
                              };
                            })
                          }
                          className="grid size-8 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-destructive disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    }
                  />
                ))
              )}
            </GroupCard>

            {/* Production & Recipe / BOM Overview for this Table */}
            {activeTable.items.length > 0 && (
              <GroupCard className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-3">
                  <div className="flex items-center gap-2">
                    <ChefHat className="size-4 text-primary" />
                    <h2 className="font-display text-base font-bold text-foreground">
                      Production & recipes (BOM)
                    </h2>
                  </div>
                  {inProd ? (
                    <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Clock className="size-3.5" />
                        {elapsedText}
                      </span>
                      <StatusPill tone={productionStatusTone(tblProdStatus)}>
                        {productionStatusLabel(tblProdStatus)}
                      </StatusPill>
                    </div>
                  ) : (
                    <span className="text-xs font-medium text-muted-foreground">
                      Not sent to production yet
                    </span>
                  )}
                </div>

                {inProd &&
                  (activeTable.sentByName ||
                    activeTable.productionSentAt ||
                    activeTable.customerName) && (
                    <span className="mt-2.5 block text-xs text-muted-foreground">
                      {[
                        "Dine-in",
                        activeTable.customerName ? `Customer: ${activeTable.customerName}` : null,
                        activeTable.sentByName ? `Sent by ${activeTable.sentByName}` : null,
                        activeTable.productionSentAt
                          ? `at ${formatSentTime(activeTable.productionSentAt)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}

                <div className="mt-3 space-y-3 divide-y divide-divider">
                  {breakdown.lines.map((entry, idx) => (
                    <div
                      key={`${entry.line.itemId}-${entry.line.note ?? ""}-${idx}`}
                      className={cn(idx > 0 && "pt-3")}
                    >
                      <div className="flex items-baseline justify-between gap-2 text-sm font-semibold text-foreground">
                        <span>
                          {entry.line.qty}× {entry.line.name}
                          {entry.line.note ? (
                            <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                              · {entry.line.note}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      {entry.hasRecipe ? (
                        <ul className="mt-1.5 space-y-1 pl-4 text-xs text-muted-foreground">
                          {entry.scaledIngredients.map((ing) => (
                            <li
                              key={ing.id}
                              className="flex items-center justify-between gap-3 tabular-nums"
                            >
                              <span className="truncate text-foreground/85">{ing.name}</span>
                              <span className="shrink-0 font-semibold text-foreground">
                                {ing.formattedQty}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="mt-1 block pl-4 text-xs text-muted-foreground">
                          No recipe / BOM linked
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {breakdown.aggregatedIngredients.length > 0 && (
                  <div className="mt-4 border-t border-dashed border-border pt-3">
                    <h3 className="text-xs font-bold text-foreground">Total ingredients needed</h3>
                    <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {breakdown.aggregatedIngredients.map((ing) => (
                        <div
                          key={ing.id}
                          className="flex items-center justify-between gap-2 text-xs tabular-nums"
                        >
                          <span className="truncate text-muted-foreground">{ing.name}</span>
                          <span className="font-bold text-foreground">{ing.formattedQty}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {inProd && (
                  <div className="mt-4 border-t border-divider pt-3">
                    <span className="mb-2 block text-xs font-semibold text-muted-foreground">
                      Production status
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/65 p-1">
                      {(["Preparing", "Ready", "Served"] as const).map((st) => {
                        const active = tblProdStatus === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={isReadOnly || busyTableId === activeTable.id}
                            title={readOnlyTitle}
                            onClick={() => void handleStatusChange(activeTable.id, st)}
                            className={cn(
                              "flex h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
                              active
                                ? st === "Ready"
                                  ? "bg-success text-success-foreground shadow-xs"
                                  : st === "Preparing"
                                    ? "bg-warning text-warning-foreground shadow-xs"
                                    : "bg-card text-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {active && <Check className="size-3.5" />}
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </GroupCard>
            )}

            {/* Kitchen Note & Order Actions */}
            <GroupCard className="space-y-3 p-4 sm:p-5">
              <label
                htmlFor="table-kitchen-note"
                className="block text-xs font-bold text-muted-foreground"
              >
                Kitchen / production note
              </label>
              <input
                id="table-kitchen-note"
                value={kitchenNote}
                onChange={(e) => setKitchenNote(e.target.value)}
                placeholder="No ice, less sugar, serve together..."
                className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                <PrimaryButton
                  variant="white"
                  disabled={
                    isReadOnly || activeTable.items.length === 0 || busyTableId === activeTable.id
                  }
                  title={readOnlyTitle}
                  onClick={() => void handleSendTableToProduction(activeTable, kitchenNote)}
                >
                  <ChefHat className="size-4" />
                  {inProd ? "Update production" : "Send to production"}
                </PrimaryButton>
                <PrimaryButton
                  variant="navy"
                  disabled={isReadOnly || activeTable.items.length === 0}
                  title={readOnlyTitle}
                  onClick={async () => {
                    if (isReadOnly) return;
                    await updateSingleTable(activeTable.id, (tb) => ({
                      ...tb,
                      kitchenNote,
                      status: "Bill asked",
                    }));
                    toast.success(`${activeTable.number} marked Bill asked`);
                  }}
                >
                  Ask for bill
                </PrimaryButton>
              </div>
              <PrimaryButton
                disabled={isReadOnly || activeTable.items.length === 0}
                title={readOnlyTitle}
                onClick={() => {
                  if (!isReadOnly) onChargeTable(activeTable);
                }}
              >
                Charge {formatPhp(tblTotal)}
              </PrimaryButton>
            </GroupCard>
          </div>

          {/* Quick Menu Item Picker */}
          <div className="min-w-0 space-y-3">
            <SearchField
              value={menuSearch}
              onChange={setMenuSearch}
              placeholder="Search items to add to table"
            />
            <GroupCard className="p-3">
              {sellableItems.length === 0 ? (
                <span className="block p-4 text-center text-sm text-muted-foreground">
                  No matching items in Stock yet.
                </span>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {sellableItems.slice(0, 14).map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      disabled={isReadOnly}
                      title={readOnlyTitle}
                      onClick={() => void handleAddItemToTable(activeTable, it)}
                      className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-[14px] border border-border bg-background px-3.5 py-2 text-left transition hover:border-primary/40 hover:bg-secondary/50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-bold text-foreground">
                          {it.name}
                        </span>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {formatPhp(it.price)}
                        </span>
                      </div>
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-primary">
                        <Plus className="size-4" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </GroupCard>
          </div>
        </div>
      </PageStage>
    );
  }

  const busyCount = state.tables.filter((t) => t.status !== "Free").length;
  const freeCount = state.tables.filter((t) => t.status === "Free").length;

  return (
    <PageStage size="wide">
      <BackHeader
        title="Tables"
        onBack={onBack}
        right={
          <div className="flex items-center gap-2">
            {backLabel && onGoToSell && (
              <button
                type="button"
                onClick={onGoToSell}
                className="hidden h-10 cursor-pointer items-center rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted/60 sm:inline-flex"
              >
                {backLabel}
              </button>
            )}
            <InlineAddButton
              label="Add table"
              disabled={isReadOnly}
              title={readOnlyTitle}
              onClick={() => void addTable()}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add tables, edit orders, or update production status" />

      {/* Top View Switcher: Tables Floor Grid <-> All-Staff Production Overview */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-2xl border border-border/80 bg-muted/60 p-1"
          role="tablist"
          aria-label="Tables workspace view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "tables"}
            onClick={() => setTab("tables")}
            className={cn(
              "inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-bold transition sm:text-sm",
              tab === "tables"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <UtensilsCrossed className="size-4 text-primary" />
            Tables
            <span className="tabular-nums text-muted-foreground">{state.tables.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "production"}
            onClick={() => {
              setTab("production");
              refresh();
            }}
            className={cn(
              "inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-bold transition sm:text-sm",
              tab === "production"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <ChefHat className="size-4 text-primary" />
            Production overview
            {activeKitchenCount > 0 && (
              <span className="tabular-nums text-primary">{activeKitchenCount}</span>
            )}
          </button>
        </div>

        {tab === "production" && (
          <button
            type="button"
            onClick={() => {
              refresh();
              toast.success("Production queue refreshed");
            }}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-xs hover:bg-muted/60"
          >
            <RefreshCw className="size-3.5 text-primary" />
            Refresh
          </button>
        )}
      </div>

      {tab === "tables" ? (
        <>
          <FilterPills
            value={tableFilter}
            onChange={setTableFilter}
            options={[
              { id: "all", label: `All ${state.tables.length}` },
              { id: "production", label: `In production ${activeKitchenCount}` },
              { id: "busy", label: `Busy ${busyCount}` },
              { id: "free", label: `Free ${freeCount}` },
            ]}
          />

          {state.tables.length === 0 ? (
            <GroupCard className="space-y-3 p-8 text-center">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
                <UtensilsCrossed className="size-7" />
              </div>
              <h2 className="font-display text-lg font-extrabold text-foreground">No tables yet</h2>
              <div>
                <PrimaryButton
                  inline
                  disabled={isReadOnly}
                  title={readOnlyTitle}
                  onClick={() => void addTable()}
                >
                  Add first table
                </PrimaryButton>
              </div>
            </GroupCard>
          ) : visibleTables.length === 0 ? (
            <GroupCard className="p-7 text-center">
              <h3 className="font-display text-base font-bold text-foreground">
                No matching tables
              </h3>
            </GroupCard>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {visibleTables.map((tbl) => {
                const total = tbl.items.reduce((s, l) => s + l.qty * l.price, 0);
                const count = tbl.items.reduce((s, l) => s + l.qty, 0);
                const prodStatus = getTableProductionStatus(tbl);
                const inProd = isTableInProduction(tbl);
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => {
                      setActiveTableId(tbl.id);
                      setKitchenNote(tbl.kitchenNote ?? "");
                    }}
                    className={cn(
                      "shop-card-interactive flex cursor-pointer flex-col justify-between gap-4 p-4 text-left",
                      tbl.status === "Bill asked" && "ring-2 ring-gold",
                    )}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <div>
                        <span className="block font-display text-lg font-extrabold text-foreground">
                          {tbl.number}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {tbl.seats} seats
                        </span>
                      </div>
                      <StatusPill
                        tone={
                          tbl.status === "Free"
                            ? "green"
                            : tbl.status === "Bill asked"
                              ? "blue"
                              : "amber"
                        }
                      >
                        {tbl.status}
                      </StatusPill>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-xs font-bold tabular-nums text-foreground">
                        {count > 0
                          ? `${count} item${count === 1 ? "" : "s"} · ${formatPhp(total)}`
                          : "Ready for guests"}
                      </span>
                      {tbl.customerName && (
                        <span className="block truncate text-xs font-medium text-muted-foreground">
                          Dine-in · {tbl.customerName}
                        </span>
                      )}
                      {inProd && (
                        <span className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
                          <ChefHat className="size-3.5 shrink-0 text-primary" />
                          <span>{productionStatusLabel(prodStatus)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPrepElapsed(tbl.productionSentAt, nowMs)}</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* All-Staff Production Overview Tab */
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <FilterPills
              value={prodFilter}
              onChange={setProdFilter}
              options={[
                { id: "active", label: `All active ${activeKitchenCount}` },
                {
                  id: "Preparing",
                  label: `Preparing ${
                    productionTables.filter((t) => getTableProductionStatus(t) === "Preparing")
                      .length
                  }`,
                },
                {
                  id: "Ready",
                  label: `Ready ${
                    productionTables.filter((t) => getTableProductionStatus(t) === "Ready").length
                  }`,
                },
                {
                  id: "Served",
                  label: `Served ${
                    productionTables.filter((t) => getTableProductionStatus(t) === "Served").length
                  }`,
                },
              ]}
            />
            <div className="w-full sm:max-w-xs">
              <SearchField
                value={prodSearch}
                onChange={setProdSearch}
                placeholder="Search table, dish, ingredient..."
                className="h-10 rounded-xl px-3"
              />
            </div>
          </div>

          {filteredProductionCards.length === 0 ? (
            <GroupCard className="space-y-3 p-8 text-center">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
                <ChefHat className="size-7" />
              </div>
              <h2 className="font-display text-lg font-extrabold text-foreground">
                {productionTables.length === 0
                  ? "No orders in production yet"
                  : "No matching production tickets"}
              </h2>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                {onGoToSell && (
                  <PrimaryButton inline onClick={onGoToSell}>
                    Go to Sell register
                  </PrimaryButton>
                )}
                <PrimaryButton inline variant="white" onClick={() => setTab("tables")}>
                  View Tables
                </PrimaryButton>
              </div>
            </GroupCard>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredProductionCards.map(({ table: tbl, status, breakdown }) => {
                const itemTotal = tbl.items.reduce((s, l) => s + l.qty, 0);
                const moneyTotal = tbl.items.reduce((s, l) => s + l.qty * l.price, 0);
                const sentTime = formatSentTime(tbl.productionSentAt);
                const elapsed = formatPrepElapsed(tbl.productionSentAt, nowMs);

                return (
                  <GroupCard key={tbl.id} className="flex flex-col justify-between p-5">
                    <div>
                      {/* Ticket Header */}
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-divider pb-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2.5">
                            <h3 className="font-display text-lg font-extrabold text-foreground">
                              {tbl.number}
                            </h3>
                            <StatusPill tone={productionStatusTone(status)}>
                              {productionStatusLabel(status)}
                            </StatusPill>
                          </div>
                          <span className="mt-1 block text-xs font-medium text-muted-foreground">
                            {[
                              "Dine-in",
                              tbl.customerName || null,
                              tbl.sentByName ? `Sent by ${tbl.sentByName}` : null,
                              sentTime || null,
                              `${itemTotal} item${itemTotal === 1 ? "" : "s"}`,
                              formatPhp(moneyTotal),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 rounded-xl bg-muted/65 px-2.5 py-1.5 text-xs font-bold tabular-nums text-foreground">
                          <Clock className="size-3.5 text-primary" />
                          <span>{elapsed}</span>
                        </div>
                      </div>

                      {/* Ordered Items + Scaled Recipes / BOM */}
                      <div className="mt-3.5 space-y-3 divide-y divide-divider">
                        {breakdown.lines.map((entry, idx) => (
                          <div
                            key={`${entry.line.itemId}-${entry.line.note ?? ""}-${idx}`}
                            className={cn(idx > 0 && "pt-3")}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm font-bold text-foreground">
                                {entry.line.qty}× {entry.line.name}
                              </span>
                              {entry.line.note && (
                                <span className="shrink-0 text-xs font-medium text-muted-foreground">
                                  {entry.line.note}
                                </span>
                              )}
                            </div>

                            {entry.hasRecipe ? (
                              <ul className="mt-1.5 space-y-1 pl-4 text-xs">
                                {entry.scaledIngredients.map((ing) => (
                                  <li
                                    key={ing.id}
                                    className="flex items-center justify-between gap-3 tabular-nums"
                                  >
                                    <span className="truncate text-muted-foreground">
                                      {ing.name}
                                    </span>
                                    <span className="shrink-0 font-semibold text-foreground">
                                      {ing.formattedQty}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="mt-1 block pl-4 text-xs text-muted-foreground">
                                No recipe / BOM linked
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Aggregated Ticket Ingredients Summary */}
                      {breakdown.aggregatedIngredients.length > 0 && (
                        <div className="mt-3.5 border-t border-dashed border-border pt-3">
                          <h4 className="text-xs font-bold text-foreground">
                            Total recipe ingredients for ticket
                          </h4>
                          <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                            {breakdown.aggregatedIngredients.map((ing) => (
                              <div
                                key={ing.id}
                                className="flex items-center justify-between gap-2 text-xs tabular-nums"
                              >
                                <span className="truncate text-muted-foreground">{ing.name}</span>
                                <span className="font-bold text-foreground">
                                  {ing.formattedQty}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Kitchen Note */}
                      {tbl.kitchenNote && (
                        <div className="mt-3.5 rounded-xl border border-amber-500/25 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-400/25 dark:bg-amber-500/10 dark:text-amber-200">
                          <span className="font-bold">Kitchen note: </span>
                          <span>{tbl.kitchenNote}</span>
                        </div>
                      )}
                    </div>

                    {/* Interactive Status Controls + Open / Charge */}
                    <div className="mt-4 space-y-2.5 border-t border-divider pt-3.5">
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/65 p-1">
                        {(["Preparing", "Ready", "Served"] as const).map((st) => {
                          const active = status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={isReadOnly || busyTableId === tbl.id}
                              title={readOnlyTitle}
                              onClick={() => void handleStatusChange(tbl.id, st)}
                              className={cn(
                                "flex h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
                                active
                                  ? st === "Ready"
                                    ? "bg-success text-success-foreground shadow-xs"
                                    : st === "Preparing"
                                      ? "bg-warning text-warning-foreground shadow-xs"
                                      : "bg-card text-foreground shadow-xs"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {active && <Check className="size-3.5" />}
                              {st}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTableId(tbl.id);
                            setKitchenNote(tbl.kitchenNote ?? "");
                          }}
                          className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition hover:bg-muted/60"
                        >
                          Open table
                        </button>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          title={readOnlyTitle}
                          onClick={() => {
                            if (!isReadOnly) onChargeTable(tbl);
                          }}
                          className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Charge {formatPhp(moneyTotal)}
                        </button>
                      </div>
                    </div>
                  </GroupCard>
                );
              })}
            </div>
          )}
        </div>
      )}
    </PageStage>
  );
}
