import { createFileRoute } from "@tanstack/react-router";
import { Copy, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { GroupCard, IconTile, ListRow } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";

export const Route = createFileRoute("/_authenticated/affiliate/assets")({
  component: PartnerShareKitPage,
});

function PartnerShareKitPage() {
  return (
    <PartnerPortalView
      title="Share kit"
      subtitle="Tap any message to copy with your live referral link."
    >
      {(_, refUrl) => {
        const captions = [
          {
            title: "Facebook / Messenger post",
            text: `Run your store, cafe, or shop from your phone with Daraven. Start free: ${refUrl}`,
          },
          {
            title: "Short SMS invite",
            text: `Hi! Try Daraven for fast POS & stock tracking here: ${refUrl}`,
          },
        ];

        return (
          <GroupCard>
            {captions.map((c) => (
              <ListRow
                key={c.title}
                onClick={() => {
                  navigator.clipboard?.writeText(c.text);
                  toast.success("Copied caption!");
                }}
                leading={
                  <IconTile tone="green">
                    <MessageSquare className="size-5" />
                  </IconTile>
                }
                title={c.title}
                subtitle={c.text}
                trailing={<Copy className="size-4 text-primary" />}
              />
            ))}
          </GroupCard>
        );
      }}
    </PartnerPortalView>
  );
}
