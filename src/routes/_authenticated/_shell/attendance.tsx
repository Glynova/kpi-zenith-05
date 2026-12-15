import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { SegmentedBar } from "@/components/financial-ui";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

type AttendanceTab = "shifts" | "pay";

export const Route = createFileRoute("/_authenticated/_shell/attendance")({
  validateSearch: (search: Record<string, unknown>): { tab?: AttendanceTab } =>
    search.tab === "shifts" || search.tab === "pay" ? { tab: search.tab } : {},
  component: TimeAndPayPage,
});

function TimeAndPayPage() {
  const navigate = useNavigate();
  const { tab: routeTab } = Route.useSearch();
  const { state, loading, toggleClockIn, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [tab, setTab] = useState<AttendanceTab>(routeTab ?? "shifts");

  useEffect(() => {
    if (routeTab) {
      setTab(routeTab);
    }
  }, [routeTab]);

  function handleTabChange(next: AttendanceTab) {
    setTab(next);
    navigate({
      to: "/attendance",
      search: next === "pay" ? { tab: "pay" } : {},
      replace: true,
    });
  }

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Time and pay" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const rows = state.staff.map((st) => ({
    ...st,
    pay: Math.round((st.hoursThisPeriod / 8) * st.dailyRate),
  }));
  const totalPayroll = rows.reduce((sum, s) => sum + s.pay, 0);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Time and pay"
        backTo="/more"
        right={<StatusPill tone="blue">Current period</StatusPill>}
      />

      <ReadOnlyUpgradeNotice actionLabel="clock staff in or out or confirm pay" />

      <SegmentedBar
        variant="underline"
        value={tab}
        onChange={handleTabChange}
        options={[
          { id: "shifts", label: "Shifts" },
          { id: "pay", label: "Pay Review" },
        ]}
      />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h3 className="font-display text-lg font-bold text-foreground">
            No staff on your roster
          </h3>
          <div className="mt-5 flex justify-center">
            <PrimaryButton inline onClick={() => navigate({ to: "/employees" })}>
              Go to Staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : tab === "shifts" ? (
        <div className="grid gap-5 md:grid-cols-[1.15fr_0.85fr] md:items-start">
          <div className="space-y-4">
            <GroupCard>
              <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                {isReadOnly ? "Today · View-only mode" : "Today · Tap a person to clock in or out"}
              </div>
              {state.staff.map((st, idx) => {
                const initials = st.name
                  .split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase();
                return (
                  <ListRow
                    key={st.id}
                    disabled={isReadOnly}
                    onClick={
                      isReadOnly
                        ? undefined
                        : async () => {
                            try {
                              await toggleClockIn(st.id);
                              toast.success(
                                st.status === "On shift"
                                  ? `Clocked out ${st.name}`
                                  : `Clocked in ${st.name}`,
                              );
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Could not update shift.",
                              );
                            }
                          }
                    }
                    leading={
                      <IconTile
                        tone={idx % 3 === 0 ? "blue" : idx % 3 === 1 ? "green" : "amber"}
                        rounded="full"
                      >
                        {initials || "ST"}
                      </IconTile>
                    }
                    title={st.name}
                    subtitle={
                      st.status === "On shift" ? `In · ${st.clockedInAt ?? "Today"}` : "Off shift"
                    }
                    trailing={
                      <StatusPill tone={st.status === "On shift" ? "green" : "slate"}>
                        {st.status}
                      </StatusPill>
                    }
                  />
                );
              })}
            </GroupCard>
          </div>

          <GroupCard className="space-y-4 p-5">
            <dl>
              <dt className="text-xs font-medium text-muted-foreground">Current pay period</dt>
              <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-foreground">
                {formatPhp(totalPayroll)}
              </dd>
              <dd className="text-xs text-muted-foreground">
                For {state.staff.length} {state.staff.length === 1 ? "person" : "people"}
              </dd>
            </dl>

            <PrimaryButton variant="white" onClick={() => handleTabChange("pay")}>
              Review pay
            </PrimaryButton>
          </GroupCard>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <dl className="shop-navy-card p-6">
              <dt className="text-xs text-white/75">
                Total pay for {rows.length} {rows.length === 1 ? "person" : "people"}
              </dt>
              <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                {formatPhp(totalPayroll)}
              </dd>
            </dl>

            <ActionBar align="start">
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => {
                  if (isReadOnly) {
                    toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                    return;
                  }
                  toast.success(
                    `Pay reviewed for ${rows.length} staff (${formatPhp(totalPayroll)}).`,
                  );
                  handleTabChange("shifts");
                }}
              >
                Confirm pay · {formatPhp(totalPayroll)}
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
