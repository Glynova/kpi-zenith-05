/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";
import type { DecodeHintType } from "@zxing/library";
import {
  Camera,
  CheckCircle2,
  Flashlight,
  Keyboard,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  Usb,
  Volume2,
  XCircle,
} from "lucide-react";

import type { Row } from "@/lib/db";
import { formatCurrency } from "@/lib/format";
import {
  findProductByBarcodeOrSku,
  playScanTone,
  useHardwareBarcodeScanner,
  type HardwareScannerConfig,
  type ScannerMatchResult,
  type ScannerSuffix,
} from "@/lib/barcode-scanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type ScanLookupOutcome = {
  found: boolean;
  label?: string;
};

function stopMediaStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped tracks
    }
  }
}

export function MobileCameraScannerDialog({
  open,
  onOpenChange,
  onBarcodeDetected,
  soundEnabled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBarcodeDetected: (rawCode: string) => ScanLookupOutcome;
  soundEnabled: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const closeTimerRef = useRef<number | null>(null);
  const onDetectRef = useRef(onBarcodeDetected);
  onDetectRef.current = onBarcodeDetected;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [requestedDeviceId, setRequestedDeviceId] = useState<string>("");
  const activeDeviceIdRef = useRef<string>("");
  const [cameraState, setCameraState] = useState<"starting" | "ready" | "error">("starting");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [feedback, setFeedback] = useState<{
    status: "success" | "error";
    message: string;
  } | null>(null);

  const continuousRef = useRef(continuousMode);
  continuousRef.current = continuousMode;

  const stopCamera = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      controlsRef.current = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleDecodedCode = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;
      const now = Date.now();
      if (
        lastScanRef.current.code.toLowerCase() === code.toLowerCase() &&
        now - lastScanRef.current.at < 1500
      ) {
        return;
      }
      lastScanRef.current = { code, at: now };

      const outcome = onDetectRef.current(code);
      if (outcome.found) {
        if (soundEnabledRef.current) playScanTone("success");
        setFeedback({
          status: "success",
          message: outcome.label ? `Added ${outcome.label}` : `Added ${code}`,
        });
        if (!continuousRef.current) {
          closeTimerRef.current = window.setTimeout(() => {
            onOpenChange(false);
          }, 380);
        }
      } else {
        if (soundEnabledRef.current) playScanTone("error");
        setFeedback({
          status: "error",
          message: `No item matches "${code}"`,
        });
      }
    },
    [onOpenChange],
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      setFeedback(null);
      setErrorMessage("");
      setManualCode("");
      lastScanRef.current = { code: "", at: 0 };
      return;
    }

    let cancelled = false;

    async function startScanner() {
      stopCamera();
      setCameraState("starting");
      setErrorMessage("");

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraState("error");
        setErrorMessage(
          "Camera scanning is not available in this browser. Enter the barcode below instead.",
        );
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = requestedDeviceId
          ? {
              deviceId: { exact: requestedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (cancelled) {
          stopMediaStream(stream);
          return;
        }

        streamRef.current = stream;

        const [track] = stream.getVideoTracks();
        if (track && typeof track.getCapabilities === "function") {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps?.torch));
        }

        const activeId = track?.getSettings?.().deviceId;
        if (activeId) {
          activeDeviceIdRef.current = activeId;
        }

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === "videoinput");
          if (!cancelled) {
            setCameras(videoInputs);
          }
        } catch {
          // Device enumeration is optional
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopMediaStream(stream);
          return;
        }

        const [{ BrowserMultiFormatReader }, zxingLib] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        const BarcodeFormat = zxingLib.BarcodeFormat ?? (zxingLib as any).default?.BarcodeFormat;
        const DecodeHintType = zxingLib.DecodeHintType ?? (zxingLib as any).default?.DecodeHintType;
        const supportedBarcodeFormats = [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.ITF,
          BarcodeFormat.CODABAR,
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
        ];

        const hints = new Map<DecodeHintType, any>();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, supportedBarcodeFormats);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 120,
          delayBetweenScanSuccess: 500,
        });

        const controls = await reader.decodeFromStream(stream, videoEl, (result) => {
          if (result) {
            handleDecodedCode(result.getText());
          }
        });

        if (cancelled) {
          controls.stop();
          stopMediaStream(stream);
          return;
        }

        controlsRef.current = controls;
        setCameraState("ready");
      } catch (err: any) {
        if (cancelled) return;
        stopCamera();
        setCameraState("error");
        const name = String(err?.name ?? "");
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setErrorMessage(
            "Camera access was blocked. Allow camera permission in your browser settings or type the barcode below.",
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setErrorMessage("No camera was found on this device. Enter the barcode below instead.");
        } else {
          setErrorMessage(
            "Could not start the camera right now. Enter the barcode or SKU below instead.",
          );
        }
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, requestedDeviceId, stopCamera, handleDecodedCode]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet & { torch: boolean }],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  function cycleCamera() {
    if (cameras.length < 2) return;
    const currentId = requestedDeviceId || activeDeviceIdRef.current;
    const idx = cameras.findIndex((c) => c.deviceId === currentId);
    const next = cameras[(idx + 1) % cameras.length];
    if (next?.deviceId) {
      setRequestedDeviceId(next.deviceId);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-extrabold">
            <Camera className="size-5 text-primary" />
            <span>Scan barcode</span>
          </DialogTitle>
          <DialogDescription>
            Point your phone camera at an item barcode or enter its code below.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Live camera viewfinder */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[12px] border border-border bg-navy">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={cn(
                "size-full object-cover transition-opacity",
                cameraState === "ready" ? "opacity-100" : "opacity-0",
              )}
            />

            {cameraState === "ready" && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                <div className="relative h-36 w-full max-w-[260px] rounded-[12px] border-2 border-white/75 shadow-[0_0_0_9999px_rgba(15,23,42,0.48)]">
                  <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
                </div>
              </div>
            )}

            {cameraState === "starting" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white">
                <RefreshCw className="size-7 animate-spin text-primary" />
                <span className="text-sm font-bold">Starting camera...</span>
              </div>
            )}

            {cameraState === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white">
                <Camera className="size-8 text-white/70" />
                <span className="text-sm font-semibold leading-relaxed text-white/90">
                  {errorMessage}
                </span>
              </div>
            )}

            {/* Viewfinder top controls */}
            {cameraState === "ready" && (
              <div className="absolute right-3 top-3 flex items-center gap-2">
                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void toggleTorch()}
                    aria-label={torchOn ? "Turn off flashlight" : "Turn on flashlight"}
                    className={cn(
                      "grid size-10 cursor-pointer place-items-center rounded-[10px] backdrop-blur-md transition-colors",
                      torchOn
                        ? "bg-warning text-warning-foreground"
                        : "bg-black/45 text-white hover:bg-black/65",
                    )}
                  >
                    <Flashlight className="size-4" />
                  </button>
                )}
                {cameras.length > 1 && (
                  <button
                    type="button"
                    onClick={cycleCamera}
                    aria-label="Switch camera"
                    className="grid size-10 cursor-pointer place-items-center rounded-full bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
                  >
                    <SwitchCamera className="size-4" />
                  </button>
                )}
              </div>
            )}

            {/* Scan result feedback pill */}
            {feedback && (
              <div
                role="status"
                className={cn(
                  "absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-bold shadow-lg",
                  feedback.status === "success"
                    ? "bg-success text-white"
                    : "bg-destructive text-white",
                )}
              >
                {feedback.status === "success" ? (
                  <CheckCircle2 className="size-4 shrink-0" />
                ) : (
                  <XCircle className="size-4 shrink-0" />
                )}
                <span className="truncate">{feedback.message}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
            <div className="min-w-0">
              <span className="block text-sm font-bold text-foreground">Keep camera open</span>
              <span className="block text-xs text-muted-foreground">
                Scan multiple items continuously
              </span>
            </div>
            <Switch checked={continuousMode} onCheckedChange={setContinuousMode} />
          </div>

          {/* Manual fallback form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const code = manualCode.trim();
              if (!code) return;
              const outcome = onBarcodeDetected(code);
              if (outcome.found) {
                if (soundEnabled) playScanTone("success");
                setFeedback({
                  status: "success",
                  message: outcome.label ? `Added ${outcome.label}` : `Added ${code}`,
                });
                setManualCode("");
                if (!continuousMode) {
                  onOpenChange(false);
                }
              } else {
                if (soundEnabled) playScanTone("error");
                setFeedback({
                  status: "error",
                  message: `No item matches "${code}"`,
                });
              }
            }}
            className="space-y-2.5"
          >
            <Label
              htmlFor="mobile-manual-barcode"
              className="text-xs font-bold text-muted-foreground"
            >
              Or type barcode / SKU
            </Label>
            <div className="flex gap-2">
              <Input
                id="mobile-manual-barcode"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Barcode or SKU..."
                className="h-12 flex-1 rounded-xl text-base font-semibold"
              />
              <Button
                type="submit"
                className="h-12 rounded-xl px-5 font-bold"
                disabled={!manualCode.trim()}
              >
                Add
              </Button>
            </div>
          </form>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="h-11 w-full rounded-xl font-bold"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HardwareScannerSetupDialog({
  open,
  onOpenChange,
  config,
  onChangeConfig,
  products,
  currency,
  onAddScannedToCart,
  onSwitchToCamera,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: HardwareScannerConfig;
  onChangeConfig: (next: HardwareScannerConfig) => void;
  products: Row[];
  currency: string;
  onAddScannedToCart: (code: string) => ScanLookupOutcome;
  onSwitchToCamera: () => void;
}) {
  const [lastTestScan, setLastTestScan] = useState<{
    code: string;
    avgIntervalMs: number;
    matchedProduct: Row | null;
    matchedVariant: Row | null;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setLastTestScan(null);
    }
  }, [open]);

  const handleTestScan = useCallback(
    (result: ScannerMatchResult) => {
      const hit = findProductByBarcodeOrSku(products, result.code);
      if (config.soundEnabled) {
        playScanTone(hit ? "success" : "error");
      }
      setLastTestScan({
        code: result.code,
        avgIntervalMs: result.avgIntervalMs,
        matchedProduct: hit?.product ?? null,
        matchedVariant: hit?.variant ?? null,
      });
    },
    [products, config.soundEnabled],
  );

  useHardwareBarcodeScanner({
    enabled: open,
    config: { ...config, enabled: true },
    onScan: handleTestScan,
    allowInsideInputs: true,
  });

  const matchedTitle = lastTestScan?.matchedProduct
    ? lastTestScan.matchedVariant
      ? `${lastTestScan.matchedProduct.name} — ${lastTestScan.matchedVariant.name}`
      : String(lastTestScan.matchedProduct.name)
    : null;
  const matchedPrice = lastTestScan?.matchedProduct
    ? Number(
        lastTestScan.matchedVariant?.selling_price ??
          lastTestScan.matchedProduct.selling_price ??
          0,
      )
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2.5 text-xl font-extrabold">
              <ScanBarcode className="size-5 text-primary" />
              <span>Hardware barcode scanner</span>
            </DialogTitle>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold",
                config.enabled ? "bg-success/16 text-success" : "bg-muted text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  config.enabled ? "bg-success" : "bg-muted-foreground",
                )}
              />
              {config.enabled ? "Ready" : "Paused"}
            </span>
          </div>
          <DialogDescription>
            Configure a USB or Bluetooth barcode scanner for desktop and tablet counter selling.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Enable / Pause */}
          <div className="shop-card flex items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
                <Usb className="size-5" />
              </div>
              <div>
                <span className="block text-[15px] font-bold">Listen for hardware scanner</span>
                <span className="block text-xs text-muted-foreground">
                  Scan anywhere on Sell without tapping Search
                </span>
              </div>
            </div>
            <Switch
              checked={config.enabled}
              onCheckedChange={(enabled) => onChangeConfig({ ...config, enabled })}
            />
          </div>

          {/* Scanner profile settings */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="hw-scanner-speed" className="text-xs font-bold text-muted-foreground">
                Connection speed
              </Label>
              <select
                id="hw-scanner-speed"
                value={config.maxInterKeyMs >= 100 ? "bluetooth" : "usb"}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    maxInterKeyMs: e.target.value === "bluetooth" ? 120 : 65,
                  })
                }
                className="h-11 w-full rounded-xl border border-input bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="usb">USB wired scanner (Fast)</option>
                <option value="bluetooth">Bluetooth tablet scanner</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="hw-scanner-suffix"
                className="text-xs font-bold text-muted-foreground"
              >
                Scanner end key (suffix)
              </Label>
              <select
                id="hw-scanner-suffix"
                value={config.suffix}
                onChange={(e) =>
                  onChangeConfig({ ...config, suffix: e.target.value as ScannerSuffix })
                }
                className="h-11 w-full rounded-xl border border-input bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="enter">Enter (default)</option>
                <option value="tab">Tab</option>
                <option value="both">Enter or Tab</option>
              </select>
            </div>
          </div>

          <div className="shop-card flex items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                <Volume2 className="size-5" />
              </div>
              <div>
                <span className="block text-[15px] font-bold">Beep on scan</span>
                <span className="block text-xs text-muted-foreground">
                  Play a short tone when found or missing
                </span>
              </div>
            </div>
            <Switch
              checked={config.soundEnabled}
              onCheckedChange={(soundEnabled) => onChangeConfig({ ...config, soundEnabled })}
            />
          </div>

          {/* Live test zone */}
          <div className="rounded-2xl border-2 border-dashed border-primary/35 bg-primary/6 p-4">
            <div className="flex items-center gap-2 text-sm font-extrabold text-primary">
              <Keyboard className="size-4" />
              <span>Test your scanner right here</span>
            </div>
            {!lastTestScan ? (
              <span className="mt-1.5 block text-sm text-muted-foreground">
                Scan any product barcode now to verify your scanner.
              </span>
            ) : (
              <div className="mt-3 space-y-2 rounded-xl border border-border bg-card p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dl>
                    <dt className="text-xs font-semibold text-muted-foreground">Detected code</dt>
                    <dd className="font-mono text-base font-extrabold text-foreground">
                      {lastTestScan.code}
                    </dd>
                  </dl>
                  <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground tabular-nums">
                    {lastTestScan.avgIntervalMs > 0
                      ? `${lastTestScan.avgIntervalMs} ms/key`
                      : "Fast burst"}
                  </span>
                </div>

                {matchedTitle ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-success/14 px-3 py-2">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-bold text-success">
                        {matchedTitle}
                      </span>
                      <span className="block text-xs font-semibold text-success/90 tabular-nums">
                        {formatCurrency(matchedPrice, currency)}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      className="h-8 rounded-lg font-bold"
                      onClick={() => {
                        onAddScannedToCart(lastTestScan.code);
                      }}
                    >
                      Add to cart
                    </Button>
                  </div>
                ) : (
                  <span className="block rounded-xl bg-warning/16 px-3 py-2 text-xs font-bold text-warning">
                    Scanner works! No catalog item matches &ldquo;{lastTestScan.code}&rdquo;.
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 3-step setup guide */}
          <div className="shop-card space-y-2 p-4 text-xs text-muted-foreground">
            <h3 className="text-sm font-extrabold text-foreground">Quick setup</h3>
            <ol className="space-y-1.5">
              <li>
                <strong className="text-foreground">1. Connect:</strong> Plug in USB or pair via
                Bluetooth.
              </li>
              <li>
                <strong className="text-foreground">2. Keyboard mode:</strong> Use HID mode ending
                with{" "}
                <strong className="text-foreground">
                  {config.suffix === "tab"
                    ? "Tab"
                    : config.suffix === "both"
                      ? "Enter or Tab"
                      : "Enter"}
                </strong>
                .
              </li>
              <li>
                <strong className="text-foreground">3. Scan anytime:</strong> Pull trigger on Sell
                to add items directly.
              </li>
            </ol>
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onSwitchToCamera();
            }}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 py-2 text-sm font-bold text-primary hover:underline"
          >
            <Camera className="size-4" />
            <span>Use device camera instead</span>
          </button>
          <Button className="h-11 rounded-xl px-6 font-bold" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
