import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Link2,
  Package,
  RefreshCw,
  Settings2,
  Store,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";

import { OnlineSellingComingSoon } from "@/components/online-selling-coming-soon";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useBusiness } from "@/lib/business-context";
import { ONLINE_SELLING_ENABLED } from "@/lib/commerce/availability";
import { db, type Row } from "@/lib/db";
import { listingTargetIsValid, publishableQty } from "@/lib/commerce/core";
import { ACTIVE_WAREHOUSE_FILTER } from "@/lib/stock-counts";
import {
  assertActiveBusinessSubscription,
  useWorkspaceWriteAccess,
} from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/commerce/sales-channels")({
  head: () => ({
    meta: ONLINE_SELLING_ENABLED
      ? [
          { title: "Sales Channels & Product Mapping | Daraven ERP" },
          {
            name: "description",
            content:
              "Manage marketplace stores, match external variants to Daraven SKUs, and set warehouse stock buffers.",
          },
          { property: "og:title", content: "Sales Channels & Product Mapping | Daraven ERP" },
          {
            property: "og:description",
            content:
              "Manage marketplace stores, match external variants to Daraven SKUs, and set warehouse stock buffers.",
          },
          { property: "og:type", content: "website" },
          { name: "twitter:card", content: "summary" },
        ]
      : [
          { title: "Online Selling — Coming Soon | Daraven ERP" },
          {
            name: "description",
            content:
              "Online selling and marketplace channel connections are temporarily paused while preparing launch.",
          },
        ],
  }),
  component: SalesChannelsPage,
});

const PROVIDERS = [
  { id: "shopify", name: "Shopify", detail: "Pilot channel" },
  { id: "tiktok_shop", name: "TikTok Shop", detail: "Partner approval required" },
  { id: "shopee", name: "Shopee", detail: "Partner approval required" },
  { id: "lazada", name: "Lazada", detail: "Partner approval required" },
] as const;

type WorkspaceData = {
  connections: Row[];
  listings: Row[];
  allocations: Row[];
  products: Row[];
  variants: Row[];
  warehouses: Row[];
  balances: Row[];
  reservations: Row[];
};

function missingCommerceSchema(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const record = error as Record<string, unknown>;
  const code = String(record.code ?? "");
  const message = String(record.message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /commerce_(connections|listings|allocations)/i.test(message)
  );
}

function statusLabel(status: unknown) {
  const normalized = String(status ?? "pending");
  if (normalized === "active") return "Active";
  if (normalized === "error") return "Needs attention";
  if (normalized === "revoked") return "Revoked";
  if (normalized === "mapped") return "Mapped";
  if (normalized === "paused") return "Paused";
  return "Pending";
}

function SalesChannelsPage() {
  if (!ONLINE_SELLING_ENABLED) {
    return <OnlineSellingComingSoon />;
  }
  return <SalesChannelsWorkspace />;
}

