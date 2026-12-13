/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  computeDemoRequestCounts,
  isDemoEmailValid,
  normalizeDemoEmail,
  normalizeDemoPlanSlug,
  normalizeDemoSourcePage,
  normalizeDemoStatus,
  sortDemoRequestsNewestFirst,
  type DemoRequestRecord,
  type DemoRequestStatus,
  type DemoRequestSummaryCounts,
} from "@/lib/demo-requests";

type AdminClient = any;

const FALLBACK_SETTINGS_KEY = "platform_demo_requests";
const MAX_FALLBACK_ITEMS = 1000;

function isMissingDemoTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

function mapDbRowToRecord(row: Record<string, any>): DemoRequestRecord {
  return {
    id: String(row.id ?? ""),
    email: String(row.email ?? ""),
    sourcePage: normalizeDemoSourcePage(row.source_page ?? row.sourcePage),
    selectedPlanSlug: normalizeDemoPlanSlug(row.selected_plan_slug ?? row.selectedPlanSlug),
    status: normalizeDemoStatus(row.status),
    notes: typeof row.notes === "string" ? row.notes : "",
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(
      row.updated_at ?? row.updatedAt ?? row.created_at ?? new Date().toISOString(),
    ),
    updatedBy: row.updated_by
      ? String(row.updated_by)
      : row.updatedBy
        ? String(row.updatedBy)
        : null,
  };
}

async function readFallbackList(admin: AdminClient): Promise<DemoRequestRecord[]> {
  const { data, error } = await admin
    .from("platform_settings")
    .select("value")
    .eq("key", FALLBACK_SETTINGS_KEY)
    .maybeSingle();

  if (error && !isMissingDemoTableError(error)) {
    throw new Error(error.message);
  }

  const rawList = Array.isArray(data?.value) ? data.value : [];
  return sortDemoRequestsNewestFirst(
    rawList
      .filter((row: any) => row && typeof row.email === "string")
      .map((row: any) => mapDbRowToRecord(row)),
  );
}

async function writeFallbackList(
  admin: AdminClient,
  items: DemoRequestRecord[],
  updatedBy: string | null,
): Promise<void> {
  const payload = sortDemoRequestsNewestFirst(items)
    .slice(0, MAX_FALLBACK_ITEMS)
    .map((item) => ({
      id: item.id,
      email: item.email,
      source_page: item.sourcePage,
      selected_plan_slug: item.selectedPlanSlug,
      status: item.status,
      notes: item.notes,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
      updated_by: item.updatedBy,
    }));

  const { error } = await admin.from("platform_settings").upsert(
    {
      key: FALLBACK_SETTINGS_KEY,
      value: payload,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) throw new Error(error.message);
}

export async function submitDemoRequestRecord(
  admin: AdminClient,
  input: {
    email: string;
    sourcePage?: string;
    selectedPlanSlug?: string | null;
  },
): Promise<DemoRequestRecord> {
  const email = normalizeDemoEmail(input.email);
  if (!isDemoEmailValid(email)) {
    throw new Error("Enter a valid work email, like you@company.com.");
  }

  const sourcePage = normalizeDemoSourcePage(input.sourcePage);
  const selectedPlanSlug = normalizeDemoPlanSlug(input.selectedPlanSlug);
  const nowIso = new Date().toISOString();

  const { data, error } = await admin
    .from("demo_requests")
    .insert({
      email,
      source_page: sourcePage,
      selected_plan_slug: selectedPlanSlug,
      status: "new",
      notes: "",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (!error && data) {
    return mapDbRowToRecord(data);
  }

  if (error && !isMissingDemoTableError(error)) {
    throw new Error(error.message);
  }

  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `demo-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const record: DemoRequestRecord = {
    id,
    email,
    sourcePage,
    selectedPlanSlug,
    status: "new",
    notes: "",
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: null,
  };

  const existing = await readFallbackList(admin);
  await writeFallbackList(admin, [record, ...existing], null);
  return record;
}

export async function listDemoRequestsForAdmin(admin: AdminClient): Promise<{
  items: DemoRequestRecord[];
  counts: DemoRequestSummaryCounts;
}> {
  const { data, error } = await admin
    .from("demo_requests")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error && !isMissingDemoTableError(error)) {
    throw new Error(error.message);
  }

  const tableItems = Array.isArray(data) ? data.map((row: any) => mapDbRowToRecord(row)) : [];

  let fallbackItems: DemoRequestRecord[] = [];
  try {
    fallbackItems = await readFallbackList(admin);
  } catch {
    fallbackItems = [];
  }

  const seenIds = new Set<string>();
  const merged: DemoRequestRecord[] = [];
  for (const item of [...tableItems, ...fallbackItems]) {
    if (!item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    merged.push(item);
  }

  const sorted = sortDemoRequestsNewestFirst(merged);
  return {
    items: sorted,
    counts: computeDemoRequestCounts(sorted),
  };
}

export async function getAdminDemoRequestCounts(
  admin: AdminClient,
): Promise<{ total: number; newCount: number }> {
  try {
    const result = await listDemoRequestsForAdmin(admin);
    return {
      total: result.counts.total,
      newCount: result.counts.newCount,
    };
  } catch {
    return { total: 0, newCount: 0 };
  }
}

export async function updateDemoRequestByAdmin(
  admin: AdminClient,
  actorUserId: string,
  input: {
    id: string;
    status: DemoRequestStatus;
    notes: string;
  },
): Promise<DemoRequestRecord> {
  const status = normalizeDemoStatus(input.status);
  const notes = input.notes.trim().slice(0, 2000);
  const nowIso = new Date().toISOString();

  const { data, error } = await admin
    .from("demo_requests")
    .update({
      status,
      notes,
      updated_at: nowIso,
      updated_by: actorUserId,
    })
    .eq("id", input.id)
    .select("*")
    .maybeSingle();

  if (!error && data) {
    return mapDbRowToRecord(data);
  }

  if (error && !isMissingDemoTableError(error)) {
    throw new Error(error.message);
  }

  const fallback = await readFallbackList(admin);
  let matched: DemoRequestRecord | null = null;
  const updatedList = fallback.map((item) => {
    if (item.id !== input.id) return item;
    matched = {
      ...item,
      status,
      notes,
      updatedAt: nowIso,
      updatedBy: actorUserId,
    };
    return matched;
  });

  if (!matched) {
    throw new Error("Demo request not found.");
  }

  await writeFallbackList(admin, updatedList, actorUserId);
  return matched;
}
