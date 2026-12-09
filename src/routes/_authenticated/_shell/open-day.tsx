import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, Wallet } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/open-day")({
  component: OpenDayPage,
});

const PRESET_AMOUNTS = [1000, 2500, 5000] as const;

function OpenDayPage() {
  const navigate = useNavigate();
  const { state, loading, openRegister, formatPhp } = useShopStore();
  const [selectedPreset, setSelectedPreset] = useState<number | "custom">(2500);
  const [customAmount, setCustomAmount] = useState("2500");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="narrow">
        <BackHeader title="Start your day" backTo="/money" />
        <ShopLoadingState label="Checking cash drawer..." />
      </PageStage>
    );
  }

  const parsedAmount = Math.max(0, Number(customAmount) || 0);

  return (
    <PageStage size="narrow">
      <BackHeader
        title="Start your day"
        subtitle="How much cash is in your drawer to start?"
        backTo="/money"
        right={
          <StatusPill tone={state.cashDrawerOpen ? "green" : "amber"}>
            {state.cashDrawerOpen ? "Drawer open" : "Not opened"}
          </StatusPill>
        }
      />

      {state.cashDrawerOpen && (
        <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-[14px] bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]">
              <Check className="size-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-foreground">
                Drawer opened with {formatPhp(state.openingCash)}
              </p>
              <p className="text-xs text-muted-foreground">
                You can add or remove cash anytime, or close the day at shift end.
              </p>
            </div>
          </div>
          <Link
            to="/cash-drawer"
            className="text-xs font-extrabold text-primary hover:underline dark:text-secondary-foreground"
          >
            Cash in / out &rarr;
          </Link>
        </GroupCard>
      )}

      <GroupCard className="space-y-4 p-5">
        <div>
          <p className="mb-2 text-sm font-extrabold text-foreground">Starting cash amount</p>
          <div className="flex flex-wrap gap-2">
            {PRESET_AMOUNTS.map((amt) => {
              const active = selectedPreset === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setSelectedPreset(amt);
                    setCustomAmount(String(amt));
                  }}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    active
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {formatPhp(amt)}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedPreset("custom")}
              className={cn(
                "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                selectedPreset === "custom"
                  ? "bg-pill-active text-pill-active-foreground"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              Custom
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="open-day-cash" className="block text-xs font-bold text-muted-foreground">
            Cash in drawer ({state.currency})
          </label>
          <input
            id="open-day-cash"
            type="number"
            min={0}
            step="any"
            value={customAmount}
            onChange={(e) => {
              setSelectedPreset("custom");
              setCustomAmount(e.target.value);
            }}
            className="mt-1.5 h-14 w-full rounded-[16px] border border-border bg-input-bg px-4 font-display text-2xl font-extrabold tabular-nums text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <p className="rounded-[14px] bg-secondary px-4 py-3 text-sm font-semibold text-secondary-foreground">
          You can add or remove cash anytime during the day from Money or Cash drawer.
        </p>
      </GroupCard>

      <ActionBar>
        <PrimaryButton
          inline
          disabled={busy}
          onClick={async () => {
            if (!state.businessId) {
              toast.error("Set up your shop first.");
              return;
            }
            setBusy(true);
            try {
              await openRegister(parsedAmount);
              toast.success(`Shift started with ${formatPhp(parsedAmount)}!`);
              navigate({ to: "/pos" });
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not open register.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Wallet className="size-4.5" />
          {busy ? "Opening..." : `Open shop · ${formatPhp(parsedAmount)}`}
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}
