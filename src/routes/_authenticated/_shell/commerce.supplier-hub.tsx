import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CircleAlert, PackageCheck, Search, Truck } from "lucide-react";

import { EmptyState, PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { db } from "@/lib/db";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { useBusiness } from "@/lib/business-context";

type Supplier = {
  id: string;
  name: string;
  currency: string | null;
  status: string | null;
};

type Product = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  selling_price: number;
  status: string;
};

type SupplierOffer = {
  id: string;
  supplier_id: string;
  product_id: string;
  supplier_sku: string | null;
  supplier_product_name: string | null;
  unit_cost: number;
  currency: string | null;
  purchase_unit: string | null;
  last_purchase_price: number | null;
  last_purchase_date: string | null;
  lead_time_days: number;
  min_order_quantity: number;
  is_preferred: boolean;
  notes: string | null;
};

type CatalogEntry = {
  offer: SupplierOffer;
  supplier: Supplier | null;
  product: Product | null;
};

export const Route = createFileRoute("/_authenticated/_shell/commerce/supplier-hub")({
  head: () => ({
    meta: [
      { title: "Supplier Hub | Daraven ERP" },
      {
        name: "description",
        content: "Review supplier catalog links and prepare purchasing in Daraven ERP.",
      },
      { property: "og:title", content: "Supplier Hub | Daraven ERP" },
      {
        property: "og:description",
        content: "Review supplier catalog links and prepare purchasing in Daraven ERP.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SupplierHubPage,
});

function SupplierHubPage() {
  const { businessId, currency } = useBusiness();
  const [query, setQuery] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");

  const catalogQuery = useQuery({
    queryKey: ["commerce-supplier-hub", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const [supplierResult, offerResult, productResult] = await Promise.all([
        db
          .from("suppliers")
          .select("id,name,currency,status")
          .eq("business_id", businessId)
          .neq("status", "blocked")
          .order("name"),
        db
          .from("supplier_products")
          .select(
            "id,supplier_id,product_id,supplier_sku,supplier_product_name,unit_cost,currency,purchase_unit,last_purchase_price,last_purchase_date,lead_time_days,min_order_quantity,is_preferred,notes",
          )
          .eq("business_id", businessId)
          .eq("is_active", true)
          .order("updated_at", { ascending: false }),
        db
          .from("products")
          .select("id,name,sku,unit,selling_price,status")
          .eq("business_id", businessId),
      ]);

      if (supplierResult.error) throw supplierResult.error;
      if (offerResult.error) throw offerResult.error;
      if (productResult.error) throw productResult.error;

      const suppliers = (supplierResult.data ?? []) as Supplier[];
      const offers = (offerResult.data ?? []) as SupplierOffer[];
      const products = (productResult.data ?? []) as Product[];
      const suppliersById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
      const productsById = new Map(products.map((product) => [product.id, product]));

      return {
        suppliers,
        entries: offers.map((offer) => ({
          offer,
          supplier: suppliersById.get(offer.supplier_id) ?? null,
          product: productsById.get(offer.product_id) ?? null,
        })),
      };
    },
  });

  const suppliers = catalogQuery.data?.suppliers ?? [];
  const entries = catalogQuery.data?.entries ?? [];
  const preferredCount = entries.filter(({ offer }) => offer.is_preferred).length;
  const supplierOptions = useMemo(
    () =>
      suppliers.filter((supplier) => entries.some((entry) => entry.supplier?.id === supplier.id)),
    [entries, suppliers],
  );
  const visibleEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return entries.filter(({ offer, supplier, product }) => {
      const matchesSupplier = supplierFilter === "all" || supplier?.id === supplierFilter;
      const searchText = [
        supplier?.name,
        product?.name,
        product?.sku,
        offer.supplier_sku,
        offer.supplier_product_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      return matchesSupplier && (!normalizedQuery || searchText.includes(normalizedQuery));
    });
  }, [entries, query, supplierFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier Hub"
        description="Review your current supplier-to-item references and move into purchasing. External sourcing connections are not active yet."
        actions={
          <Button asChild>
            <Link to="/purchase-orders">
              <PackageCheck />
              Open purchase orders
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Suppliers"
          value={String(suppliers.length)}
          sub="Available in this business"
          icon={Truck}
        />
        <StatCard
          label="Active catalog links"
          value={String(entries.length)}
          sub="Existing supplier product records"
          icon={PackageCheck}
        />
        <StatCard
          label="Preferred offers"
          value={String(preferredCount)}
          sub="Marked preferred in the supplier catalog"
          icon={CircleAlert}
        />
      </div>

      <section className="space-y-4" aria-label="Supplier catalog">
        <div className="page-toolbar flex w-full flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search supplier, item or SKU"
              aria-label="Search supplier catalog"
              className="pl-9"
            />
          </div>
          <Select value={supplierFilter} onValueChange={setSupplierFilter}>
            <SelectTrigger aria-label="Filter by supplier" className="w-full sm:w-56">
              <SelectValue placeholder="All suppliers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All suppliers</SelectItem>
              {supplierOptions.map((supplier) => (
                <SelectItem key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {catalogQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            Supplier catalog could not be loaded. Your existing supplier records were not changed.
          </p>
        )}

        {catalogQuery.isPending ? (
          <div className="surface-card p-6 text-sm text-muted-foreground">
            Loading supplier catalog…
          </div>
        ) : visibleEntries.length ? (
          <div className="grid gap-3">
            {visibleEntries.map(({ offer, supplier, product }) => {
              const offerCurrency = offer.currency || supplier?.currency || currency;
              const itemUnit = product?.unit || offer.purchase_unit || "unit";
              return (
                <article key={offer.id} className="surface-card min-w-0 p-4 sm:p-5">
                  <div className="grid gap-4 md:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_auto] md:items-center">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words font-medium">
                          {offer.supplier_product_name || product?.name || "Unlinked supplier item"}
                        </h2>
                        {offer.is_preferred && <Badge variant="secondary">Preferred</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {supplier?.name ?? "Supplier record unavailable"}
                        {offer.supplier_sku ? ` · Supplier SKU ${offer.supplier_sku}` : ""}
                      </p>
                      <p className="text-sm">
                        ERP item: {product?.name ?? "No matching item"}
                        {product?.sku ? ` · ${product.sku}` : ""}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground">Supplier cost</p>
                        <p className="mt-1 font-medium tabular-nums">
                          {formatCurrency(offer.unit_cost, offerCurrency)} /{" "}
                          {offer.purchase_unit || itemUnit}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Lead time · minimum</p>
                        <p className="mt-1 font-medium">
                          {formatNumber(offer.lead_time_days)} days ·{" "}
                          {formatNumber(offer.min_order_quantity)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Last purchase</p>
                        <p className="mt-1 font-medium">
                          {offer.last_purchase_price == null
                            ? "No recorded price"
                            : formatCurrency(offer.last_purchase_price, offerCurrency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Purchase date</p>
                        <p className="mt-1 font-medium">{formatDate(offer.last_purchase_date)}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 md:justify-end">
                      {product && (
                        <Button variant="outline" size="sm" asChild>
                          <Link to="/products/$productId" params={{ productId: product.id }}>
                            Open item <ArrowUpRight />
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                  {offer.notes && (
                    <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
                      {offer.notes}
                    </p>
                  )}
                  {product?.status !== "active" && product && (
                    <p className="mt-2 text-xs text-warning">
                      This linked item is not currently active.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        ) : catalogQuery.isError ? null : entries.length ? (
          <EmptyState
            title="No matching supplier items"
            description="Try another search or supplier filter."
          />
        ) : (
          <EmptyState
            title="No supplier catalog links yet"
            description="Supplier product links you already maintain for purchasing will appear here. This screen does not create supplier or catalog records."
            action={
              <Button asChild variant="outline">
                <Link to="/purchase-orders">Open purchase orders</Link>
              </Button>
            }
          />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="supplier-provider-status">
        <h2 id="supplier-provider-status" className="font-display text-lg font-semibold">
          External supplier access
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="surface-card flex min-w-0 items-start gap-3 p-4">
            <Truck className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">CJdropshipping</h3>
                <Badge variant="outline">Not connected</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                API access and sandbox confirmation are still required. No account, order, or API
                request is configured here.
              </p>
            </div>
          </div>
          <div className="surface-card flex min-w-0 items-start gap-3 p-4">
            <CircleAlert className="mt-0.5 size-5 shrink-0 text-warning" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">AliExpress</h3>
                <Badge variant="outline">Access unverified</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Integration remains blocked until current seller API access and permitted use are
                confirmed.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
