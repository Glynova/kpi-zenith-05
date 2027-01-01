import { listSeedRateVersions, validateRegistrationIdentifier } from "./registry";
import type {
  GstDocumentSnapshot,
  TaxRateChangeRequest,
  TaxRateComponentRule,
  TaxRateVersion,
  TenantTaxRegistration,
} from "./types";

export interface TaxGovernanceAuditEntry {
  id: string;
  businessId: string;
  action:
    | "rate_change_submitted"
    | "rate_change_approved"
    | "rate_change_rejected"
    | "registration_saved"
    | "registration_deleted"
    | "snapshot_frozen";
  actor: string;
  actorRole: string;
  summary: string;
  timestamp: string;
  metadata?: Record<string, string>;
}

interface StoreState {
  approvedRateVersions: TaxRateVersion[];
  changeRequests: TaxRateChangeRequest[];
  registrations: TenantTaxRegistration[];
  snapshots: GstDocumentSnapshot[];
  auditLog: TaxGovernanceAuditEntry[];
}

const STORAGE_KEY = "daraven_global_gst_preview_store_v1";
const AUTHORIZED_APPROVER_ROLES = new Set(["admin", "owner", "super_admin", "tax_admin"]);

function createEmptyState(): StoreState {
  return {
    approvedRateVersions: [],
    changeRequests: [],
    registrations: [],
    snapshots: [],
    auditLog: [],
  };
}

let memoryState: StoreState = createEmptyState();

function loadState(): StoreState {
  if (typeof window === "undefined") return memoryState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryState;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    memoryState = {
      approvedRateVersions: Array.isArray(parsed.approvedRateVersions)
        ? parsed.approvedRateVersions
        : [],
      changeRequests: Array.isArray(parsed.changeRequests) ? parsed.changeRequests : [],
      registrations: Array.isArray(parsed.registrations) ? parsed.registrations : [],
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    // Fallback to in-memory state if localStorage is unavailable or corrupt.
  }
  return memoryState;
}

function persistState(state: StoreState): void {
  memoryState = state;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in preview mode.
  }
}

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Resets preview store state (primarily for deterministic automated tests). */
export function resetGlobalGstPreviewStore(): void {
  persistState(createEmptyState());
}

/** Returns all active/historical rate versions (seed + approved custom overrides). */
export function listEffectiveRateCatalog(countryCode?: string): TaxRateVersion[] {
  const state = loadState();
  const seeds = listSeedRateVersions(countryCode);
  const custom = countryCode
    ? state.approvedRateVersions.filter(
        (r) => r.countryCode.toUpperCase() === countryCode.toUpperCase(),
      )
    : state.approvedRateVersions;
  return [...custom, ...seeds];
}

/** Returns only approved custom rate versions created through the admin review gate. */
export function listApprovedCustomRates(
  businessId?: string,
  countryCode?: string,
): TaxRateVersion[] {
  const state = loadState();
  return state.approvedRateVersions.filter((r) => {
    if (countryCode && r.countryCode.toUpperCase() !== countryCode.toUpperCase()) return false;
    if (businessId && r.id.startsWith("custom-") && !r.id.includes(`-${businessId}-`)) return false;
    return r.approvalStatus === "approved";
  });
}

/* -------------------------------------------------------------------------- */
/* Admin Rate Change Review Gate                                              */
/* -------------------------------------------------------------------------- */

export function listRateChangeRequests(businessId: string): TaxRateChangeRequest[] {
  const state = loadState();
  return state.changeRequests
    .filter((r) => r.businessId === businessId)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

export function submitRateChangeForReview(input: {
  businessId: string;
  rateVersionId: string;
  countryCode: string;
  jurisdictionCode: string;
  proposedRatePercent: string;
  proposedComponents: TaxRateComponentRule[];
  effectiveFrom: string;
  reason: string;
  sourceUrl: string;
  requestedBy: string;
}): TaxRateChangeRequest {
  if (!input.reason.trim()) {
    throw new Error("A reason is required to submit a tax rate change for review.");
  }
  if (!input.sourceUrl.trim()) {
    throw new Error("An official source URL is required to submit a tax rate change.");
  }
  const state = loadState();
  const req: TaxRateChangeRequest = {
    id: nextId("rcr"),
    businessId: input.businessId,
    rateVersionId: input.rateVersionId,
    countryCode: input.countryCode.toUpperCase(),
    jurisdictionCode: input.jurisdictionCode.toUpperCase(),
    proposedRatePercent: input.proposedRatePercent,
    proposedComponents: input.proposedComponents.map((c) => ({ ...c })),
    effectiveFrom: input.effectiveFrom,
    reason: input.reason.trim(),
    sourceUrl: input.sourceUrl.trim(),
    status: "pending_review",
    requestedBy: input.requestedBy,
    requestedAt: new Date().toISOString(),
  };
  state.changeRequests.unshift(req);
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId: input.businessId,
    action: "rate_change_submitted",
    actor: input.requestedBy,
    actorRole: "editor",
    summary: `Submitted draft rate change for ${req.countryCode}/${req.jurisdictionCode} (${req.proposedRatePercent}%, eff. ${req.effectiveFrom}).`,
    timestamp: req.requestedAt,
    metadata: { requestId: req.id, baseRateId: req.rateVersionId },
  });
  persistState(state);
  return req;
}

