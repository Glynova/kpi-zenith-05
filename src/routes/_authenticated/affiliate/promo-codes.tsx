import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Copy, Ticket } from "lucide-react";
import { toast } from "sonner";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";

export const Route = createFileRoute("/_authenticated/affiliate/promo-codes")({
  component: PartnerPromosPage,
});

function PartnerPromosPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="My promo codes">
      {(data) => {
        if (data.promoCodes.length === 0) {
          return (
            <PortalGuidanceCard
              icon={Ticket}
              title="No custom promo codes assigned yet"
              description="Your referral link already tracks every shop you introduce. When an administrator assigns dedicated promo codes to your partner account, they appear here."
              actionLabel="Copy my share link"
              onAction={() => navigate({ to: "/affiliate/link" })}
            />
          );
        }

        return (
          <GroupCard>
            {data.promoCodes.map((c) => {
              const offer =
                c.description ||
                (c.discount_type === "percentage"
                  ? `${c.discount_value}% off`
                  : `₱${Number(c.discount_value).toLocaleString("en-PH")} off`);
              return (
                <ListRow
                  key={c.id}
                  onClick={() => {
                    navigator.clipboard?.writeText(c.code);
                    toast.success(`Copied ${c.code}`);
                  }}
                  leading={
                    <IconTile tone="blue">
                      <Ticket className="size-5" />
                    </IconTile>
                  }
                  title={c.code}
                  subtitle={offer}
                  trailing={
                    <div className="flex items-center gap-2">
                      <StatusPill tone={c.active ? "green" : "slate"}>
                        {c.active ? "Active" : "Paused"}
                      </StatusPill>
                      <Copy className="size-4 text-primary" />
                    </div>
                  }
                />
              );
            })}
          </GroupCard>
        );
      }}
    </PartnerPortalView>
  );
}
