import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Download,
  Eye,
  FileText,
  Landmark,
  Mail,
  MoreHorizontal,
  Pencil,
  Printer,
  Search,
  Send,
  SlidersHorizontal,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { GmailComposeDialog } from "@/components/gmail/gmail-compose-dialog";
import { ConfirmPayrollCountryBanner } from "@/components/payroll/confirm-payroll-country-banner";
import { PayslipFullBreakdownDialog } from "@/components/payslip-full-breakdown-dialog";
import {
  PayrollPayoutDialog,
  type PayrollDuplicateNotice,
} from "@/components/payroll-payout-dialog";
import { PayslipStatutoryDialog } from "@/components/payslip-statutory-dialog";
import { ShiftOvertimeDialog, type ShiftOvertimeTarget } from "@/components/shift-overtime-dialog";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { buildPayslipGmailPayload } from "@/lib/gmail-document-payloads";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaffAvatar } from "@/components/staff-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useBusiness } from "@/lib/business-context";
import {
  formatExactPayCurrency,
  normalizeAttendanceBreakPolicy,
  type AttendanceShiftRecord,
} from "@/lib/employee-id";
import { sendPayslipEmail } from "@/lib/payslip-email.functions";
import {
  buildPayslipBankExportCsv,
  buildPrintablePayslipsHtml,
  enrichPayslipRow,
  formatPeriodDeltaPercent,
  getPayPeriodPresets,
  getPreviousEquivalentPeriod,
  inferCadenceFromRange,
  openPrintablePayslips,
  resolveStatutoryPeriodFactor,
  type EnrichedPayslipRow,
  type PayslipStatus,
} from "@/lib/payroll-statutory";
import { db } from "@/lib/db";
import { computePayrollBatchFn } from "@/lib/payroll-orchestrator.functions";
import {
  aggregateRunWarnings,
  attachWarningsToPrintablePayslipsHtml,
  buildPayrollRulesDeepLink,
  canConfirmPayrollCountry,
  getUnconfirmedPayrollCountrySummary,
  listLegalEntitiesWithCounts,
  renderPayslipDocumentHtml,
  shouldLinkWarningToPayrollRules,
  type LegalEntitySummary,
  type OrchestratedPayrollResult,
  type PayrollWarning,
} from "@/lib/payroll";
import {
  buildTimeHistoryReport,
  findOverlappingPayrollPayouts,
  formatDateRangeLabel,
  type PayrollPayoutRecord,
  type StaffPayslipData,
} from "@/lib/payslip";
import {
  canAdjustPayslipPay,
  canAdjustShiftOvertime,
  canViewTimeHistoryAndPayslips,
} from "@/lib/permissions";
import { getBackDestinationLabel, navigateBackOrFallback, peekBackTarget } from "@/lib/nav-history";
import {
  ensureDefaultLegalEntityFromBusiness,
  sanitizeIsoCountryCode,
} from "@/lib/payroll-entity-autosync";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

type LegacyAttendanceTab = "shifts" | "pay" | "history";

const PAGE_SIZE = 12;

export const Route = createFileRoute("/_authenticated/_shell/attendance")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: LegacyAttendanceTab; from?: string; to?: string; staffId?: string } => ({
    ...(search.tab === "shifts" || search.tab === "pay" || search.tab === "history"
      ? { tab: search.tab }
      : {}),
    ...(typeof search.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.from)
      ? { from: search.from }
      : {}),
    ...(typeof search.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.to)
      ? { to: search.to }
      : {}),
    ...(typeof search.staffId === "string" && search.staffId.trim()
      ? { staffId: search.staffId.trim() }
      : {}),
  }),
  component: EmployeePayslipManagementPage,
});

function toPayoutPayslipData(row: EnrichedPayslipRow): StaffPayslipData {
  return {
    ...row,
    deductionAmount: row.totalDeductions,
    netPayBeforeClamp:
      Math.round((row.grossEarnings - row.totalDeductions + Number.EPSILON) * 100) / 100,
    netPay: row.netTakeHomePay,
  };
}