/**
 * Approves a pending tax rate change request and creates a forward-only new
 * TaxRateVersion (never mutates historical posted snapshots or prior versions).
 * Requires an authorized admin role.
 */
export function approveRateChange(input: {
  businessId: string;
  requestId: string;
  reviewer: string;
  reviewerRole: string;
  reviewNotes?: string;
}): { request: TaxRateChangeRequest; newVersion: TaxRateVersion } {
  if (!AUTHORIZED_APPROVER_ROLES.has(input.reviewerRole.toLowerCase())) {
    throw new Error(
      `Role "${input.reviewerRole}" is not authorized to approve tax rate changes. Admin approval required.`,
    );
  }
  const state = loadState();
  const req = state.changeRequests.find(
    (r) => r.id === input.requestId && r.businessId === input.businessId,
  );
  if (!req) {
    throw new Error("Rate change request not found for this business.");
  }
  if (req.status !== "pending_review") {
    throw new Error(`Cannot approve request with status "${req.status}".`);
  }

  const baseRate = listEffectiveRateCatalog(req.countryCode).find(
    (v) => v.id === req.rateVersionId,
  );
  const now = new Date().toISOString();

  // Compute day before effectiveFrom to close out superseded custom versions cleanly
  const prevVersion: TaxRateVersion = {
    id: `custom-${input.businessId}-${nextId("rv")}`,
    countryCode: req.countryCode,
    jurisdictionCode: req.jurisdictionCode,
    supplyType: baseRate?.supplyType ?? "all",
    classification: baseRate?.classification ?? "standard_rated",
    transactionScope: baseRate?.transactionScope,
    ratePercent: req.proposedRatePercent,
    components: req.proposedComponents.map((c) => ({ ...c })),
    effectiveFrom: req.effectiveFrom,
    effectiveTo: null,
    version: (baseRate?.version ?? 1) + 1,
    label: `${req.countryCode} ${req.jurisdictionCode} (${req.proposedRatePercent}% — Approved Override)`,
    sourceUrl: req.sourceUrl,
    lastVerifiedAt: now.slice(0, 10),
    verificationStatus: "verified_official",
    approvalStatus: "approved",
    reviewNotes: input.reviewNotes,
    reviewedBy: input.reviewer,
    reviewedAt: now,
  };

  req.status = "approved";
  req.reviewedBy = input.reviewer;
  req.reviewedAt = now;
  req.reviewNotes = input.reviewNotes;

  state.approvedRateVersions.unshift(prevVersion);
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId: input.businessId,
    action: "rate_change_approved",
    actor: input.reviewer,
    actorRole: input.reviewerRole,
    summary: `Approved rate change for ${req.countryCode}/${req.jurisdictionCode} to ${req.proposedRatePercent}% eff. ${req.effectiveFrom} (v${prevVersion.version}).`,
    timestamp: now,
    metadata: { requestId: req.id, newVersionId: prevVersion.id },
  });
  persistState(state);
  return { request: req, newVersion: prevVersion };
}

export function rejectRateChange(input: {
  businessId: string;
  requestId: string;
  reviewer: string;
  reviewerRole: string;
  reviewNotes: string;
}): TaxRateChangeRequest {
  if (!AUTHORIZED_APPROVER_ROLES.has(input.reviewerRole.toLowerCase())) {
    throw new Error(
      `Role "${input.reviewerRole}" is not authorized to reject tax rate changes. Admin role required.`,
    );
  }
  const state = loadState();
  const req = state.changeRequests.find(
    (r) => r.id === input.requestId && r.businessId === input.businessId,
  );
  if (!req) throw new Error("Rate change request not found for this business.");
  if (req.status !== "pending_review") {
    throw new Error(`Cannot reject request with status "${req.status}".`);
  }
  const now = new Date().toISOString();
  req.status = "rejected";
  req.reviewedBy = input.reviewer;
  req.reviewedAt = now;
  req.reviewNotes = input.reviewNotes;
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId: input.businessId,
    action: "rate_change_rejected",
    actor: input.reviewer,
    actorRole: input.reviewerRole,
    summary: `Rejected rate change for ${req.countryCode}/${req.jurisdictionCode}: ${input.reviewNotes}`,
    timestamp: now,
    metadata: { requestId: req.id },
  });
  persistState(state);
  return req;
}

