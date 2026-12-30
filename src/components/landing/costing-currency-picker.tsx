import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Search, X } from "lucide-react";

import { POPULAR_COSTING_CURRENCY_CODES } from "@/lib/business-costing";
import { getAllCurrencyOptions, type CurrencyCatalogEntry } from "@/lib/locale-catalog";

type PickerSurface = "public" | "workspace";

type PickerTheme = {
  trigger: string;
  sheet: string;
  divider: string;
  text: string;
  muted: string;
  input: string;
  rowHover: string;
  rowActive: string;
  check: string;
  handle: string;
  closeBtn: string;
};

function pickerTheme(surface: PickerSurface): PickerTheme {
  if (surface === "workspace") {
    return {
      trigger:
        "border border-border bg-background text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
      sheet: "border border-border bg-card text-card-foreground shadow-2xl",
      divider: "border-border",
      text: "text-foreground",
      muted: "text-muted-foreground",
      input:
        "border border-border bg-background text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20",
      rowHover: "hover:bg-muted/60",
      rowActive: "bg-primary/10 text-foreground",
      check: "text-primary",
      handle: "bg-muted-foreground/30",
      closeBtn: "text-muted-foreground hover:bg-muted hover:text-foreground",
    };
  }

  return {
    trigger:
      "border border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-text)] hover:border-[var(--dl-sky)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dl-sky)]",
    sheet: "border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] shadow-2xl",
    divider: "border-[var(--dl-line)]",
    text: "text-[var(--dl-text)]",
    muted: "text-[var(--dl-mute)]",
    input:
      "border border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-text)] placeholder:text-[var(--dl-mute)] focus:border-[var(--dl-sky)] focus:outline-none focus:ring-2 focus:ring-[var(--dl-sky)]/20",
    rowHover: "hover:bg-[var(--dl-bg-alt)]",
    rowActive: "bg-[var(--dl-blue)]/10 text-[var(--dl-text)]",
    check: "text-[var(--dl-sky)]",
    handle: "bg-[var(--dl-line)]",
    closeBtn: "text-[var(--dl-mute)] hover:bg-[var(--dl-bg-alt)] hover:text-[var(--dl-text)]",
  };
}

const POPULAR_SET = new Set(POPULAR_COSTING_CURRENCY_CODES);

function matchesQuery(entry: CurrencyCatalogEntry, query: string): boolean {
  if (!query) return true;
  return (
    entry.code.toLowerCase().includes(query) ||
    entry.name.toLowerCase().includes(query) ||
    entry.symbol.toLowerCase().includes(query)
  );
}

