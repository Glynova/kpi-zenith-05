import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";

import { calculateProductCosting } from "@/lib/landing-data";

const formatUsdDecimals = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Reusable interactive product costing and margin calculator. */
export function ProductCostingCalculator({ idPrefix = "roi" }: { idPrefix?: string }) {
  const [supplierCost, setSupplierCost] = useState(18);
  const [shippingCost, setShippingCost] = useState(4);
  const [feePct, setFeePct] = useState(3);
  const [targetMarginPct, setTargetMarginPct] = useState(35);
  const [ordersPerMonth, setOrdersPerMonth] = useState(500);
  const [copiedCosting, setCopiedCosting] = useState(false);

  const costing = useMemo(
    () =>
      calculateProductCosting({
        supplierCost,
        shippingCost,
        feePct,
        targetMarginPct,
        ordersPerMonth,
      }),
    [supplierCost, shippingCost, feePct, targetMarginPct, ordersPerMonth],
  );

  async function handleCopyCostingSummary() {
    const summary = [
      `Recommended selling price: ${formatUsdDecimals(costing.sellingPrice)}/unit (${targetMarginPct}% margin)`,
      `Landed cost: ${formatUsdDecimals(costing.landedCost)} (Supplier ${formatUsdDecimals(supplierCost)} + Shipping ${formatUsdDecimals(shippingCost)}, ${feePct}% fees)`,
      `Profit/order: ${formatUsdDecimals(costing.profitPerOrder)} · Profit/month (${ordersPerMonth} orders): ${formatUsdDecimals(costing.profitPerMonth)}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedCosting(true);
      window.setTimeout(() => setCopiedCosting(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div className="grid items-center gap-8 md:grid-cols-2 md:gap-10">
      <div className="min-w-0 space-y-6">
        <div>
          <label
            htmlFor={`${idPrefix}-supplier`}
            className="mb-2.5 flex items-center justify-between gap-3 text-base font-medium text-[var(--dl-text)]"
          >
            <span>Supplier cost per unit</span>
            <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
              {formatUsdDecimals(supplierCost)}
            </output>
          </label>
          <input
            id={`${idPrefix}-supplier`}
            type="range"
            min={1}
            max={200}
            step={1}
            value={supplierCost}
            onChange={(e) => setSupplierCost(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-shipping`}
            className="mb-2.5 flex items-center justify-between gap-3 text-base font-medium text-[var(--dl-text)]"
          >
            <span>Shipping per order</span>
            <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
              {formatUsdDecimals(shippingCost)}
            </output>
          </label>
          <input
            id={`${idPrefix}-shipping`}
            type="range"
            min={0}
            max={30}
            step={0.5}
            value={shippingCost}
            onChange={(e) => setShippingCost(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-fees`}
            className="mb-2.5 flex items-center justify-between gap-3 text-base font-medium text-[var(--dl-text)]"
          >
            <span>Payment and platform fees</span>
            <output className="tabular-nums font-semibold text-[var(--dl-sky)]">{feePct}%</output>
          </label>
          <input
            id={`${idPrefix}-fees`}
            type="range"
            min={0}
            max={10}
            step={0.5}
            value={feePct}
            onChange={(e) => setFeePct(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-margin`}
            className="mb-2.5 flex items-center justify-between gap-3 text-base font-medium text-[var(--dl-text)]"
          >
            <span>Target profit margin</span>
            <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
              {targetMarginPct}%
            </output>
          </label>
          <input
            id={`${idPrefix}-margin`}
            type="range"
            min={5}
            max={70}
            step={1}
            value={targetMarginPct}
            onChange={(e) => setTargetMarginPct(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-orders`}
            className="mb-2.5 flex items-center justify-between gap-3 text-base font-medium text-[var(--dl-text)]"
          >
            <span>Orders per month</span>
            <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
              {ordersPerMonth.toLocaleString("en-US")}
            </output>
          </label>
          <input
            id={`${idPrefix}-orders`}
            type="range"
            min={50}
            max={10000}
            step={50}
            value={ordersPerMonth}
            onChange={(e) => setOrdersPerMonth(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
          />
        </div>
      </div>

      <div className="dl-res-bg min-w-0 rounded-2xl border border-[var(--dl-line)] p-5 text-center sm:p-9">
        <span className="text-sm text-[var(--dl-mute)]">Recommended selling price</span>
        <b className="tabular-nums mt-1 block text-[clamp(34px,7vw,56px)] font-semibold text-[var(--dl-text)]">
          {formatUsdDecimals(costing.sellingPrice)}
        </b>
        <span className="block text-sm text-[var(--dl-mute)]">
          per unit, with {targetMarginPct}% margin after fees
        </span>

        <div className="my-5 overflow-hidden rounded-full bg-[var(--dl-track)]">
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="block h-3 w-full"
          >
            <rect x="0" y="0" width={costing.segments.supplierPct} height="4" fill="#2a4fb8" />
            <rect
              x={costing.segments.supplierPct}
              y="0"
              width={costing.segments.shippingPct}
              height="4"
              fill="#3d73e6"
            />
            <rect
              x={costing.segments.supplierPct + costing.segments.shippingPct}
              y="0"
              width={costing.segments.feePct}
              height="4"
              fill="#7aa5ff"
            />
            <rect
              x={
                costing.segments.supplierPct +
                costing.segments.shippingPct +
                costing.segments.feePct
              }
              y="0"
              width={costing.segments.profitPct}
              height="4"
              fill="#12a8ff"
            />
          </svg>
        </div>

        <div className="flex flex-wrap justify-center gap-4 text-xs text-[var(--dl-mute)]">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2 rounded-full bg-[#2a4fb8]" />
            Supplier
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2 rounded-full bg-[#3d73e6]" />
            Shipping
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2 rounded-full bg-[#7aa5ff]" />
            Fees
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2 rounded-full bg-[#12a8ff]" />
            Profit
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2 min-[480px]:grid-cols-3 min-[480px]:gap-2.5">
          <div className="flex items-center justify-between rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3.5 py-3 min-[480px]:block min-[480px]:px-2.5 min-[480px]:py-3">
            <span className="block text-xs text-[var(--dl-mute)]">Landed cost</span>
            <b className="tabular-nums text-base font-semibold text-[var(--dl-text)]">
              {formatUsdDecimals(costing.landedCost)}
            </b>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3.5 py-3 min-[480px]:block min-[480px]:px-2.5 min-[480px]:py-3">
            <span className="block text-xs text-[var(--dl-mute)]">Profit per order</span>
            <b className="tabular-nums text-base font-semibold text-[var(--dl-text)]">
              {formatUsdDecimals(costing.profitPerOrder)}
            </b>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3.5 py-3 min-[480px]:block min-[480px]:px-2.5 min-[480px]:py-3">
            <span className="block text-xs text-[var(--dl-mute)]">Profit per month</span>
            <b className="tabular-nums text-base font-semibold text-[var(--dl-text)]">
              {formatUsdDecimals(costing.profitPerMonth)}
            </b>
          </div>
        </div>

        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => void handleCopyCostingSummary()}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-4 text-sm font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)] sm:w-auto"
          >
            {copiedCosting ? (
              <>
                <Check className="size-3.5 text-[var(--dl-sky)]" />
                Estimate copied
              </>
            ) : (
              <>
                <Copy className="size-3.5 text-[var(--dl-mute)]" />
                Copy costing estimate
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
