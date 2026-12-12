import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileText,
  Lock,
  Printer,
  Search,
} from "lucide-react";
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
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { usePagination } from "@/lib/pagination";
import {
  buildEJournalCsvExport,
  buildEJournalEntries,
  buildEJournalTxtExport,
  buildReadingPreviewFromSales,
  computeAccumulatingGrandTotalSummary,
  downloadTextFile,
  filterEJournalEntries,
  formatReadingTapeLines,
  hasZReadingForDayAndRegister,
  printPlainTape,
  printReadingTape,
  toBusinessDateStr,
  type EJournalEntry,
  type EJournalEntryType,
  type ReadingHeaderContext,
  type XReadingRecord,
} from "@/lib/pos-readings";
import { useShopStore, type ZReadingSummary } from "@/lib/shop-store";
import { getCountryPack } from "@/lib/tax/packs";
import { buildPhPosComplianceFooterLines } from "@/lib/tax/receipt-template";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/daily-close")({
  component: DailyClosePage,
});

type DailyCloseTab = "z" | "x" | "ejournal" | "cash";

type TapeInspectTarget =
  | { kind: "x"; reading: XReadingRecord }
  | { kind: "z"; reading: ZReadingSummary }
  | { kind: "ejournal"; entry: EJournalEntry };

function formatDisplayDateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString();
  }
}

