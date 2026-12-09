import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/payroll")({
  component: ReviewPayPage,
});

function ReviewPayPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Review pay" backTo="/attendance" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const rows = state.staff.map((st) => ({
    ...st,
    pay: Math.round((st.hoursThisPeriod / 8) * st.dailyRate),
  }));
  const totalPay = rows.reduce((s, r) => s + r.pay, 0);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Review pay"
        subtitle="Check hours and days worked before paying your team."
        backTo="/attendance"
        right={<StatusPill tone="blue">Current period</StatusPill>}
      />

      {rows.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No staff members found</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add staff and record their attendance to calculate pay.
          </p>
        </GroupCard>
      ) : (
        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <div className="shop-navy-card p-6">
              <p className="text-xs text-white/75">
                Total pay for {rows.length} {rows.length === 1 ? "person" : "people"}
              </p>
              <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                {formatPhp(totalPay)}
              </p>
            </div>

            <ActionBar align="start">
              <PrimaryButton
                inline
                onClick={() => {
                  toast.success(`Pay reviewed for ${rows.length} staff (${formatPhp(totalPay)}).`);
                  navigate({ to: "/attendance" });
                }}
              >
                Confirm pay · {formatPhp(totalPay)}
              </PrimaryButton>
            </ActionBar>
          </div>

          <GroupCard>
            {rows.map((r, idx) => (
              <ListRow
                key={r.id}
                leading={
                  <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                    {r.name
                      .split(" ")
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase()}
                  </IconTile>
                }
                title={r.name}
                subtitle={`${r.hoursThisPeriod} hrs · ${formatPhp(r.dailyRate)}/day`}
                trailing={
                  <span className="font-display text-base font-bold tabular-nums text-foreground">
                    {formatPhp(r.pay)}
                  </span>
                }
              />
            ))}
          </GroupCard>
        </div>
      )}
    </PageStage>
  );
}
