import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  Laptop,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Tablet,
  Volume2,
  VolumeX,
} from "lucide-react";

type TutorialFormat = "desktop" | "tablet" | "mobile";

type TutorialChapter = {
  id: string;
  number: string;
  label: string;
  description: string;
  timeSec: number;
};

type FormatConfig = {
  key: TutorialFormat;
  label: string;
  resolution: string;
  durationFallback: string;
  poster: string;
  mp4: string;
  webm: string;
  vtt: string;
  chaptersUrl: string;
  Icon: typeof Laptop;
};

const FORMAT_ORDER: TutorialFormat[] = ["desktop", "tablet", "mobile"];

const FORMAT_CONFIGS: Record<TutorialFormat, FormatConfig> = {
  desktop: {
    key: "desktop",
    label: "Desktop",
    resolution: "1280 × 720",
    durationFallback: "16:38",
    poster: "/demo-videos/poster-desktop.jpg",
    mp4: "/demo-videos/daraven-tutorial-desktop.mp4",
    webm: "/demo-videos/daraven-tutorial-desktop.webm",
    vtt: "/demo-videos/captions-desktop.vtt",
    chaptersUrl: "/demo-videos/chapters-desktop.json",
    Icon: Laptop,
  },
  tablet: {
    key: "tablet",
    label: "Tablet",
    resolution: "960 × 720",
    durationFallback: "16:41",
    poster: "/demo-videos/poster-tablet.jpg",
    mp4: "/demo-videos/daraven-tutorial-tablet.mp4",
    webm: "/demo-videos/daraven-tutorial-tablet.webm",
    vtt: "/demo-videos/captions-tablet.vtt",
    chaptersUrl: "/demo-videos/chapters-tablet.json",
    Icon: Tablet,
  },
  mobile: {
    key: "mobile",
    label: "Mobile",
    resolution: "720 × 1280",
    durationFallback: "16:39",
    poster: "/demo-videos/poster-mobile.jpg",
    mp4: "/demo-videos/daraven-tutorial-mobile.mp4",
    webm: "/demo-videos/daraven-tutorial-mobile.webm",
    vtt: "/demo-videos/captions-mobile.vtt",
    chaptersUrl: "/demo-videos/chapters-mobile.json",
    Icon: Smartphone,
  },
};

const DEFAULT_CHAPTERS: TutorialChapter[] = [
  { id: "signup", number: "01", label: "01 · Public Site & Signup", description: "", timeSec: 6 },
  {
    id: "onboarding",
    number: "02",
    label: "02 · Setup Wizard & Tour",
    description: "",
    timeSec: 118,
  },
  {
    id: "dashboard",
    number: "03",
    label: "03 · Dashboard & Search",
    description: "",
    timeSec: 161,
  },
  {
    id: "catalog",
    number: "04",
    label: "04 · Catalog & Labels",
    description: "",
    timeSec: 220,
  },
  {
    id: "production",
    number: "05",
    label: "05 · Production & Stock Ops",
    description: "",
    timeSec: 337,
  },
  {
    id: "purchasing",
    number: "06",
    label: "06 · Suppliers & Purchasing",
    description: "",
    timeSec: 423,
  },
  {
    id: "customers",
    number: "07",
    label: "07 · Customers & Loyalty",
    description: "",
    timeSec: 465,
  },
  {
    id: "team",
    number: "08",
    label: "08 · Team, Time Clock & Pay",
    description: "",
    timeSec: 524,
  },
  {
    id: "pos",
    number: "09",
    label: "09 · POS & Cash Drawer",
    description: "",
    timeSec: 680,
  },
  {
    id: "close",
    number: "10",
    label: "10 · Sales & Daily Close",
    description: "",
    timeSec: 762,
  },
  {
    id: "finance",
    number: "11",
    label: "11 · Money, Tax & Gmail",
    description: "",
    timeSec: 799,
  },
  {
    id: "admin",
    number: "12",
    label: "12 · Reports, Billing & Setup",
    description: "",
    timeSec: 893,
  },
];

