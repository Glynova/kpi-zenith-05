import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, FileEdit, Loader2, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";

import {
  GmailConfirmDialog,
  type GmailConfirmAction,
} from "@/components/gmail/gmail-confirm-dialog";
import { GoogleSignInButton } from "@/components/gmail/google-sign-in-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createGmailDraft,
  parseRecipientList,
  sendGmailMessage,
  updateGmailDraft,
} from "@/lib/gmail-api";
import { useGmailAuth } from "@/lib/gmail-oauth";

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
  title = "Send via Gmail",
  description = "Send directly from your own connected Google account.",
  initialTo = "",
  initialCc = "",
  initialBcc = "",
  initialSubject = "",
  initialBodyText = "",
  initialBodyHtml = null,
  documentLabel,
  onSent,
  onDraftSaved,
}: GmailComposeDialogProps) {
  const {
    status,
    connectedEmail,
    accessToken,
    isBusy: authBusy,
    error: authError,
    connect,
    reconnect,
    clearError,
    handleApiError,
  } = useGmailAuth();

  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState(initialBcc);
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initialCc || initialBcc));
  const [subject, setSubject] = useState(initialSubject);
  const [bodyText, setBodyText] = useState(initialBodyText);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmAction, setConfirmAction] = useState<GmailConfirmAction | null>(null);

  useEffect(() => {
    if (!open) return;
    setTo(initialTo);
    setCc(initialCc);
    setBcc(initialBcc);
    setShowCcBcc(Boolean(initialCc || initialBcc));
    setSubject(initialSubject);
    setBodyText(initialBodyText);
    setShowHtmlPreview(false);
    setSavedDraftId(null);
    setFormError(null);
    setConfirmAction(null);
    clearError();
  }, [open, initialTo, initialCc, initialBcc, initialSubject, initialBodyText, clearError]);

  const isConnected = status === "connected" && Boolean(accessToken);

  function validateForSend(): boolean {
    const toParsed = parseRecipientList(to);
    if (toParsed.emails.length === 0) {
      setFormError("Enter a valid recipient email address.");
      return false;
    }
    if (toParsed.invalid.length > 0) {
      setFormError(`Invalid recipient email: ${toParsed.invalid[0]}`);
      return false;
    }
    const ccParsed = parseRecipientList(cc);
    if (ccParsed.invalid.length > 0) {
      setFormError(`Invalid Cc email: ${ccParsed.invalid[0]}`);
      return false;
    }
    const bccParsed = parseRecipientList(bcc);
    if (bccParsed.invalid.length > 0) {
      setFormError(`Invalid Bcc email: ${bccParsed.invalid[0]}`);
      return false;
    }
    if (!subject.trim()) {
      setFormError("Enter a subject line before sending.");
      return false;
    }
    setFormError(null);
    return true;
  }

  async function handleSaveDraft() {
    setFormError(null);
    if (!accessToken) {
      setFormError("Connect your Gmail account first to save a draft.");
      return;
    }
    if (to.trim()) {
      const toParsed = parseRecipientList(to);
      if (toParsed.invalid.length > 0) {
        setFormError(`Invalid recipient email: ${toParsed.invalid[0]}`);
        return;
      }
    }
    setSavingDraft(true);
    try {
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
        ? await updateGmailDraft(accessToken, savedDraftId, payload)
        : await createGmailDraft(accessToken, payload);
      setSavedDraftId(result.id);
      toast.success(savedDraftId ? "Gmail draft updated." : "Saved as a draft in your Gmail.");
      onDraftSaved?.(result.id);
    } catch (err) {
      if (!handleApiError(err)) {
        const message = err instanceof Error ? err.message : "Could not save draft in Gmail.";
        setFormError(message);
        toast.error(message);
      }
    } finally {
      setSavingDraft(false);
    }
  }

  function handleReviewAndSend() {
    if (!isConnected) {
      setFormError("Connect your Gmail account first to send this email.");
      return;
    }
    if (!validateForSend()) return;
    setConfirmAction({
      kind: "send_email",
      from: connectedEmail,
      to: to.trim(),
      cc: cc.trim() || null,
      bcc: bcc.trim() || null,
      subject: subject.trim(),
      bodyText,
      bodyHtml: initialBodyHtml,
    });
  }

  async function handleConfirmSend() {
    if (!accessToken || !confirmAction) return;
    setSending(true);
    setFormError(null);
    try {
      await sendGmailMessage(accessToken, {
        from: connectedEmail,
        to: to.trim(),
        cc: cc.trim() || null,
        bcc: bcc.trim() || null,
        subject: subject.trim(),
        bodyText,
        bodyHtml: initialBodyHtml,
      });
      setConfirmAction(null);
      toast.success(`Email sent from ${connectedEmail ?? "your Gmail"} to ${to.trim()}.`);
      onSent?.(to.trim());
      onOpenChange(false);
    } catch (err) {
      setConfirmAction(null);
      if (!handleApiError(err)) {
        const message = err instanceof Error ? err.message : "Could not send email via Gmail.";
        setFormError(message);
        toast.error(message);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>{title}</span>
              {documentLabel ? (
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                  {documentLabel}
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          {/* Inline Gmail Connection Bar */}
          <div className="rounded-xl border border-border bg-muted/40 p-3">
            {isConnected ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <span className="truncate font-semibold text-foreground">
                    Sending as {connectedEmail ?? "Connected Gmail"}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void reconnect()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  <RefreshCw className="size-3" />
                  Switch account
                </button>
              </div>
            ) : status === "needs_reconnect" ? (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-2 text-xs">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  <span className="text-foreground">
                    {connectedEmail
                      ? `Reconnect ${connectedEmail} to send emails from your Gmail.`
                      : "Reconnect your Google account to resume sending."}
                  </span>
                </div>
                <GoogleSignInButton
                  size="sm"
                  label="Reconnect Gmail"
                  loading={authBusy}
                  onClick={() => void reconnect()}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-muted-foreground">
                  Connect your Google account to send or save drafts directly in your Gmail.
                </span>
                <GoogleSignInButton
                  size="sm"
                  label="Sign in with Google"
                  loading={authBusy}
                  onClick={() => void connect()}
                />
              </div>
            )}

            {authError ? (
              <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <span>{authError}</span>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-muted-foreground">To</label>
                {!showCcBcc ? (
                  <button
                    type="button"
                    onClick={() => setShowCcBcc(true)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Add Cc / Bcc
                  </button>
                ) : null}
              </div>
              <input
                type="text"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@example.com"
                className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            {showCcBcc ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Cc (optional)
                  </label>
                  <input
                    type="text"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="copy@example.com"
                    className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Bcc (optional)
                  </label>
                  <input
                    type="text"
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder="blindcopy@example.com"
                    className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject"
                className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-muted-foreground">Message</label>
                {initialBodyHtml ? (
                  <button
                    type="button"
                    onClick={() => setShowHtmlPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <Eye className="size-3.5" />
                    {showHtmlPreview ? "Edit text" : "Preview formatted email"}
                  </button>
                ) : null}
              </div>

              {showHtmlPreview && initialBodyHtml ? (
                <div className="overflow-hidden rounded-xl border border-border bg-white">
                  <iframe
                    title="Formatted email preview"
                    sandbox=""
                    srcDoc={initialBodyHtml}
                    className="h-72 w-full border-0 bg-white"
                  />
                </div>
              ) : (
                <textarea
                  rows={8}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Write your email message..."
                  className="w-full rounded-xl border border-border bg-input-bg p-3 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              )}
              {initialBodyHtml && !showHtmlPreview ? (
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  A formatted HTML copy of this document will also be included automatically.
                </span>
              ) : null}
            </div>

            {formError ? (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
              <Button
                type="button"
                variant="outline"
                disabled={!isConnected || savingDraft || sending}
                onClick={() => void handleSaveDraft()}
              >
                {savingDraft ? (
                  <>
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                    Saving draft...
                  </>
                ) : (
                  <>
                    <FileEdit className="mr-1.5 size-4" />
                    {savedDraftId ? "Update Draft" : "Save Draft"}
                  </>
                )}
              </Button>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingDraft || sending}
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!isConnected || savingDraft || sending}
                  onClick={handleReviewAndSend}
                >
                  <Send className="mr-1.5 size-4" />
                  Review &amp; Send
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <GmailConfirmDialog
        action={confirmAction}
        busy={sending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => void handleConfirmSend()}
      />
    </>
  );
}
