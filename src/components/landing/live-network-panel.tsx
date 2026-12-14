import { useEffect, useMemo, useState } from "react";

type FeedEvent = {
  id: number;
  message: string;
  tag: string;
};

const FEED_TEMPLATES: readonly [string, string][] = [
  ["Order #8841 routed to Shenzhen supplier", "Dropship"],
  ["1,240 SKUs synced with supplier", "Supplier"],
  ["Parcel delivered in Cebu", "Logistics"],
  ["New seller connected a store", "Network"],
  ["Supplier payout of $2,400 settled", "Finance"],
  ["Carrier switched to avoid a delay", "Logistics"],
  ["Order #8842 routed to Manila warehouse", "Dropship"],
  ["Low stock: reorder sent", "Supplier"],
];

const INITIAL_SERIES: readonly number[] = Array.from(
  { length: 24 },
  (_, i) => 44 + i * 1.6 + ((i * 7) % 11),
);

const INITIAL_FEED: readonly FeedEvent[] = [
  { id: 3, message: FEED_TEMPLATES[2][0], tag: FEED_TEMPLATES[2][1] },
  { id: 2, message: FEED_TEMPLATES[1][0], tag: FEED_TEMPLATES[1][1] },
  { id: 1, message: FEED_TEMPLATES[0][0], tag: FEED_TEMPLATES[0][1] },
];

export function LiveNetworkPanel() {
  const [series, setSeries] = useState<number[]>(() => [...INITIAL_SERIES]);
  const [revenueUsd, setRevenueUsd] = useState(48200);
  const [parcels, setParcels] = useState(4820);
  const [onTimePct, setOnTimePct] = useState(96);
  const [feed, setFeed] = useState<FeedEvent[]>(() => [...INITIAL_FEED]);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    let nextIndex = 3;
    const timer = window.setInterval(() => {
      setSeries((prev) => {
        const last = prev[prev.length - 1] ?? 64;
        const nextVal = Math.max(30, Math.min(95, last + (Math.random() - 0.4) * 14));
        return [...prev.slice(1), nextVal];
      });
      setRevenueUsd((prev) => prev + Math.round(Math.random() * 900));
      setParcels((prev) => prev + (Math.random() < 0.6 ? 1 : -1));
      setOnTimePct((prev) => Math.max(92, Math.min(99, prev + (Math.random() < 0.5 ? 1 : -1))));

      const [message, tag] = FEED_TEMPLATES[nextIndex % FEED_TEMPLATES.length];
      nextIndex += 1;
      setFeed((prev) => [{ id: nextIndex, message, tag }, ...prev.slice(0, 2)]);
    }, 2200);

    return () => window.clearInterval(timer);
  }, []);

  const { linePath, areaPath } = useMemo(() => {
    const pts = series.map((val, idx) => {
      const x = ((idx * 400) / Math.max(1, series.length - 1)).toFixed(1);
      const y = (125 - val * 1.2).toFixed(1);
      return `${x} ${y}`;
    });
    const line = `M${pts.join(" L")}`;
    return {
      linePath: line,
      areaPath: `${line} L400 130 L0 130Z`,
    };
  }, [series]);

  return (
    <div
      aria-label="Live preview of the Daraven ERP dashboard"
      className="min-w-0 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-4 shadow-[var(--dl-panel-shadow)] sm:p-[22px]"
    >
      <div className="mb-3.5 flex items-center gap-2 text-xs font-medium text-[var(--dl-mute)] sm:mb-4">
        <span className="dl-live-dot inline-block size-2 rounded-full bg-[#2ee6a0]" />
        <span>Live network feed</span>
      </div>

      <div className="mb-3.5 grid grid-cols-3 gap-2 sm:gap-3">
        <div className="min-w-0 rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2.5 py-2.5 sm:px-3.5 sm:py-3">
          <small className="block text-[11px] leading-tight text-[var(--dl-mute)] sm:text-xs">
            Sales today
          </small>
          <b className="tabular-nums mt-0.5 block text-[15px] font-semibold text-[var(--dl-text)] min-[400px]:text-[17px] sm:text-[21px]">
            ${revenueUsd.toLocaleString("en-US")}
          </b>
        </div>
        <div className="min-w-0 rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2.5 py-2.5 sm:px-3.5 sm:py-3">
          <small className="block text-[11px] leading-tight text-[var(--dl-mute)] sm:text-xs">
            Parcels in transit
          </small>
          <b className="tabular-nums mt-0.5 block text-[15px] font-semibold text-[var(--dl-text)] min-[400px]:text-[17px] sm:text-[21px]">
            {parcels.toLocaleString("en-US")}
          </b>
        </div>
        <div className="min-w-0 rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2.5 py-2.5 sm:px-3.5 sm:py-3">
          <small className="block text-[11px] leading-tight text-[var(--dl-mute)] sm:text-xs">
            On-time delivery
          </small>
          <b className="tabular-nums mt-0.5 block text-[15px] font-semibold text-[var(--dl-text)] min-[400px]:text-[17px] sm:text-[21px]">
            {onTimePct}%
          </b>
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3 py-2.5 sm:px-3.5 sm:py-3">
        <small className="block text-[11px] text-[var(--dl-mute)] sm:text-xs">
          Orders routed, last 24 hours
        </small>
        <svg viewBox="0 0 400 130" aria-hidden="true" className="mt-1.5 block h-auto w-full">
          <defs>
            <linearGradient id="daraven-network-chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#12a8ff" stopOpacity="0.45" />
              <stop offset="1" stopColor="#12a8ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill="url(#daraven-network-chart-fill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#0a6cff"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="mt-3.5 grid min-h-[132px] content-start gap-2 text-xs sm:h-[132px] sm:overflow-hidden sm:text-[13px]">
        {feed.map((item) => (
          <div
            key={item.id}
            className="dl-feed-item flex items-center justify-between gap-2 rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3 py-2 sm:py-[9px]"
          >
            <span className="min-w-0 truncate text-[var(--dl-text)]">{item.message}</span>
            <span className="shrink-0 font-semibold text-[var(--dl-sky)]">{item.tag}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
