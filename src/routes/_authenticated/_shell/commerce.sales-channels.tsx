import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, CircleDashed, ExternalLink, Store } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/_shell/commerce/sales-channels")({
  head: () => ({
    meta: [
      { title: "Sales Channels - Daraven ERP" },
      { name: "description", content: "Connect and manage marketplace sales channels." },
    ],
  }),
  component: SalesChannelsPage,
});

const PROVIDERS = [
  { name: "Shopify", priority: "Pilot", status: "Credentials required" },
  { name: "TikTok Shop", priority: "Priority 1", status: "Partner approval required" },
  { name: "Shopee", priority: "Priority 1", status: "Partner approval required" },
  { name: "Lazada", priority: "Priority 1", status: "Partner approval required" },
];

function SalesChannelsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Channels"
        description="Unify marketplace products, stock, orders and fulfillment around one Daraven catalog."
        actions={
          <Button variant="outline" disabled>
            <ExternalLink className="size-4" />
            Connection setup pending
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((provider) => (
          <Card key={provider.name} className="surface-card">
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Store className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-base">{provider.name}</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">{provider.priority}</p>
                </div>
              </div>
              <Badge variant="secondary">
                <CircleDashed className="mr-1 size-3" />
                Not connected
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">{provider.status}</p>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-primary" />
                Daraven master catalog and inventory will remain the source of truth.
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
