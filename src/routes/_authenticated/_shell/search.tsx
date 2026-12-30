import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Clock,
  FileText,
  Package,
  Receipt,
  Search as SearchIcon,
  Truck,
  Users,
  X,
} from "lucide-react";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopEmptySearchState,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { recentSearchesStorageKey } from "@/lib/tenant-isolation";

export const Route = createFileRoute("/_authenticated/_shell/search")({
  component: SearchEverythingPage,
});

type SearchScope = "all" | "items" | "customers" | "sales" | "suppliers" | "invoices";

function readRecentSearches(businessId?: string | null): string[] {
  if (typeof window === "undefined" || !businessId) return [];
  try {
    const raw = window.localStorage.getItem(recentSearchesStorageKey(businessId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

function SearchEverythingPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [recent, setRecent] = useState<string[]>(() => readRecentSearches(state.businessId));

  useEffect(() => {
    setRecent(readRecentSearches(state.businessId));
  }, [state.businessId]);

  function saveRecentQuery(q: string) {
    const clean = q.trim();
    if (!clean || !state.businessId) return;
    const next = [clean, ...recent.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(
      0,
      6,
    );
    setRecent(next);
    try {
      window.localStorage.setItem(recentSearchesStorageKey(state.businessId), JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }

  function clearRecent() {
    setRecent([]);
    if (!state.businessId) return;
    try {
      window.localStorage.removeItem(recentSearchesStorageKey(state.businessId));
    } catch {
      // ignore
    }
  }

  const q = query.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!q) {
      return {
        items: [],
        customers: [],
        sales: [],
        suppliers: [],
        invoices: [],
      };
    }

    const items = state.items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        (i.sku ?? "").toLowerCase().includes(q),
    );
    const customers = state.customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q),
    );
    const sales = state.sales.filter(
      (s) =>
        s.receiptNo.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.items.some((l) => l.name.toLowerCase().includes(q)),
    );
    const suppliers = state.suppliers.filter(
      (sup) =>
        sup.name.toLowerCase().includes(q) ||
        sup.contact.toLowerCase().includes(q) ||
        sup.phone.toLowerCase().includes(q),
    );
    const invoices = state.invoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) || inv.customerName.toLowerCase().includes(q),
    );

    return { items, customers, sales, suppliers, invoices };
  }, [q, state.items, state.customers, state.sales, state.suppliers, state.invoices]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Search everything" backTo="/dashboard" />
        <ShopLoadingState label="Loading shop records..." />
      </PageStage>
    );
  }

  const showItems = scope === "all" || scope === "items";
  const showCustomers = scope === "all" || scope === "customers";
  const showSales = scope === "all" || scope === "sales";
  const showSuppliers = scope === "all" || scope === "suppliers";
  const showInvoices = scope === "all" || scope === "invoices";

  const totalResults =
    (showItems ? matches.items.length : 0) +
    (showCustomers ? matches.customers.length : 0) +
    (showSales ? matches.sales.length : 0) +
    (showSuppliers ? matches.suppliers.length : 0) +
    (showInvoices ? matches.invoices.length : 0);

  return (
    <PageStage size="balanced">
      <BackHeader title="Search everything" backTo="/dashboard" />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Type an item name, barcode, customer, or receipt #"
      />

      <FilterPills
        singleRow
        value={scope}
        onChange={setScope}
        options={[
          { id: "all", label: "All" },
          { id: "items", label: `Items (${state.items.length})` },
          { id: "customers", label: `Customers (${state.customers.length})` },
          { id: "sales", label: `Sales (${state.sales.length})` },
          { id: "invoices", label: `Invoices (${state.invoices.length})` },
          { id: "suppliers", label: `Suppliers (${state.suppliers.length})` },
        ]}
      />

      {!q ? (
        <div className="space-y-4">
          {recent.length > 0 && (
            <GroupCard className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                  Recent searches
                </h3>
                <button
                  type="button"
                  onClick={clearRecent}
                  className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-[22px] border border-border bg-background px-4 text-sm font-bold text-foreground hover:bg-secondary"
                  >
                    <Clock className="size-3.5 text-muted-foreground" />
                    {term}
                  </button>
                ))}
              </div>
            </GroupCard>
          )}

          <GroupCard>
            <ListRow
              onClick={() => navigate({ to: "/stock" })}
              leading={
                <IconTile tone="blue">
                  <Package className="size-5" />
                </IconTile>
              }
              title="Browse stock"
              subtitle={`${state.items.length} products tracked`}
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/customers" })}
              leading={
                <IconTile tone="green">
                  <Users className="size-5" />
                </IconTile>
              }
              title="Browse customers"
              subtitle={`${state.customers.length} saved customers`}
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/sales" })}
              leading={
                <IconTile tone="amber">
                  <Receipt className="size-5" />
                </IconTile>
              }
              title="Browse sales & receipts"
              subtitle={`${state.sales.length} recent receipts`}
              showChevron
            />
          </GroupCard>
        </div>
      ) : totalResults === 0 ? (
        <ShopEmptySearchState
          query={query}
          actionLabel="Add as a new item"
          onAction={() => navigate({ to: "/stock/add" })}
        />
      ) : (
        <div className="space-y-4">
          {showItems && matches.items.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                Items ({matches.items.length})
              </h3>
              <GroupCard>
                {matches.items.slice(0, 8).map((item) => (
                  <ListRow
                    key={item.id}
                    onClick={() => {
                      saveRecentQuery(query);
                      navigate({ to: "/products/$productId", params: { productId: item.id } });
                    }}
                    leading={
                      <IconTile tone={item.tone}>
                        <Package className="size-5" />
                      </IconTile>
                    }
                    title={item.name}
                    subtitle={`${item.category} · ${formatPhp(item.price)}`}
                    trailing={
                      <StatusPill tone={item.stock === 0 ? "red" : "green"}>
                        {item.stock} left
                      </StatusPill>
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {showCustomers && matches.customers.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                Customers ({matches.customers.length})
              </h3>
              <GroupCard>
                {matches.customers.slice(0, 8).map((c) => (
                  <ListRow
                    key={c.id}
                    onClick={() => {
                      saveRecentQuery(query);
                      navigate({
                        to: "/customer-statement" as never,
                        search: { customerId: c.id } as never,
                      });
                    }}
                    leading={
                      <IconTile tone="blue" rounded="full">
                        {c.name.slice(0, 2).toUpperCase()}
                      </IconTile>
                    }
                    title={c.name}
                    subtitle={c.phone || c.email || `Last visit ${c.lastVisit}`}
                    trailing={
                      c.balanceOwed > 0 ? (
                        <StatusPill tone="amber">Owes {formatPhp(c.balanceOwed)}</StatusPill>
                      ) : (
                        <StatusPill tone="green">Paid up</StatusPill>
                      )
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {showSales && matches.sales.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                Sales &amp; receipts ({matches.sales.length})
              </h3>
              <GroupCard>
                {matches.sales.slice(0, 8).map((s) => (
                  <ListRow
                    key={s.id}
                    onClick={() => {
                      saveRecentQuery(query);
                      navigate({ to: "/sales" });
                    }}
                    leading={
                      <IconTile tone="green">
                        <SearchIcon className="size-5" />
                      </IconTile>
                    }
                    title={`${s.receiptNo} · ${s.customerName}`}
                    subtitle={`${s.timeLabel} · ${s.method}`}
                    trailing={
                      <span className="font-display text-sm font-extrabold tabular-nums">
                        {formatPhp(s.total)}
                      </span>
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {showInvoices && matches.invoices.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                Invoices ({matches.invoices.length})
              </h3>
              <GroupCard>
                {matches.invoices.slice(0, 8).map((inv) => (
                  <ListRow
                    key={inv.id}
                    onClick={() => {
                      saveRecentQuery(query);
                      navigate({ to: "/invoices" });
                    }}
                    leading={
                      <IconTile tone="violet">
                        <FileText className="size-5" />
                      </IconTile>
                    }
                    title={`${inv.invoiceNumber} · ${inv.customerName}`}
                    subtitle={`${inv.status} · Issued ${inv.issuedDate}`}
                    trailing={
                      <StatusPill
                        tone={
                          inv.status === "Paid"
                            ? "green"
                            : inv.status === "Void" || inv.status === "Quotation"
                              ? "slate"
                              : inv.status === "Late"
                                ? "red"
                                : "amber"
                        }
                      >
                        {formatPhp(inv.amount)}
                      </StatusPill>
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {showSuppliers && matches.suppliers.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                Suppliers ({matches.suppliers.length})
              </h3>
              <GroupCard>
                {matches.suppliers.slice(0, 8).map((sup) => (
                  <ListRow
                    key={sup.id}
                    onClick={() => {
                      saveRecentQuery(query);
                      navigate({ to: "/suppliers" });
                    }}
                    leading={
                      <IconTile tone="amber">
                        <Truck className="size-5" />
                      </IconTile>
                    }
                    title={sup.name}
                    subtitle={sup.phone || sup.contact || sup.lastOrder}
                    trailing={
                      sup.balanceOwed > 0 ? (
                        <StatusPill tone="amber">Owe {formatPhp(sup.balanceOwed)}</StatusPill>
                      ) : undefined
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}
        </div>
      )}
    </PageStage>
  );
}