function detectViewportFormat(): TutorialFormat {
  if (typeof window === "undefined") return "desktop";
  if (window.matchMedia("(max-width: 639px)").matches) return "mobile";
  if (window.matchMedia("(max-width: 1023px)").matches) return "tablet";
  return "desktop";
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function shortChapterTitle(chapter: TutorialChapter): string {
  const parts = chapter.label.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : chapter.label;
}

export function HeroTutorialShowcase() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const failedSourcesRef = useRef<Set<string>>(new Set());
  const [format, setFormat] = useState<TutorialFormat>("desktop");
  const [manualOverride, setManualOverride] = useState(false);

  const [chapters, setChapters] = useState<TutorialChapter[]>(DEFAULT_CHAPTERS);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const cfg = FORMAT_CONFIGS[format];

  function handleSourceError(src: string) {
    failedSourcesRef.current.add(src);
    if (failedSourcesRef.current.has(cfg.mp4) && failedSourcesRef.current.has(cfg.webm)) {
      setMediaError(true);
      setIsPlaying(false);
    }
  }

  function handleRetry() {
    failedSourcesRef.current.clear();
    setMediaError(false);
    setHasStarted(false);
    setIsPlaying(false);
    setRetryKey((k) => k + 1);
  }

  // Automatically pick Desktop, Tablet, or Mobile format matching the viewer's screen size
  useEffect(() => {
    const syncViewport = () => {
      if (!manualOverride) {
        setFormat(detectViewportFormat());
      }
    };
    syncViewport();

    const mqMobile = window.matchMedia("(max-width: 639px)");
    const mqTablet = window.matchMedia("(max-width: 1023px)");
    mqMobile.addEventListener("change", syncViewport);
    mqTablet.addEventListener("change", syncViewport);
    return () => {
      mqMobile.removeEventListener("change", syncViewport);
      mqTablet.removeEventListener("change", syncViewport);
    };
  }, [manualOverride]);

  // Load synced chapters and reset video source cleanly on format switch
  useEffect(() => {
    const controller = new AbortController();
    failedSourcesRef.current.clear();
    setMediaError(false);
    setIsPlaying(false);
    setHasStarted(false);
    setDurationSec(null);
    setActiveChapterIdx(0);

    fetch(cfg.chaptersUrl, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (Array.isArray(data) && data.length > 0) {
          setChapters(data as TutorialChapter[]);
        } else {
          setChapters(DEFAULT_CHAPTERS);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setChapters(DEFAULT_CHAPTERS);
        }
      });

    const video = videoRef.current;
    if (video) {
      video.load();
      video.muted = isMuted;
    }

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.chaptersUrl, cfg.mp4, retryKey]);

  // Keep muted state synced cleanly with DOM video element
  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = isMuted;
  }, [isMuted]);

  function handleSelectFormat(next: TutorialFormat) {
    setManualOverride(true);
    if (next !== format) setFormat(next);
  }

  function handleTogglePlay() {
    const video = videoRef.current;
    if (!video || mediaError) return;
    if (video.paused || video.ended) {
      setHasStarted(true);
      void video.play().catch(() => {
        // Autoplay policy or buffering fallback handled by native controls
      });
    } else {
      video.pause();
    }
  }

  function handleToggleMute() {
    setIsMuted((prev) => {
      const next = !prev;
      const video = videoRef.current;
      if (video) video.muted = next;
      return next;
    });
  }

  function handleJumpToChapter(chapter: TutorialChapter, idx: number) {
    const video = videoRef.current;
    setActiveChapterIdx(idx);
    if (!video || mediaError) return;
    setHasStarted(true);
    try {
      video.currentTime = Math.max(0, Number(chapter.timeSec) || 0);
    } catch {
      // Ignore seek before metadata ready
    }
    void video.play().catch(() => {});
  }

  function handleTimeUpdate() {
    const video = videoRef.current;
    if (!video) return;
    const t = video.currentTime;
    let found = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (t >= (Number(chapters[i].timeSec) || 0) - 0.5) {
        found = i;
      }
    }
    setActiveChapterIdx(found);
  }

  const videoElement = (
    <div
      className={`relative w-full overflow-hidden bg-[#020617] ${
        format === "desktop"
          ? "aspect-video rounded-[6px]"
          : format === "tablet"
            ? "aspect-[4/3] rounded-[10px]"
            : "aspect-[9/16] rounded-[24px]"
      }`}
    >
      <video
        ref={videoRef}
        key={`${format}-${retryKey}`}
        poster={cfg.poster}
        muted={isMuted}
        autoPlay
        loop
        playsInline
        controls={hasStarted && !mediaError}
        preload="metadata"
        onPlay={() => {
          setIsPlaying(true);
          setHasStarted(true);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) {
            setDurationSec(v.duration);
          }
          setMediaError(false);
        }}
        onTimeUpdate={handleTimeUpdate}
        onError={() => {
          setMediaError(true);
          setIsPlaying(false);
        }}
        className="block h-full w-full object-cover"
      >
        <source src={cfg.mp4} type="video/mp4" onError={() => handleSourceError(cfg.mp4)} />
        <source src={cfg.webm} type="video/webm" onError={() => handleSourceError(cfg.webm)} />
      </video>

      {/* Initial crisp poster scrim + centered play button before first play */}
      {!hasStarted && !mediaError && (
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={`Play ${cfg.label} tutorial video`}
          className="group absolute inset-0 flex cursor-pointer items-center justify-center bg-gradient-to-t from-slate-950/60 via-slate-950/15 to-transparent transition-opacity duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[var(--dl-sky)]"
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-[var(--dl-blue)] text-white shadow-[0_12px_28px_-6px_rgba(10,108,255,0.65)] transition-transform duration-150 group-hover:scale-105 sm:size-16">
            <Play className="ml-0.5 size-6 fill-current sm:size-7" />
          </span>
        </button>
      )}

      {/* Poster-backed fallback with Retry and Full Player actions */}
      {mediaError && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center text-white"
        >
          <img
            src={cfg.poster}
            alt={`${cfg.label} tutorial preview poster`}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/75 backdrop-blur-[2px]"
          />
          <div className="relative z-10 flex max-w-[30ch] flex-col items-center gap-3">
            <cfg.Icon className="size-8 text-sky-400" aria-hidden="true" />
            <div className="space-y-1">
              <p className="m-0 text-sm font-semibold text-white">
                {cfg.label} video unavailable right now
              </p>
              <p className="m-0 text-xs leading-relaxed text-slate-200">
                The walkthrough file could not be loaded yet. Retry or open the full player.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/30 bg-white/15 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/25"
              >
                <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                Retry
              </button>
              <a
                href="/demo-video.html"
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--dl-blue)] px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-600"
              >
                Open full player
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div data-testid="hero-tutorial-showcase" data-format={format} className="min-w-0 w-full">
      {/* Realistic CSS Hardware Mockup Frame matching active format */}
      <div className="mx-auto w-full">
        {format === "desktop" && (
          <div aria-label="Laptop tutorial video preview" className="mx-auto w-full max-w-[660px]">
            <div className="relative rounded-t-[14px] border border-slate-500/45 bg-[#0b1222] px-2 pb-2.5 pt-2.5 shadow-[var(--dl-panel-shadow)] sm:px-2.5 sm:pt-3">
              <div
                aria-hidden="true"
                className="mx-auto mb-2 size-1.5 rounded-full bg-slate-600/80 ring-1 ring-slate-400/25"
              />
              {videoElement}
            </div>
            <div
              aria-hidden="true"
              className="relative -mx-2 h-3 rounded-b-[12px] border border-t-0 border-slate-400/40 bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400/95 shadow-sm dark:border-slate-600/70 dark:from-slate-600 dark:via-slate-700 dark:to-slate-800 sm:-mx-3.5 sm:h-3.5"
            >
              <div className="mx-auto h-1 w-16 rounded-b-md bg-slate-500/35 dark:bg-slate-900/55 sm:w-20" />
            </div>
          </div>
        )}

        {format === "tablet" && (
          <div aria-label="Tablet tutorial video preview" className="mx-auto w-full max-w-[540px]">
            <div className="relative rounded-[22px] border border-slate-500/50 bg-[#0b1222] px-3.5 py-3 shadow-[var(--dl-panel-shadow)] sm:rounded-[26px] sm:px-5 sm:py-4">
              <div className="flex items-center gap-2.5">
                <div className="min-w-0 flex-1">{videoElement}</div>
                <div
                  aria-hidden="true"
                  className="hidden size-1.5 shrink-0 rounded-full bg-slate-600/80 ring-1 ring-slate-400/25 sm:block"
                />
              </div>
              <div
                aria-hidden="true"
                className="mx-auto mt-2.5 h-1 w-16 rounded-full bg-slate-500/40"
              />
            </div>
          </div>
        )}

        {format === "mobile" && (
          <div
            aria-label="Smartphone tutorial video preview"
            className="mx-auto w-full max-w-[258px] sm:max-w-[274px]"
          >
            <div className="relative rounded-[34px] border border-slate-500/55 bg-[#0b1222] p-2.5 shadow-[var(--dl-panel-shadow)]">
              <div
                aria-hidden="true"
                className="mx-auto mb-2 flex h-3.5 w-16 items-center justify-center rounded-full bg-black/95 ring-1 ring-slate-700/60"
              >
                <span className="size-1 rounded-full bg-slate-700" />
              </div>
              {videoElement}
              <div
                aria-hidden="true"
                className="mx-auto mt-2.5 h-1 w-14 rounded-full bg-slate-500/45"
              />
            </div>
          </div>
        )}
      </div>

      {/* Control Strip: Device Switcher + Play/Pause + Mute + CC */}
      <div className="mt-4 flex flex-col gap-2 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Tutorial device format"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg bg-[var(--dl-bg-alt)] p-1 sm:inline-flex"
        >
          {FORMAT_ORDER.map((key) => {
            const item = FORMAT_CONFIGS[key];
            const active = format === key;
            const ItemIcon = item.Icon;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectFormat(key)}
                className={`inline-flex min-h-[44px] flex-1 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dl-blue)] sm:min-h-[38px] sm:flex-none ${
                  active
                    ? "bg-[var(--dl-blue)] text-white"
                    : "text-[var(--dl-mute)] hover:text-[var(--dl-text)]"
                }`}
              >
                <ItemIcon className="size-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={mediaError}
            aria-label={isPlaying ? "Pause tutorial" : "Play tutorial"}
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3 text-sm font-semibold text-[var(--dl-text)] transition-colors duration-150 hover:border-[var(--dl-sky)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dl-blue)] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[38px]"
          >
            {isPlaying ? (
              <Pause className="size-3.5 shrink-0" />
            ) : (
              <Play className="size-3.5 shrink-0" />
            )}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-pressed={!isMuted}
            aria-label={isMuted ? "Unmute narration audio" : "Mute narration audio"}
            className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dl-blue)] sm:min-h-[38px] ${
              isMuted
                ? "border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                : "border-[var(--dl-blue)] bg-[var(--dl-blue)]/10 text-[var(--dl-sky)]"
            }`}
          >
            {isMuted ? (
              <VolumeX className="size-3.5 shrink-0" />
            ) : (
              <Volume2 className="size-3.5 shrink-0" />
            )}
            <span>{isMuted ? "Muted" : "Audio on"}</span>
          </button>
        </div>
      </div>

      {/* Quiet unboxed metadata line + standalone player link */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-sm text-[var(--dl-mute)]">
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span>{cfg.resolution}</span>
          <span aria-hidden="true">·</span>
          <span>{durationSec ? formatTime(durationSec) : cfg.durationFallback}</span>
          <span aria-hidden="true">·</span>
          <span>Narrated walkthrough</span>
        </div>
        <a
          href="/demo-video.html"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-[var(--dl-sky)] transition-colors hover:underline sm:min-h-0"
        >
          Full player
          <ExternalLink className="size-3 shrink-0" />
        </a>
      </div>

      {/* Inline 12-Chapter Click-to-Jump List */}
      <div
        aria-label="Tutorial chapters"
        className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-1.5"
      >
        {chapters.map((chapter, idx) => {
          const active = idx === activeChapterIdx;
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => handleJumpToChapter(chapter, idx)}
              aria-current={active ? "true" : undefined}
              className={`flex min-h-[44px] w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dl-blue)] sm:min-h-[40px] sm:px-2.5 sm:py-1.5 ${
                active
                  ? "border-[var(--dl-blue)] bg-[var(--dl-blue)]/10 text-[var(--dl-text)]"
                  : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`tabular-nums shrink-0 font-semibold ${
                    active ? "text-[var(--dl-sky)]" : "text-[var(--dl-mute)]"
                  }`}
                >
                  {chapter.number}
                </span>
                <span className="truncate font-medium text-[var(--dl-text)]">
                  {shortChapterTitle(chapter)}
                </span>
              </span>
              <span className="tabular-nums shrink-0 font-semibold text-[var(--dl-sky)]">
                {formatTime(chapter.timeSec)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
