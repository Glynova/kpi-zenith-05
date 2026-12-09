import { useEffect, useRef } from "react";
import type { Row } from "@/lib/db";

export type ScannerSuffix = "enter" | "tab" | "both";

export type HardwareScannerConfig = {
  enabled: boolean;
  suffix: ScannerSuffix;
  maxInterKeyMs: number;
  minLength: number;
  soundEnabled: boolean;
};

export type ScannerBufferState = {
  chars: string[];
  lastKeyTime: number | null;
  intervals: number[];
};

export type ScannerKeyInput = {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  now: number;
};

export type ScannerMatchResult = {
  code: string;
  avgIntervalMs: number;
};

export type ScannerKeyStep = {
  nextState: ScannerBufferState;
  match: ScannerMatchResult | null;
  preventDefault: boolean;
};

export const SCANNER_STORAGE_KEY = "daraven-pos-hw-scanner-v1";

export const DEFAULT_SCANNER_CONFIG: HardwareScannerConfig = {
  enabled: true,
  suffix: "enter",
  maxInterKeyMs: 65,
  minLength: 4,
  soundEnabled: true,
};

export function createInitialScannerBuffer(): ScannerBufferState {
  return { chars: [], lastKeyTime: null, intervals: [] };
}

export function sanitizeScannerConfig(
  raw: Partial<HardwareScannerConfig> | null | undefined,
): HardwareScannerConfig {
  const suffix: ScannerSuffix =
    raw?.suffix === "tab" || raw?.suffix === "both" || raw?.suffix === "enter"
      ? raw.suffix
      : DEFAULT_SCANNER_CONFIG.suffix;
  const maxInterKeyMs = Number(raw?.maxInterKeyMs);
  const minLength = Number(raw?.minLength);
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_SCANNER_CONFIG.enabled,
    suffix,
    maxInterKeyMs:
      Number.isFinite(maxInterKeyMs) && maxInterKeyMs >= 20 && maxInterKeyMs <= 300
        ? Math.round(maxInterKeyMs)
        : DEFAULT_SCANNER_CONFIG.maxInterKeyMs,
    minLength:
      Number.isFinite(minLength) && minLength >= 2 && minLength <= 24
        ? Math.round(minLength)
        : DEFAULT_SCANNER_CONFIG.minLength,
    soundEnabled:
      typeof raw?.soundEnabled === "boolean"
        ? raw.soundEnabled
        : DEFAULT_SCANNER_CONFIG.soundEnabled,
  };
}

export function loadScannerConfig(): HardwareScannerConfig {
  if (typeof window === "undefined") return DEFAULT_SCANNER_CONFIG;
  try {
    const raw = window.localStorage.getItem(SCANNER_STORAGE_KEY);
    if (!raw) return DEFAULT_SCANNER_CONFIG;
    return sanitizeScannerConfig(JSON.parse(raw) as Partial<HardwareScannerConfig>);
  } catch {
    return DEFAULT_SCANNER_CONFIG;
  }
}

export function saveScannerConfig(config: HardwareScannerConfig): HardwareScannerConfig {
  const clean = sanitizeScannerConfig(config);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SCANNER_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota or private-browsing errors
    }
  }
  return clean;
}

export function isTextInputTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined") return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return !!target.closest("[contenteditable='true'], [role='textbox']");
}

export function isSuffixKey(key: string, suffix: ScannerSuffix): boolean {
  if (key === "Enter") return suffix === "enter" || suffix === "both";
  if (key === "Tab") return suffix === "tab" || suffix === "both";
  return false;
}

