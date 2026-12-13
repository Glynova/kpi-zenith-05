import { createFileRoute } from "@tanstack/react-router";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { ActionBar, GroupCard, PrimaryButton, QrCodeSvg, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";

export const Route = createFileRoute("/_authenticated/affiliate/link")({
  component: PartnerLinkPage,
});

function PartnerLinkPage() {
  return (
    <PartnerPortalView
      title="My share link"
      headerRight={(data) => (
        <StatusPill tone="blue">
          {data.clicks} click{data.clicks === 1 ? "" : "s"}
        </StatusPill>
      )}
    >
      {(data, refUrl) => (
        <div className="space-y-4">
          <GroupCard className="p-6 text-center sm:p-7">
            <div className="flex justify-center">
              <QrCodeSvg value={refUrl} size={180} />
            </div>
            <span className="mt-4 block break-all font-mono text-xs font-semibold text-primary dark:text-blue-400">
              {refUrl}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Code <span className="font-mono font-semibold">{data.partner.referral_code}</span> ·
              Scan QR or copy link to refer shops.
            </span>
          </GroupCard>
          <ActionBar>
            <PrimaryButton
              inline
              onClick={() => {
                navigator.clipboard?.writeText(refUrl);
                toast.success("Copied link!");
              }}
            >
              <Copy className="size-4" /> Copy link
            </PrimaryButton>
          </ActionBar>
        </div>
      )}
    </PartnerPortalView>
  );
}
