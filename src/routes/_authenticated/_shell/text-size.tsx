import { createFileRoute } from "@tanstack/react-router";
import { Check, Moon, Sun, Type } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, ListRow, PageStage, PrimaryButton } from "@/components/shop-ui";
import { useTheme, type TextScale } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/text-size")({
  component: TextSizePage,
});

const SCALES: { id: TextScale; label: string; sampleTitle: string; sampleSub: string }[] = [
  { id: "normal", label: "Normal", sampleTitle: "16px", sampleSub: "Standard view" },
  { id: "large", label: "Large", sampleTitle: "18px", sampleSub: "Easier reading" },
  { id: "xl", label: "Extra large", sampleTitle: "20px", sampleSub: "Maximum clarity" },
];

function TextSizePage() {
  const { textScale, setTextScale, simpleMode, setSimpleMode, theme, toggle } = useTheme();

  return (
    <PageStage size="narrow">
      <BackHeader
        title="Text size"
        subtitle="Make the words bigger so they are easier to read."
        backTo="/settings"
      />

      <div className="flex flex-wrap gap-2">
        {SCALES.map((s) => {
          const active = textScale === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setTextScale(s.id);
                toast.success(`Text size set to ${s.label}`);
              }}
              className={cn(
                "inline-flex h-11 items-center gap-2 rounded-[22px] px-5 text-sm font-bold transition",
                active
                  ? "bg-pill-active text-pill-active-foreground shadow-sm"
                  : "border border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {active && <Check className="size-4" />}
              {s.label}
            </button>
          );
        })}
      </div>

      <GroupCard className="space-y-1.5 p-5">
        <span className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Preview
        </span>
        <span className="block font-display text-2xl font-extrabold text-foreground">
          Sample Shop Item
        </span>
        <span className="block text-base font-semibold text-muted-foreground">
          ₱120.00 · 24 left
        </span>
      </GroupCard>

      <GroupCard>
        <ListRow
          onClick={() => {
            const next = !simpleMode;
            setSimpleMode(next);
            toast.success(next ? "Simple mode turned on" : "Simple mode turned off");
          }}
          leading={
            <span className="grid size-11 place-items-center rounded-[10px] bg-secondary text-secondary-foreground">
              <Type className="size-5" />
            </span>
          }
          title="Simple mode"
          subtitle="Fewer buttons. Only selling, stock, and money."
          trailing={
            <span
              className={cn(
                "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition",
                simpleMode ? "bg-primary" : "bg-muted-foreground/40",
              )}
            >
              <span
                className={cn(
                  "size-6 rounded-full bg-white shadow-xs transition-transform",
                  simpleMode ? "translate-x-5" : "translate-x-0",
                )}
              />
            </span>
          }
        />

        <ListRow
          onClick={toggle}
          leading={
            <span className="grid size-11 place-items-center rounded-[10px] bg-warning/15 text-warning">
              {theme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
            </span>
          }
          title="Theme"
          subtitle={theme === "dark" ? "Dark mode" : "Light mode"}
          trailing={
            <span className="text-xs font-extrabold text-primary dark:text-blue-300">Switch</span>
          }
        />
      </GroupCard>

      <PrimaryButton onClick={() => toast.success("Display preferences saved!")}>
        Save preferences
      </PrimaryButton>
    </PageStage>
  );
}
