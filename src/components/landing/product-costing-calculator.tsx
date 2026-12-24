import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";

import { CostingCurrencyPicker } from "@/components/landing/costing-currency-picker";
import {
  BUSINESS_COSTING_PRESETS,
  buildCostingCsv,
  buildPresetInput,
  calculateBusinessCosting,
  formatCostingMoney,
  formatCostingSummaryReport,
  getCostingCurrencySymbol,
  getCurrencyFractionDigits,
  resolveSupportedCostingCurrency,
  type BusinessCostingInput,
  type BusinessCostingResult,
  type CostingCurrency,
  type CostingPresetKey,
  type TaxMode,
} from "@/lib/business-costing";

type CalculatorSurface = "public" | "workspace";

type ThemeClasses = {
  panel: string;
  panelAlt: string;
  sheet: string;
  divider: string;
  text: string;
  muted: string;
  accent: string;
  activeTab: string;
  inactiveTab: string;
  inputWrap: string;
  inputAffix: string;
  btnPrimary: string;
  btnSecondary: string;
  warning: string;
  positive: string;
  negative: string;
  track: string;
  tableHead: string;
  handle: string;
  closeBtn: string;
};

function themeFor(surface: CalculatorSurface): ThemeClasses {
  if (surface === "workspace") {
    return {
      panel: "border border-border bg-card text-card-foreground",
      panelAlt: "bg-muted/35 text-card-foreground",
      sheet: "border border-border bg-card text-card-foreground shadow-2xl",
      divider: "border-border",
      text: "text-foreground",
      muted: "text-muted-foreground",
      accent: "text-primary",
      activeTab: "border-primary bg-primary text-primary-foreground",
      inactiveTab: "border-border bg-background text-muted-foreground hover:text-foreground",
      inputWrap:
        "border border-border bg-background focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20",
      inputAffix: "text-muted-foreground",
      btnPrimary:
        "bg-primary text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      btnSecondary:
        "border border-border bg-background text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      warning: "border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
      positive: "text-emerald-700 dark:text-emerald-400",
      negative: "text-destructive",
      track: "bg-muted",
      tableHead: "bg-muted/40 text-muted-foreground",
      handle: "bg-muted-foreground/30",
      closeBtn: "text-muted-foreground hover:bg-muted hover:text-foreground",
    };
  }

  return {
    panel: "border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)]",
    panelAlt: "bg-[var(--dl-bg-alt)] text-[var(--dl-text)]",
    sheet: "border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] shadow-2xl",
    divider: "border-[var(--dl-line)]",
    text: "text-[var(--dl-text)]",
    muted: "text-[var(--dl-mute)]",
    accent: "text-[var(--dl-sky)]",
    activeTab: "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white",
    inactiveTab:
      "border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]",
    inputWrap:
      "border border-[var(--dl-line)] bg-[var(--dl-bg)] focus-within:border-[var(--dl-sky)] focus-within:ring-2 focus-within:ring-[var(--dl-sky)]/20",
    inputAffix: "text-[var(--dl-mute)]",
    btnPrimary:
      "dl-btn-pri focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)]",
    btnSecondary:
      "border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-text)] hover:border-[var(--dl-sky)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)]",
    warning: "border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    positive: "text-emerald-700 dark:text-emerald-400",
    negative: "text-rose-700 dark:text-rose-400",
    track: "bg-[var(--dl-track)]",
    tableHead: "bg-[var(--dl-bg-alt)] text-[var(--dl-mute)]",
    handle: "bg-[var(--dl-line)]",
    closeBtn: "text-[var(--dl-mute)] hover:bg-[var(--dl-bg-alt)] hover:text-[var(--dl-text)]",
  };
}

function loadSavedInput(storageKey?: string): BusinessCostingInput | null {
  if (!storageKey || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BusinessCostingInput>;
    if (!parsed || typeof parsed !== "object" || !parsed.currency || !parsed.preset) return null;
    const currency = resolveSupportedCostingCurrency(parsed.currency);
    const fallback = buildPresetInput(parsed.preset as CostingPresetKey, currency);
    return { ...fallback, ...parsed, currency };
  } catch {
    return null;
  }
}

