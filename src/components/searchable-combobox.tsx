import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

import { cn } from "@/lib/utils";

export interface SearchableComboboxOption {
  value: string;
  label: string;
  sublabel?: string;
  leading?: string;
  trailing?: string;
  group?: string;
  searchText?: string;
}

interface SearchableComboboxProps {
  value: string;
  options: SearchableComboboxOption[];
  onSelect: (value: string) => void;
  filterFn?: (option: SearchableComboboxOption, query: string) => boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  sheetTitle?: string;
  emptyLabel?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  testId?: string;
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return isMobile;
}

function defaultFilter(option: SearchableComboboxOption, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (option.searchText) return option.searchText.includes(q);
  return [option.label, option.sublabel, option.value, option.trailing]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(q);
}

export function SearchableCombobox({
  value,
  options,
  onSelect,
  filterFn = defaultFilter,
  placeholder = "Select an option",
  searchPlaceholder = "Search...",
  sheetTitle = "Select",
  emptyLabel = "No matches found.",
  disabled = false,
  ariaLabel,
  className,
  testId,
}: SearchableComboboxProps) {
  const isMobile = useIsMobileViewport();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim();
    if (!q) return options;
    return options.filter((opt) => filterFn(opt, q));
  }, [options, deferredQuery, filterFn]);

  // Reset search and active index on open/close
  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }
    const idx = filtered.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
    // Intentionally only run when `open` toggles
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Clamp active index when filter results shrink
  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, activeIndex]);

  // Lock body scroll when mobile bottom sheet is open
  useEffect(() => {
    if (!open || !isMobile || typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, isMobile]);

  // Dismiss desktop popover on outside click
  useEffect(() => {
    if (!open || isMobile) return;
    function handleOutsideClick(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open, isMobile]);

  // Global Escape listener while open
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  // Scroll highlighted option into view during keyboard navigation
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function commitSelection(nextValue: string) {
    onSelect(nextValue);
    setOpen(false);
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filtered.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[activeIndex];
      if (target) commitSelection(target.value);
    }
  }

  // Group rows for display headers only when not actively searching
  const groupedSections = useMemo(() => {
    const showGroups = !deferredQuery.trim() && filtered.some((o) => Boolean(o.group));
    if (!showGroups) {
      return [{ label: null as string | null, items: filtered.map((opt, idx) => ({ opt, idx })) }];
    }
    const sections: Array<{
      label: string | null;
      items: Array<{ opt: SearchableComboboxOption; idx: number }>;
    }> = [];
    for (let i = 0; i < filtered.length; i++) {
      const opt = filtered[i];
      const groupName = opt.group ?? null;
      const last = sections[sections.length - 1];
      if (last && last.label === groupName) {
        last.items.push({ opt, idx: i });
      } else {
        sections.push({ label: groupName, items: [{ opt, idx: i }] });
      }
    }
    return sections;
  }, [filtered, deferredQuery]);

  const pickerBody = (
    <>
      <div className="shrink-0 border-b border-border p-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-controls={listboxId}
            autoComplete="off"
            className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                searchInputRef.current?.focus();
              }}
              className="absolute right-1 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel ?? sheetTitle}
        className={cn(
          "overflow-y-auto overscroll-contain p-1.5",
          isMobile ? "max-h-[60vh] flex-1 pb-6" : "max-h-[300px]",
        )}
      >
        {filtered.length === 0 ? (
          <div className="space-y-3 px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{emptyLabel}</p>
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          groupedSections.map((section, sIdx) => (
            <div key={section.label ?? `section-${sIdx}`} className={cn(sIdx > 0 && "mt-1.5")}>
              {section.label && (
                <div className="px-2.5 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {section.label}
                </div>
              )}
              {section.items.map(({ opt, idx }) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`${section.label ?? "all"}-${opt.value}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-index={idx}
                    onClick={() => commitSelection(opt.value)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-xl px-3 text-left transition-colors [content-visibility:auto] [contain-intrinsic-size:44px]",
                      isMobile ? "min-h-[52px] py-2" : "min-h-[42px] py-1.5",
                      isSelected
                        ? "bg-primary/10 text-foreground"
                        : isActive
                          ? "bg-muted/70 text-foreground"
                          : "text-foreground hover:bg-muted/50",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {opt.leading && (
                        <span className="w-6 shrink-0 text-center text-base leading-none">
                          {opt.leading}
                        </span>
                      )}
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-medium">{opt.label}</span>
                        {opt.sublabel && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {opt.sublabel}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {opt.trailing && (
                        <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
                          {opt.trailing}
                        </span>
                      )}
                      {isSelected && <Check className="size-4 shrink-0 text-primary" />}
                    </div>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </>
  );

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3.5 text-left text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-70",
          open && "ring-2 ring-primary/40",
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {selectedOption?.leading && (
            <span className="shrink-0 text-base leading-none">{selectedOption.leading}</span>
          )}
          <span
            className={cn(
              "truncate",
              selectedOption ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {selectedOption?.trailing && (
            <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
              {selectedOption.trailing}
            </span>
          )}
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        </div>
      </button>

      {/* Mobile Bottom Sheet */}
      {open && isMobile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={sheetTitle}
          className="fixed inset-0 z-50 flex items-end bg-black/55 backdrop-blur-xs"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto my-2.5 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
            <div className="flex shrink-0 items-center justify-between px-4 pb-2">
              <h3 className="text-base font-semibold text-foreground">{sheetTitle}</h3>
              <button
                type="button"
                aria-label="Close picker"
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>
            {pickerBody}
          </div>
        </div>
      )}

      {/* Desktop Anchored Popover */}
      {open && !isMobile && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
          {pickerBody}
        </div>
      )}
    </div>
  );
}
