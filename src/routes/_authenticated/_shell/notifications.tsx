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
import { useShopStore } from "@/lib/shop-store";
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
      {
        key: "lowStock" as const,
        title: "Running low alerts",
        sub: "Tell me before an item runs out",
      },
      { key: "dailySummary" as const, title: "Daily summary", sub: "Evening report at 8:00 PM" },
      { key: "billsDue" as const, title: "Bills due soon", sub: "Remind 3 days before due date" },
      {
        key: "customerPaid" as const,
        title: "Customer payments",
        sub: "When someone pays a balance",
      },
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

        <GroupCard>
          {rows.map((r) => {
            const on = prefs[r.key];
            return (
              <ListRow
                key={r.key}
                title={r.title}
                subtitle={r.sub}
                trailing={
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await saveShopSettings({
                          notificationPrefs: { ...prefs, [r.key]: !on },
                        });
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not save setting.");
                      }
                    }}
                    className={cn(
                      "h-7 w-12 rounded-full p-1 transition",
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
            onClick={() => markAllNotificationsRead()}
            className="text-xs font-semibold text-primary hover:underline dark:text-blue-400"
          >
            Mark all read
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">You are all caught up</h2>
          <span className="mt-1 block text-sm text-muted-foreground">
            Stock alerts, customer payments, and bill reminders appear here.
          </span>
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
