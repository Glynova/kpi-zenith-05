import type { ReactNode } from "react";
import { ExternalLink, Mail } from "lucide-react";
import { toast } from "sonner";

import { copyRichEmailToClipboard } from "@/lib/email-clipboard";
import { buildGmailWebComposeUrl, type GmailWebComposeOptions } from "@/lib/gmail-web-compose";
import { cn } from "@/lib/utils";

export type GmailWebDraftLinkProps = GmailWebComposeOptions & {
  bodyHtml?: string | null;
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
 * When bodyHtml is supplied, copies the styled HTML layout to the clipboard and
 * leaves the Gmail URL body blank for one-step Ctrl+V / Cmd+V pasting.
 */
export function GmailWebDraftLink({
  to,
  subject,
  body,
  bodyHtml,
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
  const hasHtml = Boolean(bodyHtml && bodyHtml.trim().length > 0);
  const href = buildGmailWebComposeUrl({
    to,
    subject,
    body: hasHtml ? undefined : body,
    cc,
    bcc,
    maxBodyLength,
    truncationNote,
  });

  const isInline = variant === "inline";

  function handleClick() {
    onClick?.();
    if (!hasHtml || !bodyHtml) return;
    void copyRichEmailToClipboard(bodyHtml, body ?? "").then((result) => {
      if (result === "rich") {
        toast.success("HTML layout copied — press Ctrl+V (or Cmd+V) in Gmail.");
      } else if (result === "plain") {
        toast.warning("Copied plain text only. Press Ctrl+V (or Cmd+V) in Gmail.");
      } else {
        toast.error("Could not copy automatically. Use Send email to preview and copy.");
      }
    });
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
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
