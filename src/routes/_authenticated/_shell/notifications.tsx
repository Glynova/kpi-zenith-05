import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Check, Clock, BarChart3, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PermissionPromptModal,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/notifications")({
  component: NotificationsPage,
});

function readBrowserNotifPermission(): "granted" | "denied" | "default" | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function NotificationsPage() {
  const navigate = useNavigate();
  const { state, loading, saveShopSettings, markAllNotificationsRead } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [settingsMode, setSettingsMode] = useState(false);
  const [askNotifPerm, setAskNotifPerm] = useState(false);
  const [browserPerm, setBrowserPerm] = useState(readBrowserNotifPermission);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Notifications" backTo="/dashboard" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const unreadCount = state.notifications.filter((n) => n.unread).length;
  const filtered = state.notifications.filter((n) => (filter === "unread" ? n.unread : true));

  async function requestBrowserNotifications() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserPerm("unsupported");
      toast.error("This browser does not support push alerts.");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
      if (result === "granted") {
        toast.success("Browser notifications enabled.");
      } else if (result === "denied") {
        toast.error("Notifications were blocked in your browser settings.");
      } else {
        toast("Notification permission prompt dismissed.");
      }
    } catch {
      toast.error("Could not request notification permission.");
    }
  }

  /* Y16 Notification settings */
  if (settingsMode) {
    const prefs = state.notificationPrefs;
    const rows = [
      { key: "lowStock" as const, title: "Running low alerts" },
      { key: "dailySummary" as const, title: "Daily summary" },
      { key: "billsDue" as const, title: "Bills due soon" },
      { key: "customerPaid" as const, title: "Customer payments" },
    ];
    return (
      <PageStage size="balanced">
        <BackHeader
          title="Notification settings"
          onBack={() => setSettingsMode(false)}
          right={
            <div className="flex items-center gap-2">
              <StatusPill
                tone={
                  browserPerm === "granted" ? "green" : browserPerm === "denied" ? "red" : "slate"
                }
              >
                {browserPerm === "granted"
                  ? "Alerts on"
                  : browserPerm === "denied"
                    ? "Blocked"
                    : browserPerm === "unsupported"
                      ? "Unsupported"
                      : "Ask permission"}
              </StatusPill>
              {browserPerm !== "granted" && browserPerm !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => setAskNotifPerm(true)}
                  className="whitespace-nowrap rounded-full bg-secondary px-3.5 py-1.5 text-xs font-semibold text-primary dark:text-blue-300"
                >
                  Enable alerts
                </button>
              )}
            </div>
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="change shop notification settings" />

        <GroupCard>
          {rows.map((r) => {
            const on = prefs[r.key];
            return (
              <ListRow
                key={r.key}
                title={r.title}
                trailing={
                  <button
                    type="button"
                    disabled={isReadOnly}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={async () => {
                      if (isReadOnly) {
                        toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                        return;
                      }
                      try {
                        await saveShopSettings({
                          notificationPrefs: { ...prefs, [r.key]: !on },
                        });
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not save setting.");
                      }
                    }}
                    className={cn(
                      "h-7 w-12 rounded-full p-1 transition disabled:cursor-not-allowed disabled:opacity-50",
                      on ? "bg-primary" : "bg-muted-foreground/35 dark:bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "block size-5 rounded-full bg-white transition",
                        on ? "translate-x-5" : "translate-x-0",
                      )}
                    />
                  </button>
                }
              />
            );
          })}
        </GroupCard>

        <PermissionPromptModal
          kind="notifications"
          open={askNotifPerm}
          onClose={() => setAskNotifPerm(false)}
          onAllow={() => {
            setAskNotifPerm(false);
            void requestBrowserNotifications();
          }}
        />
      </PageStage>
    );
  }

  /* 34 Notifications */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Notifications"
        backTo="/dashboard"
        right={
          <button
            type="button"
            onClick={() => setSettingsMode(true)}
            aria-label="Notification settings"
            className="grid size-10 place-items-center rounded-xl bg-card text-muted-foreground ring-1 ring-border hover:text-foreground"
          >
            <SlidersHorizontal className="size-4.5" />
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterPills
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "All" },
            { id: "unread", label: `Unread ${unreadCount}` },
          ]}
        />
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => void markAllNotificationsRead()}
            className="text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400"
          >
            Mark all read
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">You are all caught up</h2>
        </GroupCard>
      ) : (
        <GroupCard>
          {filtered.map((n) => (
            <ListRow
              key={n.id}
              onClick={() => navigate({ to: n.route as never })}
              leading={
                <IconTile tone={n.tone}>
                  {n.tone === "amber" ? (
                    <AlertTriangle className="size-5" />
                  ) : n.tone === "green" ? (
                    <Check className="size-5" />
                  ) : n.tone === "red" ? (
                    <Clock className="size-5" />
                  ) : (
                    <BarChart3 className="size-5" />
                  )}
                </IconTile>
              }
              title={n.title}
              subtitle={n.detail}
              trailing={
                n.unread ? <span className="size-2.5 rounded-full bg-primary" /> : undefined
              }
            />
          ))}
        </GroupCard>
      )}
    </PageStage>
  );
}