function DailyClosePage() {
  const {
    state,
    loading,
    openRegister,
    addCashTransaction,
    generateXReading,
    closeDay,
    logReadingAudit,
    formatPhp,
  } = useShopStore();

  const [tab, setTab] = useState<DailyCloseTab>("z");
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

  const [inspectedTape, setInspectedTape] = useState<TapeInspectTarget | null>(null);

  const taxWorkspaceQuery = useQuery({
    queryKey: ["tax-workspace-readings", state.businessId],
    enabled: Boolean(state.businessId),
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  const activeProfile = taxWorkspaceQuery.data?.profile ?? null;

  const readingHeader: ReadingHeaderContext = useMemo(() => {
    const pack = activeProfile ? getCountryPack(activeProfile.countryCode) : null;
    const taxStatusLabel =
      pack && activeProfile
        ? pack.statuses.find((s) => s.value === activeProfile.taxStatus)?.label
        : state.vatRegistered
          ? "VAT-Registered"
          : undefined;
    const complianceLines = activeProfile ? buildPhPosComplianceFooterLines(activeProfile) : [];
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
      taxStatusLabel,
      complianceLines,
      currencyCode: state.currencyCode || "PHP",
      vatRegistered: state.vatRegistered,
      timeZone: state.timezone || undefined,
    };
  }, [activeProfile, state]);

  const effectiveRegisterId = useMemo(() => {
    if (selectedRegisterId === "all") return null;
    if (selectedRegisterId === "active") return state.activeRegisterId;
    return selectedRegisterId;
  }, [selectedRegisterId, state.activeRegisterId]);

  const registerNamesById = useMemo(
    () => new Map(state.cashRegisters.map((r) => [r.id, r.name])),
    [state.cashRegisters],
  );

  const activeRegisterLabel = useMemo(() => {
    if (!effectiveRegisterId) return "All registers";
    return registerNamesById.get(effectiveRegisterId) ?? "Main till";
  }, [effectiveRegisterId, registerNamesById]);

  const todayStr = useMemo(
    () => toBusinessDateStr(new Date(), state.timezone || undefined),
    [state.timezone],
  );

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

  const todayLockedZ = useMemo(
    () =>
      state.zReadings.find(
        (z) =>
          z.readingDate === todayStr &&
          (!effectiveRegisterId || !z.registerId || z.registerId === effectiveRegisterId),
      ) ?? null,
    [state.zReadings, todayStr, effectiveRegisterId],
  );

  const isTodayZLocked = useMemo(
    () => hasZReadingForDayAndRegister(state.zReadings, todayStr, effectiveRegisterId),
    [state.zReadings, todayStr, effectiveRegisterId],
  );

  const cashSalesToday = useMemo(
    () =>
      todaysSalesList
        .filter((s) => s.status !== "Refunded" && s.method === "Cash")
        .reduce((sum, s) => sum + s.total, 0),
    [todaysSalesList],
  );

  const expectedCash = Math.max(
    0,
    state.openingCash + cashSalesToday + state.cashAddedToday - state.cashRemovedToday,
  );
  const counted = countedCash === "" ? expectedCash : Number(countedCash) || 0;
  const cashDiff = counted - expectedCash;

  const nextZNumber = useMemo(
    () =>
      state.zReadings
        .filter((z) =>
          !effectiveRegisterId ? true : !z.registerId || z.registerId === effectiveRegisterId,
        )
        .reduce((max, z) => Math.max(max, z.zNumber), 0) + 1,
    [state.zReadings, effectiveRegisterId],
  );

  const liveZPreview = useMemo(() => {
    const preview = buildReadingPreviewFromSales({
      kind: "z",
      readingDate: todayStr,
      periodStart: `${todayStr}T00:00:00.000Z`,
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
    const periodStart = priorXToday?.periodEnd ?? regObj?.openedAt ?? `${todayStr}T00:00:00.000Z`;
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

  const filteredEJournal = useMemo(
    () =>
      filterEJournalEntries(allEJournalEntries, {
        fromDate: ejFromDate || undefined,
        toDate: ejToDate || undefined,
        type: ejType,
        registerId: effectiveRegisterId ?? "all",
        query: ejQuery,
      }),
    [allEJournalEntries, ejFromDate, ejToDate, ejType, effectiveRegisterId, ejQuery],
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
        <BackHeader
          title="Daily close & audit"
          subtitle="Shift X-Readings, non-resettable Z-Readings, accumulating grand total, and E-Journal."
          backTo="/more"
        />

        {state.cashRegisters.length > 0 && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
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

      {/* Accumulating Grand Total Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <GroupCard className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Accumulating Grand Total</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {formatPhp(grandTotalSummary.currentGrandTotal)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Non-resettable · Reset counter {grandTotalSummary.resetCounter}
          </p>
        </GroupCard>

        <GroupCard className="p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Opening Grand Total ({todayStr})
          </p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {formatPhp(grandTotalSummary.dayOpeningGrandTotal)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Carried forward · {activeRegisterLabel}
          </p>
        </GroupCard>

        <GroupCard className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Today&apos;s Gross Movement</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {formatPhp(grandTotalSummary.dayMovement)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {todaysSalesList.filter((s) => s.status !== "Refunded").length} completed sales ·{" "}
            {todaysSalesList.filter((s) => s.status === "Refunded").length} refunds
          </p>
        </GroupCard>

        <GroupCard className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Z-Reading Status</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {todayLockedZ
                ? `Z-${String(todayLockedZ.zNumber).padStart(4, "0")}`
                : `Next Z-${String(nextZNumber).padStart(4, "0")}`}
            </p>
            <StatusPill tone={isTodayZLocked ? "green" : "amber"}>
              {isTodayZLocked ? "Locked today" : "Open"}
            </StatusPill>
          </div>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {state.cashDrawerOpen
              ? `Drawer open · ${formatPhp(expectedCash)} expected`
              : "Drawer closed"}
          </p>
        </GroupCard>
      </div>

      {/* Segmented Workspace Tabs */}
      <div className="grid max-w-2xl grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1 sm:grid-cols-4">
        {[
          { id: "z" as const, label: "Z-Reading & Close" },
          { id: "x" as const, label: "X-Readings" },
          { id: "ejournal" as const, label: "E-Journal" },
          { id: "cash" as const, label: "Shift & Cash" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "h-9 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:text-sm",
              tab === item.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Z-READING & CLOSE */}
      {tab === "z" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
            {/* Z-Reading Preview or Locked Today Summary */}
            <GroupCard className="divide-y divide-border p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {todayLockedZ ? "Locked Z-Reading" : "Live End-of-Day Z-Preview"} · {todayStr}
                  </p>
                  <h2 className="mt-0.5 font-display text-lg font-bold text-foreground tabular-nums">
                    Z-
                    {String(todayLockedZ ? todayLockedZ.zNumber : liveZPreview.counter).padStart(
                      4,
                      "0",
                    )}{" "}
                    · {activeRegisterLabel}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={todayLockedZ ? "green" : "amber"}>
                    {todayLockedZ ? "Immutable · Reset 0" : "Preview · Reset 0"}
                  </StatusPill>
                  {todayLockedZ && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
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
                const tenderEntries = Object.entries(viewData.paymentTotals ?? {});
                return (
                  <>
                    <div className="grid grid-cols-2 gap-4 py-4 text-sm sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-muted-foreground">Beginning invoice</p>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                          {viewData.beginningInvoice || "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Ending invoice</p>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                          {viewData.endingInvoice || "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Transactions</p>
                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {viewData.transactionCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Beginning grand total</p>
                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {formatPhp(viewData.beginningGrandTotal)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Ending grand total</p>
                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                          {formatPhp(viewData.endingGrandTotal)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Net sales</p>
                        <p className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                          {formatPhp(viewData.netSales)}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-4 py-4 text-xs sm:grid-cols-2">
                      <div className="space-y-2">
                        <p className="font-semibold text-foreground">Sales &amp; tax breakdown</p>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Gross sales</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.grossSales)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Discounts</span>
                          <span className="font-medium tabular-nums">
                            -{formatPhp(viewData.discounts)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">VATable sales</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.vatableSales)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">VAT amount</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.vatAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">VAT-exempt sales</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.vatExemptSales)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Zero-rated sales</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.zeroRatedSales)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Non-VAT sales</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.nonVatSales)}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="font-semibold text-foreground">
                          Voids, refunds &amp; tenders
                        </p>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Voids ({viewData.voidCount})
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.voids)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Refunds / returns</span>
                          <span className="font-medium tabular-nums">
                            {formatPhp(viewData.refunds)}
                          </span>
                        </div>
                        <div className="border-t border-border pt-2">
                          {tenderEntries.length === 0 ? (
                            <p className="text-muted-foreground">No payments recorded today.</p>
                          ) : (
                            tenderEntries.map(([method, amt]) => (
                              <div key={method} className="flex justify-between py-0.5">
                                <span className="text-muted-foreground">{method}</span>
                                <span className="font-medium tabular-nums">{formatPhp(amt)}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </GroupCard>

            {/* Drawer Count & Lock Action */}
            <GroupCard className="space-y-4 p-5 lg:col-span-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-foreground">
                    End-of-day drawer &amp; lock
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    One non-resettable Z-Reading is allowed per register and business day.
                  </p>
                </div>
                {isTodayZLocked && <Lock className="size-4 shrink-0 text-emerald-600" />}
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs">
                <div>
                  <p className="text-muted-foreground">Opening cash</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {formatPhp(state.openingCash)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Expected cash</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {formatPhp(expectedCash)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Cash added</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {formatPhp(state.cashAddedToday)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Cash removed</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                    -{formatPhp(state.cashRemovedToday)}
                  </p>
                </div>
              </div>

              {isTodayZLocked && todayLockedZ ? (
                <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-xs">
                  <p className="font-semibold text-foreground">
                    Z-{String(todayLockedZ.zNumber).padStart(4, "0")} is locked for {todayStr}.
                  </p>
                  <p className="text-muted-foreground">
                    Closed by {todayLockedZ.generatedByName || state.userName || "Manager"}. Totals
                    and the accumulating grand total remain permanently preserved and cannot be
                    reset.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setInspectedTape({ kind: "z", reading: todayLockedZ })}
                    >
                      <FileText className="mr-1.5 size-3.5" />
                      View Z-Reading tape
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handlePrintReading("z", todayLockedZ)}
                    >
                      <Printer className="mr-1.5 size-3.5" />
                      Print Z-Reading
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-foreground">
                        Counted cash in drawer
                      </label>
                      <StatusPill tone={cashDiff === 0 ? "green" : cashDiff < 0 ? "red" : "blue"}>
                        {cashDiff === 0
                          ? "Exact match"
                          : cashDiff < 0
                            ? `${formatPhp(Math.abs(cashDiff))} short`
                            : `+${formatPhp(cashDiff)} over`}
                      </StatusPill>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                      placeholder={String(expectedCash)}
                      className="h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 font-display text-xl font-bold tabular-nums text-foreground"
                    />
                  </div>

                  <ActionBar>
                    <PrimaryButton
                      inline
                      disabled={busy}
                      onClick={async () => {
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
                </>
              )}
            </GroupCard>
          </div>

          {/* Z-Reading History */}
          <GroupCard className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Z-Reading History
                </h3>
                <p className="text-xs text-muted-foreground">
                  Locked daily closures with non-resettable Z-counter and grand total continuity.
                </p>
              </div>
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
                        <th className="px-4 py-2.5 font-semibold">Z-#</th>
                        <th className="px-4 py-2.5 font-semibold">Date</th>
                        <th className="px-4 py-2.5 font-semibold">Register</th>
                        <th className="px-4 py-2.5 font-semibold">Invoices</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Beginning GT</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Ending GT</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Net sales</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Action</th>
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
                          <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground tabular-nums">
                            {z.beginningInvoice && z.endingInvoice
                              ? `${z.beginningInvoice} → ${z.endingInvoice}`
                              : `${z.transactionCount} txns`}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {formatPhp(z.beginningGrandTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatPhp(z.endingGrandTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatPhp(z.netSales)}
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
          </GroupCard>
        </div>
      )}

      {/* TAB 2: X-READINGS (SHIFT / INTERIM) */}
      {tab === "x" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
            <GroupCard className="divide-y divide-border p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Live Shift / Interim Preview · Since{" "}
                    {formatDisplayDateTime(liveXPreview.periodStart, state.timezone)}
                  </p>
                  <h2 className="mt-0.5 font-display text-lg font-bold text-foreground tabular-nums">
                    Next X-{String(liveXPreview.counter).padStart(4, "0")} · {activeRegisterLabel}
                  </h2>
                </div>
                <StatusPill tone="blue">Non-resetting</StatusPill>
              </div>

              <div className="grid grid-cols-2 gap-4 py-4 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs text-muted-foreground">Transactions in window</p>
                  <p className="mt-0.5 font-semibold tabular-nums">
                    {liveXPreview.transactionCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Invoice range</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
                    {liveXPreview.beginningInvoice && liveXPreview.endingInvoice
                      ? `${liveXPreview.beginningInvoice} → ${liveXPreview.endingInvoice}`
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Shift net sales</p>
                  <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                    {formatPhp(liveXPreview.netSales)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Gross sales</p>
                  <p className="mt-0.5 font-semibold tabular-nums">
                    {formatPhp(liveXPreview.grossSales)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Discounts</p>
                  <p className="mt-0.5 font-semibold tabular-nums">
                    -{formatPhp(liveXPreview.discounts)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Expected drawer cash</p>
                  <p className="mt-0.5 font-semibold tabular-nums">
                    {formatPhp(liveXPreview.expectedCash)}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 pt-4 text-xs sm:grid-cols-2">
                <div className="space-y-1.5">
                  <p className="font-semibold text-foreground">Tax totals</p>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VATable sales</span>
                    <span className="tabular-nums">{formatPhp(liveXPreview.vatableSales)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VAT amount</span>
                    <span className="tabular-nums">{formatPhp(liveXPreview.vatAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VAT-exempt / Zero-rated</span>
                    <span className="tabular-nums">
                      {formatPhp(liveXPreview.vatExemptSales + liveXPreview.zeroRatedSales)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Non-VAT sales</span>
                    <span className="tabular-nums">{formatPhp(liveXPreview.nonVatSales)}</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <p className="font-semibold text-foreground">Payment tenders</p>
                  {Object.entries(liveXPreview.paymentTotals).length === 0 ? (
                    <p className="text-muted-foreground">No payments recorded in this window.</p>
                  ) : (
                    Object.entries(liveXPreview.paymentTotals).map(([method, amt]) => (
                      <div key={method} className="flex justify-between">
                        <span className="text-muted-foreground">{method}</span>
                        <span className="tabular-nums">{formatPhp(amt)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </GroupCard>

            <GroupCard className="space-y-4 p-5 lg:col-span-5">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Save immutable X-Reading
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Generates a permanent mid-shift or cashier handover reading without resetting
                  today&apos;s sales totals, drawer session, or accumulating grand total.
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs space-y-1.5">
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
                    {formatPhp(grandTotalSummary.currentGrandTotal)}
                  </span>
                </div>
              </div>

              <ActionBar>
                <PrimaryButton
                  inline
                  disabled={busy}
                  onClick={async () => {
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
            </GroupCard>
          </div>

          <GroupCard className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  X-Reading History
                </h3>
                <p className="text-xs text-muted-foreground">
                  Immutable interim shift readings saved across registers.
                </p>
              </div>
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
                        <th className="px-4 py-2.5 font-semibold">X-#</th>
                        <th className="px-4 py-2.5 font-semibold">Generated at</th>
                        <th className="px-4 py-2.5 font-semibold">Cashier</th>
                        <th className="px-4 py-2.5 font-semibold">Txns</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Net sales</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Grand total</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {xPagination.items.map((x) => (
                        <tr key={x.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-mono font-semibold tabular-nums">
                            X-{String(x.xNumber).padStart(4, "0")}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">
                            {formatDisplayDateTime(x.createdAt, state.timezone)}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">{x.generatedByName}</td>
                          <td className="px-4 py-2.5 tabular-nums">{x.transactionCount}</td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatPhp(x.netSales)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {formatPhp(x.endingGrandTotal)}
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
          </GroupCard>
        </div>
      )}

      {/* TAB 3: RETRIEVABLE E-JOURNAL */}
      {tab === "ejournal" && (
        <div className="space-y-4">
          <GroupCard className="space-y-3 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "all" as const, label: "All entries" },
                  { id: "sale" as const, label: "Sales" },
                  { id: "refund" as const, label: "Refunds & voids" },
                  { id: "x_reading" as const, label: "X-Readings" },
                  { id: "z_reading" as const, label: "Z-Readings" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setEjType(opt.id);
                      ejPagination.setPage(0);
                    }}
                    className={cn(
                      "h-8 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0",
                      ejType === opt.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleDownloadEJournalTxt()}
                >
                  <Download className="mr-1.5 size-3.5" />
                  Download TXT
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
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
                  className="h-9 w-full rounded-lg border border-border bg-input-bg pl-9 pr-3 text-sm text-foreground"
                />
              </div>
              <input
                type="date"
                aria-label="From date"
                value={ejFromDate}
                onChange={(e) => {
                  setEjFromDate(e.target.value);
                  ejPagination.setPage(0);
                }}
                className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
              />
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="To date"
                  value={ejToDate}
                  onChange={(e) => {
                    setEjToDate(e.target.value);
                    ejPagination.setPage(0);
                  }}
                  className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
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
          </GroupCard>

          <GroupCard className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Electronic Journal (E-Journal)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Chronological electronic audit log of sales, refunds, X-Readings, and Z-Readings.
                </p>
              </div>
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
                        <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                        <th className="px-4 py-2.5 font-semibold">Type</th>
                        <th className="px-4 py-2.5 font-semibold">Reference #</th>
                        <th className="px-4 py-2.5 font-semibold">Staff · Details</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Net amount</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Grand total after</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Tape</th>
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
                            {formatDisplayDateTime(entry.timestamp, state.timezone)}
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
                          <td className="px-4 py-2.5 font-mono text-xs font-semibold tabular-nums">
                            {entry.referenceNo}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {[entry.actorName, entry.customerName, entry.paymentMethod]
                              .filter(Boolean)
                              .join(" · ")}
                          </td>
                          <td
                            className={cn(
                              "px-4 py-2.5 text-right font-semibold tabular-nums",
                              entry.netAmount < 0 ? "text-destructive" : "text-foreground",
                            )}
                          >
                            {formatPhp(entry.netAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                            {entry.grandTotalAfter != null ? formatPhp(entry.grandTotalAfter) : "—"}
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
          </GroupCard>
        </div>
      )}

      {/* TAB 4: SHIFT & CASH DRAWER */}
      {tab === "cash" && (
        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <GroupCard className="space-y-4 p-5">
            <div>
              <h3 className="font-display text-base font-bold text-foreground">Start a shift</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Open a register drawer with your starting float without affecting grand totals.
              </p>
            </div>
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
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-4 font-display text-xl font-bold tabular-nums text-foreground"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {[1000, 2500, 5000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOpeningCashInput(String(v))}
                  className="h-9 rounded-lg border border-border bg-muted/50 px-3 text-xs font-semibold tabular-nums text-foreground hover:bg-muted"
                >
                  {formatPhp(v)}
                </button>
              ))}
            </div>
            <ActionBar>
              <PrimaryButton
                inline
                disabled={busy}
                onClick={async () => {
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
          </GroupCard>

          <GroupCard className="space-y-4 p-5">
            <div>
              <h3 className="font-display text-base font-bold text-foreground">Cash in / out</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Log petty cash additions or drawer drops during the current shift.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setCashMoveType("in")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors",
                  cashMoveType === "in"
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowDownLeft className="size-4" /> Cash in
              </button>
              <button
                type="button"
                onClick={() => setCashMoveType("out")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors",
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
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-4 font-display text-xl font-bold tabular-nums text-foreground"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Reason</label>
              <input
                value={cashMoveReason}
                onChange={(e) => setCashMoveReason(e.target.value)}
                placeholder="Supplies, petty cash, or safe drop"
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
              />
            </div>

            <ActionBar>
              <PrimaryButton
                inline
                disabled={busy}
                onClick={async () => {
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
          </GroupCard>
        </div>
      )}

      {/* Tape Inspector & Print Modal */}
      <Dialog
        open={inspectedTape !== null}
        onOpenChange={(open) => !open && setInspectedTape(null)}
      >
        <DialogContent className="max-w-lg">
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
            <DialogDescription>
              {inspectedTape?.kind === "z"
                ? "Immutable end-of-day Z-Reading with accumulating grand total continuity."
                : inspectedTape?.kind === "x"
                  ? "Immutable interim shift reading (non-resetting)."
                  : "Electronic journal record formatted for thermal paper."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-border bg-white p-4 font-mono text-xs leading-relaxed text-slate-900">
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
    </PageStage>
  );
}
