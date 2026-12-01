import { createFileRoute } from "@tanstack/react-router";
import { PackageSearch, Truck } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/_shell/commerce/supplier-hub")({
  head: () => ({
    meta: [
      { title: "Supplier Hub - Daraven ERP" },
      { name: "description", content: "Source and fulfill products through connected suppliers." },
    ],
  }),
  component: SupplierHubPage,
});

function SupplierHubPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier Hub"
        description="Import supplier catalog variants, calculate landed cost and orchestrate dropship fulfillment."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="surface-card">
          <CardHeader className="flex-row items-center gap-3 space-y-0">
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Truck className="size-5" />
            </span>
            <div>
              <CardTitle className="text-base">CJdropshipping</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Recommended pilot supplier</p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Badge variant="secondary">API access required</Badge>
            <p className="text-sm text-muted-foreground">
              Catalog, inventory, pricing, ordering and tracking adapters remain external-service gated.
            </p>
          </CardContent>
        </Card>

        <Card className="surface-card">
          <CardHeader className="flex-row items-center gap-3 space-y-0">
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <PackageSearch className="size-5" />
            </span>
            <div>
              <CardTitle className="text-base">AliExpress</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Verification required</p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Badge variant="secondary">Blocked</Badge>
            <p className="text-sm text-muted-foreground">
              Daraven will not integrate deprecated dropshipping APIs until current access is confirmed.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
