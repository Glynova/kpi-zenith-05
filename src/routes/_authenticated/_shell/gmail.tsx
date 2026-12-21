import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Copy, ExternalLink, Eye, Info, Mail, Send } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { GroupCard } from "@/components/shop-ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { copyRichEmailToClipboard, type RichEmailCopyResult } from "@/lib/email-clipboard";
import { buildFormattedEmailHtml } from "@/lib/gmail-document-payloads";
import { buildGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/gmail")({
  component: GmailWorkspacePage,
});

function GmailWorkspacePage() {
  const { state } = useShopStore();
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [openedHtmlDraft, setOpenedHtmlDraft] = useState(false);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const [copyStatus, setCopyStatus] = useState<RichEmailCopyResult | null>(null);

  function handleClear() {
    setTo("");
    setCc("");
    setBcc("");
    setShowCcBcc(false);
    setSubject("");
    setBodyText("");
    setOpenedHtmlDraft(false);
    setShowHtmlPreview(false);
    setCopyStatus(null);
  }

  const hasContent = Boolean(to || cc || bcc || subject || bodyText);
  const formattedHtml = buildFormattedEmailHtml({
    subject,
    bodyText,
    senderName: state.shopName,
  });
  const gmailComposeUrl = buildGmailWebComposeUrl({
    to,
    cc,
    bcc,
    subject,
    body: bodyText,
  });
  const gmailHtmlDraftUrl = buildGmailWebComposeUrl({
    to,
    cc,
    bcc,
    subject,
  });

  async function copyFormattedDraft(opened: boolean) {
    const result = await copyRichEmailToClipboard(formattedHtml, bodyText);
    setCopyStatus(result);
    if (opened) setOpenedHtmlDraft(true);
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

  return (
    <div className="space-y-5">
      <PageHeader
        title="Send email"
        description="Write a message below and open it in Gmail—either plain text or as a formatted HTML draft."
      />

      <GroupCard className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Mail className="size-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-foreground sm:text-base">
              New email
            </h2>
            <p className="text-xs text-muted-foreground">
              Opens directly as a full-screen Gmail draft in a new tab.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="gmail-page-to"
                className="text-xs font-semibold text-muted-foreground"
              >
                To (optional)
              </label>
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
              id="gmail-page-to"
              type="text"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="recipient@example.com"
              className="h-10 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-11"
            />
          </div>

          {showCcBcc ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gmail-page-cc"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Cc (optional)
                </label>
                <input
                  id="gmail-page-cc"
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="copy@example.com"
                  className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label
                  htmlFor="gmail-page-bcc"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Bcc (optional)
                </label>
                <input
                  id="gmail-page-bcc"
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
            <label
              htmlFor="gmail-page-subject"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Subject (optional)
            </label>
            <input
              id="gmail-page-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Enter email subject"
              className="h-10 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:h-11"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="gmail-page-body"
                className="text-xs font-semibold text-muted-foreground"
              >
                {showHtmlPreview ? "Formatted email layout" : "Message (optional)"}
              </label>
              <button
                type="button"
                onClick={() => setShowHtmlPreview((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <Eye className="size-3.5" />
                {showHtmlPreview ? "Edit text" : "Preview layout"}
              </button>
            </div>
            {showHtmlPreview ? (
              <div className="overflow-hidden rounded-xl border border-border bg-white">
                <iframe
                  title="Formatted email preview"
                  sandbox=""
                  srcDoc={formattedHtml}
                  className="h-[300px] w-full border-0 bg-white"
                />
              </div>
            ) : (
              <textarea
                id="gmail-page-body"
                rows={10}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Write your email message..."
                className="min-h-[200px] w-full rounded-xl border border-border bg-input-bg p-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:min-h-[300px]"
              />
            )}
          </div>

          {!openedHtmlDraft ? (
            <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>
                For formatted HTML, click HTML draft, then paste (Ctrl+V / Cmd+V) in Gmail&apos;s
                message box.
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/60 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                {copyStatus === "failed" || copyStatus === "plain" ? (
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                ) : (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-foreground">
                    {copyStatus === "failed"
                      ? "Gmail compose opened, but clipboard copy was blocked."
                      : copyStatus === "plain"
                        ? "Gmail compose opened — plain text copied."
                        : "Gmail compose opened — HTML layout copied."}
                  </p>
                  <p className="text-muted-foreground">
                    {copyStatus === "failed"
                      ? "Click Copy HTML layout, then paste it into the Gmail message box."
                      : "Press Ctrl+V (or Cmd+V on Mac) inside Gmail's message box and click Send."}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copyFormattedDraft(false)}
                className="shrink-0 whitespace-nowrap"
              >
                <Copy className="mr-1.5 size-3.5" />
                Copy HTML layout
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" disabled={!hasContent} onClick={handleClear}>
            Clear
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={gmailHtmlDraftUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                setOpenedHtmlDraft(true);
                void copyFormattedDraft(true);
              }}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "whitespace-nowrap min-w-[128px]",
              )}
            >
              <ExternalLink className="mr-1.5 size-4" />
              HTML draft
            </a>
            <a
              href={gmailComposeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "default" }), "min-w-[120px]")}
            >
              <Send className="mr-1.5 size-4" />
              Send
            </a>
          </div>
        </div>
      </GroupCard>
    </div>
  );
}
