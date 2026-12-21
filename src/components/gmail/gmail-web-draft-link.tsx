import type { ReactNode } from "react";
import { ExternalLink, Mail } from "lucide-react";

import { buildGmailWebComposeUrl, type GmailWebComposeOptions } from "@/lib/gmail-web-compose";
import { cn } from "@/lib/utils";

export type GmailWebDraftLinkProps = GmailWebComposeOptions & {
  label?: string;
  children?: ReactNode;
  className?: string;
  variant?: "outline" | "secondary" | "ghost" | "inline";
  size?: "sm" | "md" | "lg";
  showExternalIcon?: boolean;
  onClick?: () => void;
};

const VARIANT_CLASSES: Record<NonNullable<GmailWebDraftLinkProps["variant"]>, string> = {
  outline:
    "rounded-lg border border-border bg-card font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
  secondary:
    "rounded-full bg-card font-bold text-foreground ring-1 ring-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
  ghost:
    "rounded-lg font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
  inline:
    "font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm dark:text-blue-300",
};

const SIZE_CLASSES: Record<NonNullable<GmailWebDraftLinkProps["size"]>, string> = {
  sm: "h-9 px-3 text-xs",
  md: "h-10 px-4 text-xs",
  lg: "h-11 px-4 text-sm",
};

/**
 * Direct anchor link opening a pre-filled draft in Gmail web in a new tab.
 * Uses a real <a target="_blank" rel="noopener noreferrer"> for popup-blocker
 * and iFrame compatibility instead of window.open.
 */
export function GmailWebDraftLink({
  to,
  subject,
  body,
  cc,
  bcc,
  maxBodyLength,
  truncationNote,
  label = "Draft in Gmail",
  children,
  className,
  variant = "outline",
  size = "md",
  showExternalIcon = true,
  onClick,
}: GmailWebDraftLinkProps) {
  const href = buildGmailWebComposeUrl({
    to,
    subject,
    body,
    cc,
    bcc,
    maxBodyLength,
    truncationNote,
  });

  const isInline = variant === "inline";

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors",
        VARIANT_CLASSES[variant],
        !isInline && SIZE_CLASSES[size],
        className,
      )}
    >
      <Mail className={cn("shrink-0", isInline ? "size-3.5" : "size-4")} />
      <span>{children ?? label}</span>
      {showExternalIcon ? (
        <ExternalLink
          aria-hidden="true"
          className={cn("shrink-0 opacity-70", isInline ? "size-3" : "size-3.5")}
        />
      ) : null}
    </a>
  );
}
