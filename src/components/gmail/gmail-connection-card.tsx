import { useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, LogOut, Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { GoogleSignInButton } from "@/components/gmail/google-sign-in-button";
import { GroupCard, StatusPill } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { useGmailAuth } from "@/lib/gmail-oauth";

export function GmailConnectionCard() {
  const navigate = useNavigate();
  const { status, connectedEmail, isBusy, error, connect, reconnect, disconnect } = useGmailAuth();

  const isConnected = status === "connected";
  const needsReconnect = status === "needs_reconnect";

  async function handleConnect() {
    const token = await connect();
    if (token) {
      toast.success("Gmail connected. You can now send emails directly from your account.");
    }
  }

  async function handleReconnect() {
    const token = await reconnect();
    if (token) {
      toast.success("Gmail session refreshed.");
    }
  }

  async function handleDisconnect() {
    await disconnect();
    toast.success("Gmail disconnected from this browser session.");
  }

  return (
    <GroupCard className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Mail className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold text-foreground">Gmail Direct Email</h3>
              <StatusPill tone={isConnected ? "green" : needsReconnect ? "amber" : "slate"}>
                {isConnected ? "Connected" : needsReconnect ? "Reconnect needed" : "Not connected"}
              </StatusPill>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {isConnected && connectedEmail
                ? `Connected as ${connectedEmail}. Send receipts, invoices, purchase orders, payslips, and general emails directly from your own inbox.`
                : needsReconnect && connectedEmail
                  ? `Signed in as ${connectedEmail}, but Gmail permission needs to be refreshed for this session.`
                  : "Connect your own Google account to send receipts, invoices, purchase orders, payslips, and drafts directly from your Gmail address."}
            </p>
          </div>
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5">
        {isConnected ? (
          <>
            <Button type="button" size="sm" onClick={() => navigate({ to: "/gmail" as never })}>
              <Mail className="mr-1.5 size-4" />
              Open Gmail workspace
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleReconnect()}
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              Switch account
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleDisconnect()}
              className="text-destructive hover:text-destructive"
            >
              <LogOut className="mr-1.5 size-3.5" />
              Disconnect
            </Button>
          </>
        ) : needsReconnect ? (
          <>
            <GoogleSignInButton
              label="Reconnect Gmail"
              loading={isBusy}
              onClick={() => void handleReconnect()}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleDisconnect()}
            >
              Sign out
            </Button>
          </>
        ) : (
          <GoogleSignInButton
            label="Sign in with Google"
            loading={isBusy}
            onClick={() => void handleConnect()}
          />
        )}
      </div>

      {isConnected ? (
        <div className="flex items-center gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
          <span>
            For security, your Gmail access token stays in memory only and clears when you sign out
            or close the tab.
          </span>
        </div>
      ) : null}
    </GroupCard>
  );
}
