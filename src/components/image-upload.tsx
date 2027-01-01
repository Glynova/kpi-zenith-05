import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  extractBucketObjectPath,
  resolveImageSrc,
  SIGNED_URL_REFRESH_INTERVAL_MS,
  uploadToProductImagesBucket,
} from "@/lib/storage-images";
import { Button } from "@/components/ui/button";

function encodeImageFileToDataUrl(file: File, maxEdge = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || maxEdge;
        const h = img.naturalHeight || img.height || maxEdge;
        const scale = Math.max(w, h) > maxEdge ? maxEdge / Math.max(w, h) : 1;
        const width = Math.max(1, Math.round(w * scale));
        const height = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/png");
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load selected image"));
    };
    img.src = objectUrl;
  });
}

export function useImageSrc(value?: string | null, retry = 0) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!value) {
      setSrc(null);
      return;
    }
    const refresh = (force = false) => {
      void resolveImageSrc(value, force).then((url) => {
        if (active) setSrc(url);
      });
    };
    refresh(retry > 0);
    const stored = !!extractBucketObjectPath(value);
    const timer = stored
      ? window.setInterval(() => refresh(true), SIGNED_URL_REFRESH_INTERVAL_MS)
      : undefined;
    const onVisible = () => {
      if (stored && document.visibilityState === "visible") refresh(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      if (timer !== undefined) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [value, retry]);

  return src;
}

/** Small square preview used in tables and detail pages. */
export function ImageThumb({
  value,
  alt = "",
  className = "size-10",
}: {
  value?: string | null;
  alt?: string;
  className?: string;
}) {
  const [retriedValue, setRetriedValue] = useState<string | null>(null);
  const src = useImageSrc(value, value && retriedValue === value ? 1 : 0);
  if (!src) {
    return (
      <div
        className={`${className} flex items-center justify-center rounded-md border bg-muted text-muted-foreground`}
      >
        <ImagePlus className="size-4" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (value && retriedValue !== value) setRetriedValue(value);
      }}
      className={`${className} rounded-md border object-cover`}
    />
  );
}

type Props = {
  /** Current stored value: a storage path (preferred) or legacy URL. */
  value?: string | null;
  onChange: (value: string | null) => void;
  /** Used to scope uploads per tenant — required by storage access rules. */
  businessId?: string | null;
  id?: string;
  /** Max file size in MB (default 10). */
  maxSizeMB?: number;
  /** Visual style: compact inline control or a large dropzone. */
  variant?: "inline" | "dropzone";
  /** Dropzone copy. */
  hint?: string;
  subHint?: string;
  disabled?: boolean;
  /** Optional filename prefix inside `{businessId}/`, e.g. `"logo"`. */
  pathPrefix?: string;
  /** Tighter vertical sizing for single-screen dialogs. */
  compact?: boolean;
};

const ACCEPTED = ["image/png", "image/jpeg", "image/jpg", "image/webp"];

/** Upload control that stores the image in cloud storage and shows a live preview. */
export function ImageUpload({
  value,
  onChange,
  businessId,
  id,
  maxSizeMB = 10,
  variant = "inline",
  hint = "Upload receipt or image",
  subHint,
  disabled = false,
  pathPrefix,
  compact = false,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const src = useImageSrc(value);

  const pick = async (file?: File | null) => {
    if (!file) return;
    if (!ACCEPTED.includes(file.type.toLowerCase())) {
      toast.error("Please choose a PNG, JPG or WEBP image");
      return;
    }
    if (file.size > maxSizeMB * 1024 * 1024) {
      toast.error(`Image must be smaller than ${maxSizeMB}MB`);
      return;
    }
    if (hasConfiguredSupabaseEnv() && !businessId) {
      toast.error("Select a business first");
      return;
    }
    setUploading(true);
    try {
      if (!hasConfiguredSupabaseEnv()) {
        const dataUrl = await encodeImageFileToDataUrl(file);
        onChange(dataUrl);
        setFileName(file.name);
        toast.success("Image attached");
        return;
      }
      if (!businessId) {
        toast.error("Select a business first");
        return;
      }
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safePrefix = pathPrefix ? `${pathPrefix.replace(/[^a-zA-Z0-9_-]/g, "")}-` : "";
      const path = `${businessId}/${safePrefix}${crypto.randomUUID()}.${ext}`;
      await uploadToProductImagesBucket({
        businessId,
        path,
        file,
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });
      onChange(path);
      setFileName(file.name);
      toast.success("Image uploaded");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const input = (
    <input
      id={id}
      ref={inputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="hidden"
      disabled={disabled}
      onChange={(e) => pick(e.target.files?.[0])}
    />
  );

  if (variant === "dropzone") {
    const displayName =
      fileName ??
      (value?.startsWith("data:") ? "Uploaded image" : value ? value.split("/").pop() : null);
    return (
      <div>
        {input}
        {value ? (
          <div
            className={`flex items-center gap-2.5 rounded-xl border border-border bg-card shadow-sm ${
              compact ? "p-2.5" : "p-3"
            }`}
          >
            <div
              className={`${
                compact ? "size-11" : "size-14"
              } shrink-0 overflow-hidden rounded-md border bg-muted`}
            >
              {src ? (
                <img src={src} alt="Attachment" className="size-full object-cover" />
              ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-medium">{displayName}</span>
                {!compact && (
                  <span className="shrink-0 text-xs text-muted-foreground">· Attached</span>
                )}
              </div>
              {compact && <p className="text-xs text-muted-foreground">QR attached</p>}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 whitespace-nowrap"
              disabled={disabled || uploading}
              onClick={() => inputRef.current?.click()}
            >
              Replace
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label="Remove attachment"
              disabled={disabled || uploading}
              onClick={() => {
                onChange(null);
                setFileName(null);
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={`flex w-full flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors press ${
              compact ? "gap-1 px-3 py-3" : "gap-1.5 px-4 py-7"
            } ${dragging ? "border-primary bg-accent/40" : "bg-muted/30 hover:bg-accent/30"}`}
          >
            {uploading ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : (
              <UploadCloud
                className={
                  compact ? "size-4 text-muted-foreground" : "size-5 text-muted-foreground"
                }
              />
            )}
            <span className={compact ? "text-xs font-semibold" : "text-sm font-medium"}>
              {uploading ? "Uploading…" : hint}
            </span>
            <span
              className={
                compact
                  ? "text-xs leading-tight text-muted-foreground"
                  : "text-xs text-muted-foreground"
              }
            >
              {subHint ?? `PNG, JPG, WEBP up to ${maxSizeMB}MB`}
            </span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <div className="size-16 shrink-0 overflow-hidden rounded-md border bg-muted">
        {src ? (
          <img src={src} alt="Product" className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ImagePlus className="size-5" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {input}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="mr-1 size-4 animate-spin" />
          ) : (
            <ImagePlus className="mr-1 size-4" />
          )}
          {value ? "Replace" : "Upload image"}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => onChange(null)}
          >
            <Trash2 className="mr-1 size-4" />
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
