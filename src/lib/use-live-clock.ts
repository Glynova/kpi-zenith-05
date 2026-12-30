import { useEffect, useState } from "react";

/**
 * Visibility-aware live clock hook that pauses background ticks while the tab
 * is hidden or disabled, avoiding wasted CPU and battery on mobile/tablet tills.
 */
export function useLiveClockMs(intervalMs = 1000, enabled = true): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    setNowMs(Date.now());

    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      setNowMs(Date.now());
    };

    const id = window.setInterval(tick, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, enabled]);

  return nowMs;
}