function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function EmployeePayslipManagementPage() {
  const navigate = useNavigate();
  const currentPathname = useRouterState({ select: (s) => s.location.pathname });
  const searchParams = Route.useSearch();
  const backTarget = peekBackTarget(currentPathname) ?? "/employees";
  const backDestinationName = getBackDestinationLabel(backTarget);
  const backButtonText = backDestinationName ? `Back to ${backDestinationName}` : "Back";
  const handleBack = () => {
    navigateBackOrFallback({
      navigate,
      currentPathname,
      fallbackTo: "/employees",
    });
  };
  const { role: bizRole, loading: bizLoading } = useBusiness();
  const {
    state,
    loading: shopLoading,
    fetchAttendanceHistory,
    saveAttendanceBreakPolicy,
    voidPayrollPayout,
    bulkSaveStaffStatutoryConfigs,
    refresh,
  } = useShopStore();
  const { isReadOnly: isSubscriptionReadOnly } = useWorkspaceWriteAccess();

  const isReady = !bizLoading && !shopLoading;
  const resolvedRole = bizRole ?? state.businessRole;
  const canViewPayroll = canViewTimeHistoryAndPayslips(resolvedRole);
  const canManagePay = canAdjustPayslipPay(resolvedRole) && !isSubscriptionReadOnly;
  const canAdjustOt = canAdjustShiftOvertime(resolvedRole) && !isSubscriptionReadOnly;

  const presets = useMemo(() => getPayPeriodPresets(), []);
  const defaultPreset = presets[0]!;
  const startDate = searchParams.from || defaultPreset.startDate;
  const endDate = searchParams.to || defaultPreset.endDate;

  const cadenceInfo = useMemo(
    () => inferCadenceFromRange(startDate, endDate),
    [startDate, endDate],
  );
  const periodFactor = useMemo(
    () => resolveStatutoryPeriodFactor(startDate, endDate, cadenceInfo.cadence),
    [startDate, endDate, cadenceInfo.cadence],
  );
  const previousPeriod = useMemo(
    () => getPreviousEquivalentPeriod(startDate, endDate),
    [startDate, endDate],
  );

  // Date selector popover state
  const [periodPopoverOpen, setPeriodPopoverOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(startDate);
  const [customTo, setCustomTo] = useState(endDate);

  // Break policy popover state
  const [breakPopoverOpen, setBreakPopoverOpen] = useState(false);
  const [breakMinsDraft, setBreakMinsDraft] = useState("0");
  const [breakAfterDraft, setBreakAfterDraft] = useState("300");
  const [savingBreakPolicy, setSavingBreakPolicy] = useState(false);
  const activeBreakPolicy = useMemo(
    () => normalizeAttendanceBreakPolicy(state.attendancePolicy),
    [state.attendancePolicy],
  );

  useEffect(() => {
    setBreakMinsDraft(String(activeBreakPolicy.defaultBreakMinutes));
    setBreakAfterDraft(String(activeBreakPolicy.breakAppliesAfterMinutes));
  }, [activeBreakPolicy]);

  async function handleSaveBreakPolicy() {
    const breakMins = Number(breakMinsDraft);
    const afterMins = Number(breakAfterDraft);
    if (!Number.isFinite(breakMins) || breakMins < 0 || breakMins > 240) {
      toast.error("Unpaid break must be between 0 and 240 minutes.");
      return;
    }
    if (!Number.isFinite(afterMins) || afterMins < 0 || afterMins > 1440) {
      toast.error("Minimum shift length must be between 0 and 1440 minutes.");
      return;
    }
    setSavingBreakPolicy(true);
    try {
      await saveAttendanceBreakPolicy({
        defaultBreakMinutes: Math.floor(breakMins),
        breakAppliesAfterMinutes: Math.floor(afterMins),
      });
      toast.success(
        breakMins > 0
          ? `Unpaid break policy saved (${Math.floor(breakMins)}m after ${Math.floor(afterMins)}m)`
          : "Automatic unpaid break deduction turned off",
      );
      setBreakPopoverOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save break policy.");
    } finally {
      setSavingBreakPolicy(false);
    }
  }

  useEffect(() => {
    setCustomFrom(startDate);
    setCustomTo(endDate);
  }, [startDate, endDate]);

  // Fetch attendance history for current + previous periods
  const [currentLogs, setCurrentLogs] = useState<AttendanceShiftRecord[]>([]);
  const [previousLogs, setPreviousLogs] = useState<AttendanceShiftRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!isReady || !state.businessId || !canViewPayroll) return;
    let active = true;
    setLoadingLogs(true);
    Promise.all([
      fetchAttendanceHistory({ startDate, endDate }),
      fetchAttendanceHistory({
        startDate: previousPeriod.startDate,
        endDate: previousPeriod.endDate,
      }),
    ])
      .then(([curr, prev]) => {
        if (!active) return;
        setCurrentLogs(curr);
        setPreviousLogs(prev);
      })
      .catch(() => {
        if (!active) return;
        setCurrentLogs(
          state.attendanceLogs.filter(
            (row) => row.workDate >= startDate && row.workDate <= endDate,
          ),
        );
        setPreviousLogs([]);
      })
      .finally(() => {
        if (active) setLoadingLogs(false);
      });
    return () => {
      active = false;
    };
  }, [
    isReady,
    state.businessId,
    state.attendanceLogs,
    canViewPayroll,
    fetchAttendanceHistory,
    startDate,
    endDate,
    previousPeriod.startDate,
    previousPeriod.endDate,
    refreshTick,
  ]);

  const setPeriod = useCallback(
    (nextFrom: string, nextTo: string) => {
      void navigate({
        to: "/attendance",
        search: {
          from: nextFrom,
          to: nextTo,
          ...(searchParams.staffId ? { staffId: searchParams.staffId } : {}),
        },
        replace: true,
      });
      setSelectedIds(new Set());
      setPeriodPopoverOpen(false);
    },
    [navigate, searchParams.staffId],
  );

  // Build live enriched payslip rows
  const currentRows = useMemo<EnrichedPayslipRow[]>(() => {
    const report = buildTimeHistoryReport({
      staff: state.staff,
      attendanceLogs: currentLogs,
      payslipAdjustments: state.payslipAdjustments,
      startDate,
      endDate,
      timeZone: state.timezone,
      breakPolicy: state.attendancePolicy,
    });
    const baseById = new Map(report.payslips.map((p) => [p.staffId, p]));

    return state.staff
      .map((member) => {
        const base =
          baseById.get(member.id) ??
          buildTimeHistoryReport({
            staff: [member],
            attendanceLogs: [],
            payslipAdjustments: state.payslipAdjustments,
            startDate,
            endDate,
          }).payslips[0];
        if (!base) return null;

        const overlaps = findOverlappingPayrollPayouts({
          payouts: state.payrollPayouts,
          staffId: member.id,
          startDate,
          endDate,
        });

        return enrichPayslipRow({
          base,
          email: member.email || "",
          phone: member.phone || "",
          avatarUrl: member.avatarUrl ?? null,
          defaultAvatar: member.defaultAvatar ?? "unspecified",
          startDate,
          endDate,
          periodFactor,
          hasPaidPayout: overlaps.length > 0,
          statutoryConfig: state.statutoryConfigs?.[member.id],
        });
      })
      .filter((r): r is EnrichedPayslipRow => Boolean(r))
      .sort((a, b) => {
        if (b.netTakeHomePay !== a.netTakeHomePay) return b.netTakeHomePay - a.netTakeHomePay;
        return a.name.localeCompare(b.name);
      });
  }, [
    state.staff,
    state.payslipAdjustments,
    state.payrollPayouts,
    state.statutoryConfigs,
    state.timezone,
    state.attendancePolicy,
    currentLogs,
    startDate,
    endDate,
    periodFactor,
  ]);

  const unclosedShiftSummary = useMemo(() => {
    let openCount = 0;
    let missingClockOutCount = 0;
    for (const row of currentRows) {
      openCount += row.openShiftCount ?? 0;
      missingClockOutCount += row.missingClockOutCount ?? 0;
    }
    return { openCount, missingClockOutCount };
  }, [currentRows]);

  // Phase 3 orchestration hook: runs only when tenant flag is SHADOW or PACK.
  // In LEGACY mode (default), zero extra DB calls run and legacy values are served directly.
  const [orchestratedByStaffId, setOrchestratedByStaffId] = useState<
    Record<string, OrchestratedPayrollResult>
  >({});

  useEffect(() => {
    if (
      !state.businessId ||
      state.payrollEngineMode === "LEGACY" ||
      !hasConfiguredSupabaseEnv() ||
      currentRows.length === 0
    ) {
      setOrchestratedByStaffId({});
      return;
    }

    let cancelled = false;
    computePayrollBatchFn({
      data: {
        businessId: state.businessId,
        items: currentRows.map((row) => {
          const ctx = state.payrollContexts?.[row.staffId];
          return {
            employeeId: row.staffId,
            periodEnd: endDate,
            periodGrossPay: row.grossEarnings,
            periodFactor,
            config: row.statutoryConfig,
            legacySource: ctx?.legacySource ?? null,
            workCountry: ctx?.employment?.workCountry ?? null,
            taxResidency: ctx?.employment?.taxResidency ?? null,
            legalEntityId: ctx?.legalEntity?.id ?? null,
            legalEntityCountryCode: ctx?.legalEntity?.countryCode ?? null,
            legalEntityCurrencyCode: ctx?.legalEntity?.currencyCode ?? null,
            legalEntityLocale: ctx?.legalEntity?.locale ?? null,
          };
        }),
      },
    })
      .then((res) => {
        if (cancelled) return;
        setOrchestratedByStaffId(res.results);
      })
      .catch(() => {
        if (!cancelled) setOrchestratedByStaffId({});
      });

    return () => {
      cancelled = true;
    };
  }, [
    state.businessId,
    state.payrollEngineMode,
    state.payrollContexts,
    currentRows,
    endDate,
    periodFactor,
  ]);

  const runWarnings = useMemo<PayrollWarning[]>(() => {
    const results = Object.values(orchestratedByStaffId);
    if (results.length === 0) return [];
    return aggregateRunWarnings(results);
  }, [orchestratedByStaffId]);

  const [legalEntities, setLegalEntities] = useState<LegalEntitySummary[]>([]);
  const autoSyncedEntityKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isReady || !state.businessId || !canViewPayroll || !hasConfiguredSupabaseEnv()) {
      setLegalEntities([]);
      return;
    }
    let active = true;
    const businessId = state.businessId;
    const sourceCountry = sanitizeIsoCountryCode(state.country);
    const sourceCurrency = state.currencyCode || null;
    const canSync =
      canConfirmPayrollCountry(resolvedRole) && !isSubscriptionReadOnly && Boolean(sourceCountry);

    listLegalEntitiesWithCounts(db as never, businessId)
      .then(async (rows) => {
        if (!active) return;
        setLegalEntities(rows);
        if (!canSync) return;
        const syncKey = `${businessId}:${state.shopName}:${sourceCountry ?? ""}:${sourceCurrency ?? ""}`;
        if (autoSyncedEntityKeysRef.current.has(syncKey)) return;
        const needsSync =
          rows.length === 0 ||
          rows.some((r) => (r.isDefault || rows.length === 1) && r.needsCountryConfirmation);
        if (!needsSync) return;
        autoSyncedEntityKeysRef.current.add(syncKey);
        const res = await ensureDefaultLegalEntityFromBusiness(db, {
          businessId,
          legalName: state.shopName,
          countryCode: sourceCountry,
          currencyCode: sourceCurrency,
        });
        if (!active) return;
        if (res.status === "created" || res.status === "updated") {
          const nextRows = await listLegalEntitiesWithCounts(db as never, businessId);
          if (active) setLegalEntities(nextRows);
          refresh();
        }
      })
      .catch(() => {
        if (active) setLegalEntities([]);
      });
    return () => {
      active = false;
    };
  }, [
    isReady,
    state.businessId,
    state.country,
    state.currencyCode,
    state.shopName,
    canViewPayroll,
    resolvedRole,
    isSubscriptionReadOnly,
    refresh,
    refreshTick,
  ]);

  const unconfirmedCountrySummary = useMemo(
    () => getUnconfirmedPayrollCountrySummary(legalEntities),
    [legalEntities],
  );

  const previousTotalNet = useMemo(() => {
    if (previousLogs.length === 0 && Object.keys(state.payslipAdjustments).length === 0) return 0;
    const prevFactor = resolveStatutoryPeriodFactor(
      previousPeriod.startDate,
      previousPeriod.endDate,
    );
    const prevReport = buildTimeHistoryReport({
      staff: state.staff,
      attendanceLogs: previousLogs,
      payslipAdjustments: state.payslipAdjustments,
      startDate: previousPeriod.startDate,
      endDate: previousPeriod.endDate,
      timeZone: state.timezone,
      breakPolicy: state.attendancePolicy,
    });
    return prevReport.payslips.reduce((sum, base) => {
      const enriched = enrichPayslipRow({
        base,
        email: "",
        phone: "",
        startDate: previousPeriod.startDate,
        endDate: previousPeriod.endDate,
        periodFactor: prevFactor,
        hasPaidPayout: false,
        statutoryConfig: state.statutoryConfigs?.[base.staffId],
      });
      return sum + enriched.netTakeHomePay;
    }, 0);
  }, [
    state.staff,
    state.payslipAdjustments,
    state.statutoryConfigs,
    state.timezone,
    state.attendancePolicy,
    previousLogs,
    previousPeriod.startDate,
    previousPeriod.endDate,
  ]);

  // Period-level KPIs
  const kpis = useMemo(() => {
    const totalNet = currentRows.reduce((s, r) => s + r.netTakeHomePay, 0);
    const totalStatutory = currentRows.reduce((s, r) => s + r.statutory.totalEmployeeStatutory, 0);
    const paidCount = currentRows.filter((r) => r.status === "released").length;
    const pendingCount = currentRows.filter((r) => r.status === "pending").length;
    const draftCount = currentRows.filter((r) => r.status === "draft").length;
    const delta = formatPeriodDeltaPercent(totalNet, previousTotalNet);
    return {
      totalNet,
      totalStatutory,
      paidCount,
      pendingCount,
      draftCount,
      totalStaff: currentRows.length,
      delta,
    };
  }, [currentRows, previousTotalNet]);

  const periodStatusBadge = useMemo(() => {
    if (kpis.totalStaff > 0 && kpis.paidCount === kpis.totalStaff) {
      return { label: "All Released", dotClass: "bg-emerald-500" };
    }
    if (kpis.pendingCount > 0) {
      return { label: "Processing Period", dotClass: "bg-blue-500" };
    }
    return { label: "Draft Period", dotClass: "bg-slate-400" };
  }, [kpis.totalStaff, kpis.paidCount, kpis.pendingCount]);

  // Filters, search, columns, selection, pagination
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | PayslipStatus>("all");
  const [onlyOvertime, setOnlyOvertime] = useState(false);
  const [onlyStatutory, setOnlyStatutory] = useState(false);
  const [onlyPayable, setOnlyPayable] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    gross: true,
    deductions: true,
    tags: true,
    status: true,
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(1);

  const roleOptions = useMemo(() => {
    const roles = new Set(currentRows.map((r) => r.role).filter(Boolean));
    return Array.from(roles).sort((a, b) => a.localeCompare(b));
  }, [currentRows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return currentRows.filter((row) => {
      if (roleFilter !== "all" && row.role !== roleFilter) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (onlyOvertime && row.overtimeMinutes <= 0) return false;
      if (onlyStatutory && row.statutory.totalEmployeeStatutory <= 0) return false;
      if (onlyPayable && row.netTakeHomePay <= 0) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.role.toLowerCase().includes(q) ||
        (row.employeeCode || "").toLowerCase().includes(q)
      );
    });
  }, [currentRows, query, roleFilter, statusFilter, onlyOvertime, onlyStatutory, onlyPayable]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  useEffect(() => {
    setPage(1);
  }, [
    query,
    roleFilter,
    statusFilter,
    onlyOvertime,
    onlyStatutory,
    onlyPayable,
    startDate,
    endDate,
  ]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, page]);

  // Active row & slide-out drawer state for Payslip Preview
  const [activeStaffId, setActiveStaffId] = useState<string | null>(searchParams.staffId ?? null);
  const [previewOpen, setPreviewOpen] = useState<boolean>(Boolean(searchParams.staffId));

  useEffect(() => {
    if (searchParams.staffId) {
      setActiveStaffId(searchParams.staffId);
      setPreviewOpen(true);
    }
  }, [searchParams.staffId]);

  const activeRow = useMemo(() => {
    if (activeStaffId) {
      const exact = filteredRows.find((r) => r.staffId === activeStaffId);
      if (exact) return exact;
      const globalMatch = currentRows.find((r) => r.staffId === activeStaffId);
      if (globalMatch && filteredRows.length === 0) return globalMatch;
    }
    return filteredRows[0] ?? currentRows[0] ?? null;
  }, [activeStaffId, filteredRows, currentRows]);

  const activeOverlappingPayouts = useMemo<PayrollPayoutRecord[]>(() => {
    if (!activeRow) return [];
    return findOverlappingPayrollPayouts({
      payouts: state.payrollPayouts,
      staffId: activeRow.staffId,
      startDate,
      endDate,
    }).map((m) => m.payout);
  }, [activeRow, state.payrollPayouts, startDate, endDate]);

  // Modals & action states
  const [editingRow, setEditingRow] = useState<EnrichedPayslipRow | null>(null);
  const [breakdownRow, setBreakdownRow] = useState<EnrichedPayslipRow | null>(null);
  const [gmailPayslipRow, setGmailPayslipRow] = useState<EnrichedPayslipRow | null>(null);
  const [otTarget, setOtTarget] = useState<ShiftOvertimeTarget | null>(null);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [payoutRows, setPayoutRows] = useState<EnrichedPayslipRow[] | null>(null);
  const [sendingStaffId, setSendingStaffId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const selectedRows = useMemo(
    () => currentRows.filter((r) => selectedIds.has(r.staffId)),
    [currentRows, selectedIds],
  );

  const duplicateNotices = useMemo<PayrollDuplicateNotice[]>(() => {
    const target = payoutRows ?? [];
    const notices: PayrollDuplicateNotice[] = [];
    for (const row of target) {
      const matches = findOverlappingPayrollPayouts({
        payouts: state.payrollPayouts,
        staffId: row.staffId,
        startDate,
        endDate,
      });
      if (matches[0]) {
        notices.push({
          staffId: row.staffId,
          staffName: row.name,
          priorPeriodLabel: formatDateRangeLabel(
            matches[0].payout.startDate,
            matches[0].payout.endDate,
          ),
          priorMethod: matches[0].payout.paymentMethod,
          isExactMatch: matches[0].isExactMatch,
        });
      }
    }
    return notices;
  }, [payoutRows, state.payrollPayouts, startDate, endDate]);

  const toggleRowChecked = (staffId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(staffId)) next.delete(staffId);
      else next.add(staffId);
      return next;
    });
  };

  const allPageChecked =
    paginatedRows.length > 0 && paginatedRows.every((r) => selectedIds.has(r.staffId));
  const togglePageChecked = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageChecked) {
        for (const r of paginatedRows) next.delete(r.staffId);
      } else {
        for (const r of paginatedRows) next.add(r.staffId);
      }
      return next;
    });
  };

  const handleExportBankCsv = () => {
    const target = selectedRows.length > 0 ? selectedRows : filteredRows;
    if (target.length === 0) {
      toast.error("No employee payslips available to export.");
      return;
    }
    const csv = buildPayslipBankExportCsv({
      rows: target,
      startDate,
      endDate,
      businessName: state.shopName || "Daraven",
      currency: state.currency,
    });
    downloadCsvFile(`payslips-${startDate}-to-${endDate}.csv`, csv);
    toast.success(`Exported ${target.length} payslip${target.length === 1 ? "" : "s"} to CSV.`);
  };

  const handlePrintPdf = (rowsToPrint: readonly EnrichedPayslipRow[]) => {
    if (rowsToPrint.length === 0) {
      toast.error("No payslips selected to print or save as PDF.");
      return;
    }
    const usesMultiCountryTemplate = rowsToPrint.some((r) => {
      const orchestrated = orchestratedByStaffId[r.staffId];
      const entityCountry = state.payrollContexts?.[r.staffId]?.legalEntity?.countryCode;
      const effectiveCountry = (orchestrated?.countryCode ?? entityCountry ?? "")
        .trim()
        .toUpperCase();
      return Boolean(effectiveCountry && effectiveCountry !== "PH");
    });

    let html: string;
    if (usesMultiCountryTemplate) {
      html = renderPayslipDocumentHtml({
        documentTitle: `Payslips ${startDate} to ${endDate}`,
        slips: rowsToPrint.map((r) => {
          const orchestrated = orchestratedByStaffId[r.staffId];
          const entity = state.payrollContexts?.[r.staffId]?.legalEntity;
          const countryCode = orchestrated?.countryCode ?? entity?.countryCode ?? null;
          const currencyCode = orchestrated?.currencyCode || entity?.currencyCode || state.currency;
          const locale = orchestrated?.locale ?? entity?.locale ?? null;
          return {
            name: r.name,
            role: r.role,
            employeeCode: r.employeeCode || "",
            taxStatus: r.statutory.taxStatus,
            refCode: r.refCode,
            startDate,
            endDate,
            basicPay: r.effectiveBasePay,
            isBasePayOverridden: r.isBasePayOverridden,
            overtimePay: r.overtimePay,
            overtimeMinutes: r.overtimeMinutes,
            allowanceLabel: r.allowanceLabel,
            allowanceAmount: r.additionAmount,
            grossEarnings: r.grossEarnings,
            otherDeductionLabel: r.deductionLabel,
            otherDeductions: r.deductionAmount,
            totalDeductions: r.totalDeductions,
            netTakeHomePay: r.netTakeHomePay,
            lines: orchestrated?.lines ?? [],
            warnings: orchestrated?.warnings ?? [],
            entity: {
              legalName: entity?.legalName || state.shopName || "Daraven",
              countryCode,
              address: state.address || null,
              taxId: state.tin || null,
              currencyCode,
              locale,
            },
          };
        }),
      });
    } else {
      const baseHtml = buildPrintablePayslipsHtml({
        rows: rowsToPrint,
        businessName: state.shopName || "Daraven",
        businessAddress: state.address || null,
        businessTin: state.tin || null,
        currency: state.currency,
        startDate,
        endDate,
      });
      html = attachWarningsToPrintablePayslipsHtml(
        baseHtml,
        rowsToPrint.map((r) => orchestratedByStaffId[r.staffId]?.warnings),
      );
    }

    const ok = openPrintablePayslips(html);
    if (!ok) {
      toast.error("Could not open print preview for this browser.");
    }
  };

  const handleSendSingleEmail = async (row: EnrichedPayslipRow) => {
    if (!state.businessId) return;
    if (!row.email) {
      toast.error(`${row.name} has no saved email address. Add one in Employees first.`);
      return;
    }
    if (!hasConfiguredSupabaseEnv()) {
      toast.info(
        "Email sending requires a connected server email provider (RESEND_API_KEY). Use Download PDF instead.",
      );
      return;
    }
    setSendingStaffId(row.staffId);
    try {
      const orchestrated = orchestratedByStaffId[row.staffId];
      const staffCtx = state.payrollContexts?.[row.staffId];
      const result = await sendPayslipEmail({
        data: {
          businessId: state.businessId,
          staffId: row.staffId,
          startDate,
          endDate,
          recipientEmail: row.email,
          payslip: {
            name: row.name,
            role: row.role,
            employeeCode: row.employeeCode || "",
            taxStatus: row.statutory.taxStatus,
            refCode: row.refCode,
            regularPay: row.regularPay,
            overtimePay: row.overtimePay,
            overtimeMinutes: row.overtimeMinutes,
            effectiveBasePay: row.effectiveBasePay,
            isBasePayOverridden: row.isBasePayOverridden,
            additionAmount: row.additionAmount,
            allowanceLabel: row.allowanceLabel,
            grossEarnings: row.grossEarnings,
            sssEmployee: row.statutory.sssEmployee,
            philHealthEmployee: row.statutory.philHealthEmployee,
            pagIbigEmployee: row.statutory.pagIbigEmployee,
            withholdingTax: row.statutory.withholdingTax,
            ...(orchestrated
              ? {
                  lines: orchestrated.lines.map((l) => ({
                    componentCode: l.componentCode,
                    label: l.label,
                    side: l.side,
                    amountMinor: l.amountMinor,
                    currencyCode: l.currencyCode,
                    currencyMinorUnit: l.currencyMinorUnit,
                  })),
                  currencyCode: orchestrated.currencyCode,
                  ...(orchestrated.locale ? { locale: orchestrated.locale } : {}),
                  ...(orchestrated.warnings.length > 0
                    ? {
                        warnings: orchestrated.warnings.map((w) => ({
                          code: w.code,
                          message: w.message,
                        })),
                      }
                    : {}),
                }
              : staffCtx?.legalEntity?.currencyCode
                ? {
                    currencyCode: staffCtx.legalEntity.currencyCode,
                    ...(staffCtx.legalEntity.locale ? { locale: staffCtx.legalEntity.locale } : {}),
                  }
                : {}),
            otherDeductions: row.otherDeductions,
            otherDeductionLabel: row.otherDeductionLabel,
            totalDeductions: row.totalDeductions,
            netTakeHomePay: row.netTakeHomePay,
          },
        },
      });
      if (result.sent) {
        toast.success(`Payslip emailed to ${row.email}.`);
      } else {
        toast.warning(result.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send payslip email.");
    } finally {
      setSendingStaffId(null);
    }
  };

  const handleBatchSendEmails = async (rows: readonly EnrichedPayslipRow[]) => {
    if (!state.businessId) return;
    if (!hasConfiguredSupabaseEnv()) {
      toast.info(
        "Server email sending requires RESEND_API_KEY. Use Print / Save PDF to distribute payslips.",
      );
      return;
    }
    const withEmail = rows.filter((r) => r.email.includes("@"));
    if (withEmail.length === 0) {
      toast.error("None of the selected employees have a saved email address.");
      return;
    }
    setBatchBusy(true);
    let sent = 0;
    let skipped = rows.length - withEmail.length;
    let unconfigured = false;
    try {
      for (const row of withEmail) {
        try {
          const orchestrated = orchestratedByStaffId[row.staffId];
          const staffCtx = state.payrollContexts?.[row.staffId];
          const res = await sendPayslipEmail({
            data: {
              businessId: state.businessId,
              staffId: row.staffId,
              startDate,
              endDate,
              recipientEmail: row.email,
              payslip: {
                name: row.name,
                role: row.role,
                employeeCode: row.employeeCode || "",
                taxStatus: row.statutory.taxStatus,
                refCode: row.refCode,
                regularPay: row.regularPay,
                overtimePay: row.overtimePay,
                overtimeMinutes: row.overtimeMinutes,
                effectiveBasePay: row.effectiveBasePay,
                isBasePayOverridden: row.isBasePayOverridden,
                additionAmount: row.additionAmount,
                allowanceLabel: row.allowanceLabel,
                grossEarnings: row.grossEarnings,
                sssEmployee: row.statutory.sssEmployee,
                philHealthEmployee: row.statutory.philHealthEmployee,
                pagIbigEmployee: row.statutory.pagIbigEmployee,
                withholdingTax: row.statutory.withholdingTax,
                ...(orchestrated
                  ? {
                      lines: orchestrated.lines.map((l) => ({
                        componentCode: l.componentCode,
                        label: l.label,
                        side: l.side,
                        amountMinor: l.amountMinor,
                        currencyCode: l.currencyCode,
                        currencyMinorUnit: l.currencyMinorUnit,
                      })),
                      currencyCode: orchestrated.currencyCode,
                      ...(orchestrated.locale ? { locale: orchestrated.locale } : {}),
                      ...(orchestrated.warnings.length > 0
                        ? {
                            warnings: orchestrated.warnings.map((w) => ({
                              code: w.code,
                              message: w.message,
                            })),
                          }
                        : {}),
                    }
                  : staffCtx?.legalEntity?.currencyCode
                    ? {
                        currencyCode: staffCtx.legalEntity.currencyCode,
                        ...(staffCtx.legalEntity.locale
                          ? { locale: staffCtx.legalEntity.locale }
                          : {}),
                      }
                    : {}),
                otherDeductions: row.otherDeductions,
                otherDeductionLabel: row.otherDeductionLabel,
                totalDeductions: row.totalDeductions,
                netTakeHomePay: row.netTakeHomePay,
              },
            },
          });
          if (res.sent) sent += 1;
          else if (res.reason === "not_configured") {
            unconfigured = true;
            break;
          } else {
            skipped += 1;
          }
        } catch {
          skipped += 1;
        }
      }
      if (unconfigured) {
        toast.warning("Email provider is not configured yet (RESEND_API_KEY).");
      } else {
        toast.success(
          `Sent ${sent} payslip email${sent === 1 ? "" : "s"}${skipped > 0 ? ` (${skipped} skipped)` : ""}.`,
        );
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBulkStatutoryMode = async (mode: "auto" | "off") => {
    if (!canManagePay) {
      toast.error(isSubscriptionReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Permission required.");
      return;
    }
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBatchBusy(true);
    try {
      await bulkSaveStaffStatutoryConfigs(ids, { mode });
      toast.success(
        mode === "auto"
          ? `Enabled PH auto-statutory deductions for ${ids.length} employee${ids.length === 1 ? "" : "s"}.`
          : `Disabled statutory deductions for ${ids.length} employee${ids.length === 1 ? "" : "s"}.`,
      );
      setRefreshTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update statutory settings.");
    } finally {
      setBatchBusy(false);
    }
  };

  const handleOpenReleasePayout = (rows: EnrichedPayslipRow[]) => {
    if (!canManagePay) {
      toast.error(isSubscriptionReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Permission required.");
      return;
    }
    const payable = rows.filter((r) => r.netTakeHomePay > 0);
    if (payable.length === 0) {
      toast.error("No employees have a positive net take-home pay to release.");
      return;
    }
    setPayoutRows(payable);
  };

  const handleVoidPayout = async (payoutId: string) => {
    try {
      await voidPayrollPayout(payoutId);
      toast.success("Payroll payout voided.");
      setRefreshTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not void payout.");
    }
  };

  const hasActiveFilters =
    query.trim() !== "" ||
    roleFilter !== "all" ||
    statusFilter !== "all" ||
    onlyOvertime ||
    onlyStatutory ||
    onlyPayable;

  const clearFilters = () => {
    setQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setOnlyOvertime(false);
    setOnlyStatutory(false);
    setOnlyPayable(false);
  };

  const activePeriodLabel = formatDateRangeLabel(startDate, endDate);
  const targetForGenerate = selectedRows.length > 0 ? selectedRows : currentRows;

  // Loading & unauthorized guards
  if (!isReady) {
    return (
      <div className="w-full max-w-none space-y-2.5 px-3 py-2.5 sm:px-4 lg:px-5">
        <Skeleton className="h-[76px] w-full rounded-xl" />
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[62px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-[540px] w-full rounded-xl" />
      </div>
    );
  }

  if (!canViewPayroll) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-6 py-20 text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <Users className="size-6" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Payroll Access Restricted</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Employee payslip management is available to workspace owners, admins, managers, HR, and
          accountants.
        </p>
        <Button asChild className="mt-5" variant="outline">
          <Link to="/dashboard">Back to Dashboard</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-2.5 px-3 py-2.5 sm:px-4 lg:px-5">
      {isSubscriptionReadOnly ? <ReadOnlyUpgradeNotice /> : null}

      {/* Clean two-row Header & Toolbar */}
      <header className="flex flex-col gap-2">
        <div className="flex min-h-11 items-center">
          <button
            type="button"
            onClick={handleBack}
            aria-label={backButtonText}
            title={backButtonText}
            className="group inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border border-border bg-card pl-2 pr-3.5 text-sm font-semibold text-foreground shadow-[var(--shadow-card)] transition-all duration-150 hover:border-primary/45 hover:bg-secondary/70 hover:text-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-accent"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition-colors duration-150 group-hover:bg-primary/12 group-hover:text-primary">
              <ArrowLeft className="size-4 stroke-[2.2] transition-transform duration-150 group-hover:-translate-x-0.5" />
            </span>
            <span className="truncate whitespace-nowrap">{backButtonText}</span>
          </button>
        </div>

        {/* Row 1: Identity & Primary Actions */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
              <span className="truncate">{(state.shopName || "Daraven").toUpperCase()}</span>
              <span aria-hidden="true">·</span>
              <span>{cadenceInfo.label.toUpperCase()}</span>
            </p>
            <h1 className="mt-0.5 text-lg font-extrabold leading-tight tracking-tight text-foreground sm:truncate sm:text-xl">
              Employee Payslip Management
            </h1>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center sm:gap-1.5">
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full justify-center gap-1.5 rounded-lg border-border bg-card px-3 text-xs font-semibold shadow-none hover:bg-muted/50 whitespace-nowrap sm:h-8 sm:w-auto"
              onClick={handleExportBankCsv}
            >
              <Download className="size-3.5 shrink-0" />
              <span className="truncate sm:hidden">Export</span>
              <span className="hidden sm:inline">Export Bank File</span>
            </Button>
            <Button
              type="button"
              className="h-10 w-full justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap sm:h-8 sm:w-auto"
              onClick={() => setGenerateDialogOpen(true)}
            >
              <Send className="size-3.5 shrink-0" />
              <span className="truncate sm:hidden">
                Generate{selectedRows.length > 0 ? ` (${selectedRows.length})` : ""}
              </span>
              <span className="hidden sm:inline">
                Generate &amp; Send{selectedRows.length > 0 ? ` (${selectedRows.length})` : ""}
              </span>
            </Button>
          </div>
        </div>

        {/* Row 2: Compact Period Toolbar */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Popover open={periodPopoverOpen} onOpenChange={setPeriodPopoverOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1.5 rounded-lg border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-none hover:bg-muted/50"
              >
                <CalendarIcon className="size-3.5 text-muted-foreground" />
                <span className="whitespace-nowrap">{activePeriodLabel}</span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 space-y-3 p-3.5">
              <div className="space-y-1">
                <p className="px-2 pb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Pay Period Presets
                </p>
                {presets.map((preset) => {
                  const isActive = preset.startDate === startDate && preset.endDate === endDate;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setPeriod(preset.startDate, preset.endDate)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        isActive
                          ? "bg-primary/10 font-semibold text-primary"
                          : "text-foreground hover:bg-muted/60",
                      )}
                    >
                      <span>{preset.label}</span>
                      {isActive ? <Check className="size-3.5" /> : null}
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-border pt-3 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Custom Date Range
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="pay-from" className="text-xs">
                      From
                    </Label>
                    <Input
                      id="pay-from"
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pay-to" className="text-xs">
                      To
                    </Label>
                    <Input
                      id="pay-to"
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="w-full h-8 text-xs"
                  disabled={!customFrom || !customTo || customFrom > customTo}
                  onClick={() => setPeriod(customFrom, customTo)}
                >
                  Apply Range
                </Button>
              </div>
            </PopoverContent>
          </Popover>

          {canAdjustOt ? (
            <Popover open={breakPopoverOpen} onOpenChange={setBreakPopoverOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 gap-1.5 rounded-lg border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-none hover:bg-muted/50"
                >
                  <Clock className="size-3.5 text-muted-foreground" />
                  <span className="whitespace-nowrap">
                    Break:{" "}
                    {activeBreakPolicy.defaultBreakMinutes > 0
                      ? `${activeBreakPolicy.defaultBreakMinutes}m`
                      : "Off"}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 space-y-3 p-3.5">
                <div>
                  <p className="text-xs font-bold text-foreground">Unpaid break policy</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Deducted before counting paid time and daily overtime.
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label htmlFor="break-default-mins" className="text-xs">
                      Unpaid break (minutes)
                    </Label>
                    <Input
                      id="break-default-mins"
                      type="number"
                      min={0}
                      max={240}
                      value={breakMinsDraft}
                      onChange={(e) => setBreakMinsDraft(e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="break-applies-after" className="text-xs">
                      Applies to shifts of at least (min)
                    </Label>
                    <Input
                      id="break-applies-after"
                      type="number"
                      min={0}
                      max={1440}
                      value={breakAfterDraft}
                      onChange={(e) => setBreakAfterDraft(e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setBreakPopoverOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={savingBreakPolicy}
                    onClick={() => void handleSaveBreakPolicy()}
                  >
                    {savingBreakPolicy ? "Saving..." : "Save policy"}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          ) : null}

          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground whitespace-nowrap">
            <span className={cn("size-1.5 rounded-full shrink-0", periodStatusBadge.dotClass)} />
            {periodStatusBadge.label}
          </span>
        </div>
      </header>

      {unclosedShiftSummary.missingClockOutCount > 0 || unclosedShiftSummary.openCount > 0 ? (
        <section
          role="status"
          aria-label="Unclosed shifts notice"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p>
              <span className="font-semibold">Excluded from pay totals:</span>{" "}
              {unclosedShiftSummary.missingClockOutCount > 0
                ? `${unclosedShiftSummary.missingClockOutCount} missing clock-out shift${unclosedShiftSummary.missingClockOutCount === 1 ? "" : "s"}`
                : ""}
              {unclosedShiftSummary.missingClockOutCount > 0 && unclosedShiftSummary.openCount > 0
                ? " and "
                : ""}
              {unclosedShiftSummary.openCount > 0
                ? `${unclosedShiftSummary.openCount} ongoing shift${unclosedShiftSummary.openCount === 1 ? "" : "s"}`
                : ""}
              . Open an employee&apos;s Full Breakdown to add missing clock-out times before
              releasing payroll.
            </p>
          </div>
        </section>
      ) : null}

      {unconfirmedCountrySummary.hasUnconfirmedCountry ? (
        <ConfirmPayrollCountryBanner
          unconfirmedCount={unconfirmedCountrySummary.unconfirmedEntities.length}
          affectedEmployeeCount={unconfirmedCountrySummary.affectedEmployeeCount}
          canConfirm={canConfirmPayrollCountry(resolvedRole)}
        />
      ) : null}

      {runWarnings.length > 0 ? (
        <section
          role="status"
          aria-label="Payroll statutory warnings"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              {runWarnings.map((warning) => (
                <p key={`${warning.code}:${warning.message}`}>
                  <span className="font-semibold">{warning.code}:</span> {warning.message}{" "}
                  {shouldLinkWarningToPayrollRules(warning.code) ? (
                    <a
                      href={buildPayrollRulesDeepLink()}
                      className="underline underline-offset-2 hover:opacity-80"
                    >
                      Manage payroll rules
                    </a>
                  ) : null}
                </p>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Slim 4-column KPI strip */}
      <section className="grid grid-cols-2 items-stretch gap-2 sm:gap-2.5 xl:grid-cols-4">
        <div className="flex h-full min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-3 sm:justify-center sm:px-3.5 sm:py-2.5">
          <div className="flex items-start justify-between gap-1.5 sm:items-center sm:gap-2">
            <span className="text-xs font-medium leading-snug text-muted-foreground">
              Total Net Pay
            </span>
            <Banknote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75 sm:mt-0" />
          </div>
          <div className="mt-1.5 flex min-w-0 flex-col items-start gap-0.5 sm:mt-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-2">
            <span className="max-w-full truncate text-base font-extrabold tracking-tight text-foreground tabular-nums sm:text-lg">
              {formatExactPayCurrency(kpis.totalNet, state.currency)}
            </span>
            {kpis.delta ? (
              <span
                className={cn(
                  "text-xs font-semibold tabular-nums whitespace-nowrap",
                  kpis.delta.isPositive && "text-emerald-600 dark:text-emerald-400",
                  kpis.delta.isNegative && "text-rose-600 dark:text-rose-400",
                  !kpis.delta.isPositive && !kpis.delta.isNegative && "text-muted-foreground",
                )}
              >
                {kpis.delta.label}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                Current period
              </span>
            )}
          </div>
        </div>

        <div className="flex h-full min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-3 sm:justify-center sm:px-3.5 sm:py-2.5">
          <div className="flex items-start justify-between gap-1.5 sm:items-center sm:gap-2">
            <span className="text-xs font-medium leading-snug text-muted-foreground">
              Employees Paid
            </span>
            <UserCheck className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75 sm:mt-0" />
          </div>
          <div className="mt-1.5 flex min-w-0 flex-col items-start gap-0.5 sm:mt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-2">
            <span className="max-w-full truncate text-base font-extrabold tracking-tight text-foreground tabular-nums sm:text-lg">
              {kpis.paidCount} / {kpis.totalStaff}
            </span>
            <span className="inline-flex items-center text-xs font-semibold text-foreground/80 tabular-nums whitespace-nowrap sm:rounded-full sm:border sm:border-border sm:bg-muted/60 sm:px-2 sm:py-0">
              {kpis.pendingCount} Pending
            </span>
          </div>
        </div>

        <div className="flex h-full min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-3 sm:justify-center sm:px-3.5 sm:py-2.5">
          <div className="flex items-start justify-between gap-1.5 sm:items-center sm:gap-2">
            <span className="text-xs font-medium leading-snug text-muted-foreground">
              Pending Review
            </span>
            <FileText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75 sm:mt-0" />
          </div>
          <div className="mt-1.5 flex min-w-0 flex-col items-start gap-0.5 sm:mt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-2">
            <span className="max-w-full truncate text-base font-extrabold tracking-tight text-foreground tabular-nums sm:text-lg">
              {kpis.pendingCount} {kpis.pendingCount === 1 ? "Employee" : "Employees"}
            </span>
            {kpis.pendingCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap sm:rounded-full sm:bg-amber-100 sm:px-2 sm:py-0 sm:text-amber-800 sm:dark:bg-amber-500/20">
                <AlertTriangle className="size-3 shrink-0 sm:size-2.5" />
                Needs approval
              </span>
            ) : (
              <span className="inline-flex items-center text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap sm:rounded-full sm:bg-emerald-100 sm:px-2 sm:py-0 sm:dark:bg-emerald-500/20">
                All reviewed
              </span>
            )}
          </div>
        </div>

        <div className="flex h-full min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-3 sm:justify-center sm:px-3.5 sm:py-2.5">
          <div className="flex items-start justify-between gap-1.5 sm:items-center sm:gap-2">
            <span className="text-xs font-medium leading-snug text-muted-foreground">
              Gov&apos;t Contributions
            </span>
            <Landmark className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75 sm:mt-0" />
          </div>
          <div className="mt-1.5 flex min-w-0 flex-col items-start gap-0.5 sm:mt-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-2">
            <span className="max-w-full truncate text-base font-extrabold tracking-tight text-foreground tabular-nums sm:text-lg">
              {formatExactPayCurrency(kpis.totalStatutory, state.currency)}
            </span>
            <span className="text-xs leading-snug text-muted-foreground sm:max-w-full sm:truncate sm:whitespace-nowrap">
              SSS · PH · HDMF · BIR
            </span>
          </div>
        </div>
      </section>

      {/* Full-width ultra-compact employee table (slide-out preview drawer opens on click) */}
      <section className="w-full min-w-0">
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          {/* Compact filter toolbar inside card */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
            <div className="relative min-w-[200px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search employee name or ID..."
                className="h-8 rounded-lg border-border bg-background pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="h-8 w-auto min-w-[118px] gap-1 rounded-lg border-border bg-card px-2.5 text-xs font-medium">
                  <span className="text-muted-foreground">Role:</span>
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {roleOptions.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as "all" | PayslipStatus)}
              >
                <SelectTrigger className="h-8 w-auto min-w-[118px] gap-1 rounded-lg border-border bg-card px-2.5 text-xs font-medium">
                  <span className="text-muted-foreground">Status:</span>
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="released">Released</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                </SelectContent>
              </Select>

              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={cn(
                      "h-8 gap-1.5 rounded-lg border-border bg-card px-2.5 text-xs font-medium shadow-none",
                      (onlyOvertime || onlyStatutory || onlyPayable) &&
                        "border-primary/40 text-primary",
                    )}
                  >
                    <SlidersHorizontal className="size-3.5" />
                    Filters
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 space-y-2.5 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Filter Rows
                  </p>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={onlyOvertime}
                      onCheckedChange={(v) => setOnlyOvertime(v === true)}
                    />
                    Has overtime hours
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={onlyStatutory}
                      onCheckedChange={(v) => setOnlyStatutory(v === true)}
                    />
                    Statutory deductions active
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={onlyPayable}
                      onCheckedChange={(v) => setOnlyPayable(v === true)}
                    />
                    Payable net pay &gt; 0
                  </label>
                  {hasActiveFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-full text-xs"
                      onClick={clearFilters}
                    >
                      Clear all filters
                    </Button>
                  ) : null}
                </PopoverContent>
              </Popover>

              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 rounded-lg border-border bg-card px-2.5 text-xs font-medium shadow-none"
                  >
                    <Columns3 className="size-3.5" />
                    Columns
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-48 space-y-2.5 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Visible Columns
                  </p>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={visibleCols.gross}
                      onCheckedChange={(v) =>
                        setVisibleCols((prev) => ({ ...prev, gross: v === true }))
                      }
                    />
                    Gross Pay
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={visibleCols.deductions}
                      onCheckedChange={(v) =>
                        setVisibleCols((prev) => ({ ...prev, deductions: v === true }))
                      }
                    />
                    Deductions
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={visibleCols.tags}
                      disabled={!visibleCols.deductions}
                      onCheckedChange={(v) =>
                        setVisibleCols((prev) => ({ ...prev, tags: v === true }))
                      }
                    />
                    Breakdown tags
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={visibleCols.status}
                      onCheckedChange={(v) =>
                        setVisibleCols((prev) => ({ ...prev, status: v === true }))
                      }
                    />
                    Status
                  </label>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Contextual bulk bar */}
          {selectedRows.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/20 bg-primary/[0.06] px-4 py-2 text-xs">
              <span className="font-semibold text-primary tabular-nums">
                {selectedRows.length} selected
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {canManagePay ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs bg-card"
                      disabled={batchBusy}
                      onClick={() => handleOpenReleasePayout(selectedRows)}
                    >
                      <Wallet className="mr-1 size-3" />
                      Release selected
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs bg-card"
                      disabled={batchBusy}
                      onClick={() => handleBulkStatutoryMode("auto")}
                    >
                      Auto PH on
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs bg-card"
                      disabled={batchBusy}
                      onClick={() => handleBulkStatutoryMode("off")}
                    >
                      Statutory off
                    </Button>
                  </>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs bg-card"
                  disabled={batchBusy}
                  onClick={() => handleBatchSendEmails(selectedRows)}
                >
                  <Mail className="mr-1 size-3" />
                  Send emails
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-muted-foreground"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear
                </Button>
              </div>
            </div>
          ) : null}

          {/* Table body */}
          {loadingLogs && currentRows.length === 0 ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          ) : state.staff.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <Users className="size-5" />
              </div>
              <h2 className="text-base font-bold text-foreground">No employees yet</h2>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Add staff members with daily rates to start computing employee payslips and
                statutory contributions.
              </p>
              <Button asChild size="sm" className="mt-4">
                <Link to="/employees">Go to Employees</Link>
              </Button>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <p className="text-sm font-semibold text-foreground">No matching employee payslips</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try adjusting your search or filter selections.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                    <th className="w-9 px-3 py-2">
                      <Checkbox
                        aria-label="Select all rows on page"
                        checked={allPageChecked}
                        onCheckedChange={togglePageChecked}
                      />
                    </th>
                    <th className="px-2.5 py-2">Employee</th>
                    {visibleCols.gross ? (
                      <th className="px-2.5 py-2 text-right whitespace-nowrap">Gross Pay</th>
                    ) : null}
                    {visibleCols.deductions ? (
                      <th className="px-2.5 py-2 whitespace-nowrap">Deductions</th>
                    ) : null}
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">Net Pay</th>
                    {visibleCols.status ? (
                      <th className="px-2.5 py-2 whitespace-nowrap">Status</th>
                    ) : null}
                    <th className="px-3 py-2 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {paginatedRows.map((row) => {
                    const isSelected = previewOpen && activeRow?.staffId === row.staffId;
                    const isChecked = selectedIds.has(row.staffId);
                    return (
                      <tr
                        key={row.staffId}
                        onClick={() => {
                          setActiveStaffId(row.staffId);
                          setPreviewOpen(true);
                        }}
                        className={cn(
                          "cursor-pointer transition-colors hover:bg-muted/40",
                          isSelected &&
                            "bg-primary/[0.05] shadow-[inset_3px_0_0_hsl(var(--primary))]",
                        )}
                      >
                        <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label={`Select ${row.name}`}
                            checked={isChecked}
                            onCheckedChange={() => toggleRowChecked(row.staffId)}
                          />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <div className="flex items-center gap-2.5">
                            <StaffAvatar
                              name={row.name}
                              avatarUrl={row.avatarUrl}
                              defaultAvatar={row.defaultAvatar}
                              seed={row.staffId}
                              size="xs"
                            />
                            <div className="flex min-w-0 flex-col md:flex-row md:items-center md:gap-2">
                              <span className="truncate text-xs font-semibold text-foreground leading-tight">
                                {row.name}
                              </span>
                              <span className="truncate text-xs text-muted-foreground leading-tight">
                                {row.role} · {row.employeeCode || row.staffId.slice(0, 8)}
                              </span>
                            </div>
                          </div>
                        </td>
                        {visibleCols.gross ? (
                          <td className="px-2.5 py-1.5 text-right text-xs font-medium text-foreground tabular-nums whitespace-nowrap">
                            {formatExactPayCurrency(row.grossEarnings, state.currency)}
                          </td>
                        ) : null}
                        {visibleCols.deductions ? (
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-foreground tabular-nums">
                                {formatExactPayCurrency(row.totalDeductions, state.currency)}
                              </span>
                              {visibleCols.tags &&
                              (row.statutory.activeTags.length > 0 ||
                                (orchestratedByStaffId[row.staffId]?.warnings.length ?? 0) > 0) ? (
                                <div className="flex items-center gap-1">
                                  {row.statutory.activeTags.map((tag) => (
                                    <span
                                      key={tag}
                                      className="inline-flex items-center rounded border border-border/80 bg-muted/60 px-1 py-0 text-xs font-medium text-muted-foreground leading-4 whitespace-nowrap"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                  {(orchestratedByStaffId[row.staffId]?.warnings ?? []).map(
                                    (warning) => (
                                      <span
                                        key={`${warning.code}:${warning.message}`}
                                        title={warning.message}
                                        className="inline-flex items-center rounded border border-amber-500/50 bg-amber-500/10 px-1 py-0 text-xs font-semibold text-amber-800 dark:text-amber-200 leading-4 whitespace-nowrap"
                                      >
                                        {warning.code}
                                      </span>
                                    ),
                                  )}
                                </div>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
                        <td className="px-2.5 py-1.5 text-right text-xs font-bold text-foreground tabular-nums whitespace-nowrap">
                          {formatExactPayCurrency(row.netTakeHomePay, state.currency)}
                        </td>
                        {visibleCols.status ? (
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold capitalize leading-none",
                                row.status === "released" &&
                                  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
                                row.status === "pending" &&
                                  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
                                row.status === "draft" &&
                                  "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                              )}
                            >
                              {row.status}
                            </span>
                          </td>
                        ) : null}
                        <td
                          className="px-3 py-1.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-0.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-foreground"
                              title="Preview payslip"
                              onClick={() => {
                                setActiveStaffId(row.staffId);
                                setPreviewOpen(true);
                              }}
                            >
                              <Eye className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-foreground"
                              title={row.email ? `Email ${row.email} via Gmail` : "Send via Gmail"}
                              onClick={() => setGmailPayslipRow(row)}
                            >
                              <Mail className="size-3.5" />
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-7 text-muted-foreground hover:text-foreground"
                                  title="More actions"
                                >
                                  <MoreHorizontal className="size-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                {canManagePay ? (
                                  <DropdownMenuItem onClick={() => setEditingRow(row)}>
                                    <Pencil className="mr-2 size-3.5" />
                                    Edit pay &amp; deductions
                                  </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuItem onClick={() => setBreakdownRow(row)}>
                                  <Eye className="mr-2 size-3.5" />
                                  Full breakdown
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handlePrintPdf([row])}>
                                  <Download className="mr-2 size-3.5" />
                                  Download PDF
                                </DropdownMenuItem>
                                {canManagePay ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() => handleOpenReleasePayout([row])}
                                    >
                                      <Wallet className="mr-2 size-3.5" />
                                      {row.hasPaidPayout
                                        ? "Record additional payout"
                                        : "Release payout"}
                                    </DropdownMenuItem>
                                    {row.hasPaidPayout ? (
                                      <DropdownMenuItem
                                        className="text-destructive focus:text-destructive"
                                        onClick={() => {
                                          setActiveStaffId(row.staffId);
                                          setBreakdownRow(row);
                                        }}
                                      >
                                        <AlertTriangle className="mr-2 size-3.5" />
                                        Void payout…
                                      </DropdownMenuItem>
                                    ) : null}
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Footer pagination */}
          {filteredRows.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(page - 1) * PAGE_SIZE + 1}–
                {Math.min(page * PAGE_SIZE, filteredRows.length)} of {filteredRows.length} employee
                {filteredRows.length === 1 ? "" : "s"}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                {Array.from({ length: totalPages })
                  .slice(0, 6)
                  .map((_, idx) => {
                    const pNum = idx + 1;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => setPage(pNum)}
                        className={cn(
                          "flex size-7 items-center justify-center rounded-md text-xs font-semibold tabular-nums transition-colors",
                          page === pNum
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        {pNum}
                      </button>
                    );
                  })}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Slide-out Payslip Preview Drawer */}
      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent
          side="right"
          className="w-[min(94vw,440px)] bg-card p-5 sm:max-w-[440px] sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pr-12 sm:pr-11">
            <SheetTitle className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Payslip Preview
            </SheetTitle>
            {activeRow ? (
              <div className="flex items-center gap-1.5">
                {canManagePay ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    title="Edit pay & statutory deductions"
                    onClick={() => setEditingRow(activeRow)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                ) : null}
                <Badge
                  variant="outline"
                  className="rounded-full bg-muted/50 px-2.5 py-0.5 text-xs font-semibold text-foreground/80 whitespace-nowrap"
                >
                  {activeRow.refCode}
                </Badge>
              </div>
            ) : null}
          </div>
          <SheetDescription className="sr-only">
            Itemized employee payslip preview with earnings, statutory deductions, PDF download, and
            email delivery actions.
          </SheetDescription>

          {!activeRow ? (
            <div className="py-16 text-center text-xs text-muted-foreground">
              Select an employee row to preview their payslip.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Identity */}
              <div className="flex items-center gap-3.5">
                <StaffAvatar
                  name={activeRow.name}
                  avatarUrl={activeRow.avatarUrl}
                  defaultAvatar={activeRow.defaultAvatar}
                  seed={activeRow.staffId}
                  size="lg"
                />
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold text-foreground">{activeRow.name}</h2>
                  <p className="truncate text-xs text-muted-foreground">{activeRow.role}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    Employee ID: {activeRow.employeeCode || "—"} | Tax Status:{" "}
                    {activeRow.statutory.taxStatus}
                  </p>
                </div>
              </div>

              <p className="text-xs font-medium text-foreground">
                Pay Period: {activePeriodLabel}{" "}
                <span className="text-muted-foreground">
                  ({cadenceInfo.label.replace(" Payroll", "")})
                </span>
              </p>

              {/* EARNINGS box */}
              <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3.5">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
                  Earnings
                </p>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      Basic Pay{activeRow.isBasePayOverridden ? " (Override)" : ""}
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(
                        activeRow.isBasePayOverridden
                          ? activeRow.effectiveBasePay
                          : activeRow.regularPay,
                        state.currency,
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      Overtime ({(activeRow.overtimeMinutes / 60).toFixed(1)} hrs)
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(
                        activeRow.isBasePayOverridden ? 0 : activeRow.overtimePay,
                        state.currency,
                      )}
                    </span>
                  </div>
                  {activeRow.additionAmount > 0 ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{activeRow.allowanceLabel}</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {formatExactPayCurrency(activeRow.additionAmount, state.currency)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-xs font-bold text-foreground">
                    <span>Total Gross Earnings</span>
                    <span className="tabular-nums">
                      {formatExactPayCurrency(activeRow.grossEarnings, state.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* STATUTORY & TAX DEDUCTIONS box */}
              <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
                    Statutory &amp; Tax Deductions
                  </p>
                  {canManagePay ? (
                    <button
                      type="button"
                      onClick={() => setEditingRow(activeRow)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      {activeRow.statutory.mode === "off" ? "Enable" : "Edit"}
                    </button>
                  ) : null}
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">SSS Contribution</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(activeRow.statutory.sssEmployee, state.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">PhilHealth</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(
                        activeRow.statutory.philHealthEmployee,
                        state.currency,
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Pag-IBIG Fund</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(activeRow.statutory.pagIbigEmployee, state.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Withholding Tax (BIR)</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatExactPayCurrency(activeRow.statutory.withholdingTax, state.currency)}
                    </span>
                  </div>
                  {activeRow.otherDeductions > 0 ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{activeRow.otherDeductionLabel}</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {formatExactPayCurrency(activeRow.otherDeductions, state.currency)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-xs font-bold text-foreground">
                    <span>Total Deductions</span>
                    <span className="tabular-nums">
                      {formatExactPayCurrency(activeRow.totalDeductions, state.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Deep-navy Net Take-Home Pay Banner */}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-navy px-4 py-3.5 text-white">
                <span className="text-xs font-bold uppercase tracking-[0.06em] text-white/90">
                  Net Take-Home Pay
                </span>
                <span className="text-xl font-extrabold tabular-nums">
                  {formatExactPayCurrency(activeRow.netTakeHomePay, state.currency)}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <Button
                  type="button"
                  className="h-10 w-full gap-1.5 rounded-xl text-xs font-semibold"
                  onClick={() => setGmailPayslipRow(activeRow)}
                >
                  <Mail className="size-3.5" />
                  Send via Gmail
                </Button>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 gap-1.5 rounded-xl text-xs font-semibold"
                    onClick={() => handlePrintPdf([activeRow])}
                  >
                    <Download className="size-3.5" />
                    Download PDF
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 gap-1.5 rounded-xl text-xs font-semibold"
                    disabled={sendingStaffId === activeRow.staffId}
                    onClick={() => handleSendSingleEmail(activeRow)}
                  >
                    <Send className="size-3.5" />
                    {sendingStaffId === activeRow.staffId ? "Sending..." : "Server Email"}
                  </Button>
                </div>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewOpen(false);
                    setBreakdownRow(activeRow);
                  }}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  View Full Payroll Breakdown
                </button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Generate & Send Payslips Modal */}
      <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Generate &amp; Send Payslips</DialogTitle>
            <DialogDescription>
              {selectedRows.length > 0
                ? `${selectedRows.length} selected employee${selectedRows.length === 1 ? "" : "s"}`
                : `All ${currentRows.length} employee${currentRows.length === 1 ? "" : "s"}`}{" "}
              for {activePeriodLabel}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            {canManagePay ? (
              <button
                type="button"
                onClick={() => {
                  setGenerateDialogOpen(false);
                  handleOpenReleasePayout(
                    selectedRows.length > 0
                      ? selectedRows
                      : currentRows.filter((r) => r.status !== "released" && r.netTakeHomePay > 0),
                  );
                }}
                className="flex w-full items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-muted/40"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Wallet className="size-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    Release Payroll Payout
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Mark payslips as released and post net take-home totals to Expenses and Cash
                    Drawer.
                  </p>
                </div>
              </button>
            ) : null}

            <button
              type="button"
              disabled={batchBusy}
              onClick={() => {
                setGenerateDialogOpen(false);
                void handleBatchSendEmails(targetForGenerate);
              }}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-muted/40 disabled:opacity-60"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                <Mail className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">Send Payslip Emails</div>
                <p className="text-xs text-muted-foreground">
                  Email formatted payslips to every targeted employee with a saved email address.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setGenerateDialogOpen(false);
                handlePrintPdf(targetForGenerate);
              }}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-muted/40"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                <Printer className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">
                  Print / Download All as PDF
                </div>
                <p className="text-xs text-muted-foreground">
                  Open clean, print-ready payslip sheets for all targeted employees.
                </p>
              </div>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Pay & Statutory Deductions Dialog */}
      <PayslipStatutoryDialog
        open={Boolean(editingRow)}
        onClose={() => setEditingRow(null)}
        row={editingRow}
        startDate={startDate}
        endDate={endDate}
        periodFactor={periodFactor}
        currency={
          (editingRow
            ? state.payrollContexts?.[editingRow.staffId]?.legalEntity?.currencyCode
            : null) || state.currency
        }
        fallbackCountryCode={state.country}
        payrollContext={editingRow ? (state.payrollContexts?.[editingRow.staffId] ?? null) : null}
        onSaved={() => setRefreshTick((t) => t + 1)}
      />

      {/* Full Payroll Breakdown Dialog */}
      <PayslipFullBreakdownDialog
        open={Boolean(breakdownRow)}
        onClose={() => setBreakdownRow(null)}
        row={
          breakdownRow
            ? (currentRows.find((r) => r.staffId === breakdownRow.staffId) ?? breakdownRow)
            : null
        }
        startDate={startDate}
        endDate={endDate}
        currency={
          (breakdownRow
            ? (orchestratedByStaffId[breakdownRow.staffId]?.currencyCode ??
              state.payrollContexts?.[breakdownRow.staffId]?.legalEntity?.currencyCode)
            : null) || state.currency
        }
        entityCountryCode={
          breakdownRow
            ? (orchestratedByStaffId[breakdownRow.staffId]?.countryCode ??
              state.payrollContexts?.[breakdownRow.staffId]?.legalEntity?.countryCode ??
              null)
            : null
        }
        entityLocale={
          breakdownRow
            ? (orchestratedByStaffId[breakdownRow.staffId]?.locale ??
              state.payrollContexts?.[breakdownRow.staffId]?.legalEntity?.locale ??
              null)
            : null
        }
        entityLegalName={
          breakdownRow
            ? (state.payrollContexts?.[breakdownRow.staffId]?.legalEntity?.legalName ?? null)
            : null
        }
        lines={breakdownRow ? (orchestratedByStaffId[breakdownRow.staffId]?.lines ?? null) : null}
        warnings={
          breakdownRow ? (orchestratedByStaffId[breakdownRow.staffId]?.warnings ?? null) : null
        }
        overlappingPayouts={
          breakdownRow
            ? findOverlappingPayrollPayouts({
                payouts: state.payrollPayouts,
                staffId: breakdownRow.staffId,
                startDate,
                endDate,
              }).map((m) => m.payout)
            : activeOverlappingPayouts
        }
        canAdjustOvertime={canAdjustOt}
        canManagePay={canManagePay}
        sendingEmail={sendingStaffId === breakdownRow?.staffId}
        onEditAdjustments={(row) => setEditingRow(row)}
        onAdjustShiftOvertime={(shift) => {
          setOtTarget({
            shiftId: shift.id,
            employeeName: shift.employeeName,
            workDate: shift.workDate,
            clockInLabel: shift.clockInLabel,
            clockOutLabel: shift.clockOutLabel,
            workedMinutes: shift.workedMinutes,
            grossMinutes: shift.grossMinutes,
            breakMinutes: shift.breakMinutes,
            unpaidBreakMinutes: shift.unpaidBreakMinutes ?? null,
            currentOvertimeMinutes: shift.overtimeMinutes,
            overtimeSource: shift.overtimeSource,
            timeIn: shift.timeIn,
            timeOut: shift.timeOut,
            dailyRate: shift.dailyRate,
            overtimeMode: shift.overtimeMode,
            overtimeMultiplier: shift.overtimeMultiplier,
            overtimeHourlyRate: shift.overtimeHourlyRate,
            currency: state.currency,
            isMissingClockOut: shift.isMissingClockOut,
            isOpenShift: shift.isOpenShift,
            notes: shift.notes,
          });
        }}
        onVoidPayout={handleVoidPayout}
        onDownloadPdf={(row) => handlePrintPdf([row])}
        onSendEmail={(row) => void handleSendSingleEmail(row)}
        onSendGmail={(row) => setGmailPayslipRow(row)}
      />

      {/* Shift Overtime Override Dialog */}
      <ShiftOvertimeDialog
        target={otTarget}
        onClose={() => setOtTarget(null)}
        onSaved={() => setRefreshTick((t) => t + 1)}
      />

      {/* Payroll Payout Release Dialog */}
      <PayrollPayoutDialog
        open={Boolean(payoutRows)}
        onClose={() => setPayoutRows(null)}
        onConfirmed={() => {
          setPayoutRows(null);
          setSelectedIds(new Set());
          setRefreshTick((t) => t + 1);
        }}
        startDate={startDate}
        endDate={endDate}
        currency={state.currency}
        selectedPayslips={(payoutRows ?? []).map(toPayoutPayslipData)}
        duplicateMatches={duplicateNotices}
      />

      {gmailPayslipRow &&
        (() => {
          const resolvedRow =
            currentRows.find((r) => r.staffId === gmailPayslipRow.staffId) ?? gmailPayslipRow;
          const resolvedCurrency =
            orchestratedByStaffId[resolvedRow.staffId]?.currencyCode ??
            state.payrollContexts?.[resolvedRow.staffId]?.legalEntity?.currencyCode ??
            state.currencyCode;
          const payload = buildPayslipGmailPayload({
            row: resolvedRow,
            businessName: state.shopName,
            businessAddress: state.address,
            businessTin: state.tin,
            currencyCode: resolvedCurrency,
            startDate,
            endDate,
          });
          return (
            <GmailComposeDialog
              open={Boolean(gmailPayslipRow)}
              onOpenChange={(next) => !next && setGmailPayslipRow(null)}
              title="Send payslip"
              description="Review the formatted payslip layout below, then click HTML draft to copy it and open Gmail."
              initialTo={payload.to}
              initialSubject={payload.subject}
              initialBodyText={payload.bodyText}
              initialBodyHtml={payload.bodyHtml}
              documentLabel={payload.documentLabel}
            />
          );
        })()}
    </div>
  );
}
