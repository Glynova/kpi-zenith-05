import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Clock, LogIn, LogOut } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PageStage, PrimaryButton, StatusPill } from "@/components/shop-ui";
import { TimeHistoryPayslipsPanel } from "@/components/time-history-payslips";
import { useShopStore } from "@/lib/shop-store";
import { useStaffShiftToggle } from "@/lib/use-shift-toggle";

export const Route = createFileRoute("/_authenticated/_shell/time-clock")({
  component: TimeClockPage,
});

function TimeClockPage() {
  const { state } = useShopStore();
  const { currentStaff, shiftSummary, busy, toggleShift } = useStaffShiftToggle();
  const [nowMs] = useState(() => Date.now());

  return (
    <PageStage size="wide">
      <BackHeader title="Time Clock & Payslips" backTo="/more" />

      <GroupCard className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
              <Clock className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-foreground">
                  {currentStaff?.name || state.userName || "Staff Member"}
                </h2>
                <StatusPill tone={currentStaff?.status === "On shift" ? "green" : "slate"}>
                  {currentStaff?.status ?? "Off today"}
                </StatusPill>
              </div>
              <p className="text-xs text-muted-foreground">
                {shiftSummary.isOnShift && shiftSummary.startedAtLabel
                  ? `On shift since ${shiftSummary.startedAtLabel}`
                  : "Clock in to start tracking shift hours"}
              </p>
            </div>
          </div>

          <PrimaryButton
            disabled={busy || !currentStaff}
            onClick={() =>
              void toggleShift().catch((err) => {
                toast.error(err instanceof Error ? err.message : "Could not toggle shift");
              })
            }
          >
            {currentStaff?.status === "On shift" ? (
              <>
                <LogOut className="size-4" /> Clock out
              </>
            ) : (
              <>
                <LogIn className="size-4" /> Clock in
              </>
            )}
          </PrimaryButton>
        </div>
      </GroupCard>

      <TimeHistoryPayslipsPanel preparedByRoleLabel={state.businessRole ?? "Owner"} nowMs={nowMs} />
    </PageStage>
  );
}
