import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type {
  CashProjectionPoint,
  CashProjectionResult,
  FinanceCard,
  RecurringCashItem,
  RecurringFrequency,
} from "@/lib/money-projection";
import { cn } from "@/lib/utils";

const FREQ_LABELS: Record<RecurringFrequency, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
};

export function CashProjectionPanel({
  projection,
  horizonDays,
  onChangeHorizon,
  scopeLabel,
  formatMoney,
}: {
  projection: CashProjectionResult;
  horizonDays: 30 | 60 | 90;
  onChangeHorizon: (days: 30 | 60 | 90) => void;
  scopeLabel: string;
  formatMoney: (amount: number) => string;
}) {
  const isPositive = projection.netChange >= 0;
  const strokeColor = isPositive ? "hsl(152 62% 45%)" : "hsl(0 72% 58%)";
  const tickInterval = horizonDays === 30 ? 4 : horizonDays === 60 ? 9 : 14;

  return (
    <section
      aria-label="Cash projection"
      className="rounded-2xl bg-card p-4 shadow-[var(--shadow-card)] ring-1 ring-border/70 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[17px] font-bold text-foreground">Cash projection</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {scopeLabel} · Sales run-rate, expenses, unpaid bills &amp; recurring items
          </p>
        </div>

        <div
          role="group"
          aria-label="Projection horizon"
          className="inline-flex items-center gap-1 rounded-lg bg-muted p-1"
        >
          {([30, 60, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onChangeHorizon(days)}
              aria-pressed={horizonDays === days}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition",
                horizonDays === days
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {days}d
            </button>
          ))}
        </div>
      </div>

      {/* Summary strip */}
      <div className="mt-4 grid grid-cols-2 gap-3 border-b border-border/70 pb-4 sm:grid-cols-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Starting cash</p>
          <p className="mt-0.5 truncate font-display text-base font-bold tabular-nums text-foreground sm:text-lg">
            {formatMoney(projection.startingBalance)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Projected in</p>
          <p className="mt-0.5 truncate font-display text-base font-bold tabular-nums text-success sm:text-lg">
            +{formatMoney(projection.projectedInflow)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Projected out</p>
          <p className="mt-0.5 truncate font-display text-base font-bold tabular-nums text-destructive sm:text-lg">
            -{formatMoney(projection.projectedOutflow)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Day {horizonDays} balance</p>
          <p
            className={cn(
              "mt-0.5 truncate font-display text-base font-bold tabular-nums sm:text-lg",
              isPositive ? "text-foreground" : "text-destructive",
            )}
          >
            {formatMoney(projection.endingBalance)}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="mt-4 h-[230px] w-full sm:h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={projection.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="cashProjectionFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="label"
              interval={tickInterval}
              tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              width={56}
              tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) =>
                Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${v}`
              }
            />
            {projection.lowestBalance < 0 && (
              <ReferenceLine y={0} stroke="hsl(0 72% 58%)" strokeDasharray="4 4" />
            )}
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as CashProjectionPoint;
                return (
                  <div className="min-w-[190px] rounded-xl border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg">
                    <p className="font-semibold text-foreground">{pt.label}</p>
                    <p className="mt-1 font-display text-sm font-bold tabular-nums text-foreground">
                      {formatMoney(pt.balance)}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] tabular-nums text-muted-foreground">
                      <span>Cum. in: +{formatMoney(pt.cumulativeInflow)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[11px] tabular-nums text-muted-foreground">
                      <span>Cum. out: -{formatMoney(pt.cumulativeOutflow)}</span>
                    </div>
                    {pt.events.length > 0 && (
                      <div className="mt-2 border-t border-border/70 pt-1.5 text-[11px] text-foreground">
                        {pt.events.slice(0, 3).map((ev) => (
                          <p key={ev} className="truncate">
                            · {ev}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="balance"
              stroke={strokeColor}
              strokeWidth={2.25}
              fill="url(#cashProjectionFill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">
        Based on 30-day average: +{formatMoney(projection.dailySalesRunRate)}/day sales · -
        {formatMoney(projection.dailyExpenseRunRate)}/day expenses
      </p>
    </section>
  );
}

export function RecurringBillsPanel({
  items,
  cards,
  onSave,
  onToggle,
  onDelete,
  formatMoney,
  readOnly = false,
}: {
  items: RecurringCashItem[];
  cards: FinanceCard[];
  onSave: (item: RecurringCashItem) => void;
  onToggle: (id: string, active: boolean) => void;
  onDelete: (id: string) => void;
  formatMoney: (amount: number) => string;
  readOnly?: boolean;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringCashItem | null>(null);

  function openNew() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(item: RecurringCashItem) {
    setEditing(item);
    setDialogOpen(true);
  }

  return (
    <section
      aria-label="Recurring bills and scheduled cash"
      className="rounded-2xl bg-card p-4 shadow-[var(--shadow-card)] ring-1 ring-border/70 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[17px] font-bold text-foreground">Recurring bills</h2>
          <p className="text-xs text-muted-foreground">
            Scheduled inflows &amp; outflows included in your forecast.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={openNew}
          disabled={readOnly}
          title={readOnly ? "Renew in Billing to add recurring items" : undefined}
          className="h-9 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-semibold"
        >
          <Plus className="size-3.5" />
          Add
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-border/80 bg-muted/25 px-4 py-6 text-center">
          <p className="text-sm font-medium text-foreground">No recurring items yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Add rent, payroll, internet, or retainers to tighten your 30 / 60 / 90-day forecast.
          </p>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border/70">
          {items.map((item) => {
            const cardName =
              item.cardId === "all"
                ? "All accounts"
                : (cards.find((c) => c.id === item.cardId)?.name ?? "Account");
            return (
              <li
                key={item.id}
                className={cn(
                  "flex items-center justify-between gap-3 py-3 transition-opacity",
                  !item.active && "opacity-55",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {FREQ_LABELS[item.frequency]} · Next {item.nextDueDate} · {cardName}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      "text-sm font-bold tabular-nums",
                      item.direction === "inflow" ? "text-success" : "text-destructive",
                    )}
                  >
                    {item.direction === "inflow" ? "+" : "-"}
                    {formatMoney(item.amount)}
                  </span>
                  <Switch
                    checked={item.active}
                    disabled={readOnly}
                    onCheckedChange={(checked) => onToggle(item.id, checked)}
                    aria-label={`Toggle ${item.title}`}
                  />
                  <button
                    type="button"
                    disabled={readOnly}
                    title={readOnly ? "Renew in Billing to edit recurring items" : undefined}
                    onClick={() => openEdit(item)}
                    aria-label={`Edit ${item.title}`}
                    className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <RecurringItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialItem={editing}
        cards={cards}
        onSave={onSave}
        onDelete={onDelete}
      />
    </section>
  );
}

function RecurringItemDialog({
  open,
  onOpenChange,
  initialItem,
  cards,
  onSave,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialItem: RecurringCashItem | null;
  cards: FinanceCard[];
  onSave: (item: RecurringCashItem) => void;
  onDelete: (id: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [direction, setDirection] = useState<"inflow" | "outflow">("outflow");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
  const [nextDueDate, setNextDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cardId, setCardId] = useState("all");

  useEffect(() => {
    if (!open) return;
    if (initialItem) {
      setTitle(initialItem.title);
      setDirection(initialItem.direction);
      setAmount(String(initialItem.amount));
      setFrequency(initialItem.frequency);
      setNextDueDate(initialItem.nextDueDate);
      setCardId(initialItem.cardId);
    } else {
      setTitle("");
      setDirection("outflow");
      setAmount("");
      setFrequency("monthly");
      setNextDueDate(new Date().toISOString().slice(0, 10));
      setCardId("all");
    }
  }, [open, initialItem]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const parsedAmt = Number(amount);
    if (!cleanTitle || !Number.isFinite(parsedAmt) || parsedAmt <= 0) return;
    onSave({
      id: initialItem?.id ?? `rec-${Date.now()}`,
      title: cleanTitle,
      direction,
      amount: parsedAmt,
      frequency,
      nextDueDate,
      cardId,
      active: initialItem?.active ?? true,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="font-display">
            {initialItem ? "Edit recurring item" : "Add recurring item"}
          </DialogTitle>
          <DialogDescription>
            Include predictable rent, payroll, utilities, or retainer income in your cash forecast.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rec-title">Name</Label>
            <Input
              id="rec-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Store rent, Payroll"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-direction">Type</Label>
              <select
                id="rec-direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value as "inflow" | "outflow")}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="outflow">Expense / bill</option>
                <option value="inflow">Income / retainer</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-amount">Amount</Label>
              <Input
                id="rec-amount"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-frequency">Frequency</Label>
              <select
                id="rec-frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-date">Next due date</Label>
              <Input
                id="rec-date"
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-card">Account</Label>
            <select
              id="rec-card"
              value={cardId}
              onChange={(e) => setCardId(e.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All accounts</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 pt-2 sm:justify-between">
            {initialItem ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onDelete(initialItem.id);
                  onOpenChange(false);
                }}
                className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-4" />
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit">{initialItem ? "Save" : "Add"}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
