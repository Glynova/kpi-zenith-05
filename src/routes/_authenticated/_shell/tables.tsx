import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus, UtensilsCrossed, ChefHat, Trash2 } from "lucide-react";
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
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore, type DiningTable } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/tables")({
  component: TablesPage,
});

function TablesPage() {
  const navigate = useNavigate();
  const { state, loading, saveTables, addToCart, clearCart, formatPhp } = useShopStore();
  const [filter, setFilter] = useState<"all" | "busy" | "free">("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [kitchenNote, setKitchenNote] = useState("");
  const [menuSearch, setMenuSearch] = useState("");

  const activeTable = useMemo(
    () => (activeId ? (state.tables.find((t) => t.id === activeId) ?? null) : null),
    [activeId, state.tables],
  );

  const sellableItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return state.items.filter((it) => {
      if (it.isIngredientOnly) return false;
      return !q || it.name.toLowerCase().includes(q) || it.category.toLowerCase().includes(q);
    });
  }, [state.items, menuSearch]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Tables" backTo="/pos" />
        <ShopLoadingState label="Loading tables..." />
      </PageStage>
    );
  }

  const busyCount = state.tables.filter((t) => t.status !== "Free").length;
  const freeCount = state.tables.filter((t) => t.status === "Free").length;

  const visibleTables = state.tables.filter((t) => {
    if (filter === "busy") return t.status !== "Free";
    if (filter === "free") return t.status === "Free";
    return true;
  });

  async function addTable() {
    const nextNum = state.tables.length + 1;
    const nextTables: DiningTable[] = [
      ...state.tables,
      {
        id: `tbl-${Date.now()}`,
        number: `Table ${nextNum}`,
        seats: 4,
        status: "Free",
        items: [],
      },
    ];
    await saveTables(nextTables);
    toast.success(`Added Table ${nextNum}`);
  }

  async function updateTableItems(tableId: string, updater: (t: DiningTable) => DiningTable) {
    const nextTables = state.tables.map((t) => (t.id === tableId ? updater(t) : t));
    await saveTables(nextTables);
  }

  if (activeTable) {
    const tblTotal = activeTable.items.reduce((s, l) => s + l.qty * l.price, 0);
    return (
      <PageStage size="balanced">
        <BackHeader
          title={activeTable.number}
          subtitle={`${activeTable.seats} seats · ${activeTable.status}`}
          onBack={() => setActiveId(null)}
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

        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <div className="min-w-0 space-y-4">
            <GroupCard>
              {activeTable.items.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  No items on this table yet. Tap items from your menu to add them.
                </div>
              ) : (
                activeTable.items.map((line, i) => (
                  <ListRow
                    key={`${line.itemId}-${i}`}
                    title={`${line.qty}× ${line.name}`}
                    subtitle={formatPhp(line.price)}
                    trailing={
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                          {formatPhp(line.qty * line.price)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${line.name}`}
                          onClick={() =>
                            void updateTableItems(activeTable.id, (tb) => {
                              const nextLines = tb.items.filter((_, idx) => idx !== i);
                              return {
                                ...tb,
                                items: nextLines,
                                status: nextLines.length === 0 ? "Free" : tb.status,
                              };
                            })
                          }
                          className="grid size-8 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    }
                  />
                ))
              )}
            </GroupCard>

            <GroupCard className="space-y-3 p-4">
              <label
                htmlFor="table-kitchen-note"
                className="block text-xs font-extrabold text-muted-foreground"
              >
                Kitchen note
              </label>
              <input
                id="table-kitchen-note"
                value={kitchenNote}
                onChange={(e) => setKitchenNote(e.target.value)}
                placeholder="No ice, less sugar, allergy note..."
                className="h-12 w-full rounded-[14px] border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                <PrimaryButton
                  variant="white"
                  disabled={activeTable.items.length === 0}
                  onClick={async () => {
                    await updateTableItems(activeTable.id, (tb) => ({
                      ...tb,
                      kitchenNote,
                      sentToKitchen: true,
                      status: tb.status === "Free" ? "Busy" : tb.status,
                    }));
                    toast.success("Order sent to kitchen!");
                  }}
                >
                  <ChefHat className="size-4" />
                  Send to kitchen
                </PrimaryButton>
                <PrimaryButton
                  variant="navy"
                  disabled={activeTable.items.length === 0}
                  onClick={async () => {
                    await updateTableItems(activeTable.id, (tb) => ({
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
                disabled={activeTable.items.length === 0}
                onClick={() => {
                  clearCart();
                  for (const line of activeTable.items) {
                    const matched = state.items.find((it) => it.id === line.itemId);
                    if (matched) {
                      for (let q = 0; q < line.qty; q++) {
                        addToCart(matched, line.note);
                      }
                    }
                  }
                  navigate({ to: "/pos", search: { tableId: activeTable.id } as never });
                }}
              >
                Charge {formatPhp(tblTotal)}
              </PrimaryButton>
            </GroupCard>
          </div>

          <div className="min-w-0 space-y-3">
            <SearchField
              value={menuSearch}
              onChange={setMenuSearch}
              placeholder="Search items to add"
            />
            <GroupCard className="p-3">
              {sellableItems.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  No matching items in Stock yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {sellableItems.slice(0, 12).map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() =>
                        void updateTableItems(activeTable.id, (tb) => {
                          const existing = tb.items.find((l) => l.itemId === it.id);
                          const nextItems = existing
                            ? tb.items.map((l) =>
                                l.itemId === it.id ? { ...l, qty: l.qty + 1 } : l,
                              )
                            : [
                                ...tb.items,
                                { itemId: it.id, name: it.name, qty: 1, price: it.price },
                              ];
                          return {
                            ...tb,
                            status: tb.status === "Free" ? "Busy" : tb.status,
                            items: nextItems,
                          };
                        })
                      }
                      className="flex items-center justify-between gap-2 rounded-[14px] border border-border bg-background px-3.5 py-2.5 text-left transition hover:border-primary/40 hover:bg-secondary/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{it.name}</p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {formatPhp(it.price)}
                        </p>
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

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Tables"
        subtitle="Tap a table to take an order, send to kitchen, or charge."
        backTo="/more"
        right={<InlineAddButton label="Add table" onClick={() => void addTable()} />}
      />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.tables.length}` },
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
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            Add dine-in tables to hold guest orders separately and send kitchen notes.
          </p>
          <div>
            <PrimaryButton inline onClick={() => void addTable()}>
              Add first table
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {visibleTables.map((tbl) => {
            const total = tbl.items.reduce((s, l) => s + l.qty * l.price, 0);
            const count = tbl.items.reduce((s, l) => s + l.qty, 0);
            return (
              <button
                key={tbl.id}
                type="button"
                onClick={() => {
                  setActiveId(tbl.id);
                  setKitchenNote(tbl.kitchenNote ?? "");
                }}
                className={cn(
                  "shop-card-interactive flex flex-col justify-between gap-4 p-4 text-left",
                  tbl.status === "Bill asked" && "ring-2 ring-[#E3B055]",
                )}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-lg font-extrabold text-foreground">
                      {tbl.number}
                    </p>
                    <p className="text-xs text-muted-foreground">{tbl.seats} seats</p>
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
                <p className="text-xs font-bold tabular-nums text-foreground">
                  {count > 0
                    ? `${count} item${count === 1 ? "" : "s"} · ${formatPhp(total)}`
                    : "Ready for guests"}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </PageStage>
  );
}
