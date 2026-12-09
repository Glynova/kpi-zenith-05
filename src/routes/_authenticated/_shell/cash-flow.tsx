import { createFileRoute } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/cash-flow")({
  component: CashFlowPage,
});

function CashFlowPage() {
  const { state, loading, formatPhp } = useShopStore();

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Cash flow" backTo="/money" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const totalIn = state.sales
    .filter((s) => s.status !== "Refunded")
    .reduce((sum, s) => sum + s.total, 0);
  const totalOut = state.expenses.reduce((sum, e) => sum + e.amount, 0);
  const net = totalIn - totalOut;

  const entries = [
    ...state.sales
      .filter((s) => s.status !== "Refunded")
      .slice(0, 15)
      .map((s) => ({
        id: s.id,
        in: true,
        title: `Sale ${s.receiptNo} (${s.method})`,
        subtitle: `${s.customerName} · ${s.timeLabel}`,
        amount: s.total,
      })),
    ...state.expenses.slice(0, 15).map((e) => ({
      id: e.id,
      in: false,
      title: e.title,
      subtitle: `${e.category} · ${e.date}`,
      amount: e.amount,
    })),
  ];

  return (
    <PageStage size="balanced">
      <BackHeader title="Cash flow" subtitle="Money coming in and going out." backTo="/money" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <GroupCard className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">In</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
            {formatPhp(totalIn)}
          </p>
        </GroupCard>
        <GroupCard className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-destructive">Out</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
            {formatPhp(totalOut)}
          </p>
        </GroupCard>
        <div className="shop-navy-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-white/75">Left over</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#E0A32E]">
            {formatPhp(net)}
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No cash activity yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Completed sales and shop expenses appear here automatically.
          </p>
        </GroupCard>
      ) : (
        <GroupCard>
          {entries.map((entry) => (
            <ListRow
              key={entry.id}
              leading={
                <IconTile tone={entry.in ? "green" : "red"}>
                  {entry.in ? (
                    <ArrowDownLeft className="size-5" />
                  ) : (
                    <ArrowUpRight className="size-5" />
                  )}
                </IconTile>
              }
              title={entry.title}
              subtitle={entry.subtitle}
              trailing={
                <span
                  className={
                    entry.in
                      ? "font-display text-[15px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
                      : "font-display text-[15px] font-bold tabular-nums text-destructive"
                  }
                >
                  {entry.in ? "+" : "-"}
                  {formatPhp(entry.amount)}
                </span>
              }
            />
          ))}
        </GroupCard>
      )}
    </PageStage>
  );
}