/* -------------------------------------------------------------------------- */
/* Tenant-Isolated Multi-Registration Manager                                 */
/* -------------------------------------------------------------------------- */

export function listBusinessRegistrations(
  businessId: string,
  countryCode?: string,
): TenantTaxRegistration[] {
  const state = loadState();
  return state.registrations.filter((r) => {
    if (r.businessId !== businessId) return false;
    if (countryCode && r.countryCode.toUpperCase() !== countryCode.toUpperCase()) return false;
    return true;
  });
}

export function saveBusinessRegistration(
  input: Omit<TenantTaxRegistration, "id"> & { id?: string },
  actor = "system",
): TenantTaxRegistration {
  const check = validateRegistrationIdentifier(
    input.countryCode,
    input.identifierKey,
    input.identifierValue,
  );
  if (!check.valid) {
    throw new Error(check.message ?? "Invalid tax registration identifier.");
  }

  const state = loadState();
  const id = input.id ?? nextId("reg");
  const record: TenantTaxRegistration = {
    ...input,
    id,
    countryCode: input.countryCode.toUpperCase(),
    jurisdictionCode: input.jurisdictionCode.toUpperCase(),
    identifierValue: input.identifierValue.trim(),
  };

  const existingIdx = state.registrations.findIndex(
    (r) => r.id === id && r.businessId === input.businessId,
  );
  if (existingIdx >= 0) {
    state.registrations[existingIdx] = record;
  } else {
    state.registrations.unshift(record);
  }
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId: input.businessId,
    action: "registration_saved",
    actor,
    actorRole: "admin",
    summary: `Saved ${record.countryCode} ${record.authorityAcronym} registration (${record.identifierKey}: ${record.identifierValue}).`,
    timestamp: new Date().toISOString(),
    metadata: { registrationId: record.id },
  });
  persistState(state);
  return record;
}

export function deleteBusinessRegistration(
  businessId: string,
  registrationId: string,
  actor = "system",
): boolean {
  const state = loadState();
  const idx = state.registrations.findIndex(
    (r) => r.id === registrationId && r.businessId === businessId,
  );
  if (idx < 0) return false;
  const [removed] = state.registrations.splice(idx, 1);
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId,
    action: "registration_deleted",
    actor,
    actorRole: "admin",
    summary: `Removed ${removed.countryCode} ${removed.authorityAcronym} registration (${removed.identifierKey}).`,
    timestamp: new Date().toISOString(),
    metadata: { registrationId },
  });
  persistState(state);
  return true;
}

/* -------------------------------------------------------------------------- */
/* Immutable Document Snapshots (Tenant-Isolated)                             */
/* -------------------------------------------------------------------------- */

export function saveDocumentSnapshot(snapshot: GstDocumentSnapshot): GstDocumentSnapshot {
  const state = loadState();
  // Immutability guard: never overwrite an already-frozen snapshot ID
  if (state.snapshots.some((s) => s.id === snapshot.id)) {
    throw new Error(`Document snapshot "${snapshot.id}" is immutable and already frozen.`);
  }
  state.snapshots.unshift(snapshot);
  state.auditLog.unshift({
    id: nextId("aud"),
    businessId: snapshot.businessId,
    action: "snapshot_frozen",
    actor: "engine",
    actorRole: "system",
    summary: `Froze tax snapshot for ${snapshot.documentType} ${snapshot.documentNumber} (${snapshot.countryCode} ${snapshot.currencyCode} ${snapshot.taxTotal}).`,
    timestamp: snapshot.frozenAt,
    metadata: { snapshotId: snapshot.id },
  });
  persistState(state);
  return snapshot;
}

export function listDocumentSnapshots(
  businessId: string,
  countryCode?: string,
): GstDocumentSnapshot[] {
  const state = loadState();
  return state.snapshots.filter((s) => {
    if (s.businessId !== businessId) return false;
    if (countryCode && s.countryCode.toUpperCase() !== countryCode.toUpperCase()) return false;
    return true;
  });
}

export function listTaxGovernanceAuditLog(businessId: string): TaxGovernanceAuditEntry[] {
  const state = loadState();
  return state.auditLog.filter((a) => a.businessId === businessId);
}
