import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Laptop, RotateCcw, Smartphone, Tablet } from "lucide-react";

type PayrollVideoFormat = "desktop" | "tablet" | "mobile";

type PayrollChapter = {
  id: string;
  number: string;
  label: string;
  description: string;
  timeSec: number;
};

type FormatConfig = {
  key: PayrollVideoFormat;
  label: string;
  resolution: string;
  aspectLabel: string;
  durationFallback: string;
  mp4: string;
  vtt: string;
  poster: string;
  chaptersUrl: string;
  videoBoxClass: string;
  Icon: typeof Laptop;
};

const FORMAT_ORDER: readonly PayrollVideoFormat[] = ["desktop", "tablet", "mobile"];

const FORMAT_CONFIGS: Record<PayrollVideoFormat, FormatConfig> = {
  desktop: {
    key: "desktop",
    label: "Desktop",
    resolution: "1280 × 720",
    aspectLabel: "16:9",
    durationFallback: "9:28",
    mp4: "/demo-videos/payroll-tutorial-desktop.mp4",
    vtt: "/demo-videos/payroll-captions-desktop.vtt",
    poster: "/demo-videos/payroll-poster-desktop.jpg",
    chaptersUrl: "/demo-videos/payroll-chapters-desktop.json",
    videoBoxClass: "w-full aspect-video",
    Icon: Laptop,
  },
  tablet: {
    key: "tablet",
    label: "Tablet",
    resolution: "960 × 720",
    aspectLabel: "4:3",
    durationFallback: "9:23",
    mp4: "/demo-videos/payroll-tutorial-tablet.mp4",
    vtt: "/demo-videos/payroll-captions-tablet.vtt",
    poster: "/demo-videos/payroll-poster-tablet.jpg",
    chaptersUrl: "/demo-videos/payroll-chapters-tablet.json",
    videoBoxClass: "w-full max-w-[680px] aspect-[4/3]",
    Icon: Tablet,
  },
  mobile: {
    key: "mobile",
    label: "Mobile",
    resolution: "720 × 1280",
    aspectLabel: "9:16",
    durationFallback: "9:23",
    mp4: "/demo-videos/payroll-tutorial-mobile.mp4",
    vtt: "/demo-videos/payroll-captions-mobile.vtt",
    poster: "/demo-videos/payroll-poster-mobile.jpg",
    chaptersUrl: "/demo-videos/payroll-chapters-mobile.json",
    videoBoxClass: "w-full max-w-[300px] aspect-[9/16]",
    Icon: Smartphone,
  },
};

