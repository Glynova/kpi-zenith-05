import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import {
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

export const Route = createFileRoute("/_authenticated/_shell/attendance")({
  component: TimeAndPayPage,
});

function TimeAndPayPage() {
  const navigate = useNavigate();
  const { state, loading, toggleClockIn, formatPhp } = useShopStore();

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Time and pay" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const totalPayroll = state.staff.reduce(
    (sum, s) => sum + Math.round((s.hoursThisPeriod / 8) * s.dailyRate),
    0,
  );

  return (
    <PageStage size="balanced">
      <BackHeader title="Time and pay" backTo="/more" />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No staff on your roster</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add your staff members first to clock shifts in or out and review payroll.
          </p>
          <div className="mt-5 flex justify-center">
            <PrimaryButton inline onClick={() => navigate({ to: "/employees" })}>
              Go to Staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <div className="grid gap-5 md:grid-cols-[1.15fr_0.85fr] md:items-start">
          <div className="space-y-4">
            <GroupCard>
              <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                Today · Tap a person to clock in or out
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
                    onClick={async () => {
                      try {
                        await toggleClockIn(st.id);
                        toast.success(
                          st.status === "On shift"
                            ? `Clocked out ${st.name}`
                            : `Clocked in ${st.name}`,
                        );
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not update shift.");
                      }
                    }}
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
            <div>
              <p className="text-xs font-medium text-muted-foreground">Current pay period</p>
              <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-foreground">
                {formatPhp(totalPayroll)}
              </p>
              <p className="text-xs text-muted-foreground">
                For {state.staff.length} {state.staff.length === 1 ? "person" : "people"}
              </p>
            </div>

            <PrimaryButton variant="white" onClick={() => navigate({ to: "/payroll" })}>
              Review pay
            </PrimaryButton>
          </GroupCard>
        </div>
      )}
    </PageStage>
  );
}
