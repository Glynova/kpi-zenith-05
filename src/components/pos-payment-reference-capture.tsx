/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DecodeHintType } from "@zxing/library";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flashlight,
  ImagePlus,
  Loader2,
  RefreshCw,
  SwitchCamera,
  X,
} from "lucide-react";

import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { extractPaymentReferenceFromReceiptImage } from "@/lib/payment-reference.functions";
import {
  extractPaymentReferenceFromCodeOrText,
  normalizePaymentReference,
  type PaymentReferenceExtraction,
  type PaymentReferenceKind,
} from "@/lib/payment-reference";
import { cn } from "@/lib/utils";

type ReferenceCaptureMode = "upload" | "camera";

type ExtractionFeedback = {
  status: "success" | "warning" | "error";
  message: string;
  detail?: string | null;
};

const MAX_CANVAS_EDGE = 1440;

function stopMediaStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped media tracks
    }
  }
}

async function createZxingReader() {
  const [{ BrowserMultiFormatReader }, zxingLib] = await Promise.all([
    import("@zxing/browser"),
    import("@zxing/library"),
  ]);
  const BarcodeFormat = zxingLib.BarcodeFormat ?? (zxingLib as any).default?.BarcodeFormat;
  const DecodeHintTypeEnum = zxingLib.DecodeHintType ?? (zxingLib as any).default?.DecodeHintType;
  const formats = [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
  ];
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintTypeEnum.POSSIBLE_FORMATS, formats);
  hints.set(DecodeHintTypeEnum.TRY_HARDER, true);

  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 160,
    delayBetweenScanSuccess: 600,
  });
}

async function tryDecodeQrFromUrl(imageUrl: string): Promise<PaymentReferenceExtraction | null> {
  try {
    const reader = await createZxingReader();
    const res = await reader.decodeFromImageUrl(imageUrl);
    const text = res?.getText?.() ?? "";
    if (!text) return null;
    const extracted = extractPaymentReferenceFromCodeOrText(text);
    return extracted.referenceNumber ? extracted : null;
  } catch {
    return null;
  }
}

async function encodeImageElementToJpegBase64(
  source: HTMLImageElement | HTMLVideoElement,
  srcWidth: number,
  srcHeight: number,
): Promise<{ base64: string; dataUrl: string }> {
  const largest = Math.max(srcWidth, srcHeight, 1);
  const scale = largest > MAX_CANVAS_EDGE ? MAX_CANVAS_EDGE / largest : 1;
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not prepare receipt image in this browser.");
  }
  ctx.drawImage(source, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  const base64 = dataUrl.split(",")[1] ?? "";
  return { base64, dataUrl };
}

function readFileAsJpegBase64(file: File): Promise<{ base64: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const { base64, dataUrl } = await encodeImageElementToJpegBase64(
          img,
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
        );
        URL.revokeObjectURL(objectUrl);
        resolve({ base64, previewUrl: dataUrl });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load that image file."));
    };
    img.src = objectUrl;
  });
}

