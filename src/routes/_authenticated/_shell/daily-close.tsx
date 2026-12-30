import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  Download,
  FileText,
  Lock,
  Printer,
  Search,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import {
  ActionBar,
  BackHeader,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { CashInOutDialog } from "@/components/cash-drawer-dialog";
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  startOfBusinessDayIso,
  useBusinessDateKey,
  validateCustomDateRange,
} from "@/lib/date-range";
import { formatCurrencyExact, formatDateTime } from "@/lib/format";
import { usePagination } from "@/lib/pagination";
import {
  buildEJournalCsvExport,
  buildEJournalEntries,
  buildEJournalTxtExport,
  buildReadingPreviewFromSales,
  computeAccumulatingGrandTotalSummary,
  computeCashDrawerTotalsFromSales,
  computeExpectedDrawerCash,
  downloadTextFile,
  filterEJournalEntries,
  formatReadingTapeLines,
  formatTenderLabel,
  getNextZReadingNumber,
  hasZReadingForDayAndRegister,
  printPlainTape,
  printReadingTape,
  toBusinessDateStr,
  type EJournalEntry,
  type EJournalEntryType,
  type ReadingHeaderContext,
  type XReadingRecord,
} from "@/lib/pos-readings";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { useShopStore, type ZReadingSummary } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { getCountryPack } from "@/lib/tax/packs";
import { buildPhPosComplianceFooterLines } from "@/lib/tax/receipt-template";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { cn } from "@/lib/utils";

const DAILY_CLOSE_TABS = ["z", "x", "ejournal", "cash"] as const;
type DailyCloseTab = (typeof DAILY_CLOSE_TABS)[number];

export const Route = createFileRoute("/_authenticated/_shell/daily-close")({
  validateSearch: (search: Record<string, unknown>): { tab?: DailyCloseTab } => {
    const raw = search.tab;
    return typeof raw === "string" && (DAILY_CLOSE_TABS as readonly string[]).includes(raw)
      ? { tab: raw as DailyCloseTab }
      : {};
  },
  component: DailyClosePage,
});

type TapeInspectTarget =
  | { kind: "x"; reading: XReadingRecord }
  | { kind: "z"; reading: ZReadingSummary }
  | { kind: "ejournal"; entry: EJournalEntry };

