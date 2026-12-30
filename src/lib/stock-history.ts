export type AccountDirectoryEntry = {
  userId: string;
  fullName?: string | null;
  email?: string | null;
};

export type EmployeeAccountSource = {
  user_id?: string | null;
  full_name?: string | null;
  email?: string | null;
};

export type CurrentUserAccountSource = {
  userId?: string | null;
  fullName?: string | null;
  email?: string | null;
};

export type StockMovementFilterDirection = "all" | "in" | "out" | "adjustment";

export interface StockMovementFilterable {
  direction: "in" | "out" | "adjustment";
  itemName: string;
  typeLabel: string;
  reason: string;
  reference: string;
  initiatedBy: string;
}

export const SYSTEM_MOVEMENT_ACTOR = "System";

export function resolveAccountDisplayName(entry: {
  fullName?: string | null;
  email?: string | null;
}): string | null {
  const fullName = typeof entry.fullName === "string" ? entry.fullName.trim() : "";
  if (fullName) return fullName;
  const email = typeof entry.email === "string" ? entry.email.trim() : "";
  if (email) return email;
  return null;
}

export function buildAccountNameLookup(sources: {
  directory?: readonly AccountDirectoryEntry[];
  employees?: readonly EmployeeAccountSource[];
  currentUser?: CurrentUserAccountSource | null;
}): Map<string, string> {
  const merged = new Map<string, { fullName?: string | null; email?: string | null }>();

  const applyCandidate = (
    rawUserId: string | null | undefined,
    fullName: string | null | undefined,
    email: string | null | undefined,
  ) => {
    const userId = typeof rawUserId === "string" ? rawUserId.trim() : "";
    if (!userId) return;
    const existing = merged.get(userId) ?? {};
    const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim() : "";
    merged.set(userId, {
      fullName: existing.fullName || cleanFullName || null,
      email: existing.email || cleanEmail || null,
    });
  };

  for (const entry of sources.directory ?? []) {
    applyCandidate(entry.userId, entry.fullName, entry.email);
  }

  if (sources.currentUser) {
    applyCandidate(
      sources.currentUser.userId,
      sources.currentUser.fullName,
      sources.currentUser.email,
    );
  }

  for (const emp of sources.employees ?? []) {
    applyCandidate(emp.user_id, emp.full_name, emp.email);
  }

  const lookup = new Map<string, string>();
  for (const [userId, candidate] of merged.entries()) {
    const displayName = resolveAccountDisplayName(candidate);
    if (displayName) {
      lookup.set(userId, displayName);
    }
  }
  return lookup;
}

export function resolveMovementInitiatedBy(
  createdById: string | null | undefined,
  accountById: ReadonlyMap<string, string>,
): string {
  const cleanId = typeof createdById === "string" ? createdById.trim() : "";
  if (!cleanId) return SYSTEM_MOVEMENT_ACTOR;
  const resolved = accountById.get(cleanId)?.trim();
  return resolved || SYSTEM_MOVEMENT_ACTOR;
}

export function filterStockMovements<T extends StockMovementFilterable>(
  entries: readonly T[],
  filter: { direction: StockMovementFilterDirection; query?: string },
): T[] {
  const q = (filter.query ?? "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (filter.direction !== "all" && entry.direction !== filter.direction) {
      return false;
    }
    if (!q) return true;
    return [entry.itemName, entry.typeLabel, entry.reason, entry.reference, entry.initiatedBy].some(
      (field) => field.toLowerCase().includes(q),
    );
  });
}
