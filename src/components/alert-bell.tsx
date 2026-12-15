import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";

import { db, type Row } from "@/lib/db";
import { useBusiness } from "@/lib/business-context";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

/**
 * Header bell. Runs the server-side alert sweep once per business per session
 * (low stock, pending approvals, overdue invoices/debts/bills) and shows the
 * unread count. The sweep itself is idempotent — it never duplicates an alert
 * that is already unread.
 */
export function AlertBell({ className }: { className?: string }) {
  const { businessId } = useBusiness();
  const { isReadOnly, checking } = useWorkspaceWriteAccess();
  const queryClient = useQueryClient();
  const scanned = useRef<string | null>(null);

  const { data = [] } = useQuery({
    queryKey: ["notifications", businessId],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db
        .from("notifications")
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  useEffect(() => {
    if (!businessId || checking || isReadOnly || scanned.current === businessId) return;
    scanned.current = businessId;
    void (async () => {
      const { error } = await db.rpc("scan_business_alerts", { _business_id: businessId });
      if (!error) queryClient.invalidateQueries({ queryKey: ["notifications", businessId] });
    })();
  }, [businessId, checking, isReadOnly, queryClient]);

  const unread = data.filter((n) => !n.is_read).length;

  return (
    <Link
      to="/notifications"
      aria-label={`Notifications (${unread} unread)`}
      className={cn(
        "relative grid size-11 shrink-0 place-items-center rounded-[14px] text-foreground transition-colors hover:bg-muted/60",
        className,
      )}
    >
      <Bell className="size-[19px]" />
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 grid min-w-[18px] place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-[18px] text-destructive-foreground">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
