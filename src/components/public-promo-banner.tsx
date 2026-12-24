import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Copy, Tag, X } from "lucide-react";

import { useOnlineStatus } from "@/lib/pwa";
import { getPublicHeaderPromo } from "@/lib/platform-admin.functions";
import { formatPromoBannerDiscount, type PublicHeaderPromo } from "@/lib/promo-banner";
import { isSupabaseConfigured } from "@/lib/shop-store";

const BANNER_DISMISSED_STORAGE_KEY = "daraven_header_banner_dismissed";

export type PublicPromoBannerProps = {
  /** Action destination on the landing page (#pricing) vs pricing page (/pricing or /auth) */
  mode?: "landing" | "pricing";
  /** Optional handler invoked when user clicks the promo CTA on /pricing */
  onUsePromo?: (code: string) => void;
};

export function PublicPromoBanner({ mode = "landing", onUsePromo }: PublicPromoBannerProps) {
  const isOnline = useOnlineStatus();
  const configured = isSupabaseConfigured();
  const [copiedCode, setCopiedCode] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const headerPromoQuery = useQuery({
    queryKey: ["public-header-promo"],
    queryFn: () => getPublicHeaderPromo(),
    staleTime: 60_000,
    enabled: configured && isOnline,
  });

  const headerPromo: PublicHeaderPromo | null = headerPromoQuery.data ?? null;
  const activeKey = headerPromo ? `promo:${headerPromo.code}` : "trial";

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(BANNER_DISMISSED_STORAGE_KEY);
      if (saved) setDismissedKey(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  if (dismissedKey === activeKey) {
    return null;
  }

  function handleDismiss() {
    setDismissedKey(activeKey);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_STORAGE_KEY, activeKey);
    } catch {
      // ignore storage errors
    }
  }

  async function handleCopyPromoCode(promoCode: string) {
    try {
      await navigator.clipboard.writeText(promoCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div
      role="region"
      aria-label={headerPromo ? "Active promotion" : "Free trial announcement"}
      className="border-b border-blue-500/25 bg-[#0B1B4B] text-white"
    >
      <div className="relative mx-auto flex min-h-10 max-w-[1180px] flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-1.5 pr-12 text-center text-sm font-medium sm:px-7 sm:pr-12">
        {headerPromo ? (
          <>
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-bold tabular-nums text-[#F5C15C]">
              <Tag className="size-3.5 shrink-0" />
              {formatPromoBannerDiscount(headerPromo)}
            </span>
            {headerPromo.description && (
              <span className="text-white/90">{headerPromo.description}</span>
            )}
            <button
              type="button"
              onClick={() => void handleCopyPromoCode(headerPromo.code)}
              className="inline-flex min-h-[28px] shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-white/25 bg-white/10 px-2.5 py-0.5 font-mono text-sm font-bold tracking-wide text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C15C]"
              title="Copy promo code"
            >
              {headerPromo.code}
              {copiedCode ? (
                <Check className="size-3 text-emerald-300" />
              ) : (
                <Copy className="size-3 text-white/80" />
              )}
            </button>
            {headerPromo.endsAt && (
              <span className="hidden whitespace-nowrap text-white/75 tabular-nums sm:inline">
                Ends{" "}
                {new Date(headerPromo.endsAt).toLocaleDateString("en-PH", {
                  month: "short",
                  day: "numeric",
                })}
              </span>
            )}
            {mode === "pricing" && onUsePromo ? (
              <button
                type="button"
                onClick={() => {
                  void handleCopyPromoCode(headerPromo.code);
                  onUsePromo(headerPromo.code);
                }}
                className="shrink-0 cursor-pointer whitespace-nowrap font-semibold text-[#F5C15C] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C15C]"
              >
                Apply code
              </button>
            ) : (
              <a
                href="#pricing"
                className="shrink-0 whitespace-nowrap font-semibold text-[#F5C15C] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C15C]"
              >
                See pricing
              </a>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-bold text-[#F5C15C]">
              <Tag className="size-3.5 shrink-0" />
              14-day free trial
            </span>
            <span className="hidden text-white/90 sm:inline">
              Full POS, inventory, accounting &amp; supplier access with no commitment
            </span>
            <span className="hidden text-white/85 min-[440px]:inline sm:hidden">
              All 24 tools included
            </span>
            {mode === "pricing" ? (
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="shrink-0 whitespace-nowrap font-semibold text-[#F5C15C] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C15C]"
              >
                Start free trial
              </Link>
            ) : (
              <a
                href="#pricing"
                className="shrink-0 whitespace-nowrap font-semibold text-[#F5C15C] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C15C]"
              >
                Start free trial
              </a>
            )}
          </>
        )}

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss announcement banner"
          className="absolute right-0.5 top-1/2 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:right-2 sm:size-9"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
