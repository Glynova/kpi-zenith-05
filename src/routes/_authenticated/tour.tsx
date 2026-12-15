import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ShoppingCart, Package, Receipt } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { PrimaryButton } from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/tour")({
  component: TourPage,
});

const SLIDES = [
  {
    icon: ShoppingCart,
    tone: "bg-secondary text-primary dark:text-blue-300",
    title: "Sell in three taps",
    body: "Pick an item, tap Charge, and accept cash, QR Ph, card, or pay later—even offline.",
    cta: "Next",
  },
  {
    icon: Package,
    tone: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    title: "Know what is left",
    body: "Every sale updates stock automatically and alerts you before best sellers run out.",
    cta: "Next",
  },
  {
    icon: Receipt,
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    title: "Always ready for tax",
    body: "Close the day in one tap, log Senior & PWD discounts, and export monthly tax totals.",
    cta: "Go to my shop",
  },
];

function TourPage() {
  const navigate = useNavigate();
  const { saveShopSettings } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [idx, setIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const slide = SLIDES[idx];
  const Icon = slide.icon;

  async function finishTour() {
    setSaving(true);
    try {
      if (!isReadOnly) {
        await saveShopSettings({ tourCompleted: true }).catch(() => {});
      }
    } finally {
      setSaving(false);
      navigate({ to: "/dashboard" });
    }
  }

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col justify-between overflow-x-clip bg-background px-5 py-7 sm:px-8 sm:py-10">
      <div className="mx-auto flex w-full max-w-[460px] items-center justify-between">
        <BrandIdentity />
        <button
          type="button"
          disabled={saving}
          onClick={finishTour}
          className="text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Skip
        </button>
      </div>

      <div className="mx-auto w-full max-w-[460px] rounded-[30px] bg-card p-7 text-center shadow-sm ring-1 ring-border sm:p-8">
        <div className={cn("mx-auto grid size-20 place-items-center rounded-3xl", slide.tone)}>
          <Icon className="size-10" />
        </div>
        <h1 className="shop-title-fluid mt-6 break-words font-display font-bold text-foreground">
          {slide.title}
        </h1>
        <p className="shop-body-fluid mt-3 leading-relaxed text-muted-foreground">{slide.body}</p>

        <div className="mt-8 flex justify-center gap-2">
          {SLIDES.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Slide ${i + 1}`}
              onClick={() => setIdx(i)}
              className={cn(
                "h-2.5 rounded-full transition-all",
                i === idx ? "w-7 bg-primary" : "w-2.5 bg-border",
              )}
            />
          ))}
        </div>

        <div className="mt-7">
          <PrimaryButton
            disabled={saving}
            onClick={() => {
              if (idx < SLIDES.length - 1) {
                setIdx((v) => v + 1);
              } else {
                void finishTour();
              }
            }}
          >
            {saving ? "Opening..." : slide.cta}
          </PrimaryButton>
        </div>
      </div>

      <div className="h-6" />
    </div>
  );
}
