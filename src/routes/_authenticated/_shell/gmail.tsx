import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  FileEdit,
  Loader2,
  LogOut,
  Mail,
  PenLine,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  GmailConfirmDialog,
  type GmailConfirmAction,
} from "@/components/gmail/gmail-confirm-dialog";
import { GoogleSignInButton } from "@/components/gmail/google-sign-in-button";
import { GroupCard, StatusPill } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import {
  createGmailDraft,
  deleteGmailDraft,
  listGmailDrafts,
  listGmailSentMessages,
  parseRecipientList,
  sendGmailDraft,
  sendGmailMessage,
  updateGmailDraft,
  type GmailDraftSummary,
  type GmailParsedMessage,
} from "@/lib/gmail-api";
import { useGmailAuth } from "@/lib/gmail-oauth";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/gmail")({
  component: GmailWorkspacePage,
});

type GmailTab = "compose" | "drafts" | "sent";

function GmailWorkspacePage() {
  const {
    status,
    connectedEmail,
    accessToken,
    isBusy: authBusy,
    error: authError,
    connect,
    reconnect,
    disconnect,
    handleApiError,
  } = useGmailAuth();

  const isConnected = status === "connected" && Boolean(accessToken);

  const [tab, setTab] = useState<GmailTab>("compose");

  // Compose state
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [composeError, setComposeError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  // Drafts state
  const [drafts, setDrafts] = useState<GmailDraftSummary[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftsError, setDraftsError] = useState<string | null>(null);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);

  // Sent state
  const [sentMessages, setSentMessages] = useState<GmailParsedMessage[]>([]);
  const [sentLoading, setSentLoading] = useState(false);
  const [sentError, setSentError] = useState<string | null>(null);
  const [selectedSentId, setSelectedSentId] = useState<string | null>(null);
  const [showHtmlFrame, setShowHtmlFrame] = useState(false);

  // Confirmation modal state
  const [confirmAction, setConfirmAction] = useState<GmailConfirmAction | null>(null);
  const [confirmTargetDraftId, setConfirmTargetDraftId] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadDrafts = useCallback(async () => {
    if (!accessToken) return;
    setDraftsLoading(true);
    setDraftsError(null);
    try {
      const items = await listGmailDrafts(accessToken, 20);
      setDrafts(items);
      setSelectedDraftId((prev) =>
        prev && items.some((d) => d.draftId === prev) ? prev : (items[0]?.draftId ?? null),
      );
    } catch (err) {
      if (!handleApiError(err)) {
        setDraftsError(err instanceof Error ? err.message : "Could not load Gmail drafts.");
      }
    } finally {
      setDraftsLoading(false);
    }
  }, [accessToken, handleApiError]);

  const loadSent = useCallback(async () => {
    if (!accessToken) return;
    setSentLoading(true);
    setSentError(null);
    try {
      const items = await listGmailSentMessages(accessToken, 20);
      setSentMessages(items);
      setSelectedSentId((prev) =>
        prev && items.some((m) => m.id === prev) ? prev : (items[0]?.id ?? null),
      );
    } catch (err) {
      if (!handleApiError(err)) {
        setSentError(err instanceof Error ? err.message : "Could not load sent messages.");
      }
    } finally {
      setSentLoading(false);
    }
  }, [accessToken, handleApiError]);

  useEffect(() => {
    if (!isConnected) return;
    if (tab === "drafts") {
      void loadDrafts();
    } else if (tab === "sent") {
      void loadSent();
    }
  }, [isConnected, tab, loadDrafts, loadSent]);

  function resetCompose() {
    setEditingDraftId(null);
    setTo("");
    setCc("");
    setBcc("");
    setShowCcBcc(false);
    setSubject("");
    setBodyText("");
    setComposeError(null);
  }

  function openDraftInCompose(draft: GmailDraftSummary) {
    setEditingDraftId(draft.draftId);
    setTo(draft.message.to);
    setCc(draft.message.cc);
    setBcc(draft.message.bcc);
    setShowCcBcc(Boolean(draft.message.cc || draft.message.bcc));
    setSubject(draft.message.subject === "(No subject)" ? "" : draft.message.subject);
    setBodyText(draft.message.bodyText);
    setComposeError(null);
    setTab("compose");
  }

  async function handleSaveDraft() {
    if (!accessToken) return;
    setComposeError(null);
    if (to.trim()) {
      const parsed = parseRecipientList(to);
      if (parsed.invalid.length > 0) {
        setComposeError(`Invalid recipient email: ${parsed.invalid[0]}`);
        return;
      }
    }
    setSavingDraft(true);
    try {
      const input = {
        from: connectedEmail,
        to: to.trim(),
        cc: cc.trim() || null,
        bcc: bcc.trim() || null,
        subject: subject.trim() || "(No subject)",
        bodyText,
      };
      const result = editingDraftId
        ? await updateGmailDraft(accessToken, editingDraftId, input)
        : await createGmailDraft(accessToken, input);
      setEditingDraftId(result.id);
      toast.success(editingDraftId ? "Draft updated in Gmail." : "Draft saved to Gmail.");
      void loadDrafts();
    } catch (err) {
      if (!handleApiError(err)) {
        const message = err instanceof Error ? err.message : "Could not save draft.";
        setComposeError(message);
        toast.error(message);
      }
    } finally {
      setSavingDraft(false);
    }
  }

  function handleReviewComposeSend() {
    setComposeError(null);
    const toParsed = parseRecipientList(to);
    if (toParsed.emails.length === 0) {
      setComposeError("Enter a valid recipient email address.");
      return;
    }
    if (toParsed.invalid.length > 0) {
      setComposeError(`Invalid recipient email: ${toParsed.invalid[0]}`);
      return;
    }
    const ccParsed = parseRecipientList(cc);
    if (ccParsed.invalid.length > 0) {
      setComposeError(`Invalid Cc email: ${ccParsed.invalid[0]}`);
      return;
    }
    const bccParsed = parseRecipientList(bcc);
    if (bccParsed.invalid.length > 0) {
      setComposeError(`Invalid Bcc email: ${bccParsed.invalid[0]}`);
      return;
    }
    if (!subject.trim()) {
      setComposeError("Enter a subject line before sending.");
      return;
    }

    setConfirmTargetDraftId(editingDraftId);
    setConfirmAction({
      kind: editingDraftId ? "send_draft" : "send_email",
      from: connectedEmail,
      to: to.trim(),
      cc: cc.trim() || null,
      bcc: bcc.trim() || null,
      subject: subject.trim(),
      bodyText,
    });
  }

  async function handleConfirmAction() {
    if (!accessToken || !confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.kind === "delete_draft") {
        if (!confirmTargetDraftId) return;
        await deleteGmailDraft(accessToken, confirmTargetDraftId);
        toast.success("Draft deleted from Gmail.");
        if (editingDraftId === confirmTargetDraftId) {
          resetCompose();
        }
        setConfirmAction(null);
        setConfirmTargetDraftId(null);
        await loadDrafts();
        return;
      }

      if (confirmAction.kind === "send_draft" && confirmTargetDraftId) {
        if (tab === "compose") {
          await updateGmailDraft(accessToken, confirmTargetDraftId, {
            from: connectedEmail,
            to: confirmAction.to,
            cc: confirmAction.cc ?? null,
            bcc: confirmAction.bcc ?? null,
            subject: confirmAction.subject,
            bodyText: confirmAction.bodyText,
          });
        }
        await sendGmailDraft(accessToken, confirmTargetDraftId);
        toast.success(`Draft sent to ${confirmAction.to}.`);
        if (editingDraftId === confirmTargetDraftId) {
          resetCompose();
        }
        setConfirmAction(null);
        setConfirmTargetDraftId(null);
        await Promise.all([loadDrafts(), loadSent()]);
        return;
      }

      await sendGmailMessage(accessToken, {
        from: connectedEmail,
        to: confirmAction.to,
        cc: confirmAction.cc ?? null,
        bcc: confirmAction.bcc ?? null,
        subject: confirmAction.subject,
        bodyText: confirmAction.bodyText,
      });
      toast.success(`Email sent to ${confirmAction.to}.`);
      resetCompose();
      setConfirmAction(null);
      setConfirmTargetDraftId(null);
      void loadSent();
    } catch (err) {
      setConfirmAction(null);
      setConfirmTargetDraftId(null);
      if (!handleApiError(err)) {
        toast.error(err instanceof Error ? err.message : "Gmail action failed.");
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  const selectedDraft = drafts.find((d) => d.draftId === selectedDraftId) ?? null;
  const selectedSent = sentMessages.find((m) => m.id === selectedSentId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Gmail"
        description="Compose emails, manage drafts, and review sent messages from your own Gmail account."
        actions={
          isConnected ? (
            <div className="page-actions flex flex-wrap items-center gap-2">
              <StatusPill tone="green">{connectedEmail ?? "Connected"}</StatusPill>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={authBusy}
                onClick={() => void reconnect()}
              >
                <RefreshCw className="mr-1.5 size-3.5" />
                Switch account
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => void disconnect()}>
                <LogOut className="mr-1.5 size-3.5" />
                Disconnect
              </Button>
            </div>
          ) : undefined
        }
      />

      {!isConnected ? (
        <GroupCard className="mx-auto flex max-w-xl flex-col items-center space-y-4 p-8 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Mail className="size-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-foreground">
              {status === "needs_reconnect" ? "Reconnect your Gmail account" : "Connect Gmail"}
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {status === "needs_reconnect" && connectedEmail
                ? `Your session for ${connectedEmail} expired. Sign in again to send emails, edit drafts, and view sent messages.`
                : "Sign in with Google to send receipts, invoices, purchase orders, payslips, and messages directly from your own email address."}
            </p>
          </div>

          {authError ? (
            <div className="flex w-full items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-left text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{authError}</span>
            </div>
          ) : null}

          <GoogleSignInButton
            label={status === "needs_reconnect" ? "Reconnect Gmail" : "Sign in with Google"}
            loading={authBusy}
            onClick={() => void (status === "needs_reconnect" ? reconnect() : connect())}
          />

          <p className="text-xs text-muted-foreground">
            Your Gmail access token is kept only in browser memory and cleared on sign-out.
          </p>
        </GroupCard>
      ) : (
        <div className="space-y-4">
          <div className="page-toolbar flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-border bg-card p-1">
              {(
                [
                  { id: "compose", label: "Compose", icon: PenLine },
                  { id: "drafts", label: "Drafts", icon: FileEdit },
                  { id: "sent", label: "Sent", icon: Send },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
                    tab === id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  {label}
                  {id === "drafts" && drafts.length > 0 ? (
                    <span className="ml-0.5 opacity-80">({drafts.length})</span>
                  ) : null}
                </button>
              ))}
            </div>

            {tab !== "compose" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={tab === "drafts" ? draftsLoading : sentLoading}
                onClick={() => void (tab === "drafts" ? loadDrafts() : loadSent())}
              >
                <RefreshCw
                  className={cn(
                    "mr-1.5 size-3.5",
                    (tab === "drafts" ? draftsLoading : sentLoading) && "animate-spin",
                  )}
                />
                Refresh
              </Button>
            ) : null}
          </div>

          {tab === "compose" ? (
            <GroupCard className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-4 text-emerald-500" />
                  <span>
                    From <strong className="text-foreground">{connectedEmail}</strong>
                  </span>
                  {editingDraftId ? (
                    <StatusPill tone="amber">Editing saved draft</StatusPill>
                  ) : null}
                </div>
                {editingDraftId ? (
                  <button
                    type="button"
                    onClick={resetCompose}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Start new message
                  </button>
                ) : null}
              </div>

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
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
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
                  placeholder="Enter email subject"
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Message
                </label>
                <textarea
                  rows={10}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Write your message..."
                  className="w-full rounded-xl border border-border bg-input-bg p-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {composeError ? (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{composeError}</span>
                </div>
              ) : null}

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingDraft}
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
                      {editingDraftId ? "Update Draft" : "Save Draft"}
                    </>
                  )}
                </Button>

                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button type="button" variant="outline" onClick={resetCompose}>
                    Clear
                  </Button>
                  <Button type="button" disabled={savingDraft} onClick={handleReviewComposeSend}>
                    <Send className="mr-1.5 size-4" />
                    Review &amp; Send
                  </Button>
                </div>
              </div>
            </GroupCard>
          ) : tab === "drafts" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <GroupCard className="divide-y divide-border p-0 lg:col-span-5">
                {draftsLoading ? (
                  <div className="space-y-3 p-4">
                    {[1, 2, 3].map((k) => (
                      <div key={k} className="space-y-2">
                        <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                        <div className="h-3 w-full animate-pulse rounded bg-muted/70" />
                      </div>
                    ))}
                  </div>
                ) : draftsError ? (
                  <div className="space-y-3 p-5 text-center">
                    <AlertCircle className="mx-auto size-6 text-destructive" />
                    <p className="text-xs text-destructive">{draftsError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadDrafts()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : drafts.length === 0 ? (
                  <div className="space-y-2 p-8 text-center">
                    <FileEdit className="mx-auto size-7 text-muted-foreground" />
                    <p className="text-sm font-semibold text-foreground">No drafts found</p>
                    <p className="text-xs text-muted-foreground">
                      Saved drafts from Daraven or Gmail will appear here.
                    </p>
                  </div>
                ) : (
                  drafts.map((draft) => {
                    const active = draft.draftId === selectedDraftId;
                    return (
                      <button
                        key={draft.draftId}
                        type="button"
                        onClick={() => setSelectedDraftId(draft.draftId)}
                        className={cn(
                          "w-full px-4 py-3 text-left transition-colors hover:bg-muted/60",
                          active && "bg-primary/10",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {draft.message.to || "(No recipient)"}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {draft.message.date ? draft.message.date.slice(0, 16) : ""}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-sm font-bold text-foreground">
                          {draft.message.subject}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {draft.message.snippet || draft.message.bodyText || "(Empty draft)"}
                        </p>
                      </button>
                    );
                  })
                )}
              </GroupCard>

              <GroupCard className="space-y-4 p-5 lg:col-span-7">
                {selectedDraft ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                      <div className="min-w-0 space-y-1">
                        <h3 className="break-words font-display text-lg font-bold text-foreground">
                          {selectedDraft.message.subject}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          To:{" "}
                          <span className="font-medium text-foreground">
                            {selectedDraft.message.to || "(Not set yet)"}
                          </span>
                        </p>
                        {selectedDraft.message.date ? (
                          <p className="text-[11px] text-muted-foreground">
                            {selectedDraft.message.date}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openDraftInCompose(selectedDraft)}
                        >
                          <PenLine className="mr-1.5 size-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!selectedDraft.message.to}
                          onClick={() => {
                            setConfirmTargetDraftId(selectedDraft.draftId);
                            setConfirmAction({
                              kind: "send_draft",
                              from: connectedEmail,
                              to: selectedDraft.message.to,
                              cc: selectedDraft.message.cc || null,
                              bcc: selectedDraft.message.bcc || null,
                              subject: selectedDraft.message.subject,
                              bodyText: selectedDraft.message.bodyText,
                              bodyHtml: selectedDraft.message.bodyHtml,
                            });
                          }}
                        >
                          <Send className="mr-1.5 size-3.5" />
                          Send
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setConfirmTargetDraftId(selectedDraft.draftId);
                            setConfirmAction({
                              kind: "delete_draft",
                              to: selectedDraft.message.to,
                              subject: selectedDraft.message.subject,
                              bodyText: selectedDraft.message.bodyText,
                            });
                          }}
                        >
                          <Trash2 className="mr-1.5 size-3.5" />
                          Delete
                        </Button>
                      </div>
                    </div>

                    <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground">
                      {selectedDraft.message.bodyText || "(Empty draft body)"}
                    </div>
                  </>
                ) : (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center text-muted-foreground">
                    <FileEdit className="mb-2 size-6 opacity-50" />
                    <p className="text-sm">Select a draft to inspect, edit, send, or delete.</p>
                  </div>
                )}
              </GroupCard>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <GroupCard className="divide-y divide-border p-0 lg:col-span-5">
                {sentLoading ? (
                  <div className="space-y-3 p-4">
                    {[1, 2, 3, 4].map((k) => (
                      <div key={k} className="space-y-2">
                        <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                        <div className="h-3 w-full animate-pulse rounded bg-muted/70" />
                      </div>
                    ))}
                  </div>
                ) : sentError ? (
                  <div className="space-y-3 p-5 text-center">
                    <AlertCircle className="mx-auto size-6 text-destructive" />
                    <p className="text-xs text-destructive">{sentError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadSent()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : sentMessages.length === 0 ? (
                  <div className="space-y-2 p-8 text-center">
                    <Send className="mx-auto size-7 text-muted-foreground" />
                    <p className="text-sm font-semibold text-foreground">No sent messages yet</p>
                    <p className="text-xs text-muted-foreground">
                      Emails you send from Gmail will show up here.
                    </p>
                  </div>
                ) : (
                  sentMessages.map((msg) => {
                    const active = msg.id === selectedSentId;
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => {
                          setSelectedSentId(msg.id);
                          setShowHtmlFrame(false);
                        }}
                        className={cn(
                          "w-full px-4 py-3 text-left transition-colors hover:bg-muted/60",
                          active && "bg-primary/10",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {msg.to || "(No recipient)"}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {msg.date ? msg.date.slice(0, 16) : ""}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-sm font-bold text-foreground">
                          {msg.subject}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {msg.snippet}
                        </p>
                      </button>
                    );
                  })
                )}
              </GroupCard>

              <GroupCard className="space-y-4 p-5 lg:col-span-7">
                {selectedSent ? (
                  <>
                    <div className="space-y-1 border-b border-border pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="break-words font-display text-lg font-bold text-foreground">
                          {selectedSent.subject}
                        </h3>
                        {selectedSent.bodyHtml ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setShowHtmlFrame((prev) => !prev)}
                          >
                            {showHtmlFrame ? "View plain text" : "View HTML"}
                          </Button>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        To: <span className="font-medium text-foreground">{selectedSent.to}</span>
                      </p>
                      {selectedSent.cc ? (
                        <p className="text-xs text-muted-foreground">
                          Cc: <span className="text-foreground">{selectedSent.cc}</span>
                        </p>
                      ) : null}
                      {selectedSent.date ? (
                        <p className="text-[11px] text-muted-foreground">{selectedSent.date}</p>
                      ) : null}
                    </div>

                    {showHtmlFrame && selectedSent.bodyHtml ? (
                      <div className="overflow-hidden rounded-xl border border-border bg-white">
                        <iframe
                          title="Sent email HTML preview"
                          sandbox=""
                          srcDoc={selectedSent.bodyHtml}
                          className="h-[420px] w-full border-0 bg-white"
                        />
                      </div>
                    ) : (
                      <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground">
                        {selectedSent.bodyText || "(No message content)"}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center text-muted-foreground">
                    <Mail className="mb-2 size-6 opacity-50" />
                    <p className="text-sm">Select a sent message to view details.</p>
                  </div>
                )}
              </GroupCard>
            </div>
          )}
        </div>
      )}

      <GmailConfirmDialog
        action={confirmAction}
        busy={confirmBusy}
        onCancel={() => {
          setConfirmAction(null);
          setConfirmTargetDraftId(null);
        }}
        onConfirm={() => void handleConfirmAction()}
      />
    </div>
  );
}