function NumberField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  step = "any",
  prefix,
  suffix,
  helper,
  large = false,
  className = "",
  theme,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number | "any";
  prefix?: string;
  suffix?: string;
  helper?: string;
  large?: boolean;
  className?: string;
  theme: ThemeClasses;
}) {
  return (
    <div className={`flex h-full min-w-0 flex-col justify-between ${className}`}>
      <div className="mb-1.5">
        <label
          htmlFor={id}
          className={`block font-bold ${large ? "text-base" : "text-sm"} ${theme.text}`}
        >
          {label}
        </label>
        {helper && (
          <p className={`m-0 mt-0.5 text-sm font-medium leading-snug ${theme.muted}`}>{helper}</p>
        )}
      </div>
      <div
        className={`flex items-center overflow-hidden rounded-xl transition-colors ${large ? "min-h-[50px]" : "min-h-[46px]"} ${theme.inputWrap}`}
      >
        {prefix && (
          <span
            aria-hidden="true"
            className={`shrink-0 select-none pl-3 pr-1.5 text-sm font-bold ${theme.inputAffix}`}
          >
            {prefix}
          </span>
        )}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              onChange(min);
              return;
            }
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return;
            const clamped =
              max !== undefined ? Math.min(max, Math.max(min, parsed)) : Math.max(min, parsed);
            onChange(clamped);
          }}
          className={`h-full min-w-0 flex-1 bg-transparent py-2.5 text-base font-bold tabular-nums outline-none ${prefix ? "pl-0.5" : "pl-3.5"} ${suffix ? "pr-1" : "pr-3.5"} ${theme.text}`}
        />
        {suffix && (
          <span
            aria-hidden="true"
            className={`shrink-0 select-none pl-1 pr-3 text-sm font-bold ${theme.inputAffix}`}
          >
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

function getProfitHealth(result: BusinessCostingResult): {
  label: string;
  tone: "positive" | "warning" | "negative";
} {
  if (result.infeasibleMargin || result.isLossPerUnit || result.contributionPerUnit < 0) {
    return { label: "Losing money", tone: "negative" };
  }
  if (result.netMarginPct < 15) {
    return { label: "Thin margin", tone: "warning" };
  }
  return { label: "Healthy", tone: "positive" };
}

function BreakdownPanel({
  input,
  result,
  theme,
  copied,
  onCopy,
  onDownloadCsv,
  onReset,
  inSheet = false,
}: {
  input: BusinessCostingInput;
  result: BusinessCostingResult;
  theme: ThemeClasses;
  copied: boolean;
  onCopy: () => void;
  onDownloadCsv: () => void;
  onReset: () => void;
  inSheet?: boolean;
}) {
  const fmt = (n: number) => formatCostingMoney(n, input.currency);
  const health = getProfitHealth(result);
  const healthClass =
    health.tone === "negative"
      ? theme.negative
      : health.tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : theme.positive;

  return (
    <div className="space-y-5">
      {/* Main Answer */}
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className={`text-sm font-bold ${theme.muted}`}>
            {input.pricingMode === "margin" ? "Suggested price" : "Selling price"}
          </span>
          <span className={`text-sm font-bold ${healthClass}`}>{health.label}</span>
        </div>
        <div
          className={`mt-1 text-3xl font-bold leading-tight tracking-tight tabular-nums sm:text-4xl ${theme.text}`}
        >
          {fmt(result.stickerPrice)}
        </div>
        <p className={`m-0 mt-1 text-sm ${theme.muted}`}>
          {input.taxMode === "exclusive" && input.taxRatePct > 0
            ? `Checkout total: ${fmt(result.customerPrice)} (+${input.taxRatePct}% tax)`
            : input.taxMode === "inclusive" && input.taxRatePct > 0
              ? `Includes ${fmt(result.taxAmount)} tax (${input.taxRatePct}%)`
              : "Tax-free price"}
        </p>

        <div className={`mt-4 grid grid-cols-3 gap-3 border-t pt-4 ${theme.divider}`}>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm ${theme.muted}`}>Profit / sale</div>
            <div
              className={`mt-0.5 text-base font-bold tabular-nums sm:text-lg ${
                result.isLossPerUnit ? theme.negative : theme.positive
              }`}
            >
              {fmt(result.contributionPerUnit)}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm ${theme.muted}`}>Margin</div>
            <div
              className={`mt-0.5 text-base font-bold tabular-nums sm:text-lg ${
                result.isLossPerUnit ? theme.negative : theme.text
              }`}
            >
              {result.netMarginPct.toFixed(1)}%
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm ${theme.muted}`}>Markup</div>
            <div className={`mt-0.5 text-base font-bold tabular-nums sm:text-lg ${theme.text}`}>
              {result.markupPct.toFixed(0)}%
            </div>
          </div>
        </div>
      </div>

      {/* Warning banner */}
      {(result.infeasibleMargin || result.isLossPerUnit) && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-xl p-3 text-sm leading-snug ${theme.warning}`}
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {result.infeasibleMargin
              ? "Profit goal + fees/refunds reach 100% or more."
              : "Current price results in a loss per sale."}
          </span>
        </div>
      )}

      {/* Visual Cost Split */}
      <div>
        <div className={`mb-2 text-sm font-bold ${theme.muted}`}>Where each sale goes</div>
        <div className={`overflow-hidden rounded-full ${theme.track}`}>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="block h-3 w-full"
          >
            {
              result.segments.reduce<{ x: number; nodes: ReactNode[] }>(
                (acc, seg) => {
                  const w = Math.max(0, seg.pct);
                  acc.nodes.push(
                    <rect key={seg.key} x={acc.x} y="0" width={w} height="4" fill={seg.color} />,
                  );
                  acc.x += w;
                  return acc;
                },
                { x: 0, nodes: [] },
              ).nodes
            }
          </svg>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 min-[420px]:grid-cols-2">
          {result.segments.map((seg) => (
            <div
              key={seg.key}
              className={`flex items-center justify-between gap-2 text-sm font-medium ${theme.muted}`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate">{seg.label}</span>
              </span>
              <span className={`shrink-0 font-bold tabular-nums ${theme.text}`}>
                {fmt(seg.amount)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Monthly Bills & Sales Needed */}
      <div className={`border-t pt-4 ${theme.divider}`}>
        <div className={`mb-3 text-sm font-bold ${theme.muted}`}>Monthly outlook</div>
        <div className="grid grid-cols-2 gap-3.5">
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm font-medium ${theme.muted}`}>Monthly bills</div>
            <div className={`mt-0.5 text-base font-bold tabular-nums ${theme.text}`}>
              {fmt(result.monthlyOverhead)}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm font-medium ${theme.muted}`}>Est. monthly profit</div>
            <div
              className={`mt-0.5 text-base font-bold tabular-nums ${
                result.monthlyNetProfit < 0 ? theme.negative : theme.positive
              }`}
            >
              {fmt(result.monthlyNetProfit)}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm font-medium ${theme.muted}`}>Break-even / day</div>
            <div className={`mt-0.5 text-base font-bold tabular-nums ${theme.text}`}>
              {result.breakEvenUnitsDay !== null
                ? `${result.breakEvenUnitsDay.toLocaleString("en-US")} sales`
                : "Not reachable"}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-between">
            <div className={`text-sm font-medium ${theme.muted}`}>Break-even / mo</div>
            <div className={`mt-0.5 text-base font-bold tabular-nums ${theme.text}`}>
              {result.breakEvenUnitsMonth !== null
                ? `${result.breakEvenUnitsMonth.toLocaleString("en-US")} sales`
                : "Lower costs"}
            </div>
          </div>
        </div>
      </div>

      {/* In-store vs Online Apps Comparison */}
      <div className={`border-t pt-4 ${theme.divider}`}>
        <div className={`mb-2.5 text-sm font-bold ${theme.muted}`}>In-store vs online apps</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[300px] border-collapse text-left text-sm">
            <thead>
              <tr className={theme.tableHead}>
                <th className="rounded-l-lg px-2.5 py-2 font-bold">Channel</th>
                <th className="px-2.5 py-2 text-right font-bold">Fees</th>
                <th className="px-2.5 py-2 text-right font-bold">Profit</th>
                <th className="rounded-r-lg px-2.5 py-2 text-right font-bold">Margin</th>
              </tr>
            </thead>
            <tbody>
              <tr className={`border-b ${theme.divider}`}>
                <td className={`px-2.5 py-2.5 font-bold ${theme.text}`}>In-store</td>
                <td className={`px-2.5 py-2.5 text-right font-medium tabular-nums ${theme.muted}`}>
                  {result.posChannel.feePctTotal.toFixed(1)}%
                </td>
                <td
                  className={`px-2.5 py-2.5 text-right font-bold tabular-nums ${
                    result.posChannel.profitPerUnit < 0 ? theme.negative : theme.text
                  }`}
                >
                  {fmt(result.posChannel.profitPerUnit)}
                </td>
                <td
                  className={`px-2.5 py-2.5 text-right font-bold tabular-nums ${
                    result.posChannel.profitPerUnit < 0 ? theme.negative : theme.positive
                  }`}
                >
                  {result.posChannel.netMarginPct.toFixed(1)}%
                </td>
              </tr>
              <tr>
                <td className={`px-2.5 py-2.5 font-bold ${theme.text}`}>Online apps</td>
                <td className={`px-2.5 py-2.5 text-right font-medium tabular-nums ${theme.muted}`}>
                  {result.marketplaceChannel.feePctTotal.toFixed(1)}%
                </td>
                <td
                  className={`px-2.5 py-2.5 text-right font-bold tabular-nums ${
                    result.marketplaceChannel.profitPerUnit < 0 ? theme.negative : theme.text
                  }`}
                >
                  {fmt(result.marketplaceChannel.profitPerUnit)}
                </td>
                <td
                  className={`px-2.5 py-2.5 text-right font-bold tabular-nums ${
                    result.marketplaceChannel.profitPerUnit < 0 ? theme.negative : theme.positive
                  }`}
                >
                  {result.marketplaceChannel.netMarginPct.toFixed(1)}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className={`m-0 mt-2 text-sm leading-snug ${theme.muted}`}>
          {result.monthlyChannelDiff < 0
            ? `Online apps net ${fmt(Math.abs(result.monthlyChannelDiff))}/mo less due to fees.`
            : `Online apps net ${fmt(result.monthlyChannelDiff)}/mo more at these rates.`}
        </p>
      </div>

      {/* Actions */}
      <div
        className={`grid gap-2 border-t pt-4 ${inSheet ? "grid-cols-1 min-[380px]:grid-cols-3" : "grid-cols-1 sm:grid-cols-3"} ${theme.divider}`}
      >
        <button
          type="button"
          onClick={onCopy}
          className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors ${theme.btnPrimary}`}
        >
          {copied ? (
            <>
              <Check className="size-4 shrink-0" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-4 shrink-0" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onDownloadCsv}
          className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors ${theme.btnSecondary}`}
        >
          <Download className="size-4 shrink-0" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
        <button
          type="button"
          onClick={onReset}
          className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors ${theme.btnSecondary}`}
        >
          <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
}

export function ProductCostingCalculator({
  idPrefix = "roi",
  surface = "public",
  defaultPreset = "retail",
  initialCurrency = "USD",
  storageKey,
}: {
  idPrefix?: string;
  surface?: CalculatorSurface;
  defaultPreset?: CostingPresetKey;
  initialCurrency?: CostingCurrency;
  storageKey?: string;
}) {
  const theme = themeFor(surface);

  const [input, setInput] = useState<BusinessCostingInput>(() => {
    const saved = loadSavedInput(storageKey);
    if (saved) return saved;
    return buildPresetInput(defaultPreset, resolveSupportedCostingCurrency(initialCurrency));
  });
  const [hasCustomEdits, setHasCustomEdits] = useState<boolean>(() =>
    Boolean(loadSavedInput(storageKey)),
  );
  const [currencyNotice, setCurrencyNotice] = useState<string>("");
  const [moreDetailsOpen, setMoreDetailsOpen] = useState<boolean>(false);
  const [mobileResultsOpen, setMobileResultsOpen] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);

  // Persist workspace calculator preferences per business.
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(input));
    } catch {
      // Ignore storage quota errors in restricted/private browsers.
    }
  }, [input, storageKey]);

  // Lock body scroll and listen for Escape while the mobile breakdown sheet is open.
  useEffect(() => {
    if (!mobileResultsOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileResultsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileResultsOpen]);

  const result = useMemo(() => calculateBusinessCosting(input), [input]);
  const symbolPrefix = useMemo(() => getCostingCurrencySymbol(input.currency), [input.currency]);
  const currencyDigits = useMemo(() => getCurrencyFractionDigits(input.currency), [input.currency]);
  const fmt = (n: number) => formatCostingMoney(n, input.currency);
  const health = getProfitHealth(result);

  const sliderMaxPrice = useMemo(() => {
    const baseline = Math.max(
      result.stickerPrice,
      input.directSellingPrice,
      input.unitCost + input.packagingCost + input.laborCost + input.shippingCost,
    );
    const minTop = currencyDigits === 0 ? 5000 : 100;
    const step = currencyDigits === 0 ? 500 : 50;
    return Math.max(minTop, Math.ceil((baseline * 2.2) / step) * step);
  }, [
    currencyDigits,
    input.directSellingPrice,
    input.laborCost,
    input.packagingCost,
    input.shippingCost,
    input.unitCost,
    result.stickerPrice,
  ]);

  const priceStep = currencyDigits === 0 ? 1 : currencyDigits === 3 ? 0.1 : 1;

  const extraDetailsSummary = useMemo(() => {
    const notes: string[] = [];
    if (input.packagingCost + input.laborCost + input.shippingCost > 0) {
      notes.push("packing & labor");
    }
    if (input.discountPct > 0) notes.push(`${input.discountPct}% discount`);
    if (input.paymentFeePct > 0) notes.push(`${input.paymentFeePct}% fee`);
    if (
      input.overheadRent +
        input.overheadUtilities +
        input.overheadSalaries +
        input.overheadSoftwareOther >
      0
    ) {
      notes.push("monthly bills");
    }
    return notes.length > 0 ? notes.join(" · ") : "Packing, fees & monthly bills";
  }, [
    input.discountPct,
    input.laborCost,
    input.overheadRent,
    input.overheadSalaries,
    input.overheadSoftwareOther,
    input.overheadUtilities,
    input.packagingCost,
    input.paymentFeePct,
    input.shippingCost,
  ]);

  function update<K extends keyof BusinessCostingInput>(key: K, value: BusinessCostingInput[K]) {
    setHasCustomEdits(true);
    setCurrencyNotice("");
    setInput((prev) => ({ ...prev, [key]: value }));
  }

  function applyPreset(presetKey: CostingPresetKey) {
    setHasCustomEdits(false);
    setCurrencyNotice("");
    setInput(buildPresetInput(presetKey, input.currency));
  }

  function handleCurrencyChange(nextCode: CostingCurrency) {
    const resolved = resolveSupportedCostingCurrency(nextCode);
    if (resolved === input.currency) return;
    if (!hasCustomEdits) {
      setInput(buildPresetInput(input.preset, resolved));
      setCurrencyNotice(`Sample values updated to ${resolved}.`);
    } else {
      setInput((prev) => ({ ...prev, currency: resolved }));
      setCurrencyNotice(`Currency set to ${resolved}.`);
    }
  }

  function handleReset() {
    setHasCustomEdits(false);
    setCurrencyNotice("");
    setInput(buildPresetInput(input.preset, input.currency));
  }

  async function handleCopyReport() {
    const report = formatCostingSummaryReport(input, result);
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = report;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  function handleDownloadCsv() {
    const csv = buildCostingCsv(input, result);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `daraven-costing-${input.preset}-${input.currency.toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const stickyHealthClass =
    health.tone === "negative"
      ? theme.negative
      : health.tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : theme.positive;

  return (
    <div className="min-w-0 space-y-5">
      {/* Top Bar: Business Presets + All-World Currency Picker */}
      <div className="space-y-1.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Business type"
            className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
          >
            {BUSINESS_COSTING_PRESETS.map((preset) => {
              const active = input.preset === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => applyPreset(preset.key)}
                  className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-xl border px-3.5 text-sm font-bold transition-colors ${
                    active ? theme.activeTab : theme.inactiveTab
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-col gap-1 sm:items-end">
            <label
              htmlFor={`${idPrefix}-currency`}
              className={`text-sm font-bold ${theme.muted} sm:sr-only`}
            >
              Currency
            </label>
            <CostingCurrencyPicker
              id={`${idPrefix}-currency`}
              value={input.currency}
              onChange={handleCurrencyChange}
              surface={surface}
            />
          </div>
        </div>
        {currencyNotice && (
          <p className={`m-0 text-sm sm:text-right ${theme.muted}`}>{currencyNotice}</p>
        )}
      </div>

      {/* Main Split: Essentials + Optional Details (Left) | Live Breakdown Card on Desktop (Right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {/* ESSENTIALS */}
          <div className={`space-y-5 border-t pt-5 ${theme.divider}`}>
            {/* Mode Toggle + Primary Control */}
            <div className="space-y-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <h3 className={`m-0 text-base font-bold ${theme.text}`}>Pricing method</h3>
                <div
                  role="group"
                  aria-label="Pricing mode"
                  className="grid grid-cols-2 gap-1.5 sm:flex"
                >
                  <button
                    type="button"
                    aria-pressed={input.pricingMode === "margin"}
                    onClick={() => update("pricingMode", "margin")}
                    className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors ${
                      input.pricingMode === "margin" ? theme.activeTab : theme.inactiveTab
                    }`}
                  >
                    Set profit goal
                  </button>
                  <button
                    type="button"
                    aria-pressed={input.pricingMode === "price"}
                    onClick={() => {
                      setHasCustomEdits(true);
                      setInput((prev) => ({
                        ...prev,
                        pricingMode: "price",
                        directSellingPrice:
                          currencyDigits === 0 || prev.currency === "PHP"
                            ? Math.round(result.stickerPrice)
                            : Number(result.stickerPrice.toFixed(currencyDigits)),
                      }));
                    }}
                    className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors ${
                      input.pricingMode === "price" ? theme.activeTab : theme.inactiveTab
                    }`}
                  >
                    Set my price
                  </button>
                </div>
              </div>

              {input.pricingMode === "margin" ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <label
                      htmlFor={`${idPrefix}-margin-slider`}
                      className={`text-sm font-bold ${theme.text}`}
                    >
                      Target profit
                    </label>
                    <span className={`text-base font-bold tabular-nums ${theme.accent}`}>
                      {input.targetMarginPct}%
                    </span>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
                    <div className="flex min-h-[46px] flex-1 items-center">
                      <input
                        id={`${idPrefix}-margin-slider`}
                        type="range"
                        min={0}
                        max={99}
                        step={1}
                        value={Math.min(99, Math.max(0, input.targetMarginPct))}
                        onChange={(e) => update("targetMarginPct", Number(e.target.value))}
                        className="h-3 w-full cursor-pointer accent-blue-600"
                      />
                    </div>
                    <NumberField
                      id={`${idPrefix}-margin-num`}
                      label="Exact %"
                      value={input.targetMarginPct}
                      min={0}
                      step={0.5}
                      suffix="%"
                      onChange={(v) => update("targetMarginPct", v)}
                      className="sm:w-36 sm:shrink-0"
                      theme={theme}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <label
                      htmlFor={`${idPrefix}-price-slider`}
                      className={`text-sm font-bold ${theme.text}`}
                    >
                      Selling price
                    </label>
                    <span className={`text-base font-bold tabular-nums ${theme.accent}`}>
                      {fmt(input.directSellingPrice)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
                    <div className="flex min-h-[46px] flex-1 items-center">
                      <input
                        id={`${idPrefix}-price-slider`}
                        type="range"
                        min={0}
                        max={sliderMaxPrice}
                        step={priceStep}
                        value={Math.min(sliderMaxPrice, Math.max(0, input.directSellingPrice))}
                        onChange={(e) => update("directSellingPrice", Number(e.target.value))}
                        className="h-3 w-full cursor-pointer accent-blue-600"
                      />
                    </div>
                    <NumberField
                      id={`${idPrefix}-price-num`}
                      label="Exact price"
                      value={input.directSellingPrice}
                      min={0}
                      prefix={symbolPrefix}
                      onChange={(v) => update("directSellingPrice", v)}
                      className="sm:w-44 sm:shrink-0"
                      theme={theme}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Item Cost & Tax Rate */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <NumberField
                id={`${idPrefix}-unit-cost`}
                label="Item cost"
                value={input.unitCost}
                onChange={(v) => update("unitCost", v)}
                prefix={symbolPrefix}
                large
                theme={theme}
              />

              {input.taxMode !== "non_vat" && (
                <NumberField
                  id={`${idPrefix}-tax-rate`}
                  label="Tax rate"
                  value={input.taxRatePct}
                  onChange={(v) => update("taxRatePct", v)}
                  max={40}
                  step={0.5}
                  suffix="%"
                  large
                  theme={theme}
                />
              )}
            </div>

            {/* Tax Choice */}
            <div className="space-y-2">
              <span className={`block text-base font-bold ${theme.text}`}>Tax option</span>
              <div
                role="group"
                aria-label="Tax option"
                className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3"
              >
                {(
                  [
                    { id: "inclusive", label: "Tax included" },
                    { id: "exclusive", label: "Added at checkout" },
                    { id: "non_vat", label: "No tax" },
                  ] as const satisfies readonly { id: TaxMode; label: string }[]
                ).map((t) => {
                  const active = input.taxMode === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => update("taxMode", t.id)}
                      className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors ${
                        active ? theme.activeTab : theme.inactiveTab
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* OPTIONAL: More details progressive disclosure */}
          <div className={`border-t pt-4 ${theme.divider}`}>
            <button
              type="button"
              aria-expanded={moreDetailsOpen}
              onClick={() => setMoreDetailsOpen((open) => !open)}
              className={`flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${theme.btnSecondary}`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <SlidersHorizontal
                  className={`size-4 shrink-0 ${theme.accent}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className={`text-sm font-bold ${theme.text}`}>
                    {moreDetailsOpen ? "Hide extra costs" : "Extra costs & bills"}
                  </div>
                  <div className={`truncate text-sm ${theme.muted}`}>{extraDetailsSummary}</div>
                </div>
              </div>
              <ChevronDown
                className={`size-4 shrink-0 transition-transform duration-200 ${theme.muted} ${
                  moreDetailsOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {moreDetailsOpen && (
              <div className="mt-5 space-y-6">
                {/* Order costs */}
                <div className="space-y-3">
                  <h4 className={`m-0 text-base font-bold ${theme.text}`}>Order costs</h4>
                  <div className="grid grid-cols-1 gap-3.5 min-[460px]:grid-cols-2">
                    <NumberField
                      id={`${idPrefix}-packaging`}
                      label="Packaging"
                      value={input.packagingCost}
                      onChange={(v) => update("packagingCost", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-labor`}
                      label="Making / labor"
                      value={input.laborCost}
                      onChange={(v) => update("laborCost", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-shipping`}
                      label="Shipping"
                      value={input.shippingCost}
                      onChange={(v) => update("shippingCost", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-ads`}
                      label="Ads / order"
                      value={input.marketingCostPerOrder}
                      onChange={(v) => update("marketingCostPerOrder", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                  </div>
                </div>

                {/* Fees & buffer */}
                <div className={`space-y-3 border-t pt-5 ${theme.divider}`}>
                  <h4 className={`m-0 text-base font-bold ${theme.text}`}>Fees &amp; buffer</h4>
                  <div className="grid grid-cols-1 gap-3.5 min-[460px]:grid-cols-2">
                    <NumberField
                      id={`${idPrefix}-discount`}
                      label="Promo discount"
                      value={input.discountPct}
                      onChange={(v) => update("discountPct", v)}
                      max={75}
                      step={0.5}
                      suffix="%"
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-pay-fee`}
                      label="Payment fee"
                      value={input.paymentFeePct}
                      onChange={(v) => update("paymentFeePct", v)}
                      max={45}
                      step={0.25}
                      suffix="%"
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-wastage`}
                      label="Damaged / waste"
                      value={input.wastagePct}
                      onChange={(v) => update("wastagePct", v)}
                      max={60}
                      step={0.5}
                      suffix="%"
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-returns`}
                      label="Refunds & returns"
                      value={input.returnsPct}
                      onChange={(v) => update("returnsPct", v)}
                      max={50}
                      step={0.5}
                      suffix="%"
                      theme={theme}
                    />
                  </div>
                </div>

                {/* Monthly bills */}
                <div className={`space-y-3 border-t pt-5 ${theme.divider}`}>
                  <h4 className={`m-0 text-base font-bold ${theme.text}`}>Monthly bills</h4>
                  <div className="grid grid-cols-1 gap-3.5 min-[460px]:grid-cols-2">
                    <NumberField
                      id={`${idPrefix}-orders`}
                      label="Expected sales / mo"
                      value={input.ordersPerMonth}
                      onChange={(v) => update("ordersPerMonth", Math.round(v))}
                      step={10}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-days`}
                      label="Open days / mo"
                      value={input.operatingDaysPerMonth}
                      onChange={(v) => update("operatingDaysPerMonth", Math.round(v))}
                      min={1}
                      max={31}
                      step={1}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-rent`}
                      label="Rent"
                      value={input.overheadRent}
                      onChange={(v) => update("overheadRent", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-utilities`}
                      label="Utilities"
                      value={input.overheadUtilities}
                      onChange={(v) => update("overheadUtilities", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-salaries`}
                      label="Staff pay"
                      value={input.overheadSalaries}
                      onChange={(v) => update("overheadSalaries", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-software`}
                      label="Apps & other"
                      value={input.overheadSoftwareOther}
                      onChange={(v) => update("overheadSoftwareOther", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                  </div>
                </div>

                {/* Online app fees */}
                <div className={`space-y-3 border-t pt-5 ${theme.divider}`}>
                  <h4 className={`m-0 text-base font-bold ${theme.text}`}>Online app fees</h4>
                  <div className="grid grid-cols-1 gap-3.5 min-[460px]:grid-cols-3">
                    <NumberField
                      id={`${idPrefix}-mp-comm`}
                      label="Commission"
                      value={input.marketplaceCommissionPct}
                      onChange={(v) => update("marketplaceCommissionPct", v)}
                      max={45}
                      step={0.5}
                      suffix="%"
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-mp-extra`}
                      label="Extra fees"
                      value={input.marketplaceExtraFeePct}
                      onChange={(v) => update("marketplaceExtraFeePct", v)}
                      max={25}
                      step={0.5}
                      suffix="%"
                      theme={theme}
                    />
                    <NumberField
                      id={`${idPrefix}-mp-sub`}
                      label="Shipping subsidy"
                      value={input.marketplaceSubsidyPerOrder}
                      onChange={(v) => update("marketplaceSubsidyPerOrder", v)}
                      prefix={symbolPrefix}
                      theme={theme}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP STICKY SUMMARY CARD (lg+) */}
        <aside
          className={`hidden lg:sticky lg:top-24 lg:col-span-5 lg:block lg:rounded-2xl lg:p-6 ${theme.panelAlt}`}
        >
          <BreakdownPanel
            input={input}
            result={result}
            theme={theme}
            copied={copied}
            onCopy={handleCopyReport}
            onDownloadCsv={handleDownloadCsv}
            onReset={handleReset}
          />
        </aside>
      </div>

      {/* MOBILE / TABLET NORMAL BOTTOM SUMMARY BAR (< lg) */}
      <div className={`overflow-hidden rounded-2xl lg:hidden ${theme.panelAlt}`}>
        <button
          type="button"
          aria-expanded={mobileResultsOpen}
          aria-label="Open full price and profit breakdown"
          onClick={() => setMobileResultsOpen(true)}
          className="flex min-h-[64px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-lg font-bold leading-none tabular-nums ${theme.text}`}>
                {fmt(result.stickerPrice)}
              </span>
              <span className={`text-sm font-bold ${stickyHealthClass}`}>{health.label}</span>
            </div>
            <div className={`mt-1 truncate text-sm font-medium tabular-nums ${theme.muted}`}>
              Profit: <strong className={theme.text}>{fmt(result.contributionPerUnit)}</strong> /
              sale ({result.netMarginPct.toFixed(1)}%)
            </div>
          </div>
          <span
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-3.5 text-sm font-bold ${theme.btnPrimary}`}
          >
            <span>See details</span>
            <ChevronUp className="size-4 shrink-0" aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* MOBILE / TABLET EXPANDABLE FULL BREAKDOWN SHEET (< lg) */}
      {mobileResultsOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-end justify-center lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${idPrefix}-sheet-title`}
        >
          <button
            type="button"
            aria-label="Close breakdown"
            onClick={() => setMobileResultsOpen(false)}
            className="fixed inset-0 cursor-default bg-black/50 backdrop-blur-[2px]"
          />
          <div
            className={`relative z-10 flex max-h-[86dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl ${theme.sheet}`}
          >
            <div className="flex justify-center pt-2.5" aria-hidden="true">
              <div className={`h-1.5 w-10 rounded-full ${theme.handle}`} />
            </div>
            <div
              className={`flex items-center justify-between gap-3 border-b px-5 pb-3 pt-2 ${theme.divider}`}
            >
              <h3
                id={`${idPrefix}-sheet-title`}
                className={`m-0 text-base font-semibold ${theme.text}`}
              >
                Price &amp; profit breakdown
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMobileResultsOpen(false)}
                className={`flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl transition-colors ${theme.closeBtn}`}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <BreakdownPanel
                input={input}
                result={result}
                theme={theme}
                copied={copied}
                onCopy={handleCopyReport}
                onDownloadCsv={handleDownloadCsv}
                onReset={handleReset}
                inSheet
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
