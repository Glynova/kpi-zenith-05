import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FileText, Package, Receipt, Search, ShoppingBag, Truck, Users } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/search")({
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === "string" ? search.q : undefined,
  }),
  component: GlobalSearchPage,
});

function GlobalSearchPage() {
  const { q: initialQ } = Route.useSearch();
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const [query, setQuery] = useState(initialQ ?? "");

  const term = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!term) {
      return {
        items: [],
        customers: [],
        suppliers: [],
        sales: [],
        invoices: [],
        purchaseOrders: [],
      };
    }
    return {
      items: state.items
        .filter(
          (i) =>
            i.name.toLowerCase().includes(term) ||
            i.category.toLowerCase().includes(term) ||
            (i.sku ?? "").toLowerCase().includes(term) ||
            (i.barcode ?? "").toLowerCase().includes(term),
        )
        .slice(0, 12),
      customers: state.customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(term) ||
            c.phone.toLowerCase().includes(term) ||
            c.email.toLowerCase().includes(term),
        )
        .slice(0, 8),
      suppliers: state.suppliers
        .filter(
          (s) =>
            s.name.toLowerCase().includes(term) ||
            s.contact.toLowerCase().includes(term) ||
            s.phone.toLowerCase().includes(term),
        )
        .slice(0, 8),
      sales: state.sales
        .filter(
          (s) =>
            s.receiptNo.toLowerCase().includes(term) || s.customerName.toLowerCase().includes(term),
        )
        .slice(0, 8),
      invoices: state.invoices
        .filter(
          (inv) =>
            inv.invoiceNumber.toLowerCase().includes(term) ||
            inv.customerName.toLowerCase().includes(term),
        )
        .slice(0, 8),
      purchaseOrders: state.purchaseOrders
        .filter(
          (po) =>
            po.poNumber.toLowerCase().includes(term) ||
            po.supplierName.toLowerCase().includes(term),
        )
        .slice(0, 8),
    };
  }, [term, state]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Search" backTo="/dashboard" />
        <ShopLoadingState label="Searching workspace..." />
      </PageStage>
    );
  }

  const totalHits =
    results.items.length +
    results.customers.length +
    results.suppliers.length +
    results.sales.length +
    results.invoices.length +
    results.purchaseOrders.length;

  return (
    <PageStage size="balanced">
      <BackHeader title="Search" backTo="/dashboard" />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search items, SKU, barcode, customers, receipts, or POs"
      />

      {!term ? (
        <GroupCard className="space-y-2 p-8 text-center">
          <Search className="mx-auto size-8 text-muted-foreground" />
          <h2 className="font-display text-base font-bold text-foreground">
            Search your whole shop
          </h2>
          <p className="text-sm text-muted-foreground">
            Type a product name, SKU, barcode, customer, supplier, receipt, or invoice number.
          </p>
        </GroupCard>
      ) : totalHits === 0 ? (
        <GroupCard className="space-y-2 p-8 text-center">
          <Search className="mx-auto size-8 text-muted-foreground" />
          <h2 className="font-display text-base font-bold text-foreground">
            No results for &ldquo;{query.trim()}&rdquo;
          </h2>
        </GroupCard>
      ) : (
        <div className="space-y-5">
          {results.items.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Items</h2>
              <GroupCard>
                {results.items.map((item) => (
                  <ListRow
                    key={item.id}
                    onClick={() =>
                      navigate({ to: "/products/$productId", params: { productId: item.id } })
                    }
                    leading={
                      <IconTile tone="blue">
                        <Package className="size-5" />
                      </IconTile>
                    }
                    title={item.name}
                    subtitle={`${item.category || "General"} · ${item.stock} ${item.sellBy}`}
                    trailing={<StatusPill tone="slate">{formatPhp(item.price)}</StatusPill>}
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {results.customers.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Customers</h2>
              <GroupCard>
                {results.customers.map((c) => (
                  <ListRow
                    key={c.id}
                    onClick={() => navigate({ to: "/customers" })}
                    leading={
                      <IconTile tone="green">
                        <Users className="size-5" />
                      </IconTile>
                    }
                    title={c.name}
                    subtitle={c.phone || c.email || "Customer"}
                    trailing={
                      c.balanceOwed > 0 ? (
                        <StatusPill tone="amber">Owes {formatPhp(c.balanceOwed)}</StatusPill>
                      ) : undefined
                    }
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {results.suppliers.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Suppliers</h2>
              <GroupCard>
                {results.suppliers.map((s) => (
                  <ListRow
                    key={s.id}
                    onClick={() => navigate({ to: "/suppliers" })}
                    leading={
                      <IconTile tone="amber">
                        <Truck className="size-5" />
                      </IconTile>
                    }
                    title={s.name}
                    subtitle={s.contact || s.phone || "Supplier"}
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {results.sales.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Sales</h2>
              <GroupCard>
                {results.sales.map((s) => (
                  <ListRow
                    key={s.id}
                    onClick={() => navigate({ to: "/sales" })}
                    leading={
                      <IconTile tone="blue">
                        <Receipt className="size-5" />
                      </IconTile>
                    }
                    title={`${s.receiptNo} · ${s.customerName}`}
                    subtitle={`${s.method} · ${s.timeLabel}`}
                    trailing={<StatusPill tone="green">{formatPhp(s.total)}</StatusPill>}
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {results.invoices.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Invoices</h2>
              <GroupCard>
                {results.invoices.map((inv) => (
                  <ListRow
                    key={inv.id}
                    onClick={() => navigate({ to: "/invoices" })}
                    leading={
                      <IconTile tone="violet">
                        <FileText className="size-5" />
                      </IconTile>
                    }
                    title={`${inv.invoiceNumber} · ${inv.customerName}`}
                    subtitle={`Due ${inv.dueDate}`}
                    trailing={<StatusPill tone="slate">{formatPhp(inv.amount)}</StatusPill>}
                    showChevron
                  />
                ))}
              </GroupCard>
            </div>
          )}

          {results.purchaseOrders.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-base font-bold text-foreground">Purchase orders</h2>
              <GroupCard>
                {results.purchaseOrders.map((po) => (
                  <ListRow
                    key={po.id}
                    onClick={() => navigate({ to: "/purchase-orders" })}
                    leading={
                      <IconTile tone="amber">
                        <ShoppingBag className="size-5" />
                      </IconTile>
                    }
                    title={`${po.poNumber} · ${po.supplierName}`}
                    subtitle={po.date}
                    trailing={<StatusPill tone="slate">{formatPhp(po.total)}</StatusPill>}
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