export function CostingCurrencyPicker({
  id,
  value,
  onChange,
  surface = "public",
}: {
  id: string;
  value: string;
  onChange: (code: string) => void;
  surface?: PickerSurface;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const theme = pickerTheme(surface);

  const allCurrencies = useMemo(() => getAllCurrencyOptions(), []);
  const selected = useMemo(
    () =>
      allCurrencies.find((c) => c.code === value.toUpperCase()) ?? {
        code: value.toUpperCase() || "USD",
        name: value.toUpperCase() || "US Dollar",
        symbol: value.toUpperCase() || "$",
        label: value.toUpperCase() || "USD",
      },
    [allCurrencies, value],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const { popularMatches, otherMatches } = useMemo(() => {
    const popularOrder = new Map(
      POPULAR_COSTING_CURRENCY_CODES.map((code, idx) => [code, idx] as const),
    );
    const popular: CurrencyCatalogEntry[] = [];
    const others: CurrencyCatalogEntry[] = [];

    for (const entry of allCurrencies) {
      if (!matchesQuery(entry, normalizedQuery)) continue;
      if (POPULAR_SET.has(entry.code)) {
        popular.push(entry);
      } else {
        others.push(entry);
      }
    }

    popular.sort((a, b) => (popularOrder.get(a.code) ?? 99) - (popularOrder.get(b.code) ?? 99));
    return { popularMatches: popular, otherMatches: others };
  }, [allCurrencies, normalizedQuery]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = window.requestAnimationFrame(() => searchRef.current?.focus());

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setQuery("");
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleClose() {
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  }

  function handleSelect(code: string) {
    onChange(code);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  }

  const totalMatches = popularMatches.length + otherMatches.length;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-bold transition-colors ${theme.trigger}`}
      >
        <span className="flex items-center gap-2">
          <Globe className={`size-4 shrink-0 ${theme.muted}`} aria-hidden="true" />
          <span>{selected.code}</span>
          {selected.symbol !== selected.code && (
            <span className={`font-medium ${theme.muted}`}>{selected.symbol}</span>
          )}
        </span>
        <ChevronDown className={`size-4 shrink-0 ${theme.muted}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${id}-dialog-title`}
        >
          <button
            type="button"
            aria-label="Close currency picker"
            onClick={handleClose}
            className="fixed inset-0 cursor-default bg-black/50 backdrop-blur-[2px]"
          />

          <div
            className={`relative z-10 flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl md:max-h-[75dvh] md:max-w-md md:rounded-2xl ${theme.sheet}`}
          >
            {/* Mobile grab handle */}
            <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
              <div className={`h-1.5 w-10 rounded-full ${theme.handle}`} />
            </div>

            <div
              className={`flex items-center justify-between gap-3 border-b px-5 pb-3 pt-3 md:pt-4 ${theme.divider}`}
            >
              <div>
                <h3 id={`${id}-dialog-title`} className={`m-0 text-base font-bold ${theme.text}`}>
                  Choose currency
                </h3>
                <p className={`m-0 text-sm ${theme.muted}`}>
                  Search by name, code, or symbol across {allCurrencies.length} currencies
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={handleClose}
                className={`flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl transition-colors ${theme.closeBtn}`}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className={`border-b px-5 py-3 ${theme.divider}`}>
              <div className="relative flex items-center">
                <Search
                  className={`pointer-events-none absolute left-3.5 size-4 ${theme.muted}`}
                  aria-hidden="true"
                />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search peso, USD, yen, €, dirham..."
                  aria-label="Search currency"
                  className={`min-h-[46px] w-full rounded-xl pl-10 pr-10 text-base ${theme.input}`}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                    className={`absolute right-1.5 flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-lg ${theme.closeBtn}`}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {totalMatches === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className={`m-0 text-sm font-bold ${theme.text}`}>No matching currency</p>
                  <p className={`m-0 mt-1 text-sm font-medium ${theme.muted}`}>
                    Try typing a 3-letter code like PHP, USD, EUR, JPY, or AED.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {popularMatches.length > 0 && (
                    <div>
                      <p className={`m-0 px-3 pb-1.5 pt-1 text-sm font-bold ${theme.muted}`}>
                        Popular currencies
                      </p>
                      <div className="space-y-0.5">
                        {popularMatches.map((entry) => {
                          const active = entry.code === selected.code;
                          return (
                            <CurrencyOptionRow
                              key={entry.code}
                              entry={entry}
                              active={active}
                              onSelect={handleSelect}
                              theme={theme}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {otherMatches.length > 0 && (
                    <div>
                      <p className={`m-0 px-3 pb-1.5 pt-1 text-sm font-bold ${theme.muted}`}>
                        All world currencies
                      </p>
                      <div className="space-y-0.5">
                        {otherMatches.map((entry) => {
                          const active = entry.code === selected.code;
                          return (
                            <CurrencyOptionRow
                              key={entry.code}
                              entry={entry}
                              active={active}
                              onSelect={handleSelect}
                              theme={theme}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function CurrencyOptionRow({
  entry,
  active,
  onSelect,
  theme,
}: {
  entry: CurrencyCatalogEntry;
  active: boolean;
  onSelect: (code: string) => void;
  theme: PickerTheme;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(entry.code)}
      aria-selected={active}
      className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
        active ? theme.rowActive : theme.rowHover
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`inline-flex w-12 shrink-0 items-center justify-center text-sm font-bold tabular-nums ${theme.text}`}
        >
          {entry.code}
        </span>
        <div className="min-w-0">
          <div className={`truncate text-sm font-bold ${theme.text}`}>{entry.name}</div>
          {entry.symbol !== entry.code && (
            <div className={`text-sm font-medium ${theme.muted}`}>Symbol: {entry.symbol}</div>
          )}
        </div>
      </div>
      {active ? (
        <Check className={`size-4 shrink-0 ${theme.check}`} aria-hidden="true" />
      ) : (
        <span className={`shrink-0 text-sm font-bold ${theme.muted}`}>
          {entry.symbol !== entry.code ? entry.symbol : ""}
        </span>
      )}
    </button>
  );
}
