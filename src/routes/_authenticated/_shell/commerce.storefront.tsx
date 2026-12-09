import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, CircleAlert, Globe2, ImageOff, Search, ShoppingBag } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBusiness } from "@/lib/business-context";
import { buildStorefrontPreviewItems } from "@/lib/commerce/storefront-preview";
import type {
  StorefrontPreviewProduct,
  StorefrontPreviewVariant,
} from "@/lib/commerce/storefront-preview";
import { db } from "@/lib/db";
import { formatCurrency } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/_shell/commerce/storefront")({
  head: () => ({
    meta: [
      { title: "Online Storefront | Daraven ERP" },
      {
        name: "description",
        content: "Preview active sellable products for a future Daraven storefront.",
      },
      { property: "og:title", content: "Online Storefront | Daraven ERP" },
      {
        property: "og:description",
        content: "Preview active sellable products for a future Daraven storefront.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StorefrontPage,
});

function StorefrontPage() {
  const { business, businessId, currency } = useBusiness();
  const [query, setQuery] = useState("");

  const catalogQuery = useQuery({
    queryKey: ["commerce-storefront-preview", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const [productsResult, variantsResult] = await Promise.all([
        db
          .from("products")
          .select("id,name,sku,unit,selling_price,status,is_sellable,has_variants,image_url")
          .eq("business_id", businessId)
          .order("name"),
        db
          .from("product_variants")
          .select("id,product_id,name,sku,selling_price,status")
          .eq("business_id", businessId),
      ]);

      if (productsResult.error) throw productsResult.error;
      if (variantsResult.error) throw variantsResult.error;

      return {
        products: (productsResult.data ?? []) as StorefrontPreviewProduct[],
        variants: (variantsResult.data ?? []) as StorefrontPreviewVariant[],
      };
    },
  });

  const previewItems = useMemo(
    () =>
      buildStorefrontPreviewItems(
        catalogQuery.data?.products ?? [],
        catalogQuery.data?.variants ?? [],
      ),
    [catalogQuery.data],
  );
  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return previewItems;
    return previewItems.filter((item) =>
      [item.title, item.sku, item.productName].some((value) =>
        value?.toLocaleLowerCase().includes(normalizedQuery),
      ),
    );
  }, [previewItems, query]);

  const checks = [
    {
      label: "Business identity",
      ready: Boolean(business?.name),
      detail: business?.name ? "Business name is available." : "Add a business name to continue.",
    },
    {
      label: "Active catalog",
      ready: previewItems.length > 0,
      detail: previewItems.length
        ? `${previewItems.length} active sellable item${previewItems.length === 1 ? "" : "s"} in preview.`
        : "No active sellable items are available for preview.",
    },
    {
      label: "Public storefront",
      ready: false,
      detail: "A public storefront and domain are not configured in this phase.",
    },
    {
      label: "Checkout",
      ready: false,
      detail: "Checkout and payment collection are not enabled from this page.",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Storefront"
        description="Preview the active catalog and check what is still needed before an online store can be published."
      />

      <section
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Storefront readiness"
      >
        {checks.map((check) => (
          <div key={check.label} className="surface-card min-w-0 p-4">
            <div className="flex items-center gap-2">
              {check.ready ? (
                <Check className="size-4 shrink-0 text-success" />
              ) : (
                <CircleAlert className="size-4 shrink-0 text-warning" />
              )}
              <h2 className="font-medium">{check.label}</h2>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{check.detail}</p>
          </div>
        ))}
      </section>

      <section className="surface-card flex min-w-0 flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          {business?.logo_url ? (
            <img
              src={String(business.logo_url)}
              alt={`${String(business.name ?? "Business")} logo`}
              className="size-14 shrink-0 rounded-lg border border-border object-contain p-1"
            />
          ) : (
            <div className="grid size-14 shrink-0 place-items-center rounded-lg border border-border bg-muted-surface">
              <Globe2 className="size-6 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words font-display text-xl font-semibold">
                {String(business?.name ?? "Your business")}
              </h2>
              <Badge variant="outline">Preview only</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              This view is not public and does not publish products, reserve stock, or accept
              payments.
            </p>
          </div>
        </div>
        <Button variant="outline" asChild className="shrink-0">
          <Link to="/products">
            <ShoppingBag />
            Manage products
          </Link>
        </Button>
      </section>

      <section className="space-y-4" aria-labelledby="storefront-catalog-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="storefront-catalog-heading" className="font-display text-xl font-semibold">
              Catalog preview
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Active sellable products only. Items with variants are shown by active variant SKU and
              price.
            </p>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search storefront preview"
              placeholder="Search item or SKU"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        {catalogQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            Catalog preview could not be loaded. No products or stock were changed.
          </p>
        )}
        {catalogQuery.isPending ? (
          <div className="surface-card p-6 text-sm text-muted-foreground">
            Loading active catalog…
          </div>
        ) : filteredItems.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredItems.map((item) => (
              <article key={item.key} className="surface-card min-w-0 overflow-hidden">
                <div className="grid aspect-[4/3] place-items-center overflow-hidden border-b border-border bg-muted-surface">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  ) : (
                    <ImageOff className="size-8 text-muted-foreground" />
                  )}
                </div>
                <div className="space-y-2 p-4">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words font-medium">{item.title}</h3>
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        {item.sku ? `SKU ${item.sku}` : "SKU not set"}
                      </p>
                    </div>
                    <p className="shrink-0 text-right font-semibold tabular-nums">
                      {formatCurrency(item.price, currency)}
                      <span className="block text-xs font-normal text-muted-foreground">
                        per {item.unit}
                      </span>
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : catalogQuery.isError ? null : previewItems.length ? (
          <div className="surface-card p-8 text-center">
            <Search className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-3 font-medium">No matching catalog items</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Try a different product name or SKU.
            </p>
          </div>
        ) : (
          <div className="surface-card p-8 text-center">
            <ShoppingBag className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-3 font-medium">No active catalog items to preview</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add or activate sellable products in the existing product workspace.
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link to="/products">Go to products</Link>
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
