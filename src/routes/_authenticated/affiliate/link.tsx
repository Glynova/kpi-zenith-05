import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { ActionBar, GroupCard, PrimaryButton, QrCodeSvg, StatusPill } from "@/components/shop-ui";
import {
  PartnerPortalView,
  buildPartnerReferralUrl,
  type PartnerDashboardData,
} from "@/components/partner-portal-guard";
import {
  deriveBaseReferralSlug,
  sanitizeReferralSlugDraft,
  validateReferralSlug,
} from "@/lib/affiliate-slug";
import { updatePartnerReferralSlug } from "@/lib/affiliate.functions";

export const Route = createFileRoute("/_authenticated/affiliate/link")({
  component: PartnerLinkPage,
});

function PartnerLinkContent({ data, refUrl }: { data: PartnerDashboardData; refUrl: string }) {
  const queryClient = useQueryClient();
  const savedSlug =
    typeof data.partner.referral_slug === "string" && data.partner.referral_slug.trim()
      ? data.partner.referral_slug.trim().toLowerCase()
      : deriveBaseReferralSlug(
          String(data.partner.display_name ?? ""),
          String(data.partner.referral_code ?? ""),
        );

  const [slugDraft, setSlugDraft] = useState(savedSlug);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    setSlugDraft(savedSlug);
  }, [savedSlug]);

  const validation = validateReferralSlug(slugDraft);
  const cleanCurrent =
    typeof data.partner.referral_slug === "string" ? data.partner.referral_slug.toLowerCase() : "";
  const isDirty = validation.ok ? validation.slug !== cleanCurrent : slugDraft !== cleanCurrent;
  const previewUrl = validation.ok
    ? buildPartnerReferralUrl({
        referralSlug: validation.slug,
        referralCode: String(data.partner.referral_code),
      })
    : refUrl;

  async function handleSaveUsername(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    if (!validation.ok) {
      setServerError(validation.error);
      return;
    }
    setSaving(true);
    try {
      await updatePartnerReferralSlug({ data: { slug: validation.slug } });
      await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
      toast.success("Referral username updated!");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not update username.";
      setServerError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <GroupCard className="p-6 text-center sm:p-7">
        <div className="flex justify-center">
          <QrCodeSvg value={refUrl} size={180} />
        </div>
        <span className="mt-4 block break-all font-mono text-xs font-semibold text-primary dark:text-blue-400">
          {refUrl}
        </span>
        <span className="mt-1.5 block text-xs text-muted-foreground">
          Backup code <span className="font-mono font-semibold">{data.partner.referral_code}</span>{" "}
          · Previously shared <span className="font-mono">/r/{data.partner.referral_code}</span>{" "}
          links keep working automatically.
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

      <form onSubmit={handleSaveUsername}>
        <GroupCard className="space-y-3 p-5 sm:p-6">
          <div>
            <h2 className="text-sm font-bold text-foreground">Customize referral username</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Choose the handle people see after <span className="font-mono">daraven.com/</span>.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-border bg-input-bg focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
              <span className="shrink-0 border-r border-border bg-muted/50 px-3 py-3 font-mono text-xs font-semibold text-muted-foreground">
                daraven.com/
              </span>
              <input
                type="text"
                value={slugDraft}
                onChange={(e) => {
                  setServerError(null);
                  setSlugDraft(sanitizeReferralSlugDraft(e.target.value));
                }}
                placeholder="your-name"
                aria-label="Referral username"
                maxLength={30}
                className="h-11 min-w-0 flex-1 bg-transparent px-3 font-mono text-sm font-semibold text-foreground outline-none"
              />
            </div>

            <PrimaryButton
              inline
              type="submit"
              disabled={saving || !validation.ok || !isDirty}
              className="sm:shrink-0"
            >
              <Check className="size-4" />
              {saving ? "Saving..." : "Save username"}
            </PrimaryButton>
          </div>

          <div className="space-y-1 text-xs">
            <p className="text-muted-foreground">
              Preview:{" "}
              <span className="break-all font-mono font-semibold text-foreground">
                {previewUrl}
              </span>
            </p>
            {serverError ? (
              <p className="font-medium text-destructive">{serverError}</p>
            ) : !validation.ok ? (
              <p className="font-medium text-destructive">{validation.error}</p>
            ) : (
              <p className="text-muted-foreground">
                3–30 characters using lowercase letters, numbers, and single hyphens.
              </p>
            )}
          </div>
        </GroupCard>
      </form>
    </div>
  );
}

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
      {(data, refUrl) => <PartnerLinkContent data={data} refUrl={refUrl} />}
    </PartnerPortalView>
  );
}
