import { isAllAccessSlug, termSpecForSlug } from "@/lib/billing";

export const DEMO_REQUEST_STATUSES = ["new", "scheduled", "completed"] as const;
export type DemoRequestStatus = (typeof DEMO_REQUEST_STATUSES)[number];

export const ALLOWED_DEMO_SOURCE_PAGES = [
  "/",
  "/website",
  "/inventory-management-software-philippines",
] as const;

export type DemoRequestRecord = {
  id: string;
  email: string;
  sourcePage: string;
  selectedPlanSlug: string | null;
  status: DemoRequestStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type DemoRequestSummaryCounts = {
  total: number;
  newCount: number;
  scheduledCount: number;
  completedCount: number;
};

export const DEMO_REQUEST_STATUS_META: Record<
  DemoRequestStatus,
  { label: string; tone: "amber" | "blue" | "green" }
> = {
  new: { label: "New", tone: "amber" },
  scheduled: { label: "Scheduled", tone: "blue" },
  completed: { label: "Completed", tone: "green" },
};

export function normalizeDemoEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isDemoEmailValid(raw: string): boolean {
  const email = normalizeDemoEmail(raw);
  return email.length > 3 && email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function normalizeDemoSourcePage(raw?: string | null): string {
  if (typeof raw !== "string") return "/";
  const clean = raw.trim().split("?")[0]?.split("#")[0] ?? "/";
  if ((ALLOWED_DEMO_SOURCE_PAGES as readonly string[]).includes(clean)) {
    return clean;
  }
  return "/";
}

export function normalizeDemoPlanSlug(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return isAllAccessSlug(trimmed) ? trimmed : null;
}

export function normalizeDemoStatus(raw: unknown): DemoRequestStatus {
  if (raw === "scheduled" || raw === "completed") return raw;
  return "new";
}

export function formatDemoPlanLabel(slug: string | null | undefined): string {
  if (!slug) return "All-Access · 1 Month";
  return termSpecForSlug(slug)?.name ?? "All-Access";
}

export function formatDemoSourceLabel(sourcePage: string): string {
  if (sourcePage === "/website") return "Overview (/website)";
  if (sourcePage === "/inventory-management-software-philippines") {
    return "Inventory Guide";
  }
  return "Homepage (/)";
}

export function sortDemoRequestsNewestFirst(items: DemoRequestRecord[]): DemoRequestRecord[] {
  return [...items].sort((a, b) => {
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    if (Number.isFinite(tB) && Number.isFinite(tA) && tB !== tA) {
      return tB - tA;
    }
    return b.id.localeCompare(a.id);
  });
}

export function computeDemoRequestCounts(
  items: readonly DemoRequestRecord[],
): DemoRequestSummaryCounts {
  let newCount = 0;
  let scheduledCount = 0;
  let completedCount = 0;
  for (const item of items) {
    if (item.status === "scheduled") scheduledCount += 1;
    else if (item.status === "completed") completedCount += 1;
    else newCount += 1;
  }
  return {
    total: items.length,
    newCount,
    scheduledCount,
    completedCount,
  };
}

const PREVIEW_STORAGE_KEY = "daraven-preview-demo-requests-v1";

export function listPreviewDemoRequests(): DemoRequestRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortDemoRequestsNewestFirst(
      parsed.filter((row): row is DemoRequestRecord => !!row && typeof row.email === "string"),
    );
  } catch {
    return [];
  }
}

export function appendPreviewDemoRequest(input: {
  email: string;
  sourcePage?: string;
  selectedPlanSlug?: string | null;
}): DemoRequestRecord {
  const nowIso = new Date().toISOString();
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `demo-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const record: DemoRequestRecord = {
    id,
    email: normalizeDemoEmail(input.email),
    sourcePage: normalizeDemoSourcePage(input.sourcePage),
    selectedPlanSlug: normalizeDemoPlanSlug(input.selectedPlanSlug),
    status: "new",
    notes: "",
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: null,
  };

  if (typeof window !== "undefined") {
    const existing = listPreviewDemoRequests();
    const next = sortDemoRequestsNewestFirst([record, ...existing]);
    try {
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in preview
    }
  }

  return record;
}

export function updatePreviewDemoRequest(input: {
  id: string;
  status: DemoRequestStatus;
  notes: string;
}): DemoRequestRecord | null {
  if (typeof window === "undefined") return null;
  const existing = listPreviewDemoRequests();
  const nowIso = new Date().toISOString();
  let updated: DemoRequestRecord | null = null;
  const next = existing.map((item) => {
    if (item.id !== input.id) return item;
    updated = {
      ...item,
      status: normalizeDemoStatus(input.status),
      notes: input.notes.trim(),
      updatedAt: nowIso,
      updatedBy: "preview-admin",
    };
    return updated;
  });

  if (updated) {
    try {
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in preview
    }
  }
  return updated;
}
