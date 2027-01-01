import { useRef, useState } from "react";
import { Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import defaultMaleAvatar from "@/assets/images/default_avatar_male_1797784856393.jpg";
import defaultFemaleAvatar from "@/assets/images/default_avatar_female_1797784855765.jpg";
import { useImageSrc } from "@/components/image-upload";
import { normalizeStaffDefaultAvatar, type StaffDefaultAvatar } from "@/lib/employee-id";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { getAvatarToneClass, getInitials } from "@/lib/payroll-statutory";
import { resolveImageSrc, uploadToProductImagesBucket } from "@/lib/storage-images";
import { cn } from "@/lib/utils";
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
const MAX_SIZE_MB = 10;

export const DEFAULT_STAFF_AVATAR_URLS: Record<
  Exclude<StaffDefaultAvatar, "unspecified">,
  string
> = {
  male: defaultMaleAvatar,
  female: defaultFemaleAvatar,
};

function encodeAvatarToDataUrl(file: File, maxEdge = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || maxEdge;
        const srcH = img.naturalHeight || img.height || maxEdge;
        // Center-crop to a square biased slightly upward so faces stay centered.
        const cropSize = Math.min(srcW, srcH);
        const sx = Math.max(0, (srcW - cropSize) / 2);
        const sy = Math.max(0, (srcH - cropSize) * 0.25);
        const target = Math.min(maxEdge, cropSize);
        const canvas = document.createElement("canvas");
        canvas.width = target;
        canvas.height = target;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");
        ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, target, target);
        const dataUrl = canvas.toDataURL("image/webp", 0.88);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read selected image."));
    };
    img.src = objectUrl;
  });
}

function toAbsoluteBrowserUrl(url: string): string {
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (typeof window === "undefined") return url;
  try {
    return new URL(url, window.location.origin).href;
  } catch {
    return url;
  }
}

export async function resolvePrintableStaffAvatarSrc(params: {
  avatarUrl?: string | null;
  defaultAvatar?: StaffDefaultAvatar | null;
}): Promise<string | null> {
  if (params.avatarUrl) {
    const resolved = await resolveImageSrc(params.avatarUrl, true);
    if (resolved) return toAbsoluteBrowserUrl(resolved);
  }
  const choice = normalizeStaffDefaultAvatar(params.defaultAvatar);
  if (choice === "male") return toAbsoluteBrowserUrl(DEFAULT_STAFF_AVATAR_URLS.male);
  if (choice === "female") return toAbsoluteBrowserUrl(DEFAULT_STAFF_AVATAR_URLS.female);
  return null;
}

const SIZE_CLASSES = {
  xs: "size-7 text-xs",
  sm: "size-9 text-xs",
  md: "size-11 text-sm",
  lg: "size-12 text-sm",
  xl: "size-16 text-lg",
} as const;

export function StaffAvatar({
  name,
  avatarUrl,
  defaultAvatar = "unspecified",
  seed,
  size = "md",
  toneClassName,
  className,
}: {
  name: string;
  avatarUrl?: string | null;
  defaultAvatar?: StaffDefaultAvatar | null;
  seed?: string;
  size?: keyof typeof SIZE_CLASSES;
  toneClassName?: string;
  className?: string;
}) {
  const [retriedValue, setRetriedValue] = useState<string | null>(null);
  const [failedValue, setFailedValue] = useState<string | null>(null);
  const resolvedPhotoSrc = useImageSrc(avatarUrl, avatarUrl && retriedValue === avatarUrl ? 1 : 0);
  const safeDefault = normalizeStaffDefaultAvatar(defaultAvatar);
  const fallbackPortraitSrc =
    safeDefault === "male"
      ? DEFAULT_STAFF_AVATAR_URLS.male
      : safeDefault === "female"
        ? DEFAULT_STAFF_AVATAR_URLS.female
        : null;

  const canShowUploaded = Boolean(avatarUrl && resolvedPhotoSrc && failedValue !== avatarUrl);
  const activeSrc = canShowUploaded ? resolvedPhotoSrc : fallbackPortraitSrc;
  const isIllustratedDefault = !canShowUploaded && Boolean(fallbackPortraitSrc);

  if (activeSrc) {
    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden rounded-full bg-muted ring-1 ring-border/70",
          SIZE_CLASSES[size],
          className,
        )}
      >
        <img
          src={activeSrc}
          alt={name || "Staff member"}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => {
            if (canShowUploaded && avatarUrl) {
              if (retriedValue !== avatarUrl) {
                setRetriedValue(avatarUrl);
              } else {
                setFailedValue(avatarUrl);
              }
            }
          }}
          className={cn(
            "size-full object-cover",
            isIllustratedDefault ? "object-[50%_26%] scale-[1.18]" : "object-[50%_24%]",
          )}
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-bold ring-1 ring-border/50",
        SIZE_CLASSES[size],
        toneClassName ?? getAvatarToneClass(seed || name || "staff"),
        className,
      )}
    >
      {getInitials(name || "ST")}
    </div>
  );
}

