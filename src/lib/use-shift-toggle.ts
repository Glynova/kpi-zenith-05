import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { playScanTone } from "@/lib/barcode-scanner";
import { useBusiness } from "@/lib/business-context";
import {
  formatShiftClockTime,
  formatShiftDuration,
  resolveCurrentStaffMember,
  resolveStaffShiftSummary,
} from "@/lib/employee-id";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export function useStaffShiftToggle() {
  const navigate = useNavigate();
  const { userId } = useBusiness();
  const { state, loading, toggleClockIn } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const currentStaff = useMemo(
    () =>
      resolveCurrentStaffMember({
        staff: state.staff,
        activeCashierEmployeeId: state.activePosCashier?.employeeId,
        userEmail: state.userEmail,
        userId,
      }),
    [state.activePosCashier?.employeeId, state.staff, state.userEmail, userId],
  );

  const shiftSummary = useMemo(
    () => resolveStaffShiftSummary(currentStaff, state.attendanceLogs),
    [currentStaff, state.attendanceLogs],
  );

  const toggleShift = useCallback(async () => {
    if (loading || busyRef.current) return;

    if (!currentStaff) {
      void navigate({ to: "/time-clock" });
      return;
    }

    if (isReadOnly) {
      playScanTone("error");
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    try {
      const outcome = await toggleClockIn(currentStaff.id, { source: "manual" });
      playScanTone("success");
      toast.success(
        outcome.action === "time_in"
          ? `${currentStaff.name} timed in at ${formatShiftClockTime(outcome.timestampIso)}`
          : `${currentStaff.name} timed out (${formatShiftDuration(outcome.durationMs ?? 0)})`,
      );
    } catch (err) {
      playScanTone("error");
      toast.error(err instanceof Error ? err.message : "Could not update shift status.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [currentStaff, isReadOnly, loading, navigate, toggleClockIn]);

  return {
    currentStaff,
    shiftSummary,
    busy,
    isReadOnly,
    loading,
    toggleShift,
  };
}
