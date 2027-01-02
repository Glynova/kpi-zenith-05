import { createFileRoute } from "@tanstack/react-router";
import { Check, Type } from "lucide-react";

import { BackHeader, GroupCard, PageStage } from "@/components/shop-ui";
import { Switch } from "@/components/ui/switch";
import { useTheme, type TextScale } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/text-size")({
  component: TextSizePage,
});

const SCALES: { id: TextScale; label: string; sample: string }[] = [
  { id: "normal", label: "Standard (16px)", sample: "Default crisp ledger density" },
  { id: "large", label: "Large (18px)", sample: "Easier reading at the register" },
  { id: "xl", label: "Extra Large (20px)", sample: "Maximum legibility on tablets" },
];

function TextSizePage() {
  const { textScale, setTextScale, simpleMode, setSimpleMode } = useTheme();

  return (
    <PageStage size="narrow">
      <BackHeader title="Text size & Display" backTo="/more" />

      <GroupCard className="divide-y divide-border">
        {SCALES.map((item) => {
          const active = textScale === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTextScale(item.id)}
              className={cn(
                "flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40",
                active && "bg-primary/5",
              )}
            >
              <div className="flex items-center gap-3">
                <Type className="size-4 text-primary" />
                <div>
                  <p className="text-sm font-semibold text-foreground">{item.label}</p>
                  <p className="text-xs text-muted-foreground">{item.sample}</p>
                </div>
              </div>
              {active && <Check className="size-4 text-primary" />}
            </button>
          );
        })}
      </GroupCard>

      <GroupCard className="flex items-center justify-between gap-4 p-4">
        <div>
          <p className="text-sm font-semibold text-foreground">Simple navigation mode</p>
          <p className="text-xs text-muted-foreground">
            Show only Home, Stock, Sell, Money, and More in the bottom bar.
          </p>
        </div>
        <Switch checked={simpleMode} onCheckedChange={setSimpleMode} />
      </GroupCard>
    </PageStage>
  );
}