const DEFAULT_OPTIONS: ReadonlyArray<{ value: StaffDefaultAvatar; label: string }> = [
  { value: "unspecified", label: "Initials" },
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
];

export function StaffAvatarField({
  name,
  avatarUrl,
  defaultAvatar,
  businessId,
  disabled = false,
  idPrefix = "staff-avatar",
  onAvatarUrlChange,
  onDefaultAvatarChange,
}: {
  name: string;
  avatarUrl: string | null;
  defaultAvatar: StaffDefaultAvatar;
  businessId?: string | null;
  disabled?: boolean;
  idPrefix?: string;
  onAvatarUrlChange: (next: string | null) => void;
  onDefaultAvatarChange: (next: StaffDefaultAvatar) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handlePick(file?: File | null) {
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type.toLowerCase())) {
      toast.error("Please choose a PNG, JPG, or WEBP image.");
      return;
    }
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      toast.error(`Image must be smaller than ${MAX_SIZE_MB}MB.`);
      return;
    }
    if (hasConfiguredSupabaseEnv() && !businessId) {
      toast.error("Select a business first.");
      return;
    }

    setUploading(true);
    try {
      if (!hasConfiguredSupabaseEnv()) {
        const dataUrl = await encodeAvatarToDataUrl(file);
        onAvatarUrlChange(dataUrl);
        toast.success("Staff photo attached.");
        return;
      }
      if (!businessId) {
        toast.error("Select a business first.");
        return;
      }
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = ["png", "jpg", "jpeg", "webp"].includes(ext) ? ext : "jpg";
      const path = `${businessId}/staff-avatar-${crypto.randomUUID()}.${safeExt}`;
      await uploadToProductImagesBucket({
        businessId,
        path,
        file,
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });
      onAvatarUrlChange(path);
      toast.success("Staff photo uploaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload staff photo.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/25 p-3 sm:flex-row sm:items-center">
      <StaffAvatar
        name={name || "New staff"}
        avatarUrl={avatarUrl}
        defaultAvatar={defaultAvatar}
        seed={name || idPrefix}
        size="xl"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={`${idPrefix}-file`}
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            disabled={disabled || uploading}
            onChange={(e) => void handlePick(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            ) : (
              <UploadCloud className="size-3.5 text-primary" />
            )}
            {uploading ? "Uploading…" : avatarUrl ? "Replace photo" : "Upload photo"}
          </button>
          {avatarUrl ? (
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => onAvatarUrlChange(null)}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
              Remove
            </button>
          ) : null}
        </div>
        <div className="space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">
            Default avatar{avatarUrl ? " (fallback)" : ""}
          </span>
          <div
            role="group"
            aria-label="Default staff avatar"
            className="inline-grid grid-cols-3 rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-semibold"
          >
            {DEFAULT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => onDefaultAvatarChange(opt.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 transition-colors",
                  defaultAvatar === opt.value
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
