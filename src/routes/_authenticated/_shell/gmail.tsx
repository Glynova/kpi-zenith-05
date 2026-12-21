import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Mail, Send } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { GroupCard } from "@/components/shop-ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { buildGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/gmail")({
  component: GmailWorkspacePage,
});

function GmailWorkspacePage() {
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");

  function handleClear() {
    setTo("");
    setCc("");
    setBcc("");
    setShowCcBcc(false);
    setSubject("");
    setBodyText("");
  }

  const hasContent = Boolean(to || cc || bcc || subject || bodyText);
  const gmailComposeUrl = buildGmailWebComposeUrl({
    to,
    cc,
    bcc,
    subject,
    body: bodyText,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Send email"
        description="Write a message below and click Send to open it ready in Gmail—no extra sign-in required."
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
            <label
              htmlFor="gmail-page-body"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Message (optional)
            </label>
            <textarea
              id="gmail-page-body"
              rows={10}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="Write your email message..."
              className="min-h-[200px] w-full rounded-xl border border-border bg-input-bg p-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:min-h-[300px]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" disabled={!hasContent} onClick={handleClear}>
            Clear
          </Button>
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
      </GroupCard>
    </div>
  );
}