export function PosPaymentReferenceCapture({
  mode = "upload",
  paymentKind = "ewallet",
  businessId,
  expectedAmountPhp,
  disabled = false,
  onReferenceDetected,
}: {
  mode?: ReferenceCaptureMode;
  paymentKind?: PaymentReferenceKind;
  businessId: string | null;
  expectedAmountPhp: number;
  disabled?: boolean;
  onReferenceDetected: (payload: {
    referenceNumber: string;
    provider?: string | null;
    amountPhp?: number | null;
  }) => void;
}) {
  const isCardSlip = paymentKind === "card";
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraState, setCameraState] = useState<"idle" | "starting" | "ready" | "error">("idle");
  const [cameraError, setCameraError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [requestedDeviceId, setRequestedDeviceId] = useState("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [snapshotPreviewUrl, setSnapshotPreviewUrl] = useState<string | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [feedback, setFeedback] = useState<ExtractionFeedback | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onDetectedRef = useRef(onReferenceDetected);
  onDetectedRef.current = onReferenceDetected;

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  // Reset camera & feedback cleanly when switching mode
  useEffect(() => {
    if (mode !== "camera") {
      setCameraActive(false);
      stopCamera();
      setCameraState("idle");
    }
    setFeedback(null);
  }, [mode, stopCamera]);

  // Manage live WebRTC camera preview only after cashier taps "Open camera"
  useEffect(() => {
    if (!cameraActive || mode !== "camera" || disabled) {
      stopCamera();
      setCameraState("idle");
      return;
    }

    let cancelled = false;

    async function startCamera() {
      stopCamera();
      setCameraState("starting");
      setCameraError("");

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraState("error");
        setCameraError(
          "Camera is unavailable in this browser. Switch to Upload payment screenshot or type the reference below.",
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
        const deviceId = track?.getSettings?.().deviceId;
        if (deviceId) activeDeviceIdRef.current = deviceId;

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) {
            setCameras(devices.filter((d) => d.kind === "videoinput"));
          }
        } catch {
          // Optional camera list enumeration
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopMediaStream(stream);
          return;
        }

        videoEl.srcObject = stream;
        await videoEl.play();

        if (cancelled) {
          stopCamera();
          return;
        }

        setCameraState("ready");
      } catch (err: any) {
        if (cancelled) return;
        stopCamera();
        setCameraState("error");
        const errName = String(err?.name ?? "");
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setCameraError(
            "Camera access was blocked. Allow permission in your browser or use Upload payment screenshot.",
          );
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          setCameraError(
            "No camera detected on this device. Use Upload payment screenshot or type the reference below.",
          );
        } else {
          setCameraError(
            "Could not start camera. Use Upload payment screenshot or type the reference below.",
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [cameraActive, mode, disabled, requestedDeviceId, stopCamera]);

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

  const applyDetectedReference = useCallback(
    (payload: {
      referenceNumber: string;
      provider?: string | null;
      amountPhp?: number | null;
      sourceLabel: string;
    }) => {
      const clean = normalizePaymentReference(payload.referenceNumber);
      if (!clean) return;
      onDetectedRef.current({
        referenceNumber: clean,
        provider: payload.provider ?? null,
        amountPhp: payload.amountPhp ?? null,
      });

      const parts: string[] = [payload.sourceLabel];
      if (payload.provider) parts.push(payload.provider);
      const amountMismatch =
        typeof payload.amountPhp === "number" &&
        payload.amountPhp > 0 &&
        expectedAmountPhp > 0 &&
        Math.abs(payload.amountPhp - expectedAmountPhp) >= 0.5;

      if (amountMismatch && payload.amountPhp) {
        parts.push(`Detected amount PHP ${payload.amountPhp.toFixed(2)}`);
        setFeedback({
          status: "warning",
          message: `Ref ${clean} applied — verify amount against receipt`,
          detail: parts.join(" · "),
        });
      } else {
        if (typeof payload.amountPhp === "number" && payload.amountPhp > 0) {
          parts.push(`PHP ${payload.amountPhp.toFixed(2)}`);
        }
        setFeedback({
          status: "success",
          message: `Reference ${clean} filled below`,
          detail: parts.join(" · "),
        });
      }
    },
    [expectedAmountPhp],
  );

  async function extractReferenceFromPreparedImage({
    dataUrl,
    base64,
    sourceLabel,
    allowQrDecode,
  }: {
    dataUrl: string;
    base64: string;
    sourceLabel: string;
    allowQrDecode: boolean;
  }) {
    setExtracting(true);
    setFeedback(null);

    try {
      if (allowQrDecode) {
        const qrHit = await tryDecodeQrFromUrl(dataUrl);
        if (qrHit?.referenceNumber) {
          applyDetectedReference({
            referenceNumber: qrHit.referenceNumber,
            provider: qrHit.provider,
            sourceLabel: `${sourceLabel} · QR decode`,
          });
          return;
        }
      }

      if (!hasConfiguredSupabaseEnv() || !businessId) {
        setFeedback({
          status: "warning",
          message: isCardSlip
            ? "Card slip photo reading requires an active cloud session"
            : "AI receipt photo reading requires an active cloud session",
          detail: isCardSlip
            ? "Type the card terminal reference number manually below."
            : "Type the e-wallet reference number manually below.",
        });
        return;
      }

      const aiRes = await extractPaymentReferenceFromReceiptImage({
        data: {
          businessId,
          mimeType: "image/jpeg",
          imageBase64: base64,
          expectedAmountPhp: expectedAmountPhp > 0 ? expectedAmountPhp : undefined,
          paymentKind,
        },
      });

      if (aiRes.referenceNumber) {
        applyDetectedReference({
          referenceNumber: aiRes.referenceNumber,
          provider: aiRes.provider,
          amountPhp: aiRes.amountPhp,
          sourceLabel,
        });
      } else {
        setFeedback({
          status: "warning",
          message:
            aiRes.reason ||
            "No reference number could be read from this photo — retake clearly or type below",
          detail: aiRes.provider ? `Detected ${aiRes.provider}` : null,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Could not extract reference number from image.";
      setFeedback({
        status: "error",
        message: msg,
        detail: "You can still type or paste the reference number below.",
      });
    } finally {
      setExtracting(false);
    }
  }

  async function handleSnapPhoto() {
    const videoEl = videoRef.current;
    if (!videoEl || cameraState !== "ready" || extracting) return;
    const width = videoEl.videoWidth || 1280;
    const height = videoEl.videoHeight || 720;

    try {
      const { base64, dataUrl } = await encodeImageElementToJpegBase64(videoEl, width, height);
      setSnapshotPreviewUrl(dataUrl);
      setCameraActive(false);
      await extractReferenceFromPreparedImage({
        dataUrl,
        base64,
        sourceLabel: isCardSlip ? "Camera card slip read" : "Camera AI receipt read",
        allowQrDecode: false,
      });
    } catch (err) {
      setFeedback({
        status: "error",
        message: err instanceof Error ? err.message : "Could not capture camera frame.",
      });
    }
  }

  async function handleUploadFile(file: File | undefined | null) {
    if (!file || disabled || extracting) return;
    if (!file.type.startsWith("image/")) {
      setFeedback({
        status: "error",
        message: "Select an image file (PNG, JPEG, or WebP).",
      });
      return;
    }

    try {
      const { base64, previewUrl } = await readFileAsJpegBase64(file);
      setUploadedPreviewUrl(previewUrl);
      await extractReferenceFromPreparedImage({
        dataUrl: previewUrl,
        base64,
        sourceLabel: isCardSlip ? "Uploaded card slip read" : "Uploaded screenshot read",
        allowQrDecode: true,
      });
    } catch (err) {
      setFeedback({
        status: "error",
        message: err instanceof Error ? err.message : "Could not process uploaded image.",
      });
    }
  }

  return (
    <div className="space-y-4 border-t border-border/80 pt-4 text-left">
      {/* Camera snapshot mode (photo capture -> AI OCR) */}
      {mode === "camera" && (
        <div className="space-y-3">
          {cameraActive ? (
            <div className="space-y-3">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-navy">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={cn(
                    "size-full object-cover transition-opacity duration-150",
                    cameraState === "ready" ? "opacity-100" : "opacity-0",
                  )}
                />

                {cameraState === "ready" && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                    <div className="relative h-44 w-full max-w-[300px] rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]" />
                  </div>
                )}

                {cameraState === "starting" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white">
                    <RefreshCw className="size-6 animate-spin text-primary" />
                    <span className="text-xs font-semibold">Starting camera...</span>
                  </div>
                )}

                {cameraState === "error" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center text-white">
                    <Camera className="size-7 text-white/75" />
                    <span className="text-xs leading-relaxed text-white/90">{cameraError}</span>
                  </div>
                )}

                {cameraState === "ready" && (
                  <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                    {torchSupported && (
                      <button
                        type="button"
                        onClick={() => void toggleTorch()}
                        aria-label={torchOn ? "Turn off flashlight" : "Turn on flashlight"}
                        className={cn(
                          "grid size-10 place-items-center rounded-lg border border-white/25 text-white transition-colors",
                          torchOn
                            ? "bg-gold text-gold-foreground"
                            : "bg-black/55 hover:bg-black/75",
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
                        className="grid size-10 place-items-center rounded-lg border border-white/25 bg-black/55 text-white hover:bg-black/75"
                      >
                        <SwitchCamera className="size-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={disabled || cameraState !== "ready" || extracting}
                  onClick={() => void handleSnapPhoto()}
                  className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Reading receipt...
                    </>
                  ) : (
                    <>
                      <Camera className="size-4" />
                      Capture &amp; read
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCameraActive(false)}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60"
                >
                  Close
                </button>
              </div>
            </div>
          ) : snapshotPreviewUrl ? (
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-xl border border-border bg-muted/30">
                <img
                  src={snapshotPreviewUrl}
                  alt={
                    isCardSlip
                      ? "Captured card terminal slip preview"
                      : "Captured payment receipt preview"
                  }
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-48 w-full object-contain"
                />
                <button
                  type="button"
                  aria-label="Clear captured photo"
                  onClick={() => {
                    setSnapshotPreviewUrl(null);
                    setFeedback(null);
                  }}
                  className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg border border-border bg-card/90 text-foreground hover:bg-card"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={disabled || extracting}
                  onClick={() => {
                    setSnapshotPreviewUrl(null);
                    setFeedback(null);
                    setCameraActive(true);
                  }}
                  className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                >
                  <Camera className="size-4" />
                  Retake photo
                </button>
                <button
                  type="button"
                  disabled={disabled || extracting}
                  onClick={() => {
                    const base64 = snapshotPreviewUrl.split(",")[1] ?? "";
                    if (base64) {
                      void extractReferenceFromPreparedImage({
                        dataUrl: snapshotPreviewUrl,
                        base64,
                        sourceLabel: isCardSlip
                          ? "Camera card slip read"
                          : "Camera AI receipt read",
                        allowQrDecode: false,
                      });
                    }
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-secondary px-4 py-2 text-xs font-semibold text-secondary-foreground hover:bg-accent disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3.5", extracting && "animate-spin")} />
                  Re-read
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/25 px-4 py-5 text-center">
              <div className="space-y-1">
                <span className="block text-sm font-semibold text-foreground">
                  {isCardSlip
                    ? "Snap card terminal charge slip"
                    : "Snap customer payment confirmation"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {isCardSlip
                    ? "Photograph the approval code, RRN, or reference line on the terminal slip."
                    : "Take a clear photo of the receipt screen or slip to auto-fill the reference number."}
                </span>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setFeedback(null);
                  setCameraActive(true);
                }}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
              >
                <Camera className="size-4" />
                Open camera
              </button>
            </div>
          )}
        </div>
      )}

      {/* Upload receipt screenshot mode */}
      {mode === "upload" && (
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/*"
            disabled={disabled || extracting}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleUploadFile(file);
            }}
            className="hidden"
          />

          {uploadedPreviewUrl ? (
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-xl border border-border bg-muted/30">
                <img
                  src={uploadedPreviewUrl}
                  alt={
                    isCardSlip
                      ? "Uploaded card terminal slip preview"
                      : "Uploaded payment receipt preview"
                  }
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-48 w-full object-contain"
                />
                <button
                  type="button"
                  aria-label="Remove uploaded image"
                  onClick={() => {
                    setUploadedPreviewUrl(null);
                    setFeedback(null);
                  }}
                  className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg border border-border bg-card/90 text-foreground hover:bg-card"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={disabled || extracting}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                >
                  <ImagePlus className="size-4" />
                  Choose another image
                </button>
                <button
                  type="button"
                  disabled={disabled || extracting}
                  onClick={() => {
                    const base64 = uploadedPreviewUrl.split(",")[1] ?? "";
                    if (base64) {
                      void extractReferenceFromPreparedImage({
                        dataUrl: uploadedPreviewUrl,
                        base64,
                        sourceLabel: isCardSlip
                          ? "Uploaded card slip read"
                          : "Uploaded screenshot read",
                        allowQrDecode: true,
                      });
                    }
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-secondary px-4 py-2 text-xs font-semibold text-secondary-foreground hover:bg-accent disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3.5", extracting && "animate-spin")} />
                  Re-read
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={disabled || extracting}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                if (!disabled) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                void handleUploadFile(file);
              }}
              className={cn(
                "flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
                dragOver
                  ? "border-primary bg-primary/8"
                  : "border-border bg-muted/25 hover:bg-muted/40",
              )}
            >
              <ImagePlus className="size-6 text-primary" />
              <span className="text-sm font-semibold text-foreground">
                {isCardSlip
                  ? "Upload card terminal slip photo"
                  : "Upload payment receipt screenshot or photo"}
              </span>
              <span className="text-xs text-muted-foreground">
                {isCardSlip
                  ? "Drop a slip photo here or click to browse · PNG, JPG, or WebP"
                  : "Drop an image here or click to browse · PNG, JPG, or WebP"}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Inline extraction progress or result feedback */}
      {extracting && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
        >
          <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
          <span>
            {isCardSlip
              ? "Reading card terminal reference number..."
              : "Reading payment reference number..."}
          </span>
        </div>
      )}

      {!extracting && feedback && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs",
            feedback.status === "success"
              ? "border-success/30 bg-success/8 text-foreground"
              : feedback.status === "warning"
                ? "border-warning/35 bg-warning/10 text-foreground"
                : "border-destructive/35 bg-destructive/10 text-foreground",
          )}
        >
          {feedback.status === "success" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
          ) : (
            <AlertCircle
              className={cn(
                "mt-0.5 size-4 shrink-0",
                feedback.status === "warning" ? "text-warning" : "text-destructive",
              )}
            />
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-semibold tabular-nums">{feedback.message}</span>
            {feedback.detail && (
              <span className="block text-muted-foreground tabular-nums">{feedback.detail}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
