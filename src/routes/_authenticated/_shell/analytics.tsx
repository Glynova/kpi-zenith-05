import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TrendingUp, UserCheck } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/analytics")({
  component: InsightsPage,
});

const HOUR_BUCKETS = [
  { label: "8a", start: 6, end: 10 },
  { label: "10a", start: 10, end: 12 },
  { label: "12p", start: 12, end: 14 },
  { label: "2p", start: 14, end: 16 },
  { label: "4p", start: 16, end: 18 },
  { label: "6p", start: 18, end: 20 },
  { label: "8p", start: 20, end: 24 },
];

function InsightsPage() {
  const { state, loading, formatPhp } = useShopStore();

  const { topMovers, hourlyTraffic, peakLabel, staffRanking } = useMemo(() => {
    const validSales = state.sales.filter((s) => s.status !== "Refunded");

    const itemMap = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const s of validSales) {
      for (const line of s.items) {
        const cur = itemMap.get(line.name) ?? { name: line.name, qty: 0, revenue: 0 };
        cur.qty += line.qty;
        cur.revenue += line.qty * line.price;
        itemMap.set(line.name, cur);
      }
    }
    const movers = Array.from(itemMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 4);

    const bucketCounts = HOUR_BUCKETS.map((b) => ({ label: b.label, count: 0 }));
    for (const s of validSales) {
      const hr = new Date(s.createdAt).getHours();
      const idx = HOUR_BUCKETS.findIndex((b) => hr >= b.start && hr < b.end);
      if (idx >= 0) bucketCounts[idx].count += 1;
    }
    const maxCount = Math.max(...bucketCounts.map((b) => b.count), 0);
    const traffic = bucketCounts.map((b) => ({
      hour: b.label,
      count: b.count,
      pct: maxCount > 0 ? Math.max(12, Math.round((b.count / maxCount) * 100)) : 8,
      peak: maxCount > 0 && b.count === maxCount,
    }));
    const peakHours = traffic.filter((t) => t.peak).map((t) => t.hour);

    const cashierMap = new Map<string, number>();
    for (const s of validSales) {
      const who = s.cashierName || "Staff";
      cashierMap.set(who, (cashierMap.get(who) ?? 0) + s.total);
    }
    const staffList =
      state.staff.length > 0
        ? state.staff.map((st) => ({
            id: st.id,
            name: st.name,
            role: st.role,
            total: cashierMap.get(st.name) ?? st.salesThisPeriod,
          }))
        : Array.from(cashierMap.entries()).map(([name, total], i) => ({
            id: `cashier-${i}`,
            name,
            role: "Team member",
            total,
          }));

    return {
      topMovers: movers,
      hourlyTraffic: traffic,
      peakLabel:
        maxCount > 0 ? `Busiest hours: ${peakHours.join(" & ")}` : "No sales activity recorded yet",
      staffRanking: staffList.sort((a, b) => b.total - a.total),
    };
  }, [state.sales, state.staff]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Insights" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Insights"
        subtitle="Patterns from your live sales, busy hours, and top-moving items."
        backTo="/more"
      />

      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <div className="space-y-5">
          <div className="space-y-2">
            <h2 className="font-display text-lg font-bold text-foreground">
              What is selling fastest
            </h2>
            {topMovers.length === 0 ? (
              <GroupCard className="p-6 text-center text-sm text-muted-foreground">
                No item sales recorded yet.
              </GroupCard>
            ) : (
              <GroupCard>
                {topMovers.map((item, idx) => (
                  <ListRow
                    key={item.name}
                    leading={
                      <IconTile tone={idx === 0 ? "green" : "blue"}>
                        <TrendingUp className="size-5" />
                      </IconTile>
                    }
                    title={item.name}
                    subtitle={`${item.qty} sold · ${formatPhp(item.revenue)}`}
                    trailing={
                      <StatusPill tone={idx === 0 ? "green" : "blue"}>#{idx + 1}</StatusPill>
                    }
                  />
                ))}
              </GroupCard>
            )}
          </div>

          <div className="space-y-2">
            <h2 className="font-display text-lg font-bold text-foreground">Who sold the most</h2>
            {staffRanking.length === 0 ? (
              <GroupCard className="p-6 text-center text-sm text-muted-foreground">
                No staff sales recorded yet.
              </GroupCard>
            ) : (
              <GroupCard>
                {staffRanking.map((st, idx) => (
                  <ListRow
                    key={st.id}
                    leading={
                      <IconTile tone={idx === 0 ? "blue" : "green"} rounded="full">
                        <UserCheck className="size-5" />
                      </IconTile>
                    }
                    title={st.name}
                    subtitle={st.role}
                    trailing={
                      <span className="font-display text-sm font-bold tabular-nums text-foreground">
                        {formatPhp(st.total)}
                      </span>
                    }
                  />
                ))}
              </GroupCard>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-foreground">Best times of day</h2>
          <GroupCard className="p-5">
            <span className="mb-4 block text-xs text-muted-foreground">{peakLabel}</span>
            <div className="grid grid-cols-7 items-end gap-2.5">
              {hourlyTraffic.map((slot) => (
                <div key={slot.hour} className="flex flex-col items-center gap-2">
                  <div className="flex h-36 w-full items-end">
                    <div
                      className={cn(
                        "w-full rounded-t-xl",
                        slot.count === 0
                          ? "bg-muted"
                          : slot.peak
                            ? "bg-[#E0A32E]"
                            : "bg-primary/80",
                      )}
                      style={{ height: `${slot.pct}%` }}
                    />
                  </div>
                  <span className="text-xs font-semibold text-muted-foreground">{slot.hour}</span>
                </div>
              ))}
            </div>
          </GroupCard>
        </div>
      </div>
    </PageStage>
  );
}