const DEFAULT_PAYROLL_CHAPTERS: PayrollChapter[] = [
  {
    id: "ch1_setup",
    number: "01",
    label: "01 · Payroll Setup & Legal Entity",
    description: "Settings, PH legal entity country, PHP currency, tax defaults & break policy.",
    timeSec: 5,
  },
  {
    id: "ch2_staff",
    number: "02",
    label: "02 · Staff Creation & Validation",
    description: "Add staff field-by-field, test blank name & short PIN rules, save Paolo Mendoza.",
    timeSec: 67,
  },
  {
    id: "ch3_gov_ids",
    number: "03",
    label: "03 · PH Government IDs",
    description: "Enter, save, mask, audit-reveal & hide SSS, PhilHealth, Pag-IBIG, and BIR TIN.",
    timeSec: 145,
  },
  {
    id: "ch4_signin",
    number: "04",
    label: "04 · Staff Sign-In Portal",
    description: "Sign out owner, reject wrong PIN, reveal PIN & sign in to staff workspace.",
    timeSec: 217,
  },
  {
    id: "ch5_clock",
    number: "05",
    label: "05 · Time Clock Operations",
    description: "Punch in by Employee ID, test Undo, re-punch & review live punch status.",
    timeSec: 257,
  },
  {
    id: "ch6_attendance",
    number: "06",
    label: "06 · Attendance & Overtime",
    description: "KPI overview, period selector, filters, break policy & shift overtime override.",
    timeSec: 297,
  },
  {
    id: "ch7_statutory",
    number: "07",
    label: "07 · PH Statutory Contributions",
    description: "Adjustments, tax status, Off vs Auto (PH) vs Manual SSS, PhilHealth & Pag-IBIG.",
    timeSec: 359,
  },
  {
    id: "ch8_payslip",
    number: "08",
    label: "08 · Payslip, PDF & Exports",
    description: "Full breakdown, PDF download, HTML draft email preview & bank CSV export.",
    timeSec: 427,
  },
  {
    id: "ch9_release",
    number: "09",
    label: "09 · Salary Release & Final Status",
    description: "Release payout dialog, payment method, Released status & safe void guard.",
    timeSec: 478,
  },
];

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function PayrollTutorialSection() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [format, setFormat] = useState<PayrollVideoFormat>("desktop");
  const [chapters, setChapters] = useState<PayrollChapter[]>(DEFAULT_PAYROLL_CHAPTERS);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [durationLabel, setDurationLabel] = useState(FORMAT_CONFIGS.desktop.durationFallback);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const activeConfig = FORMAT_CONFIGS[format];

  function handleRetry() {
    setLoadFailed(false);
    setRetryKey((k) => k + 1);
  }

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    setActiveChapterIdx(0);
    setDurationLabel(activeConfig.durationFallback);

    async function loadChapters() {
      try {
        const res = await fetch(activeConfig.chaptersUrl);
        if (!res.ok) return;
        const data = (await res.json()) as PayrollChapter[];
        if (!cancelled && Array.isArray(data) && data.length > 0) {
          setChapters(data);
        }
      } catch {
        // Keep seeded desktop fallback chapters if chapter manifest fails transiently.
      }
    }

    void loadChapters();
    return () => {
      cancelled = true;
    };
  }, [activeConfig.chaptersUrl, activeConfig.durationFallback]);

  function handleSelectFormat(next: PayrollVideoFormat) {
    if (next === format) return;
    setFormat(next);
  }

  function handleJumpToChapter(chapter: PayrollChapter, idx: number) {
    setActiveChapterIdx(idx);
    const el = videoRef.current;
    if (!el || loadFailed) return;
    const seekAndPlay = () => {
      el.currentTime = chapter.timeSec;
      void el.play().catch(() => {});
    };
    if (el.readyState >= 1) {
      seekAndPlay();
    } else {
      el.addEventListener("loadedmetadata", seekAndPlay, { once: true });
    }
  }

  function handleTimeUpdate() {
    const el = videoRef.current;
    if (!el) return;
    const t = el.currentTime || 0;
    let current = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (t + 0.5 >= (chapters[i]?.timeSec ?? 0)) {
        current = i;
      }
    }
    if (current !== activeChapterIdx) {
      setActiveChapterIdx(current);
    }
  }

  function handleLoadedMetadata() {
    const el = videoRef.current;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      setDurationLabel(formatSeconds(el.duration));
    }
  }

  return (
    <section
      id="payroll-tutorial"
      className="scroll-mt-20 border-b border-[var(--dl-line)] bg-[var(--dl-bg)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
    >
      <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-5 sm:mb-10">
          <div className="max-w-[44em]">
            <h2 className="m-0 mb-2.5 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
              Step-by-step PH payroll walkthrough
            </h2>
            <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
              Watch every real click from legal entity setup and encrypted SSS, PhilHealth,
              Pag-IBIG, and BIR TIN entry through Staff Sign-In, Time Clock punches, statutory
              deductions, and releasing salaries to Released status.
            </p>
            <p className="m-0 mt-2.5 text-xs font-medium text-[var(--dl-mute)] tabular-nums">
              {durationLabel}
              <span aria-hidden="true" className="mx-2">
                ·
              </span>
              9 uncut chapters
              <span aria-hidden="true" className="mx-2">
                ·
              </span>
              Synced English captions
              <span aria-hidden="true" className="mx-2">
                ·
              </span>
              {activeConfig.resolution}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="PH payroll tutorial video format"
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-1"
          >
            {FORMAT_ORDER.map((key) => {
              const cfg = FORMAT_CONFIGS[key];
              const Icon = cfg.Icon;
              const isSelected = format === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectFormat(key)}
                  className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)] ${
                    isSelected
                      ? "bg-[var(--dl-text)] text-[var(--dl-surface)]"
                      : "text-[var(--dl-mute)] hover:text-[var(--dl-text)]"
                  }`}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{cfg.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="overflow-hidden rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)]">
            <div className="flex min-h-[280px] items-center justify-center bg-[#020617] p-3 sm:min-h-[380px] sm:p-4">
              {loadFailed ? (
                <div
                  role="status"
                  aria-live="polite"
                  className={`${activeConfig.videoBoxClass} relative flex max-h-[70vh] items-center justify-center overflow-hidden rounded-lg bg-[#020617] p-5 text-center text-white`}
                >
                  <img
                    src={activeConfig.poster}
                    alt={`${activeConfig.label} payroll tutorial preview poster`}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-slate-950/75 backdrop-blur-[2px]"
                  />
                  <div className="relative z-10 flex max-w-xs flex-col items-center gap-3">
                    <activeConfig.Icon className="size-8 text-sky-400" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="m-0 text-sm font-semibold text-white">
                        {activeConfig.label} video unavailable right now
                      </p>
                      <p className="m-0 text-xs leading-relaxed text-slate-200">
                        This walkthrough video could not be loaded yet. Retry or open the standalone
                        player.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleRetry}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-white/30 bg-white/15 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-white/25"
                      >
                        <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                      <a
                        href="/payroll-tutorial.html"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--dl-sky)] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90"
                      >
                        <span>Open full player</span>
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <video
                  key={`${format}-${retryKey}`}
                  ref={videoRef}
                  src={activeConfig.mp4}
                  controls
                  playsInline
                  preload="metadata"
                  poster={activeConfig.poster}
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={handleLoadedMetadata}
                  onError={() => setLoadFailed(true)}
                  className={`${activeConfig.videoBoxClass} max-h-[70vh] rounded-lg bg-[#020617] outline-none`}
                >
                  <track
                    kind="captions"
                    srcLang="en"
                    label="English Captions"
                    src={activeConfig.vtt}
                    default
                  />
                </video>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--dl-line)] px-4 py-3.5 sm:px-5">
              <div className="min-w-0">
                <p className="m-0 text-sm font-semibold text-[var(--dl-text)]">
                  {activeConfig.label} Walkthrough ({activeConfig.aspectLabel})
                </p>
                <p className="m-0 mt-0.5 text-xs text-[var(--dl-mute)]">
                  Covers setup, PH government IDs, sign-in, time clock, deductions &amp; Released
                  payouts
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!loadFailed && (
                  <a
                    href={activeConfig.mp4}
                    download
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--dl-line)] bg-[var(--dl-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--dl-text)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--dl-bg-alt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)]"
                  >
                    <Download className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>Download MP4</span>
                  </a>
                )}
                <a
                  href="/payroll-tutorial.html"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--dl-sky)] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)] focus-visible:ring-offset-2"
                >
                  <span>Open full player</span>
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          <aside className="overflow-hidden rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--dl-line)] px-4 py-3.5">
              <h3 className="m-0 text-sm font-semibold text-[var(--dl-text)]">Chapters</h3>
              <span className="text-xs font-semibold text-[var(--dl-mute)] tabular-nums">
                {durationLabel}
              </span>
            </div>
            <ul className="m-0 flex max-h-[520px] list-none flex-col gap-1 overflow-y-auto p-2">
              {chapters.map((chapter, idx) => {
                const isActive = idx === activeChapterIdx;
                return (
                  <li key={chapter.id}>
                    <button
                      type="button"
                      onClick={() => handleJumpToChapter(chapter, idx)}
                      className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)] ${
                        isActive
                          ? "bg-[var(--dl-bg-alt)] text-[var(--dl-text)]"
                          : "bg-transparent text-[var(--dl-mute)] hover:bg-[var(--dl-bg-alt)]/70 hover:text-[var(--dl-text)]"
                      }`}
                    >
                      <span
                        className={`text-xs font-semibold leading-snug ${
                          isActive ? "text-[var(--dl-text)]" : "text-[var(--dl-text)]/90"
                        }`}
                      >
                        {chapter.label}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          isActive ? "text-[var(--dl-sky)]" : "text-[var(--dl-mute)]"
                        }`}
                      >
                        {formatSeconds(chapter.timeSec)}
                      </span>
                      <span className="col-span-2 text-xs leading-snug text-[var(--dl-mute)]">
                        {chapter.description}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
      </div>
    </section>
  );
}