function SalesChannelsWorkspace() {
  const { businessId, isAdmin } = useBusiness();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const canEditChannels = isAdmin && !isReadOnly;
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("channels");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [mappingOpen, setMappingOpen] = useState(false);
  const [mappingListingId, setMappingListingId] = useState("");
  const [targetProductId, setTargetProductId] = useState("");
  const [targetVariantId, setTargetVariantId] = useState("");
  const [allocationOpen, setAllocationOpen] = useState(false);
  const [allocationListingId, setAllocationListingId] = useState("");
  const [allocationWarehouseId, setAllocationWarehouseId] = useState("");
  const [allocationId, setAllocationId] = useState("");
  const [bufferQty, setBufferQty] = useState("0");
  const [maxPublishEnabled, setMaxPublishEnabled] = useState(false);
  const [maxPublishQty, setMaxPublishQty] = useState("");
  const [allocationMode, setAllocationMode] = useState("share");

  const query = useQuery({
    queryKey: ["commerce-sales-channels", businessId],
    enabled: !!businessId,
    queryFn: async (): Promise<WorkspaceData> => {
      if (!businessId) throw new Error("Choose a business to view sales channels.");
      const [
        connections,
        listings,
        allocations,
        products,
        variants,
        warehouses,
        balances,
        reservations,
      ] = await Promise.all([
        db
          .from("commerce_connections")
          .select("id,business_id,provider,external_store_id,display_name,status,created_at")
          .eq("business_id", businessId),
        db
          .from("commerce_listings")
          .select(
            "id,business_id,connection_id,external_product_id,external_variant_id,external_sku,product_id,variant_id,status,created_at",
          )
          .eq("business_id", businessId),
        db
          .from("commerce_allocations")
          .select("id,business_id,listing_id,warehouse_id,buffer_qty,max_publish_qty,mode")
          .eq("business_id", businessId),
        db
          .from("products")
          .select("id,name,sku,stock,status,is_sellable")
          .eq("business_id", businessId),
        db
          .from("product_variants")
          .select("id,product_id,name,sku,stock,status")
          .eq("business_id", businessId),
        db
          .from("warehouses")
          .select("id,name,is_default")
          .eq("business_id", businessId)
          .or(ACTIVE_WAREHOUSE_FILTER)
          .order("is_default", { ascending: false })
          .order("created_at"),
        db
          .from("inventory_balances")
          .select("product_id,variant_id,warehouse_id,quantity")
          .eq("business_id", businessId),
        db
          .from("inventory_reservations")
          .select("product_id,variant_id,warehouse_id,quantity,status")
          .eq("business_id", businessId)
          .eq("status", "active"),
      ]);
      const failed = [
        connections,
        listings,
        allocations,
        products,
        variants,
        warehouses,
        balances,
        reservations,
      ].find((result) => result.error);
      if (failed?.error) throw failed.error;
      return {
        connections: (connections.data ?? []) as Row[],
        listings: (listings.data ?? []) as Row[],
        allocations: (allocations.data ?? []) as Row[],
        products: (products.data ?? []) as Row[],
        variants: (variants.data ?? []) as Row[],
        warehouses: (warehouses.data ?? []) as Row[],
        balances: (balances.data ?? []) as Row[],
        reservations: (reservations.data ?? []) as Row[],
      };
    },
  });

  const saveMapping = useMutation({
    mutationFn: async () => {
      if (!businessId || !mappingListingId || !targetProductId)
        throw new Error("Choose a Daraven product.");
      await assertActiveBusinessSubscription(businessId);
      const targetVariants = (query.data?.variants ?? []).filter(
        (variant) =>
          variant.product_id === targetProductId && String(variant.status) !== "archived",
      );
      if (!listingTargetIsValid(targetVariants.length > 0, targetVariantId || null)) {
        throw new Error("This product has variants. Choose the exact variant to map.");
      }
      const { error } = await db
        .from("commerce_listings")
        .update({
          product_id: targetProductId,
          variant_id: targetVariantId || null,
          status: "mapped",
        })
        .eq("id", mappingListingId)
        .eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Product mapping saved.");
      setMappingOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["commerce-sales-channels", businessId] });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not save product mapping."),
  });

  const updateListingStatus = useMutation({
    mutationFn: async ({
      listingId,
      status,
    }: {
      listingId: string;
      status: "paused" | "unmapped";
    }) => {
      if (!businessId) throw new Error("Choose a business first.");
      await assertActiveBusinessSubscription(businessId);
      const values =
        status === "unmapped" ? { status, product_id: null, variant_id: null } : { status };
      const { error } = await db
        .from("commerce_listings")
        .update(values)
        .eq("id", listingId)
        .eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Listing status updated.");
      await queryClient.invalidateQueries({ queryKey: ["commerce-sales-channels", businessId] });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not update listing."),
  });

  const saveAllocation = useMutation({
    mutationFn: async () => {
      if (!businessId || !allocationListingId || !allocationWarehouseId) {
        throw new Error("Choose a listing and warehouse.");
      }
      await assertActiveBusinessSubscription(businessId);
      const buffer = Number(bufferQty);
      const cap = Number(maxPublishQty);
      if (!Number.isFinite(buffer) || buffer < 0)
        throw new Error("Stock buffer must be zero or more.");
      if (maxPublishEnabled && (!Number.isFinite(cap) || cap < 0)) {
        throw new Error("Maximum publish quantity must be zero or more.");
      }
      if (allocationMode === "fixed" && !maxPublishEnabled) {
        throw new Error("Fixed allocation requires a maximum quantity.");
      }
      const values = {
        business_id: businessId,
        listing_id: allocationListingId,
        warehouse_id: allocationWarehouseId,
        buffer_qty: buffer,
        max_publish_qty: maxPublishEnabled ? cap : null,
        mode: allocationMode,
      };
      const { error } = await db
        .from("commerce_allocations")
        .upsert(values, { onConflict: "listing_id,warehouse_id" });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Warehouse allocation saved.");
      setAllocationOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["commerce-sales-channels", businessId] });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not save allocation."),
  });

  const data = query.data;
  const productById = useMemo(
    () => new Map((data?.products ?? []).map((product) => [String(product.id), product])),
    [data?.products],
  );
  const variantById = useMemo(
    () => new Map((data?.variants ?? []).map((variant) => [String(variant.id), variant])),
    [data?.variants],
  );
  const connectionById = useMemo(
    () =>
      new Map((data?.connections ?? []).map((connection) => [String(connection.id), connection])),
    [data?.connections],
  );
  const warehouseById = useMemo(
    () => new Map((data?.warehouses ?? []).map((warehouse) => [String(warehouse.id), warehouse])),
    [data?.warehouses],
  );
  const activeVariants = useMemo(
    () =>
      (data?.variants ?? []).filter(
        (variant) =>
          variant.product_id === targetProductId && String(variant.status) !== "archived",
      ),
    [data?.variants, targetProductId],
  );
  const visibleListings = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.listings ?? []).filter((listing) => {
      if (filter !== "all" && listing.status !== filter) return false;
      if (!term) return true;
      const product = productById.get(String(listing.product_id));
      const variant = variantById.get(String(listing.variant_id));
      const connection = connectionById.get(String(listing.connection_id));
      return [
        listing.external_sku,
        listing.external_variant_id,
        listing.external_product_id,
        product?.name,
        product?.sku,
        variant?.name,
        variant?.sku,
        connection?.display_name,
        connection?.provider,
      ].some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(term),
      );
    });
  }, [data?.listings, filter, search, productById, variantById, connectionById]);

  function openMapping(listing: Row) {
    setMappingListingId(String(listing.id));
    setTargetProductId(String(listing.product_id ?? ""));
    setTargetVariantId(String(listing.variant_id ?? ""));
    setMappingOpen(true);
  }

  function openAllocation(listing: Row, allocation?: Row) {
    const primaryWarehouseId = data?.warehouses?.[0]?.id ? String(data.warehouses[0].id) : "";
    setAllocationListingId(String(listing.id));
    setAllocationWarehouseId(String(allocation?.warehouse_id ?? primaryWarehouseId));
    setAllocationId(String(allocation?.id ?? ""));
    setBufferQty(String(allocation?.buffer_qty ?? 0));
    setMaxPublishEnabled(allocation?.max_publish_qty != null);
    setMaxPublishQty(allocation?.max_publish_qty == null ? "" : String(allocation.max_publish_qty));
    setAllocationMode(String(allocation?.mode ?? "share"));
    setAllocationOpen(true);
  }

  const schemaMissing = missingCommerceSchema(query.error);
  const mappedCount = (data?.listings ?? []).filter(
    (listing) => listing.status === "mapped",
  ).length;
  const needsMappingCount = (data?.listings ?? []).filter(
    (listing) => listing.status === "unmapped",
  ).length;
  const connectedCount = (data?.connections ?? []).filter(
    (connection) => connection.status === "active",
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Channels"
        actions={
          <Button
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching || !businessId}
            aria-label="Refresh sales channel data"
          >
            <RefreshCw className={`size-4 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {schemaMissing && (
        <div
          className="flex gap-3 border border-warning/30 bg-warning/10 p-4 text-sm"
          role="status"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <span className="block font-medium">Commerce setup is awaiting database review</span>
            <span className="mt-1 block text-muted-foreground">
              Store and listing records are pending commerce schema activation. No connections or
              stock changes were made.
            </span>
          </div>
        </div>
      )}
      {query.error && !schemaMissing && (
        <div
          className="flex gap-3 border border-destructive/30 bg-destructive/10 p-4 text-sm"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>Sales channel data could not be loaded. Check access and try Refresh.</span>
        </div>
      )}
      {!businessId && (
        <div className="border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          Select a business to manage its sales channels.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Connected stores" value={String(connectedCount)} icon={Store} />
        <Metric label="Mapped listings" value={String(mappedCount)} icon={Link2} />
        <Metric label="Need SKU mapping" value={String(needsMappingCount)} icon={Package} />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="channels">Channels</TabsTrigger>
          <TabsTrigger value="mappings">Product mapping</TabsTrigger>
          <TabsTrigger value="allocations">Stock allocation</TabsTrigger>
        </TabsList>

        <TabsContent value="channels" className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-lg font-semibold">Marketplace stores</h2>
            {!isAdmin && <Badge variant="secondary">View only</Badge>}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {PROVIDERS.map((provider) => {
              const stores = (data?.connections ?? []).filter(
                (connection) => connection.provider === provider.id,
              );
              return (
                <Card key={provider.id} className="surface-card">
                  <CardHeader className="flex-row items-start justify-between space-y-0">
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                        <Store className="size-5" />
                      </span>
                      <div>
                        <CardTitle className="text-base">{provider.name}</CardTitle>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {provider.detail}
                        </span>
                      </div>
                    </div>
                    <Badge
                      variant={
                        stores.some((store) => store.status === "active") ? "default" : "secondary"
                      }
                    >
                      {stores.some((store) => store.status === "active") ? (
                        <CheckCircle2 className="mr-1 size-3" />
                      ) : (
                        <CircleDashed className="mr-1 size-3" />
                      )}
                      {stores.some((store) => store.status === "active")
                        ? "Connected"
                        : "Not connected"}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {stores.length > 0 ? (
                      <div className="space-y-2">
                        {stores.map((store) => (
                          <div
                            key={String(store.id)}
                            className="flex min-w-0 items-center justify-between gap-3 border-t border-border pt-3 text-sm"
                          >
                            <div className="min-w-0">
                              <span className="block truncate font-medium">
                                {String(store.display_name || store.external_store_id)}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {String(store.external_store_id)}
                              </span>
                            </div>
                            <Badge variant="outline">{statusLabel(store.status)}</Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="block text-sm text-muted-foreground">
                        No store has been connected.
                      </span>
                    )}
                    <Button
                      variant="outline"
                      className="w-full"
                      disabled
                      title="Provider authorization is not implemented yet"
                    >
                      <ArrowUpRight className="size-4" />
                      Authorization setup pending
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="mappings" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-lg font-semibold">External listings</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search SKU or listing"
                className="sm:w-56"
                aria-label="Search external listings"
              />
              <Select value={filter} onValueChange={setFilter}>
                <SelectTrigger className="sm:w-40">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="unmapped">Needs mapping</SelectItem>
                  <SelectItem value="mapped">Mapped</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="surface-card overflow-hidden">
            {query.isLoading ? (
              <div className="p-6 text-sm text-muted-foreground">Loading product listings…</div>
            ) : visibleListings.length === 0 ? (
              <div className="p-8 text-center">
                <Package className="mx-auto size-8 text-muted-foreground" />
                <h3 className="mt-3 font-medium">No external listings to map</h3>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Channel listing</TableHead>
                    <TableHead>Daraven product</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleListings.map((listing) => {
                    const product = productById.get(String(listing.product_id));
                    const variant = variantById.get(String(listing.variant_id));
                    const connection = connectionById.get(String(listing.connection_id));
                    return (
                      <TableRow key={String(listing.id)}>
                        <TableCell className="min-w-52">
                          <span className="block font-medium">
                            {String(listing.external_sku || listing.external_variant_id)}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {String(connection?.display_name || connection?.provider || "Channel")}{" "}
                            · {String(listing.external_product_id)}
                          </span>
                        </TableCell>
                        <TableCell className="min-w-48">
                          {product ? (
                            <>
                              <span className="block font-medium">{String(product.name)}</span>
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {variant
                                  ? `${String(variant.name)} · ${String(variant.sku || "No SKU")}`
                                  : String(product.sku || "No SKU")}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Not mapped</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={listing.status === "mapped" ? "default" : "secondary"}>
                            {statusLabel(listing.status)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-2">
                            {isAdmin && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openMapping(listing)}
                                disabled={!data || !canEditChannels}
                                title={isReadOnly ? "Renew in Billing to edit mappings" : undefined}
                              >
                                <Settings2 className="size-4" />
                                Map SKU
                              </Button>
                            )}
                            {isAdmin && listing.status === "mapped" && (
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={!canEditChannels}
                                onClick={() =>
                                  updateListingStatus.mutate({
                                    listingId: String(listing.id),
                                    status: "paused",
                                  })
                                }
                                aria-label="Pause mapping"
                                title={
                                  isReadOnly ? "Renew in Billing to pause mapping" : "Pause mapping"
                                }
                              >
                                <CircleDashed className="size-4" />
                              </Button>
                            )}
                            {isAdmin && listing.status === "paused" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!canEditChannels}
                                title={isReadOnly ? "Renew in Billing to edit mapping" : undefined}
                                onClick={() => openMapping(listing)}
                              >
                                Edit mapping
                              </Button>
                            )}
                            {isAdmin && listing.status !== "unmapped" && (
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={!canEditChannels}
                                onClick={() =>
                                  updateListingStatus.mutate({
                                    listingId: String(listing.id),
                                    status: "unmapped",
                                  })
                                }
                                aria-label="Remove product mapping"
                                title={
                                  isReadOnly
                                    ? "Renew in Billing to remove mapping"
                                    : "Remove product mapping"
                                }
                              >
                                <Unlink className="size-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
          {!isAdmin && (
            <span className="block text-xs text-muted-foreground">
              Only business owners and administrators can change product mappings.
            </span>
          )}
        </TabsContent>

        <TabsContent value="allocations" className="space-y-4">
          <h2 className="text-lg font-semibold">Warehouse stock allocation</h2>
          <div className="surface-card overflow-hidden">
            {(() => {
              const mapped = (data?.listings ?? []).filter(
                (listing) => listing.status === "mapped" && listing.product_id,
              );
              const rows = mapped.flatMap<{ listing: Row; allocation: Row | null }>((listing) => {
                const allocations = (data?.allocations ?? []).filter(
                  (allocation) => allocation.listing_id === listing.id,
                );
                return allocations.length
                  ? allocations.map((allocation) => ({ listing, allocation }))
                  : [{ listing, allocation: null }];
              });
              if (!rows.length) {
                return (
                  <div className="p-8 text-center">
                    <Package className="mx-auto size-8 text-muted-foreground" />
                    <h3 className="mt-3 font-medium">Map a listing before setting a warehouse</h3>
                  </div>
                );
              }
              return (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Channel SKU</TableHead>
                      <TableHead>Daraven item</TableHead>
                      <TableHead>Warehouse</TableHead>
                      <TableHead>Buffer / cap</TableHead>
                      <TableHead>Eligible qty. preview</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map(({ listing, allocation }) => {
                      const product = productById.get(String(listing.product_id));
                      const variant = variantById.get(String(listing.variant_id));
                      const warehouseId = String(allocation?.warehouse_id ?? "");
                      const balances = (data?.balances ?? []).filter(
                        (balance) =>
                          balance.product_id === listing.product_id &&
                          balance.variant_id === (listing.variant_id ?? null) &&
                          balance.warehouse_id === warehouseId,
                      );
                      const onHand = balances.reduce(
                        (sum, balance) => sum + Number(balance.quantity ?? 0),
                        0,
                      );
                      const reserved = (data?.reservations ?? [])
                        .filter(
                          (reservation) =>
                            reservation.product_id === listing.product_id &&
                            reservation.variant_id === (listing.variant_id ?? null) &&
                            reservation.warehouse_id === warehouseId,
                        )
                        .reduce((sum, reservation) => sum + Number(reservation.quantity ?? 0), 0);
                      const preview = allocation
                        ? publishableQty(
                            onHand,
                            reserved,
                            Number(allocation.buffer_qty ?? 0),
                            allocation.max_publish_qty == null
                              ? null
                              : Number(allocation.max_publish_qty),
                          )
                        : null;
                      return (
                        <TableRow key={`${String(listing.id)}-${String(allocation?.id ?? "none")}`}>
                          <TableCell>
                            <span className="font-medium">
                              {String(listing.external_sku || listing.external_variant_id)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {product
                              ? `${String(product.name)}${variant ? ` · ${String(variant.name)}` : ""}`
                              : "—"}
                          </TableCell>
                          <TableCell>
                            {allocation ? (
                              String(
                                warehouseById.get(String(allocation.warehouse_id))?.name ??
                                  "Unknown warehouse",
                              )
                            ) : (
                              <span className="text-muted-foreground">Not set</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {allocation
                              ? `${String(allocation.buffer_qty)} buffer${allocation.max_publish_qty == null ? " · no cap" : ` · cap ${String(allocation.max_publish_qty)}`}`
                              : "—"}
                          </TableCell>
                          <TableCell>
                            {preview == null ? (
                              "—"
                            ) : (
                              <span className="tabular-nums">{preview}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {isAdmin && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!canEditChannels}
                                title={
                                  isReadOnly ? "Renew in Billing to edit allocations" : undefined
                                }
                                onClick={() => openAllocation(listing, allocation ?? undefined)}
                              >
                                <Settings2 className="size-4" />
                                {allocation ? "Edit" : "Set allocation"}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              );
            })()}
          </div>
          {!isAdmin && (
            <span className="block text-xs text-muted-foreground">
              Only business owners and administrators can change stock allocations.
            </span>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={mappingOpen} onOpenChange={setMappingOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Map channel listing</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mapping-product">Daraven product</Label>
              <Select
                value={targetProductId}
                onValueChange={(value) => {
                  setTargetProductId(value);
                  setTargetVariantId("");
                }}
              >
                <SelectTrigger id="mapping-product">
                  <SelectValue placeholder="Select a product" />
                </SelectTrigger>
                <SelectContent>
                  {(data?.products ?? [])
                    .filter(
                      (product) => product.status === "active" && product.is_sellable !== false,
                    )
                    .map((product) => (
                      <SelectItem key={String(product.id)} value={String(product.id)}>
                        {String(product.name)}
                        {product.sku ? ` · ${String(product.sku)}` : ""}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {targetProductId && activeVariants.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="mapping-variant">Sellable variant</Label>
                <Select value={targetVariantId} onValueChange={setTargetVariantId}>
                  <SelectTrigger id="mapping-variant">
                    <SelectValue placeholder="Select exact variant" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeVariants.map((variant) => (
                      <SelectItem key={String(variant.id)} value={String(variant.id)}>
                        {String(variant.name)}
                        {variant.sku ? ` · ${String(variant.sku)}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMappingOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveMapping.mutate()}
              disabled={
                !targetProductId ||
                (activeVariants.length > 0 && !targetVariantId) ||
                saveMapping.isPending
              }
            >
              {saveMapping.isPending ? "Saving…" : "Save mapping"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={allocationOpen} onOpenChange={setAllocationOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {allocationId ? "Edit stock allocation" : "Set stock allocation"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="allocation-listing">Mapped listing</Label>
              <Select
                value={allocationListingId}
                onValueChange={setAllocationListingId}
                disabled={!!allocationId}
              >
                <SelectTrigger id="allocation-listing">
                  <SelectValue placeholder="Choose a listing" />
                </SelectTrigger>
                <SelectContent>
                  {(data?.listings ?? [])
                    .filter((listing) => listing.status === "mapped")
                    .map((listing) => (
                      <SelectItem key={String(listing.id)} value={String(listing.id)}>
                        {String(listing.external_sku || listing.external_variant_id)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="allocation-warehouse">Location</Label>
              {(data?.warehouses ?? []).length <= 1 ? (
                <div
                  id="allocation-warehouse"
                  className="flex h-10 items-center rounded-md border border-border bg-muted/40 px-3 text-sm text-foreground"
                >
                  {String(
                    warehouseById.get(allocationWarehouseId)?.name ??
                      data?.warehouses?.[0]?.name ??
                      "Primary store",
                  )}
                </div>
              ) : (
                <Select
                  value={allocationWarehouseId}
                  onValueChange={setAllocationWarehouseId}
                  disabled={!!allocationId}
                >
                  <SelectTrigger id="allocation-warehouse">
                    <SelectValue placeholder="Choose a location" />
                  </SelectTrigger>
                  <SelectContent>
                    {(data?.warehouses ?? []).map((warehouse) => (
                      <SelectItem key={String(warehouse.id)} value={String(warehouse.id)}>
                        {String(warehouse.name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="allocation-buffer">Safety buffer</Label>
                <Input
                  id="allocation-buffer"
                  type="number"
                  min="0"
                  step="1"
                  value={bufferQty}
                  onChange={(event) => setBufferQty(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="allocation-mode">Allocation mode</Label>
                <Select value={allocationMode} onValueChange={setAllocationMode}>
                  <SelectTrigger id="allocation-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="share">Share available stock</SelectItem>
                    <SelectItem value="fixed">Fixed channel cap</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={maxPublishEnabled}
                onChange={(event) => setMaxPublishEnabled(event.target.checked)}
                className="size-4 accent-primary"
              />
              Limit quantity available to this channel
            </label>
            {maxPublishEnabled && (
              <div className="space-y-2">
                <Label htmlFor="allocation-cap">Maximum publish quantity</Label>
                <Input
                  id="allocation-cap"
                  type="number"
                  min="0"
                  step="1"
                  value={maxPublishQty}
                  onChange={(event) => setMaxPublishQty(event.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAllocationOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveAllocation.mutate()}
              disabled={
                !allocationListingId ||
                !allocationWarehouseId ||
                saveAllocation.isPending ||
                (allocationMode === "fixed" && !maxPublishEnabled)
              }
            >
              {saveAllocation.isPending ? "Saving…" : "Save allocation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Store;
}) {
  return (
    <Card className="surface-card">
      <CardContent className="flex items-center gap-3 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
        <dl className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}