function DailyClosePage() {
  const { tab: routeTab } = Route.useSearch();
  const {
    state,
    loading,
    openRegister,
    updateRegisterMetadata,
    addCashTransaction,
    generateXReading,
    closeDay,
    logReadingAudit,
  } = useShopStore();
  const formatMoney = (amount: number) =>
    formatCurrencyExact(amount, state.currencyCode || state.currency || "PHP");
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly
    ? "Renew in Billing to close day, save X-Readings, or move cash"
    : undefined;

  const [tab, setTab] = useState<DailyCloseTab>(routeTab ?? "z");
  const [cashModalOpen, setCashModalOpen] = useState(false);

  useEffect(() => {
    if (routeTab) {
      setTab(routeTab);
    }
  }, [routeTab]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>("active");
  const [countedCash, setCountedCash] = useState("");
  const [openingCashInput, setOpeningCashInput] = useState("");
  const [cashMoveType, setCashMoveType] = useState<"in" | "out">("out");
  const [cashMoveAmt, setCashMoveAmt] = useState("");
  const [cashMoveReason, setCashMoveReason] = useState("");
  const [busy, setBusy] = useState(false);

  // E-Journal filters
  const [ejType, setEjType] = useState<"all" | EJournalEntryType>("all");
  const [ejFromDate, setEjFromDate] = useState("");
  const [ejToDate, setEjToDate] = useState("");
  const [ejQuery, setEjQuery] = useState("");
  const [regMinInput, setRegMinInput] = useState("");
  const [regSerialInput, setRegSerialInput] = useState("");
  const [regPtuInput, setRegPtuInput] = useState("");

  const [inspectedTape, setInspectedTape] = useState<TapeInspectTarget | null>(null);

  const taxWorkspaceQuery = useQuery({
    queryKey: ["tax-workspace-readings", state.businessId],
    enabled: Boolean(state.businessId),
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  const activeProfile = taxWorkspaceQuery.data?.profile ?? null;

  const effectiveRegisterId = useMemo(() => {
    if (selectedRegisterId === "all") return null;
    if (selectedRegisterId === "active") return state.activeRegisterId;
    return selectedRegisterId;
  }, [selectedRegisterId, state.activeRegisterId]);

  const effectiveRegister = useMemo(
    () =>
      effectiveRegisterId
        ? (state.cashRegisters.find((r) => r.id === effectiveRegisterId) ?? null)
        : null,
    [state.cashRegisters, effectiveRegisterId],
  );

  useEffect(() => {
    setRegMinInput(effectiveRegister?.machineIdNo ?? "");
    setRegSerialInput(effectiveRegister?.serialNumber ?? "");
    setRegPtuInput(effectiveRegister?.posPtuNo ?? "");
  }, [
    effectiveRegister?.id,
    effectiveRegister?.machineIdNo,
    effectiveRegister?.serialNumber,
    effectiveRegister?.posPtuNo,
  ]);

  const readingHeader: ReadingHeaderContext = useMemo(() => {
    const fallbackCountryCode = resolvePackCountryCode(state.country || "PH");
    const resolvedCountryCode = activeProfile?.countryCode ?? fallbackCountryCode;
    const pack = getCountryPack(resolvedCountryCode);
    const resolvedTaxStatus =
      activeProfile?.taxStatus ??
      (state.taxStatus ||
        (resolvedCountryCode === "PH"
          ? state.vatRegistered
            ? "vat_registered"
            : "non_vat"
          : undefined));
    const taxStatusLabel =
      (resolvedTaxStatus
        ? pack.statuses.find((s) => s.value === resolvedTaxStatus)?.label
        : undefined) ??
      (state.vatRegistered
        ? "VAT-Registered"
        : resolvedCountryCode === "PH"
          ? "Non-VAT"
          : undefined);
    const invConfig = activeProfile?.invoiceTemplateConfig;
    const resolvedMin =
      effectiveRegister?.machineIdNo?.trim() || invConfig?.machineIdNo?.trim() || undefined;
    const resolvedSerial =
      effectiveRegister?.serialNumber?.trim() || invConfig?.posSerialNo?.trim() || undefined;
    const resolvedPtu =
      effectiveRegister?.posPtuNo?.trim() || invConfig?.posPtuNo?.trim() || undefined;

    const rawComplianceLines = activeProfile ? buildPhPosComplianceFooterLines(activeProfile) : [];
    const complianceLines = rawComplianceLines.filter((line) => {
      const lower = line.toLowerCase();
      if (resolvedMin && lower.startsWith("min:")) return false;
      if (resolvedSerial && lower.startsWith("s/n:")) return false;
      if (resolvedPtu && lower.startsWith("ptu no.:")) return false;
      return true;
    });

    const primaryAddress =
      state.useRegisteredAddress && activeProfile?.registeredAddress?.trim()
        ? activeProfile.registeredAddress.trim()
        : state.customAddress?.trim() || state.address?.trim() || "";
    return {
      shopName: state.shopName || "My Shop",
      legalEntityName: activeProfile?.legalEntityName || undefined,
      addressLines: primaryAddress ? [primaryAddress] : [],
      shopAddress: primaryAddress || undefined,
      shopPhone: state.userPhone || undefined,
      tin: activeProfile?.tin || state.tin || undefined,
      tinBranchCode: activeProfile?.tinBranchCode || undefined,
      min: resolvedMin,
      serialNumber: resolvedSerial,
      ptuNo: resolvedPtu,
      countryCode: resolvedCountryCode,
      taxStatus: resolvedTaxStatus,
      taxStatusLabel,
      complianceLines,
      currencyCode: state.currencyCode || "PHP",
      vatRegistered: state.vatRegistered,
      showVat: state.showVatOnReceipt,
      timeZone: state.timezone || undefined,
    };
  }, [activeProfile, effectiveRegister, state]);

  const registerNamesById = useMemo(
    () => new Map(state.cashRegisters.map((r) => [r.id, r.name])),
    [state.cashRegisters],
  );

  const activeRegisterLabel = useMemo(() => {
    if (!effectiveRegisterId) return "All registers";
    return registerNamesById.get(effectiveRegisterId) ?? "Main till";
  }, [effectiveRegisterId, registerNamesById]);

  const shopTimeZone = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayStr = useBusinessDateKey(shopTimeZone);

  const grandTotalSummary = useMemo(
    () =>
      computeAccumulatingGrandTotalSummary({
        lastGrandTotal: state.lastGrandTotal,
        sales: state.sales,
        zReadings: state.zReadings,
        businessDate: todayStr,
        registerId: effectiveRegisterId,
        timeZone: state.timezone || undefined,
      }),
    [
      state.lastGrandTotal,
      state.sales,
      state.zReadings,
      todayStr,
      effectiveRegisterId,
      state.timezone,
    ],
  );

  const todaysSalesList = useMemo(
    () =>
      state.sales.filter(
        (s) =>
          toBusinessDateStr(s.createdAt, state.timezone || undefined) === todayStr &&
          (!effectiveRegisterId || !s.registerId || s.registerId === effectiveRegisterId),
      ),
    [state.sales, state.timezone, todayStr, effectiveRegisterId],
  );

  const isTodayZLocked = useMemo(
    () =>
      hasZReadingForDayAndRegister(
        state.zReadings,
        todayStr,
        effectiveRegisterId,
        effectiveRegister,
      ),
    [state.zReadings, todayStr, effectiveRegisterId, effectiveRegister],
  );

  const todayLockedZ = useMemo(() => {
    if (!isTodayZLocked) return null;
    const matches = state.zReadings.filter(
      (z) =>
        z.readingDate === todayStr &&
        (!effectiveRegisterId
          ? !z.registerId
          : !z.registerId || z.registerId === effectiveRegisterId),
    );
    return matches.sort((a, b) => b.zNumber - a.zNumber)[0] ?? null;
  }, [isTodayZLocked, state.zReadings, todayStr, effectiveRegisterId]);

  const { cashSales: cashSalesToday, cashRefunds: cashRefundsToday } = useMemo(
    () => computeCashDrawerTotalsFromSales(todaysSalesList),
    [todaysSalesList],
  );

  const expectedCash = computeExpectedDrawerCash({
    openingCash: state.openingCash,
    cashSales: cashSalesToday,
    cashAdded: state.cashAddedToday,
    cashRemoved: state.cashRemovedToday,
    cashRefunds: cashRefundsToday,
  });
  const counted = countedCash === "" ? expectedCash : Number(countedCash) || 0;
  const cashDiff = Math.round((counted - expectedCash + Number.EPSILON) * 100) / 100;

  const nextZNumber = useMemo(
    () => getNextZReadingNumber(state.zReadings, effectiveRegisterId),
    [state.zReadings, effectiveRegisterId],
  );

  const liveZPreview = useMemo(() => {
    const preview = buildReadingPreviewFromSales({
      kind: "z",
      readingDate: todayStr,
      periodStart: startOfBusinessDayIso(todayStr, shopTimeZone),
      periodEnd: new Date().toISOString(),
      nextCounter: nextZNumber,
      beginningGrandTotal: grandTotalSummary.dayOpeningGrandTotal,
      registerId: effectiveRegisterId,
      registerName: activeRegisterLabel,
      generatedBy: state.userName || "Manager",
      sales: todaysSalesList,
      openingCash: state.openingCash,
      cashAdded: state.cashAddedToday,
      cashRemoved: state.cashRemovedToday,
      vatRegistered: state.vatRegistered,
      countedCash: countedCash === "" ? null : counted,
    });
    return {
      ...preview,
      endingGrandTotal: Math.max(preview.endingGrandTotal, grandTotalSummary.dayEndingGrandTotal),
    };
  }, [
    todayStr,
    shopTimeZone,
    nextZNumber,
    grandTotalSummary,
    effectiveRegisterId,
    activeRegisterLabel,
    state.userName,
    todaysSalesList,
    state.openingCash,
    state.cashAddedToday,
    state.cashRemovedToday,
    state.vatRegistered,
    countedCash,
    counted,
  ]);

  const scopedXReadings = useMemo(
    () =>
      state.xReadings.filter((x) =>
        !effectiveRegisterId ? true : !x.registerId || x.registerId === effectiveRegisterId,
      ),
    [state.xReadings, effectiveRegisterId],
  );

  const scopedZReadings = useMemo(
    () =>
      state.zReadings.filter((z) =>
        !effectiveRegisterId ? true : !z.registerId || z.registerId === effectiveRegisterId,
      ),
    [state.zReadings, effectiveRegisterId],
  );

  const liveXPreview = useMemo(() => {
    const priorXToday = scopedXReadings
      .filter((x) => x.readingDate === todayStr)
      .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
    const regObj = state.cashRegisters.find((r) => r.id === effectiveRegisterId);
    const periodStart =
      priorXToday?.periodEnd ?? regObj?.openedAt ?? startOfBusinessDayIso(todayStr, shopTimeZone);
    const shiftSales = todaysSalesList.filter((s) => s.createdAt >= periodStart);
    const nextXNumber = scopedXReadings.reduce((max, x) => Math.max(max, x.xNumber), 0) + 1;

    const preview = buildReadingPreviewFromSales({
      kind: "x",
      readingDate: todayStr,
      periodStart,
      periodEnd: new Date().toISOString(),
      nextCounter: nextXNumber,
      beginningGrandTotal: grandTotalSummary.dayOpeningGrandTotal,
      registerId: effectiveRegisterId,
      registerName: activeRegisterLabel,
      generatedBy: state.userName || "Staff",
      sales: shiftSales,
      openingCash: state.openingCash,
      cashAdded: state.cashAddedToday,
      cashRemoved: state.cashRemovedToday,
      vatRegistered: state.vatRegistered,
    });
    return {
      ...preview,
      endingGrandTotal: Math.max(preview.endingGrandTotal, grandTotalSummary.currentGrandTotal),
    };
  }, [
    scopedXReadings,
    todayStr,
    shopTimeZone,
    state.cashRegisters,
    effectiveRegisterId,
    todaysSalesList,
    grandTotalSummary,
    activeRegisterLabel,
    state.userName,
    state.openingCash,
    state.cashAddedToday,
    state.cashRemovedToday,
    state.vatRegistered,
  ]);

  const allEJournalEntries = useMemo(
    () =>
      buildEJournalEntries({
        sales: state.sales,
        xReadings: state.xReadings,
        zReadings: state.zReadings,
        registerNamesById,
        header: readingHeader,
      }),
    [state.sales, state.xReadings, state.zReadings, registerNamesById, readingHeader],
  );

  const ejRangeIssue = useMemo(
    () => (ejFromDate && ejToDate ? validateCustomDateRange(ejFromDate, ejToDate, todayStr) : null),
    [ejFromDate, ejToDate, todayStr],
  );

  const filteredEJournal = useMemo(
    () =>
      ejRangeIssue
        ? []
        : filterEJournalEntries(allEJournalEntries, {
            fromDate: ejFromDate || undefined,
            toDate: ejToDate || undefined,
            type: ejType,
            registerId: effectiveRegisterId ?? "all",
            query: ejQuery,
          }),
    [allEJournalEntries, ejFromDate, ejToDate, ejRangeIssue, ejType, effectiveRegisterId, ejQuery],
  );

  const inspectedTapeText = useMemo(() => {
    if (!inspectedTape) return "";
    if (inspectedTape.kind === "ejournal") return inspectedTape.entry.tapeText;
    return formatReadingTapeLines({
      kind: inspectedTape.kind,
      reading: inspectedTape.reading,
      header: readingHeader,
    }).join("\n");
  }, [inspectedTape, readingHeader]);

  const zPagination = usePagination(scopedZReadings);
  const xPagination = usePagination(scopedXReadings);
  const ejPagination = usePagination(filteredEJournal);

  if (loading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Daily close & audit" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const handlePrintReading = async (kind: "x" | "z", reading: XReadingRecord | ZReadingSummary) => {
    try {
      await printReadingTape({
        kind,
        reading,
        header: readingHeader,
        rawSettings: state.receiptSettings,
      });
      await logReadingAudit({
        action: "PRINT",
        module: kind === "z" ? "z_readings" : "x_readings",
        recordId: reading.id,
        details: {
          kind,
          counter:
            kind === "z"
              ? (reading as ZReadingSummary).zNumber
              : (reading as XReadingRecord).xNumber,
          readingDate: reading.readingDate,
        },
      });
      toast.success(`${kind.toUpperCase()}-Reading sent to printer.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not print reading.");
    }
  };

  const handlePrintEJournalEntry = async (entry: EJournalEntry) => {
    try {
      await printPlainTape({
        title: `E-Journal ${entry.referenceNo}`,
        tapeText: entry.tapeText,
        currencyCode: state.currencyCode || "PHP",
        rawSettings: state.receiptSettings,
      });
      await logReadingAudit({
        action: "PRINT",
        module: "e_journal",
        recordId: entry.referenceNo,
        details: { entryType: entry.entryType, timestamp: entry.timestamp },
      });
      toast.success(`Printed ${entry.referenceNo}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not print journal entry.");
    }
  };

  const handleDownloadEJournalTxt = async () => {
    const content = buildEJournalTxtExport(filteredEJournal, {
      shopName: state.shopName || "My Shop",
      tin: readingHeader.tin,
      fromDate: ejFromDate || undefined,
      toDate: ejToDate || undefined,
      currentGrandTotal: grandTotalSummary.currentGrandTotal,
      currencyCode: state.currencyCode || "PHP",
    });
    const stamp = todayStr;
    downloadTextFile(`e-journal-${stamp}.txt`, content, "text/plain;charset=utf-8");
    await logReadingAudit({
      action: "EXPORT",
      module: "e_journal",
      recordId: `txt-${stamp}`,
      details: {
        format: "txt",
        count: filteredEJournal.length,
        fromDate: ejFromDate,
        toDate: ejToDate,
      },
    });
    toast.success("Downloaded E-Journal TXT tape.");
  };

  const handleDownloadEJournalCsv = async () => {
    const content = buildEJournalCsvExport(filteredEJournal);
    const stamp = todayStr;
    downloadTextFile(`e-journal-${stamp}.csv`, content, "text/csv;charset=utf-8");
    await logReadingAudit({
      action: "EXPORT",
      module: "e_journal",
      recordId: `csv-${stamp}`,
      details: {
        format: "csv",
        count: filteredEJournal.length,
        fromDate: ejFromDate,
        toDate: ejToDate,
      },
    });
    toast.success("Downloaded E-Journal CSV.");
  };

  return (
    <PageStage size="wide">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <BackHeader title="Daily close & audit" backTo="/more" />

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isReadOnly}
            title={readOnlyTitle}
            className="h-9 rounded-lg"
            onClick={() => setCashModalOpen(true)}
          >
            <Coins className="mr-1.5 size-3.5 text-primary" />
            Cash in / out
          </Button>
          {state.cashRegisters.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                Register
              </span>
              <Select value={selectedRegisterId} onValueChange={setSelectedRegisterId}>
                <SelectTrigger aria-label="Select register" className="h-9 w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {state.activeRegisterId && (
                    <SelectItem value="active">
                      Active ({registerNamesById.get(state.activeRegisterId) ?? "Main till"})
                    </SelectItem>
                  )}
                  <SelectItem value="all">All registers</SelectItem>
                  {state.cashRegisters.map((reg) => (
                    <SelectItem key={reg.id} value={reg.id}>
                      {reg.name} · {reg.status === "open" ? "Open" : "Closed"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>

      <ReadOnlyUpgradeNotice actionLabel="close the day, save X-Readings, or record cash movements" />

      {/* Segmented Workspace Tabs */}
      <SegmentedBar
        variant="underline"
        value={tab}
        onChange={setTab}
        options={[
          { id: "z", label: "Z-Reading & Close" },
          { id: "x", label: "X-Readings" },
          { id: "ejournal", label: "E-Journal" },
          { id: "cash", label: "Shift & Cash" },
        ]}
      />

      {/* TAB 1: Z-READING & CLOSE */}
      {tab === "z" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
            {/* Z-Reading Preview or Locked Today Summary */}
            <LedgerSurface divided className="p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
                <div>
                  <span className="block text-xs text-muted-foreground">
                    {todayLockedZ ? "Locked Z-Reading" : "Live End-of-Day Z-Preview"} · {todayStr}
                  </span>
                  <h2 className="mt-0.5 font-display text-lg font-semibold text-foreground tabular-nums">
                    Z-
                    {String(todayLockedZ ? todayLockedZ.zNumber : liveZPreview.counter).padStart(
                      4,
                      "0",
                    )}{" "}
                    · {activeRegisterLabel}
                  </h2>
                </div>
                <div className="flex items-center gap-3">
                  <InlineStatus tone={todayLockedZ ? "nominal" : "warning"}>
                    {todayLockedZ ? "Immutable · Reset 0" : "Preview · Reset 0"}
                  </InlineStatus>
                  {todayLockedZ && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg"
                      onClick={() => setInspectedTape({ kind: "z", reading: todayLockedZ })}
                    >
                      <Printer className="mr-1.5 size-3.5" />
                      Print tape
                    </Button>
                  )}
                </div>
              </div>

              {(() => {
                const viewData = todayLockedZ ?? liveZPreview;
                const tenderMap = new Map<string, number>();
                for (const [method, amt] of Object.entries(viewData.paymentTotals ?? {})) {
                  const label = formatTenderLabel(method);
                  tenderMap.set(label, (tenderMap.get(label) ?? 0) + Number(amt ?? 0));
                }
                const tenderEntries = [...tenderMap.entries()];
                return (
                  <>
                    <dl className="grid grid-cols-1 gap-4 py-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Beginning invoice</dt>
                        <dd className="mt-0.5 break-all font-mono text-xs font-semibold leading-snug text-foreground tabular-nums">
                          {viewData.beginningInvoice || "—"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Ending invoice</dt>
                        <dd className="mt-0.5 break-all font-mono text-xs font-semibold leading-snug text-foreground tabular-nums">
                          {viewData.endingInvoice || "—"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Transactions</dt>
                        <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {viewData.transactionCount}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Beginning grand total</dt>
                        <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {formatMoney(viewData.beginningGrandTotal)}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Ending grand total</dt>
                        <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {formatMoney(viewData.endingGrandTotal)}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Net sales</dt>
                        <dd className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                          {formatMoney(viewData.netSales)}
                        </dd>
                      </div>
                    </dl>

                    <div className="grid gap-4 py-4 text-xs sm:grid-cols-2">
                      <div className="space-y-2">
                        <h3 className="font-semibold text-foreground">Sales &amp; tax breakdown</h3>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Gross sales</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.grossSales)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Discounts</span>
                          <span className="font-medium tabular-nums">
                            -{formatMoney(viewData.discounts)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">VATable sales</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.vatableSales)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">VAT amount</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.vatAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">VAT-exempt sales</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.vatExemptSales)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Zero-rated sales</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.zeroRatedSales)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Non-VAT sales</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.nonVatSales)}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h3 className="font-semibold text-foreground">
                          Voids, refunds &amp; tenders
                        </h3>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">
                            Voids ({viewData.voidCount})
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.voids)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Refunds / returns</span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(viewData.refunds)}
                          </span>
                        </div>
                        <div className="border-t border-border pt-2">
                          {tenderEntries.length === 0 ? (
                            <span className="block text-muted-foreground">
                              No payments recorded today.
                            </span>
                          ) : (
                            tenderEntries.map(([label, amt]) => (
                              <div key={label} className="flex justify-between gap-2 py-0.5">
                                <span className="text-muted-foreground">{label}</span>
                                <span className="font-medium tabular-nums">{formatMoney(amt)}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </LedgerSurface>

            {/* Drawer Count & Lock Action */}
            <LedgerSurface divided className="p-5 lg:col-span-5">
              <div className="flex items-start justify-between gap-2 pb-4">
                <h3 className="font-display text-base font-semibold text-foreground">
                  End-of-day drawer &amp; lock
                </h3>
                {isTodayZLocked && (
                  <Lock className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                )}
              </div>

              {(() => {
                const drawerOpening = todayLockedZ?.openingCash ?? state.openingCash;
                const drawerCashSales = todayLockedZ?.cashSales ?? cashSalesToday;
                const drawerAdded = todayLockedZ?.cashAdded ?? state.cashAddedToday;
                const drawerRemoved = todayLockedZ?.cashRemoved ?? state.cashRemovedToday;
                const drawerRefunds = todayLockedZ?.cashRefunds ?? cashRefundsToday;
                const drawerExpected = todayLockedZ?.expectedCash ?? expectedCash;
                return (
                  <dl className="grid grid-cols-2 gap-3 py-4 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Opening cash</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                        {formatMoney(drawerOpening)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Cash sales</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                        {formatMoney(drawerCashSales)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Cash added (pay-ins)</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                        {formatMoney(drawerAdded)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Cash removed (pay-outs)</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                        -{formatMoney(drawerRemoved)}
                      </dd>
                    </div>
                    {drawerRefunds > 0 && (
                      <div>
                        <dt className="text-muted-foreground">Cash refunds</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                          -{formatMoney(drawerRefunds)}
                        </dd>
                      </div>
                    )}
                    <div
                      className={
                        drawerRefunds > 0 ? "" : "col-span-2 border-t border-border pt-2.5"
                      }
                    >
                      <dt className="text-muted-foreground">Expected cash</dt>
                      <dd className="mt-0.5 font-display text-base font-bold tabular-nums text-foreground">
                        {formatMoney(drawerExpected)}
                      </dd>
                    </div>
                  </dl>
                );
              })()}

              {isTodayZLocked && todayLockedZ ? (
                <div className="space-y-3 pt-4 text-xs">
                  <InlineStatus tone="nominal">
                    Z-{String(todayLockedZ.zNumber).padStart(4, "0")} locked for {todayStr}
                  </InlineStatus>
                  <span className="block text-muted-foreground">
                    Closed by {todayLockedZ.generatedByName || state.userName || "Manager"}
                  </span>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-lg"
                      onClick={() => setInspectedTape({ kind: "z", reading: todayLockedZ })}
                    >
                      <FileText className="mr-1.5 size-3.5" />
                      View Z-Reading tape
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg"
                      onClick={() => void handlePrintReading("z", todayLockedZ)}
                    >
                      <Printer className="mr-1.5 size-3.5" />
                      Print Z-Reading
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 pt-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-foreground">
                        Counted cash in drawer
                      </label>
                      <InlineStatus
                        tone={cashDiff === 0 ? "nominal" : cashDiff < 0 ? "danger" : "accent"}
                      >
                        {cashDiff === 0
                          ? "Exact match"
                          : cashDiff < 0
                            ? `${formatMoney(Math.abs(cashDiff))} short`
                            : `+${formatMoney(cashDiff)} over`}
                      </InlineStatus>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                      placeholder={expectedCash.toFixed(2)}
                      className="h-11 w-full rounded-lg border border-border bg-input-bg px-3.5 font-display text-lg font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>

                  <ActionBar>
                    <PrimaryButton
                      inline
                      disabled={busy || isReadOnly}
                      title={readOnlyTitle}
                      onClick={async () => {
                        if (isReadOnly) return;
                        setBusy(true);
                        try {
                          const created = await closeDay(counted, "End of day Z-Reading close", {
                            registerId: effectiveRegisterId,
                            businessDate: todayStr,
                          });
                          toast.success("Day closed and locked Z-Reading saved.");
                          setCountedCash("");
                          if (created) {
                            setInspectedTape({ kind: "z", reading: created });
                          }
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Could not close day.");
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Generate Z-Reading &amp; close day
                    </PrimaryButton>
                  </ActionBar>
                </div>
              )}
            </LedgerSurface>
          </div>

          {/* Z-Reading History */}
          <LedgerSurface className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h3 className="font-display text-base font-semibold text-foreground">
                Z-Reading History
              </h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {scopedZReadings.length} records
              </span>
            </div>

            {scopedZReadings.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No Z-Readings recorded yet. Close your first business day above to lock Z-0001.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Z-#</th>
                        <th className="px-4 py-2.5 font-medium">Date</th>
                        <th className="px-4 py-2.5 font-medium">Register</th>
                        <th className="px-4 py-2.5 font-medium">Invoices</th>
                        <th className="px-4 py-2.5 text-right font-medium">Beginning GT</th>
                        <th className="px-4 py-2.5 text-right font-medium">Ending GT</th>
                        <th className="px-4 py-2.5 text-right font-medium">Net sales</th>
                        <th className="px-4 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {zPagination.items.map((z) => (
                        <tr key={z.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-mono font-semibold tabular-nums">
                            Z-{String(z.zNumber).padStart(4, "0")}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">{z.readingDate}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {z.registerName || "Main till"}
                          </td>
                          <td className="min-w-[180px] max-w-[280px] px-4 py-2.5 font-mono text-xs text-muted-foreground tabular-nums">
                            {z.beginningInvoice && z.endingInvoice ? (
                              <div className="space-y-0.5 break-all leading-snug">
                                <div>{z.beginningInvoice}</div>
                                <div className="text-muted-foreground/70">→ {z.endingInvoice}</div>
                              </div>
                            ) : (
                              `${z.transactionCount} txns`
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                            {formatMoney(z.beginningGrandTotal)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatMoney(z.endingGrandTotal)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatMoney(z.netSales)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setInspectedTape({ kind: "z", reading: z })}
                              >
                                View
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void handlePrintReading("z", z)}
                              >
                                Print
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  total={zPagination.total}
                  page={zPagination.page}
                  pageSize={zPagination.pageSize}
                  onPageChange={zPagination.setPage}
                  onPageSizeChange={zPagination.setPageSize}
                />
              </>
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 2: X-READINGS (SHIFT / INTERIM) */}
      {tab === "x" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
            <LedgerSurface divided className="p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
                <div>
                  <span className="block text-xs text-muted-foreground">
                    Live Shift / Interim Preview · Since{" "}
                    {formatDateTime(liveXPreview.periodStart, state.timezone || undefined)}
                  </span>
                  <h2 className="mt-0.5 font-display text-lg font-semibold text-foreground tabular-nums">
                    Next X-{String(liveXPreview.counter).padStart(4, "0")} · {activeRegisterLabel}
                  </h2>
                </div>
                <InlineStatus tone="accent">Non-resetting</InlineStatus>
              </div>

              <dl className="grid grid-cols-2 gap-4 py-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Transactions in window</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {liveXPreview.transactionCount}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Invoice range</dt>
                  <dd className="mt-0.5 break-all font-mono text-xs font-semibold leading-snug tabular-nums">
                    {liveXPreview.beginningInvoice && liveXPreview.endingInvoice ? (
                      <div className="space-y-0.5">
                        <div>{liveXPreview.beginningInvoice}</div>
                        <div className="text-muted-foreground">→ {liveXPreview.endingInvoice}</div>
                      </div>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Shift net sales</dt>
                  <dd className="mt-0.5 font-display text-base font-bold tabular-nums">
                    {formatMoney(liveXPreview.netSales)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Gross sales</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {formatMoney(liveXPreview.grossSales)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Discounts</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    -{formatMoney(liveXPreview.discounts)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Expected drawer cash</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {formatMoney(liveXPreview.expectedCash)}
                  </dd>
                </div>
              </dl>

              <div className="grid gap-4 pt-4 text-xs sm:grid-cols-2">
                <div className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">Tax totals</h3>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">VATable sales</span>
                    <span className="tabular-nums">{formatMoney(liveXPreview.vatableSales)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">VAT amount</span>
                    <span className="tabular-nums">{formatMoney(liveXPreview.vatAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">VAT-exempt / Zero-rated</span>
                    <span className="tabular-nums">
                      {formatMoney(liveXPreview.vatExemptSales + liveXPreview.zeroRatedSales)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Non-VAT sales</span>
                    <span className="tabular-nums">{formatMoney(liveXPreview.nonVatSales)}</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-semibold text-foreground">Payment tenders</h3>
                  {Object.entries(liveXPreview.paymentTotals).length === 0 ? (
                    <span className="block text-muted-foreground">
                      No payments recorded in this window.
                    </span>
                  ) : (
                    Object.entries(liveXPreview.paymentTotals).map(([method, amt]) => (
                      <div key={method} className="flex justify-between gap-2">
                        <span className="text-muted-foreground">{formatTenderLabel(method)}</span>
                        <span className="tabular-nums">{formatMoney(amt)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </LedgerSurface>

            <LedgerSurface divided className="p-5 lg:col-span-5">
              <div className="pb-4">
                <h3 className="font-display text-base font-semibold text-foreground">
                  Save immutable X-Reading
                </h3>
              </div>

              <div className="space-y-1.5 py-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Prepared by</span>
                  <span className="font-medium text-foreground">{state.userName || "Staff"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Register</span>
                  <span className="font-medium text-foreground">{activeRegisterLabel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Current grand total</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {formatMoney(grandTotalSummary.currentGrandTotal)}
                  </span>
                </div>
              </div>

              <div className="pt-4">
                <ActionBar>
                  <PrimaryButton
                    inline
                    disabled={busy || isReadOnly}
                    title={readOnlyTitle}
                    onClick={async () => {
                      if (isReadOnly) return;
                      setBusy(true);
                      try {
                        const created = await generateXReading({
                          registerId: effectiveRegisterId,
                          businessDate: todayStr,
                        });
                        toast.success(
                          `Saved X-${String(created.xNumber).padStart(4, "0")} without resetting totals.`,
                        );
                        setInspectedTape({ kind: "x", reading: created });
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not generate X-Reading.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Generate X-Reading
                  </PrimaryButton>
                </ActionBar>
              </div>
            </LedgerSurface>
          </div>

          <LedgerSurface className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h3 className="font-display text-base font-semibold text-foreground">
                X-Reading History
              </h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {scopedXReadings.length} records
              </span>
            </div>

            {scopedXReadings.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No X-Readings saved yet. Generate an X-Reading above for shift handover or mid-day
                checks.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">X-#</th>
                        <th className="px-4 py-2.5 font-medium">Generated at</th>
                        <th className="px-4 py-2.5 font-medium">Cashier</th>
                        <th className="px-4 py-2.5 font-medium">Txns</th>
                        <th className="px-4 py-2.5 text-right font-medium">Net sales</th>
                        <th className="px-4 py-2.5 text-right font-medium">Grand total</th>
                        <th className="px-4 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {xPagination.items.map((x) => (
                        <tr key={x.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-mono font-semibold tabular-nums">
                            X-{String(x.xNumber).padStart(4, "0")}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">
                            {formatDateTime(x.createdAt, state.timezone || undefined)}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">{x.generatedByName}</td>
                          <td className="px-4 py-2.5 tabular-nums">{x.transactionCount}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatMoney(x.netSales)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                            {formatMoney(x.endingGrandTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setInspectedTape({ kind: "x", reading: x })}
                              >
                                View
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void handlePrintReading("x", x)}
                              >
                                Print
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  total={xPagination.total}
                  page={xPagination.page}
                  pageSize={xPagination.pageSize}
                  onPageChange={xPagination.setPage}
                  onPageSizeChange={xPagination.setPageSize}
                />
              </>
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 3: RETRIEVABLE E-JOURNAL */}
      {tab === "ejournal" && (
        <div className="space-y-4">
          <LedgerSurface className="space-y-3 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <SegmentedBar
                value={ejType}
                onChange={(next) => {
                  setEjType(next);
                  ejPagination.setPage(0);
                }}
                options={[
                  { id: "all", label: "All entries" },
                  { id: "sale", label: "Sales" },
                  { id: "refund", label: "Refunds & voids" },
                  { id: "x_reading", label: "X-Readings" },
                  { id: "z_reading", label: "Z-Readings" },
                ]}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => void handleDownloadEJournalTxt()}
                >
                  <Download className="mr-1.5 size-3.5" />
                  Download TXT
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => void handleDownloadEJournalCsv()}
                >
                  <Download className="mr-1.5 size-3.5" />
                  Download CSV
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={ejQuery}
                  onChange={(e) => {
                    setEjQuery(e.target.value);
                    ejPagination.setPage(0);
                  }}
                  placeholder="Search receipt #, X/Z #, customer, cashier, or item..."
                  className="h-9 w-full rounded-lg border border-border bg-input-bg pl-9 pr-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>
              <input
                type="date"
                aria-label="From date"
                max={todayStr}
                value={ejFromDate}
                onChange={(e) => {
                  setEjFromDate(e.target.value);
                  ejPagination.setPage(0);
                }}
                className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="To date"
                  max={todayStr}
                  value={ejToDate}
                  onChange={(e) => {
                    setEjToDate(e.target.value);
                    ejPagination.setPage(0);
                  }}
                  className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
                {(ejFromDate || ejToDate || ejQuery || ejType !== "all") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEjType("all");
                      setEjFromDate("");
                      setEjToDate("");
                      setEjQuery("");
                      ejPagination.setPage(0);
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
            {ejRangeIssue && (
              <span className="block text-xs font-medium text-destructive">{ejRangeIssue}</span>
            )}
          </LedgerSurface>

          <LedgerSurface className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h3 className="font-display text-base font-semibold text-foreground">
                Electronic Journal (E-Journal)
              </h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {filteredEJournal.length} entries
              </span>
            </div>

            {filteredEJournal.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No E-Journal entries match your current filters.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Timestamp</th>
                        <th className="px-4 py-2.5 font-medium">Type</th>
                        <th className="px-4 py-2.5 font-medium">Reference #</th>
                        <th className="px-4 py-2.5 font-medium">Staff · Details</th>
                        <th className="px-4 py-2.5 text-right font-medium">Net amount</th>
                        <th className="px-4 py-2.5 text-right font-medium">Grand total after</th>
                        <th className="px-4 py-2.5 text-right font-medium">Tape</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ejPagination.items.map((entry) => (
                        <tr
                          key={entry.id}
                          onClick={() => setInspectedTape({ kind: "ejournal", entry })}
                          className="cursor-pointer hover:bg-muted/30"
                        >
                          <td className="px-4 py-2.5 text-xs tabular-nums whitespace-nowrap">
                            {formatDateTime(entry.timestamp, state.timezone || undefined)}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                            {entry.entryType === "sale"
                              ? "Sale"
                              : entry.entryType === "refund"
                                ? "Refund / Void"
                                : entry.entryType === "x_reading"
                                  ? "X-Reading"
                                  : "Z-Reading"}
                          </td>
                          <td className="max-w-[240px] break-all px-4 py-2.5 font-mono text-xs font-semibold leading-snug tabular-nums">
                            {entry.referenceNo}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {[
                              entry.actorName,
                              entry.customerName,
                              entry.paymentMethod ? formatTenderLabel(entry.paymentMethod) : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </td>
                          <td
                            className={cn(
                              "whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums",
                              entry.netAmount < 0 ? "text-destructive" : "text-foreground",
                            )}
                          >
                            {formatMoney(entry.netAmount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                            {entry.grandTotalAfter != null
                              ? formatMoney(entry.grandTotalAfter)
                              : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectedTape({ kind: "ejournal", entry });
                              }}
                            >
                              View tape
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  total={ejPagination.total}
                  page={ejPagination.page}
                  pageSize={ejPagination.pageSize}
                  onPageChange={ejPagination.setPage}
                  onPageSizeChange={ejPagination.setPageSize}
                />
              </>
            )}
          </LedgerSurface>
        </div>
      )}

      {/* TAB 4: SHIFT & CASH DRAWER */}
      {tab === "cash" && (
        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <LedgerSurface className="space-y-4 p-5">
            <h3 className="font-display text-base font-semibold text-foreground">Start a shift</h3>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Opening cash in drawer
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                placeholder={String(state.openingCash || 0)}
                className="mt-1 h-11 w-full rounded-lg border border-border bg-input-bg px-3.5 font-display text-lg font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {[1000, 2500, 5000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOpeningCashInput(String(v))}
                  className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold tabular-nums text-foreground hover:bg-muted/60"
                >
                  {formatMoney(v)}
                </button>
              ))}
            </div>
            <ActionBar>
              <PrimaryButton
                inline
                disabled={busy || isReadOnly}
                title={readOnlyTitle}
                onClick={async () => {
                  if (isReadOnly) return;
                  setBusy(true);
                  try {
                    await openRegister(Math.max(0, Number(openingCashInput) || 0));
                    toast.success("Shift opened!");
                    setOpeningCashInput("");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not open register.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Open shift
              </PrimaryButton>
            </ActionBar>
          </LedgerSurface>

          <LedgerSurface className="space-y-4 p-5">
            <h3 className="font-display text-base font-semibold text-foreground">Cash in / out</h3>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setCashMoveType("in")}
                className={cn(
                  "flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors",
                  cashMoveType === "in"
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowDownLeft className="size-4" /> Cash in
              </button>
              <button
                type="button"
                onClick={() => setCashMoveType("out")}
                className={cn(
                  "flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors",
                  cashMoveType === "out"
                    ? "border-destructive bg-destructive text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowUpRight className="size-4" /> Cash out
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Amount</label>
              <input
                type="number"
                min={1}
                step="any"
                value={cashMoveAmt}
                onChange={(e) => setCashMoveAmt(e.target.value)}
                placeholder="0"
                className="mt-1 h-11 w-full rounded-lg border border-border bg-input-bg px-3.5 font-display text-lg font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Reason</label>
              <input
                value={cashMoveReason}
                onChange={(e) => setCashMoveReason(e.target.value)}
                placeholder="Supplies, petty cash, or safe drop"
                className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <ActionBar>
              <PrimaryButton
                inline
                disabled={busy || isReadOnly}
                title={readOnlyTitle}
                onClick={async () => {
                  if (isReadOnly) return;
                  const amt = Number(cashMoveAmt);
                  if (!Number.isFinite(amt) || amt <= 0) {
                    toast.error("Enter an amount greater than 0.");
                    return;
                  }
                  setBusy(true);
                  try {
                    await addCashTransaction(
                      cashMoveType === "in" ? "cash_in" : "cash_out",
                      amt,
                      cashMoveReason.trim() ||
                        (cashMoveType === "in" ? "Cash added" : "Cash removed"),
                    );
                    toast.success("Cash entry saved!");
                    setCashMoveAmt("");
                    setCashMoveReason("");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not save cash entry.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save cash entry
              </PrimaryButton>
            </ActionBar>
          </LedgerSurface>

          {effectiveRegister && (
            <LedgerSurface className="space-y-4 p-5 md:col-span-2">
              <div>
                <h3 className="font-display text-base font-semibold text-foreground">
                  Terminal header overrides ({effectiveRegister.name})
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Optional BIR POS header overrides printed on Z-Reading and X-Reading tapes. Leave
                  blank to inherit defaults from Business Tax &amp; Compliance settings.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    MIN (Machine ID)
                  </label>
                  <input
                    disabled={busy || isReadOnly}
                    value={regMinInput}
                    onChange={(e) => setRegMinInput(e.target.value)}
                    placeholder={
                      activeProfile?.invoiceTemplateConfig?.machineIdNo || "Inherit default"
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    S/N (POS Serial Number)
                  </label>
                  <input
                    disabled={busy || isReadOnly}
                    value={regSerialInput}
                    onChange={(e) => setRegSerialInput(e.target.value)}
                    placeholder={
                      activeProfile?.invoiceTemplateConfig?.posSerialNo || "Inherit default"
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">PTU No.</label>
                  <input
                    disabled={busy || isReadOnly}
                    value={regPtuInput}
                    onChange={(e) => setRegPtuInput(e.target.value)}
                    placeholder={
                      activeProfile?.invoiceTemplateConfig?.posPtuNo || "Inherit default"
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
              </div>
              <ActionBar>
                <PrimaryButton
                  inline
                  disabled={busy || isReadOnly}
                  title={readOnlyTitle}
                  onClick={async () => {
                    if (isReadOnly) return;
                    setBusy(true);
                    try {
                      await updateRegisterMetadata({
                        registerId: effectiveRegister.id,
                        machineIdNo: regMinInput,
                        serialNumber: regSerialInput,
                        posPtuNo: regPtuInput,
                      });
                      toast.success(
                        `Saved terminal header overrides for ${effectiveRegister.name}.`,
                      );
                    } catch (err) {
                      toast.error(
                        err instanceof Error ? err.message : "Could not save terminal overrides.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Save terminal header
                </PrimaryButton>
              </ActionBar>
            </LedgerSurface>
          )}
        </div>
      )}

      {/* Tape Inspector & Print Modal */}
      <Dialog
        open={inspectedTape !== null}
        onOpenChange={(open) => !open && setInspectedTape(null)}
      >
        <DialogContent className="max-w-lg rounded-lg border border-border">
          <DialogHeader>
            <DialogTitle className="font-display">
              {inspectedTape?.kind === "x"
                ? `X-Reading X-${String(inspectedTape.reading.xNumber).padStart(4, "0")}`
                : inspectedTape?.kind === "z"
                  ? `Z-Reading Z-${String(inspectedTape.reading.zNumber).padStart(4, "0")}`
                  : inspectedTape?.kind === "ejournal"
                    ? `E-Journal ${inspectedTape.entry.referenceNo}`
                    : "Audit tape"}
            </DialogTitle>
          </DialogHeader>

          <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-border bg-white p-4 font-mono text-xs leading-relaxed text-slate-900">
            <pre className="whitespace-pre-wrap break-words font-mono">{inspectedTapeText}</pre>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!inspectedTape) return;
                const refName =
                  inspectedTape.kind === "x"
                    ? `x-reading-${inspectedTape.reading.xNumber}.txt`
                    : inspectedTape.kind === "z"
                      ? `z-reading-${inspectedTape.reading.zNumber}.txt`
                      : `e-journal-${inspectedTape.entry.referenceNo}.txt`;
                downloadTextFile(refName, inspectedTapeText, "text/plain;charset=utf-8");
              }}
            >
              <Download className="mr-1.5 size-3.5" />
              Save TXT
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => setInspectedTape(null)}>
                Close
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (!inspectedTape) return;
                  if (inspectedTape.kind === "x" || inspectedTape.kind === "z") {
                    void handlePrintReading(inspectedTape.kind, inspectedTape.reading);
                  } else {
                    void handlePrintEJournalEntry(inspectedTape.entry);
                  }
                }}
              >
                <Printer className="mr-1.5 size-3.5" />
                Print tape
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CashInOutDialog open={cashModalOpen} onOpenChange={setCashModalOpen} />
    </PageStage>
  );
}
