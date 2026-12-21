import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, Eye, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createGmailDraft, parseRecipientList, updateGmailDraft } from "@/lib/gmail-api";
import { useGmailAuth } from "@/lib/gmail-oauth";
import { buildGmailDraftOpenUrl } from "@/lib/po-workflow";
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
  onSent?: (recipient: string) => void;
  onDraftSaved?: (draftId: string) => void;
};

export function GmailComposeDialog({
  open,
  onOpenChange,
  title = "Send email",
  description = "Review the layout below, then click Send to save a formatted draft in Gmail.",
  initialTo = "",
  initialCc = "",
  initialBcc = "",
  initialSubject = "",
  initialBodyText = "",
  initialBodyHtml = null,
  documentLabel,
  onDraftSaved,
}: GmailComposeDialogProps) {
  const { accessToken, connectedEmail, connect, clearError, getLastError, handleApiError } =
    useGmailAuth();

  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState(initialBcc);
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initialCc || initialBcc));
  const [subject, setSubject] = useState(initialSubject);
  const [bodyText, setBodyText] = useState(initialBodyText);
  const [showHtmlPreview, setShowHtmlPreview] = useState(Boolean(initialBodyHtml));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null);
  const [savedDraftUrl, setSavedDraftUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTo(initialTo);
    setCc(initialCc);
    setBcc(initialBcc);
    setShowCcBcc(Boolean(initialCc || initialBcc));
    setSubject(initialSubject);
    setBodyText(initialBodyText);
    setShowHtmlPreview(Boolean(initialBodyHtml));
    setSaving(false);
    setFormError(null);
    setSavedDraftId(null);
    setSavedDraftUrl(null);
    clearError();
  }, [
    open,
    initialTo,
    initialCc,
    initialBcc,
    initialSubject,
    initialBodyText,
    initialBodyHtml,
    clearError,
  ]);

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

  async function handleSaveHtmlDraft() {
    if (!validateRecipients()) return;

    setSaving(true);
    setFormError(null);
    try {
      let token = accessToken;
      if (!token) {
        token = await connect();
        if (!token) {
          setFormError(
            getLastError() ||
              "Google permission is needed to save the formatted draft in Gmail Drafts.",
          );
          return;
        }
      }

      const payload = {
        from: connectedEmail,
        to: to.trim(),
        cc: cc.trim() || null,
        bcc: bcc.trim() || null,
        subject: subject.trim() || "(No subject)",
        bodyText,
        bodyHtml: initialBodyHtml,
      };

      const result = savedDraftId
        ? await updateGmailDraft(token, savedDraftId, payload)
        : await createGmailDraft(token, payload);

      const draftUrl = buildGmailDraftOpenUrl(result.message?.id || result.id);
      setSavedDraftId(result.id);
      setSavedDraftUrl(draftUrl);
      toast.success(
        savedDraftId
          ? "Formatted draft updated in Gmail Drafts."
          : "Formatted draft saved in Gmail Drafts.",
      );
      onDraftSaved?.(result.id);
    } catch (err) {
      if (handleApiError(err)) {
        setFormError("Your Gmail permission expired. Click Send again to reconnect and save.");
        return;
      }
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not save formatted draft in Gmail Drafts.";
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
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
                  onChange={(e) => setCc(e.target.value)}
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
                  onChange={(e) => setBcc(e.target.value)}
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
                {showHtmlPreview && initialBodyHtml ? "Formatted email layout" : "Message"}
              </label>
              {initialBodyHtml ? (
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

          {savedDraftUrl ? (
            <div className="flex shrink-0 flex-col gap-2.5 rounded-xl border border-border bg-muted/60 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-foreground">
                    Formatted draft saved in Gmail Drafts.
                  </p>
                  <p className="text-muted-foreground">
                    Open it below—the full email layout is already ready to send.
                  </p>
                </div>
              </div>
              <a
                href={savedDraftUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "default", size: "sm" }),
                  "shrink-0 whitespace-nowrap",
                )}
              >
                <ExternalLink className="mr-1.5 size-3.5" />
                Open Gmail Draft
              </a>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border pt-2.5 sm:pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
            className="flex-1 sm:flex-none"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveHtmlDraft()}
            className="flex-1 sm:min-w-[132px] sm:flex-none"
          >
            {saving ? (
              <>
                <Loader2 className="mr-1.5 size-4 animate-spin" />
                Saving draft...
              </>
            ) : (
              <>
                <Send className="mr-1.5 size-4" />
                {savedDraftId ? "Update Draft" : "Send"}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