export function processScannerKey(
  state: ScannerBufferState,
  input: ScannerKeyInput,
  config: Pick<HardwareScannerConfig, "suffix" | "maxInterKeyMs" | "minLength">,
): ScannerKeyStep {
  if (input.ctrlKey || input.metaKey || input.altKey) {
    return {
      nextState: createInitialScannerBuffer(),
      match: null,
      preventDefault: false,
    };
  }

  if (input.key === "Shift" || input.key === "CapsLock" || input.key === "Unidentified") {
    return { nextState: state, match: null, preventDefault: false };
  }

  if (input.key === "Escape") {
    return {
      nextState: createInitialScannerBuffer(),
      match: null,
      preventDefault: false,
    };
  }

  if (isSuffixKey(input.key, config.suffix)) {
    const elapsedSinceLast = state.lastKeyTime !== null ? input.now - state.lastKeyTime : Infinity;
    const rawCode = state.chars.join("").trim();
    const isFresh = elapsedSinceLast <= Math.max(config.maxInterKeyMs * 2, 160);
    if (rawCode.length >= config.minLength && isFresh) {
      const avgIntervalMs = state.intervals.length
        ? Math.round(state.intervals.reduce((sum, ms) => sum + ms, 0) / state.intervals.length)
        : 0;
      return {
        nextState: createInitialScannerBuffer(),
        match: { code: rawCode, avgIntervalMs },
        preventDefault: true,
      };
    }
    return {
      nextState: createInitialScannerBuffer(),
      match: null,
      preventDefault: false,
    };
  }

  if (input.key.length === 1) {
    const gap = state.lastKeyTime !== null ? input.now - state.lastKeyTime : null;
    if (gap === null || gap > config.maxInterKeyMs) {
      return {
        nextState: {
          chars: [input.key],
          lastKeyTime: input.now,
          intervals: [],
        },
        match: null,
        preventDefault: false,
      };
    }
    return {
      nextState: {
        chars: [...state.chars, input.key],
        lastKeyTime: input.now,
        intervals: [...state.intervals, gap],
      },
      match: null,
      preventDefault: false,
    };
  }

  return {
    nextState: createInitialScannerBuffer(),
    match: null,
    preventDefault: false,
  };
}

export type BarcodeLookupMatch = {
  product: Row;
  variant: Row | null;
};

export function findProductByBarcodeOrSku(
  products: Row[],
  rawCode: string,
): BarcodeLookupMatch | null {
  const q = rawCode.trim().toLowerCase();
  if (!q) return null;
  for (const product of products) {
    const variants = (product.product_variants ?? []) as Row[];
    const variant = variants.find(
      (v) =>
        String(v.barcode ?? "")
          .trim()
          .toLowerCase() === q ||
        String(v.sku ?? "")
          .trim()
          .toLowerCase() === q,
    );
    if (variant) {
      return { product, variant };
    }
    if (
      String(product.barcode ?? "")
        .trim()
        .toLowerCase() === q ||
      String(product.sku ?? "")
        .trim()
        .toLowerCase() === q
    ) {
      return { product, variant: null };
    }
  }
  return null;
}

let sharedAudioCtx: AudioContext | null = null;

export function playScanTone(kind: "success" | "error") {
  if (typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    if (kind === "success") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046.5, now);
      osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.start(now);
      osc.stop(now + 0.12);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.setValueAtTime(240, now + 0.09);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    }
  } catch {
    // Audio playback is best-effort
  }
}

export function useHardwareBarcodeScanner({
  enabled,
  config,
  onScan,
  allowInsideInputs = false,
}: {
  enabled: boolean;
  config: HardwareScannerConfig;
  onScan: (result: ScannerMatchResult) => void;
  allowInsideInputs?: boolean;
}) {
  const stateRef = useRef<ScannerBufferState>(createInitialScannerBuffer());
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const { enabled: configEnabled, suffix, maxInterKeyMs, minLength } = config;

  useEffect(() => {
    stateRef.current = createInitialScannerBuffer();
    if (!enabled || !configEnabled || typeof window === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!allowInsideInputs && isTextInputTarget(event.target)) {
        stateRef.current = createInitialScannerBuffer();
        return;
      }

      const step = processScannerKey(
        stateRef.current,
        {
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          now: performance.now(),
        },
        { suffix, maxInterKeyMs, minLength },
      );
      stateRef.current = step.nextState;

      if (step.preventDefault) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (step.match) {
        onScanRef.current(step.match);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [enabled, configEnabled, suffix, maxInterKeyMs, minLength, allowInsideInputs]);
}
