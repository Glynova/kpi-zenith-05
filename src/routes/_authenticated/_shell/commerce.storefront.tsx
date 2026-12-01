import { createFileRoute } from "@tanstack/react-router";
import { Globe2, Palette, ShoppingBag } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/_shell/commerce/storefront")({
  head: () => ({
    meta: [
      { title: "Online Storefront - Daraven ERP" },
      { name: "description", content: "Configure the Daraven tenant storefront." },
    ],
  }),
  component: StorefrontPage,
});

function StorefrontPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Storefront"
        description="Publish one tenant catalog across a Daraven subdomain or a verified custom domain."
      />

      <div className="grid gap-4 md:grid-cols-3">
        {[
          { title: "Brand", icon: Palette, text: "Logo, colors, typography and shared navigation." },
          { title: "Catalog", icon: ShoppingBag, text: "Variants, collections, inventory and customer checkout." },
          { title: "Domain", icon: Globe2, text: "Daraven subdomain plus custom-domain verification." },
        ].map((item) => (
          <Card key={item.title} className="surface-card">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                <item.icon className="size-5" />
              </span>
              <CardTitle className="text-base">{item.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Badge variant="secondary">Foundation pending</Badge>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
