import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Clock, PauseCircle, ShoppingCart, UtensilsCrossed, Wallet, Unlock } from "lucide-react";

import { CashInOutDialog, OpenRegisterDialog } from "@/components/cash-drawer-dialog";
import { BackHeader, PrimaryButton, ShopLoadingState, ShopLogoBadge } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/cashier-home")({
  component: CashierHomePage,
});

function CashierHomePage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openRegisterOpen, setOpenRegisterOpen] = useState(false);
  const [cashDrawerOpen, setCashDrawerOpen] = useState(false);

  if (loading) {
    return (
      <div className="py-10">
        <ShopLoadingState label="Loading counter view..." />
      </div>
    );
  }

  const firstName = state.userName.split(" ")[0] || state.userEmail.split("@")[0] || "Cashier";
  const isCashier = state.businessRole === "cashier";
  const busyTables = state.tables.filter((t) => t.status !== "Free").length;
  const expectedCash = state.openingCash + state.cashAddedToday - state.cashRemovedToday;
  const activeStaff =
    (state.activePosCashier?.employeeId
      ? state.staff.find((s) => s.id === state.activePosCashier?.employeeId)
      : undefined) ??
    state.staff.find((s) => s.email.trim().toLowerCase() === state.userEmail.trim().toLowerCase());

  const tiles = [
    {
      label: "Held orders",
      sub: `${state.heldOrders.length} waiting`,
      icon: PauseCircle,
      tone: "bg-secondary text-secondary-foreground",
      onClick: () => navigate({ to: "/pos" }),
    },
    {
      label: "Time clock",
      sub: activeStaff?.status === "On shift" ? "Currently on shift" : "ID & shift time-in",
      icon: Clock,
      tone: "bg-success/12 text-success",
      onClick: () => navigate({ to: "/time-clock" }),
    },
    {
      label: "Tables",
      sub: state.tables.length > 0 ? `${busyTables} busy` : "No tables yet",
      icon: UtensilsCrossed,
      tone: "bg-warning/15 text-warning",
      onClick: () => navigate({ to: "/tables" }),
    },
    {
      label: state.cashDrawerOpen ? "Cash in / out" : "Open drawer",
      sub: state.cashDrawerOpen ? `Drawer · ${formatPhp(expectedCash)}` : "Start shift cash",
      icon: state.cashDrawerOpen ? Wallet : Unlock,
      tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
      onClick: () => {
        if (state.cashDrawerOpen) {
          setCashDrawerOpen(true);
        } else {
          setOpenRegisterOpen(true);
        }
      },
    },
  ];

  return (
    <div className="mx-auto max-w-[660px] space-y-5">
      {isCashier ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-extrabold tracking-tight text-foreground">
              Cashier home
            </h1>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">
              {firstName} · {state.shopName || "My Shop"}
            </p>
          </div>
          <ShopLogoBadge
            logoUrl={state.businessLogoUrl}
            name={state.shopName || "My Shop"}
            size="md"
          />
        </div>
      ) : (
        <BackHeader
          title={state.shopName || "My Shop"}
          backTo="/dashboard"
          right={
            <ShopLogoBadge
              logoUrl={state.businessLogoUrl}
              name={state.shopName || "My Shop"}
              size="md"
            />
          }
        />
      )}

      <ReadOnlyUpgradeNotice actionLabel="open the register or record cash movements" />

      <div className="shop-navy-card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <dl>
          <dt className="text-xs font-semibold text-white/75">
            {state.cashDrawerOpen ? "Drawer open for shift" : "Register drawer closed"}
          </dt>
          <dd className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums">
            {state.cashDrawerOpen ? `Opening ${formatPhp(state.openingCash)}` : "Ready to open day"}
          </dd>
        </dl>
        {!state.cashDrawerOpen && (
          <button
            type="button"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenRegisterOpen(true)}
            className="inline-flex h-11 cursor-pointer items-center rounded-[10px] bg-gold px-4 font-display text-sm font-extrabold text-gold-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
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
          const tileDisabled =
            isReadOnly && (t.label === "Open drawer" || t.label === "Cash in / out");
          return (
            <button
              key={t.label}
              type="button"
              disabled={tileDisabled}
              title={tileDisabled ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={t.onClick}
              className="shop-card-interactive flex flex-col items-start gap-3 p-4 text-left disabled:cursor-not-allowed disabled:opacity-50 sm:p-5"
            >
              <span className={cn("grid size-11 place-items-center rounded-[14px]", t.tone)}>
                <Icon className="size-5" />
              </span>
              <div>
                <span className="block font-display text-base font-extrabold text-foreground">
                  {t.label}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                  {t.sub}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <OpenRegisterDialog open={openRegisterOpen} onOpenChange={setOpenRegisterOpen} />
      <CashInOutDialog open={cashDrawerOpen} onOpenChange={setCashDrawerOpen} />
    </div>
  );
}
