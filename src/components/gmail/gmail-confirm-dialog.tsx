import { AlertTriangle, Loader2, Send, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type GmailConfirmAction =
  | {
      kind: "send_email" | "send_draft";
      from?: string | null;
      to: string;
      cc?: string | null;
      bcc?: string | null;
      subject: string;
      bodyText: string;
      bodyHtml?: string | null;
    }
  | {
      kind: "delete_draft";
      to?: string | null;
      subject: string;
      bodyText?: string | null;
    };

export function GmailConfirmDialog({
  action,
  busy = false,
  onCancel,
  onConfirm,
}: {
  action: GmailConfirmAction | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!action) return null;

  const isDelete = action.kind === "delete_draft";
  const title =
    action.kind === "delete_draft"
      ? "Delete Gmail draft?"
      : action.kind === "send_draft"
        ? "Confirm sending draft"
        : "Confirm sending email";

  const description = isDelete
    ? "This will permanently remove this draft from your Gmail account."
    : "Review the details below carefully before sending from your Gmail account.";

  return (
    <Dialog open={Boolean(action)} onOpenChange={(next) => !next && !busy && onCancel()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isDelete ? (
              <AlertTriangle className="size-4 text-destructive" />
            ) : (
              <Send className="size-4 text-primary" />
            )}
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3.5 text-sm">
          {!isDelete && action.from ? (
            <div className="flex items-start gap-2 text-xs">
              <span className="w-16 shrink-0 font-semibold text-muted-foreground">From</span>
              <span className="min-w-0 break-all font-medium text-foreground">{action.from}</span>
            </div>
          ) : null}

          {action.to ? (
            <div className="flex items-start gap-2 text-xs">
              <span className="w-16 shrink-0 font-semibold text-muted-foreground">To</span>
              <span className="min-w-0 break-all font-medium text-foreground">{action.to}</span>
            </div>
          ) : null}

          {!isDelete && action.cc?.trim() ? (
            <div className="flex items-start gap-2 text-xs">
              <span className="w-16 shrink-0 font-semibold text-muted-foreground">Cc</span>
              <span className="min-w-0 break-all text-foreground">{action.cc.trim()}</span>
            </div>
          ) : null}

          {!isDelete && action.bcc?.trim() ? (
            <div className="flex items-start gap-2 text-xs">
              <span className="w-16 shrink-0 font-semibold text-muted-foreground">Bcc</span>
              <span className="min-w-0 break-all text-foreground">{action.bcc.trim()}</span>
            </div>
          ) : null}

          <div className="flex items-start gap-2 border-t border-border pt-2 text-xs">
            <span className="w-16 shrink-0 font-semibold text-muted-foreground">Subject</span>
            <span className="min-w-0 break-words font-semibold text-foreground">
              {action.subject || "(No subject)"}
            </span>
          </div>

          {action.bodyText ? (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background p-3 text-xs leading-relaxed text-foreground whitespace-pre-wrap break-words">
              {action.bodyText}
            </div>
          ) : null}

          {!isDelete && action.bodyHtml ? (
            <span className="block text-[11px] text-muted-foreground">
              Includes formatted HTML version for email apps alongside the plain text message.
            </span>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={isDelete ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? (
              <>
                <Loader2 className="mr-1.5 size-4 animate-spin" />
                {isDelete ? "Deleting..." : "Sending..."}
              </>
            ) : isDelete ? (
              <>
                <Trash2 className="mr-1.5 size-4" />
                Delete draft
              </>
            ) : (
              <>
                <Send className="mr-1.5 size-4" />
                Send email
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
