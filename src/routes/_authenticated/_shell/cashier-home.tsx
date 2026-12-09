import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PauseCircle, Package, ShoppingCart, UtensilsCrossed, Wallet, Unlock } from "lucide-react";

import { BackHeader, PrimaryButton, ShopLoadingState, ShopLogoBadge } from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/cashier-home")({
  component: CashierHomePage,
});

function CashierHomePage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();

  if (loading) {
    return (
      <div className="py-10">
        <ShopLoadingState label="Loading counter view..." />
      </div>
    );
  }

  const firstName = state.userName.split(" ")[0] || state.userEmail.split("@")[0] || "Cashier";
  const busyTables = state.tables.filter((t) => t.status !== "Free").length;
  const expectedCash = state.openingCash + state.cashAddedToday - state.cashRemovedToday;

  const tiles = [
    {
      label: "Held orders",
      sub: `${state.heldOrders.length} waiting`,
      icon: PauseCircle,
      tone: "bg-[#E8EEFF] text-[#2A57F5] dark:bg-[#1B2A5E] dark:text-[#8EA8FF]",
      to: "/pos",
    },
    {
      label: "Check stock",
      sub: `${state.items.length} items`,
      icon: Package,
      tone: "bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]",
      to: "/stock",
    },
    {
      label: "Tables",
      sub: state.tables.length > 0 ? `${busyTables} busy` : "No tables yet",
      icon: UtensilsCrossed,
      tone: "bg-[#FFF4DA] text-[#9A5A00] dark:bg-[#3A2C10] dark:text-[#F0B456]",
      to: "/tables",
    },
    {
      label: state.cashDrawerOpen ? "Cash in / out" : "Open drawer",
      sub: state.cashDrawerOpen ? `Drawer · ${formatPhp(expectedCash)}` : "Start shift cash",
      icon: state.cashDrawerOpen ? Wallet : Unlock,
      tone: "bg-[#EFEAFF] text-[#5B35D5] dark:bg-[#261D4A] dark:text-[#B49EFF]",
      to: state.cashDrawerOpen ? "/cash-drawer" : "/open-day",
    },
  ];

  return (
    <div className="mx-auto max-w-[660px] space-y-5">
      <BackHeader
        title={state.shopName || "My Shop"}
        subtitle={`Hi ${firstName} · Counter mode`}
        backTo="/dashboard"
        right={
          <ShopLogoBadge
            logoUrl={state.businessLogoUrl}
            name={state.shopName || "My Shop"}
            size="md"
          />
        }
      />

      <div className="shop-navy-card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <div>
          <p className="text-xs font-semibold text-white/75">
            {state.cashDrawerOpen ? "Drawer open for shift" : "Register drawer closed"}
          </p>
          <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums">
            {state.cashDrawerOpen ? `Opening ${formatPhp(state.openingCash)}` : "Ready to open day"}
          </p>
        </div>
        {!state.cashDrawerOpen && (
          <button
            type="button"
            onClick={() => navigate({ to: "/open-day" as never })}
            className="inline-flex h-11 items-center rounded-[14px] bg-[#E3B055] px-4 font-display text-sm font-extrabold text-[#08122F] hover:opacity-95"
          >
            Open day
          </button>
        )}
      </div>

      <PrimaryButton
        onClick={() => navigate({ to: "/pos" })}
        className="min-h-18 text-lg sm:text-xl"
      >
        <ShoppingCart className="size-6" />
        Start selling
      </PrimaryButton>

      <div className="grid grid-cols-2 gap-3">
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => navigate({ to: t.to as never })}
              className="shop-card-interactive flex flex-col items-start gap-3 p-4 text-left sm:p-5"
            >
              <span className={cn("grid size-11 place-items-center rounded-[14px]", t.tone)}>
                <Icon className="size-5" />
              </span>
              <div>
                <p className="font-display text-base font-extrabold text-foreground">{t.label}</p>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">{t.sub}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
