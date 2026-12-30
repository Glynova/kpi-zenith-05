export function formatCurrency(value: number | null | undefined, currency = "USD") {
  const amount = Number(value ?? 0);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function formatCurrencyExact(value: number | null | undefined, currency = "PHP") {
  const raw = Number(value ?? 0);
  const amount = Number.isFinite(raw) ? raw : 0;
  const trimmed = (currency || "PHP").trim();
  if (/^[A-Z]{3}$/i.test(trimmed)) {
    const code = trimmed.toUpperCase();
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: code,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount);
    } catch {
      const formatted = amount.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return `${code} ${formatted}`;
    }
  }
  const absFormatted = Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = amount < 0 ? "-" : "";
  if (!trimmed) return `${sign}${absFormatted}`;
  if (/^[A-Z]{2,}$/i.test(trimmed)) return `${sign}${trimmed} ${absFormatted}`;
  return `${sign}${trimmed}${absFormatted}`;
}

export function formatPhp(value: number | null | undefined) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value ?? 0));
}

export function formatPhpRounded(value: number | null | undefined) {
  return `₱${Math.round(Number(value ?? 0)).toLocaleString("en-PH")}`;
}

export function formatPhpAmount(value: number | null | undefined) {
  return Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatNumber(value: number | null | undefined, digits = 0) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(
    Number(value ?? 0),
  );
}

export function formatDate(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }
}

export function formatDateTime(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return d.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
}

/**
 * Formats an instant as a full receipt date & time with seconds in the configured shop timezone
 * (e.g. "Dec 16, 2026, 9:08:15 PM"). Pure YYYY-MM-DD strings without time-of-day keep their calendar date.
 */
export function formatExactReceiptDateTime(
  value: string | number | Date | null | undefined,
  timeZone?: string | null,
): string {
  if (value == null || value === "") return "";
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const formattedDate = formatDate(`${value.trim()}T12:00:00Z`, tz || undefined);
    return formattedDate === "—" ? "" : formattedDate;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const baseOptions: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  };
  try {
    return new Intl.DateTimeFormat("en-US", {
      ...baseOptions,
      ...(tz ? { timeZone: tz } : {}),
    })
      .format(d)
      .replace(/[\u00a0\u202f]/g, " ");
  } catch {
    return new Intl.DateTimeFormat("en-US", baseOptions).format(d).replace(/[\u00a0\u202f]/g, " ");
  }
}

export function formatPercent(value: number | null | undefined, digits = 1) {
  return `${Number(value ?? 0).toFixed(digits)}%`;
}

/** Calendar date in the business timezone (YYYY-MM-DD). */
export function todayISO(timeZone = "Asia/Manila") {
  const d = new Date();
  const tz = typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : "Asia/Manila";
  try {
    // en-CA renders as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Whole days between today (business timezone) and a date — expiry countdowns. */
export function daysUntil(value: string | null | undefined, timeZone?: string) {
  if (!value) return null;
  const target = new Date(`${String(value).slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date(`${todayISO(timeZone)}T00:00:00Z`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.round((target - today) / 86_400_000);
}

export function monthStartISO() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
}

export function daysAgoISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function titleCase(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
