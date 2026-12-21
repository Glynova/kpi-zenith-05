import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AlertCircle, CheckCircle2, Copy, ExternalLink, Eye, Info } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  copyRichEmailToClipboard,
  shouldAutoCopyHtmlOnOpen,
  type RichEmailCopyResult,
} from "@/lib/email-clipboard";
import { parseRecipientList } from "@/lib/gmail-api";
import { buildGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { cn } from "@/lib/utils";

export type GmailComposeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  initialTo?: string;
  initialCc?: string;
  initialBcc?: string;
  initialSubject?: string;
  initialBodyText?: string;
  initialBodyHtml?: string | null;
  documentLabel?: string;
  /** When true, automatically copies the formatted HTML layout once when the modal opens. */
  autoCopyOnOpen?: boolean;
  onSent?: (recipient: string) => void;
  onDraftSaved?: (draftName: string) => void;
};

export function GmailComposeDialog({
  open,
  onOpenChange,
  title = "Send email",
  description = "Review the layout below, then click HTML draft to copy the layout and open Gmail.",
  initialTo = "",
  initialCc = "",
  initialBcc = "",
  initialSubject = "",
  initialBodyText = "",
  initialBodyHtml = null,
  documentLabel,
  autoCopyOnOpen = false,
  onDraftSaved,
}: GmailComposeDialogProps) {
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState(initialBcc);
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initialCc || initialBcc));
  const [subject, setSubject] = useState(initialSubject);
  const [bodyText, setBodyText] = useState(initialBodyText);
  const [showHtmlPreview, setShowHtmlPreview] = useState(Boolean(initialBodyHtml));
  const [formError, setFormError] = useState<string | null>(null);
  const [openedGmail, setOpenedGmail] = useState(false);
  const [copyStatus, setCopyStatus] = useState<RichEmailCopyResult | null>(null);
  const autoCopiedRef = useRef(false);

  const hasHtml = Boolean(initialBodyHtml && initialBodyHtml.trim().length > 0);
  const resolvedSubject = subject.trim() || "(No subject)";
  const gmailComposeHref = buildGmailWebComposeUrl({
    to: to.trim(),
    cc: cc.trim(),
    bcc: bcc.trim(),
    subject: resolvedSubject,
    body: hasHtml ? undefined : bodyText,
  });

  useEffect(() => {
    if (!open) {
      autoCopiedRef.current = false;
      return;
    }
    setTo(initialTo);
    setCc(initialCc);
    setBcc(initialBcc);
    setShowCcBcc(Boolean(initialCc || initialBcc));
    setSubject(initialSubject);
    setBodyText(initialBodyText);
    setShowHtmlPreview(Boolean(initialBodyHtml));
    setFormError(null);
    setOpenedGmail(false);
    setCopyStatus(null);
    autoCopiedRef.current = false;
  }, [open, initialTo, initialCc, initialBcc, initialSubject, initialBodyText, initialBodyHtml]);

  useEffect(() => {
    if (
      !shouldAutoCopyHtmlOnOpen({
        open,
        hasHtml,
        autoCopyOnOpen,
        alreadyCopied: autoCopiedRef.current,
      }) ||
      !initialBodyHtml
    ) {
      return;
    }
    autoCopiedRef.current = true;
    let cancelled = false;
    void copyRichEmailToClipboard(initialBodyHtml, initialBodyText).then((result) => {
      if (cancelled) return;
      setCopyStatus(result);
      if (result === "rich") {
        toast.success("Formatted HTML layout copied — open Gmail and press Ctrl+V (or Cmd+V).");
      } else if (result === "plain") {
        toast.warning("Copied plain text only. Paste in Gmail with Ctrl+V (or Cmd+V).");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, hasHtml, autoCopyOnOpen, initialBodyHtml, initialBodyText]);

  function validateRecipients(): boolean {
    if (to.trim()) {
      const toParsed = parseRecipientList(to);
      if (toParsed.invalid.length > 0) {
        setFormError(`Invalid recipient email: ${toParsed.invalid[0]}`);
        return false;
      }
    }
    if (cc.trim()) {
      const ccParsed = parseRecipientList(cc);
      if (ccParsed.invalid.length > 0) {
        setFormError(`Invalid Cc email: ${ccParsed.invalid[0]}`);
        return false;
      }
    }
    if (bcc.trim()) {
      const bccParsed = parseRecipientList(bcc);
      if (bccParsed.invalid.length > 0) {
        setFormError(`Invalid Bcc email: ${bccParsed.invalid[0]}`);
        return false;
      }
    }
    setFormError(null);
    return true;
  }

  async function copyLayout(opened: boolean) {
    if (!initialBodyHtml) return;
    const result = await copyRichEmailToClipboard(initialBodyHtml, bodyText);
    setCopyStatus(result);
    if (opened) {
      setOpenedGmail(true);
    }
    if (result === "rich") {
      toast.success(
        opened
          ? "HTML layout copied — press Ctrl+V (or Cmd+V) in Gmail."
          : "Formatted HTML layout copied.",
      );
    } else if (result === "plain") {
      toast.warning("Copied plain text only. Press Ctrl+V (or Cmd+V) in Gmail.");
    } else {
      toast.error("Could not copy automatically. Click Copy HTML layout to try again.");
    }
  }

  function handleOpenHtmlDraft(event: MouseEvent<HTMLAnchorElement>) {
    if (!validateRecipients()) {
      event.preventDefault();
      return;
    }

    if (hasHtml) {
      setOpenedGmail(true);
      void copyLayout(true);
      onDraftSaved?.("gmail-html-draft");
      return;
    }

    setOpenedGmail(true);
    setCopyStatus(null);
    toast.success("Opened Gmail compose.");
    onDraftSaved?.("gmail-draft");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[96dvh] flex-col gap-2.5 overflow-hidden px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-2.5 sm:max-h-[calc(100dvh-2rem)] sm:max-w-3xl sm:gap-3.5 sm:p-6 lg:max-w-4xl">
        <DialogHeader className="shrink-0 space-y-1">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base sm:text-lg">
            <span>{title}</span>
            {documentLabel ? (
              <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground sm:text-xs">
                {documentLabel}
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription className="text-xs leading-snug sm:text-sm">
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto sm:gap-3">
          <div className="shrink-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="gmail-compose-to"
                className="text-[11px] font-semibold text-muted-foreground sm:text-xs"
              >
                To
              </label>
              {!showCcBcc ? (
                <button
                  type="button"
                  onClick={() => setShowCcBcc(true)}
                  className="text-[11px] font-semibold text-primary hover:underline sm:text-xs"
                >
                  Add Cc / Bcc
                </button>
              ) : null}
            </div>
            <input
              id="gmail-compose-to"
              type="text"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="recipient@example.com"
              className="h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-10"
            />
          </div>

          {showCcBcc ? (
            <div className="grid shrink-0 grid-cols-2 gap-2 sm:gap-3">
              <div>
                <label
                  htmlFor="gmail-compose-cc"
                  className="mb-1 block text-[11px] font-semibold text-muted-foreground sm:text-xs"
                >
                  Cc (optional)
                </label>
                <input
                  id="gmail-compose-cc"
                  type="text"
                  value={cc}
                  onChange={(e) => {
                    setCc(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="copy@example.com"
                  className="h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-10"
                />
              </div>
              <div>
                <label
                  htmlFor="gmail-compose-bcc"
                  className="mb-1 block text-[11px] font-semibold text-muted-foreground sm:text-xs"
                >
                  Bcc (optional)
                </label>
                <input
                  id="gmail-compose-bcc"
                  type="text"
                  value={bcc}
                  onChange={(e) => {
                    setBcc(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="blindcopy@example.com"
                  className="h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-10"
                />
              </div>
            </div>
          ) : null}

          <div className="shrink-0">
            <label
              htmlFor="gmail-compose-subject"
              className="mb-1 block text-[11px] font-semibold text-muted-foreground sm:text-xs"
            >
              Subject
            </label>
            <input
              id="gmail-compose-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject"
              className="h-9 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-10"
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
              <label
                htmlFor="gmail-compose-body"
                className="text-[11px] font-semibold text-muted-foreground sm:text-xs"
              >
                {showHtmlPreview && hasHtml ? "Formatted email layout" : "Message"}
              </label>
              {hasHtml ? (
                <button
                  type="button"
                  onClick={() => setShowHtmlPreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline sm:text-xs"
                >
                  <Eye className="size-3.5" />
                  {showHtmlPreview ? "Edit text" : "Preview layout"}
                </button>
              ) : null}
            </div>

            {showHtmlPreview && initialBodyHtml ? (
              <div className="flex min-h-[160px] flex-1 overflow-hidden rounded-xl border border-border bg-white sm:min-h-[260px] lg:min-h-[340px]">
                <iframe
                  title="Formatted email preview"
                  sandbox=""
                  srcDoc={initialBodyHtml}
                  className="h-full min-h-[160px] w-full border-0 bg-white sm:min-h-[260px] lg:min-h-[340px]"
                />
              </div>
            ) : (
              <textarea
                id="gmail-compose-body"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Write your email message..."
                className="min-h-[140px] w-full flex-1 resize-none rounded-xl border border-border bg-input-bg p-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:min-h-[240px] sm:p-3.5 lg:min-h-[320px] lg:resize-y"
              />
            )}
          </div>

          {formError ? (
            <div className="flex shrink-0 items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}

          {hasHtml && !openedGmail && copyStatus === null ? (
            <div className="flex shrink-0 items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>
                After Gmail opens, paste (Ctrl+V / Cmd+V) in the message box to insert the formatted
                HTML.
              </span>
            </div>
          ) : null}

          {hasHtml && (openedGmail || copyStatus !== null) ? (
            <div className="flex shrink-0 flex-col gap-2.5 rounded-xl border border-border bg-muted/60 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                {copyStatus === "failed" || copyStatus === "plain" ? (
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                ) : (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-foreground">
                    {openedGmail
                      ? copyStatus === "failed"
                        ? "Gmail compose opened, but clipboard copy was blocked."
                        : copyStatus === "plain"
                          ? "Gmail compose opened — plain text copied."
                          : "Gmail compose opened — HTML layout copied."
                      : copyStatus === "failed"
                        ? "Automatic clipboard copy was blocked."
                        : copyStatus === "plain"
                          ? "Plain text copied automatically."
                          : "Formatted HTML layout copied automatically."}
                  </p>
                  <p className="text-muted-foreground">
                    {copyStatus === "failed"
                      ? "Click Copy HTML layout, then paste it into the Gmail message box."
                      : openedGmail
                        ? "Press Ctrl+V (or Cmd+V on Mac) inside Gmail's message box and click Send."
                        : "Click HTML draft to open Gmail, then press Ctrl+V (or Cmd+V on Mac) to paste."}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copyLayout(false)}
                className="shrink-0 whitespace-nowrap"
              >
                <Copy className="mr-1.5 size-3.5" />
                Copy HTML layout
              </Button>
            </div>
          ) : !hasHtml && openedGmail ? (
            <div className="flex shrink-0 items-start gap-2 rounded-xl border border-border bg-muted/60 p-3 text-xs">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-foreground">
                  Gmail compose opened with your message.
                </p>
                <p className="text-muted-foreground">Review the email in Gmail and click Send.</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border pt-2.5 sm:pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="flex-1 sm:flex-none"
          >
            {openedGmail ? "Close" : "Cancel"}
          </Button>
          <a
            href={gmailComposeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleOpenHtmlDraft}
            className={cn(
              buttonVariants({ variant: "default" }),
              "flex-1 whitespace-nowrap sm:min-w-[144px] sm:flex-none",
            )}
          >
            <ExternalLink className="mr-1.5 size-4" />
            HTML draft
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
