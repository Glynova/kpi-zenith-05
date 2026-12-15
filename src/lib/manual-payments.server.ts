/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  computeManualApprovalPeriod,
  computeManualPaymentCounts,
  isPhilippinesBusinessCountry,
  isValidGcashReference,
  isValidReceiptPathForBusiness,
  MANUAL_GCASH_PRICE_PHP,
  MANUAL_GCASH_PROMO_SLUG,
  MANUAL_GCASH_TERM_MONTHS,
  normalizeGcashReference,
  normalizeManualPaymentStatus,
  resolveEffectiveBusinessCountry,
  sortManualPaymentsNewestFirst,
  type ManualPaymentRequestRecord,
  type ManualPaymentSummaryCounts,
} from "@/lib/manual-payments";

type AdminClient = any;

const FALLBACK_SETTINGS_KEY = "platform_manual_payment_requests";
const RECEIPT_BUCKET = "product-images";
const RECEIPT_SIGNED_URL_TTL_SECONDS = 300;
const MAX_FALLBACK_ITEMS = 1000;

function isMissingManualPaymentsTableError(error: any): boolean {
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

function mapRowToRecord(
  row: Record<string, any>,
  extra?: {
    businessName?: string | null;
    submitterName?: string | null;
    submitterEmail?: string | null;
    receiptPreviewUrl?: string | null;
  },
): ManualPaymentRequestRecord {
  const businessName =
    extra?.businessName ??
    (typeof row.business_name === "string"
      ? row.business_name
      : typeof row.businessName === "string"
        ? row.businessName
        : "—");

  return {
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? row.businessId ?? ""),
    businessName: businessName || "—",
    submittedByUserId: row.submitted_by_user_id
      ? String(row.submitted_by_user_id)
      : row.submittedByUserId
        ? String(row.submittedByUserId)
        : null,
    submitterName:
      extra?.submitterName ??
      (typeof row.submitter_name === "string"
        ? row.submitter_name
        : typeof row.submitterName === "string"
          ? row.submitterName
          : null),
    submitterEmail:
      extra?.submitterEmail ??
      (typeof row.submitter_email === "string"
        ? row.submitter_email
        : typeof row.submitterEmail === "string"
          ? row.submitterEmail
          : null),
    planSlug: String(row.plan_slug ?? row.planSlug ?? MANUAL_GCASH_PROMO_SLUG),
    amountPhp: Number(row.amount_php ?? row.amountPhp ?? MANUAL_GCASH_PRICE_PHP),
    currency: "PHP",
    termMonths: Number(row.term_months ?? row.termMonths ?? MANUAL_GCASH_TERM_MONTHS),
    referenceNumber: String(row.reference_number ?? row.referenceNumber ?? ""),
    receiptPath: String(row.receipt_path ?? row.receiptPath ?? ""),
    receiptPreviewUrl: extra?.receiptPreviewUrl ?? null,
    status: normalizeManualPaymentStatus(row.status),
    rejectionReason:
      typeof row.rejection_reason === "string"
        ? row.rejection_reason
        : typeof row.rejectionReason === "string"
          ? row.rejectionReason
          : null,
    reviewedByUserId: row.reviewed_by_user_id
      ? String(row.reviewed_by_user_id)
      : row.reviewedByUserId
        ? String(row.reviewedByUserId)
        : null,
    reviewedAt: row.reviewed_at
      ? String(row.reviewed_at)
      : row.reviewedAt
        ? String(row.reviewedAt)
        : null,
    activatedPeriodStart: row.activated_period_start
      ? String(row.activated_period_start)
      : row.activatedPeriodStart
        ? String(row.activatedPeriodStart)
        : null,
    activatedPeriodEnd: row.activated_period_end
      ? String(row.activated_period_end)
      : row.activatedPeriodEnd
        ? String(row.activatedPeriodEnd)
        : null,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(
      row.updated_at ?? row.updatedAt ?? row.created_at ?? new Date().toISOString(),
    ),
  };
}

async function readFallbackList(admin: AdminClient): Promise<ManualPaymentRequestRecord[]> {
  try {
    const { data, error } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", FALLBACK_SETTINGS_KEY)
      .maybeSingle();

    if (error && !isMissingManualPaymentsTableError(error)) {
      throw new Error(error.message);
    }

    const rawList = Array.isArray(data?.value) ? data.value : [];
    return sortManualPaymentsNewestFirst(
      rawList
        .filter((row: any) => row && typeof row.id === "string")
        .map((row: any) => mapRowToRecord(row)),
    );
  } catch (err) {
    if (isMissingManualPaymentsTableError(err)) return [];
    throw err;
  }
}

async function writeFallbackList(
  admin: AdminClient,
  items: ManualPaymentRequestRecord[],
  updatedBy: string | null,
): Promise<void> {
  const payload = sortManualPaymentsNewestFirst(items)
    .slice(0, MAX_FALLBACK_ITEMS)
    .map((item) => ({
      id: item.id,
      business_id: item.businessId,
      business_name: item.businessName,
      submitted_by_user_id: item.submittedByUserId,
      submitter_name: item.submitterName,
      submitter_email: item.submitterEmail,
      plan_slug: item.planSlug,
      amount_php: item.amountPhp,
      currency: item.currency,
      term_months: item.termMonths,
      reference_number: item.referenceNumber,
      receipt_path: item.receiptPath,
      status: item.status,
      rejection_reason: item.rejectionReason,
      reviewed_by_user_id: item.reviewedByUserId,
      reviewed_at: item.reviewedAt,
      activated_period_start: item.activatedPeriodStart,
      activated_period_end: item.activatedPeriodEnd,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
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

async function createSignedReceiptUrl(
  admin: AdminClient,
  receiptPath: string,
  businessId: string,
): Promise<string | null> {
  if (!isValidReceiptPathForBusiness(receiptPath, businessId, { allowPreviewDataUrl: false })) {
    return null;
  }
  const storageApi = admin?.storage;
  if (!storageApi || typeof storageApi.from !== "function") return null;
  try {
    const bucket = storageApi.from(RECEIPT_BUCKET);
    if (!bucket || typeof bucket.createSignedUrl !== "function") return null;
    const { data, error } = await bucket.createSignedUrl(
      receiptPath.trim(),
      RECEIPT_SIGNED_URL_TTL_SECONDS,
    );
    if (error || !data?.signedUrl) return null;
    return String(data.signedUrl);
  } catch {
    return null;
  }
}

async function resolveShopCountryAndName(admin: AdminClient, businessId: string) {
  const [
    { data: biz, error: bizErr },
    { data: taxProfile },
    { data: compliance },
    { data: settingsRow },
  ] = await Promise.all([
    admin.from("businesses").select("*").eq("id", businessId).maybeSingle(),
    Promise.resolve(
      admin
        .from("business_tax_profiles")
        .select("country_code")
        .eq("business_id", businessId)
        .maybeSingle(),
    ).catch(() => ({ data: null })),
    Promise.resolve(
      admin
        .from("business_compliance")
        .select("jurisdiction")
        .eq("business_id", businessId)
        .maybeSingle(),
    ).catch(() => ({ data: null })),
    Promise.resolve(
      admin.from("business_settings").select("extra").eq("business_id", businessId).maybeSingle(),
    ).catch(() => ({ data: null })),
  ]);

  if (bizErr) throw new Error(bizErr.message);
  if (!biz?.id) {
    throw new Error("Shop not found.");
  }
  const extra =
    settingsRow?.extra && typeof settingsRow.extra === "object"
      ? (settingsRow.extra as Record<string, any>)
      : null;
  if (biz.status === "deactivated" || Boolean(extra?.deactivation_snapshot)) {
    throw new Error("This shop is deactivated.");
  }

  const effectiveCountry = resolveEffectiveBusinessCountry({
    businessCountry: biz.country as string | null | undefined,
    taxProfileCountry: taxProfile?.country_code as string | null | undefined,
    complianceJurisdiction: compliance?.jurisdiction as string | null | undefined,
  });

  return {
    businessName: String(biz.name ?? "Shop"),
    effectiveCountry,
  };
}

async function safeRecordEventAndAudit(
  admin: AdminClient,
  input: {
    businessId: string;
    subscriptionId?: string | null;
    userId?: string | null;
    eventType: string;
    requestId: string;
    payload: Record<string, unknown>;
  },
) {
  try {
    await admin.from("subscription_events").insert({
      subscription_id: input.subscriptionId ?? null,
      business_id: input.businessId,
      event_type: input.eventType,
      payload: input.payload,
      livemode: true,
      processed_at: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }

  if (input.userId) {
    try {
      await admin.from("audit_logs").insert({
        business_id: input.businessId,
        user_id: input.userId,
        action: input.eventType,
        entity_type: "manual_payment_request",
        entity_id: input.requestId,
        metadata: input.payload,
      });
    } catch {
      // non-fatal
    }
  }
}

export async function submitManualGcashPaymentRequest(
  admin: AdminClient,
  input: {
    businessId: string;
    userId: string;
    userEmail?: string | null;
    referenceNumber: string;
    receiptPath: string;
  },
): Promise<ManualPaymentRequestRecord> {
  const { businessName, effectiveCountry } = await resolveShopCountryAndName(
    admin,
    input.businessId,
  );

  if (!isPhilippinesBusinessCountry(effectiveCountry)) {
    throw new Error(
      "Manual GCash Early Adopter Promo is available only for Philippines businesses.",
    );
  }

  const normalizedRef = normalizeGcashReference(input.referenceNumber);
  if (!isValidGcashReference(normalizedRef)) {
    throw new Error("Enter a valid GCash reference number (6–40 letters or digits).");
  }

  const trimmedPath = input.receiptPath.trim();
  if (
    !isValidReceiptPathForBusiness(trimmedPath, input.businessId, { allowPreviewDataUrl: false })
  ) {
    throw new Error("Upload a valid receipt screenshot belonging to your shop before submitting.");
  }

  let submitterName: string | null = null;
  let submitterEmail: string | null = input.userEmail ?? null;
  try {
    const { data: profile } = await admin
      .from("profiles")
      .select("full_name, email")
      .eq("id", input.userId)
      .maybeSingle();
    if (profile) {
      submitterName = (profile.full_name as string | null) ?? null;
      submitterEmail = (profile.email as string | null) ?? submitterEmail;
    }
  } catch {
    // optional profile lookup
  }

  // Check duplicate pending for this business + duplicate reference across primary & fallback stores.
  const [tableExistingBiz, tableExistingRef, fallbackItems] = await Promise.all([
    Promise.resolve(
      admin
        .from("manual_payment_requests")
        .select("id, status")
        .eq("business_id", input.businessId)
        .eq("status", "pending")
        .limit(1),
    )
      .then((res: any) => (res.error ? [] : (res.data ?? [])))
      .catch(() => []),
    Promise.resolve(
      admin
        .from("manual_payment_requests")
        .select("id, status, reference_number")
        .in("status", ["pending", "approved"])
        .eq("reference_number", normalizedRef)
        .limit(1),
    )
      .then((res: any) => (res.error ? [] : (res.data ?? [])))
      .catch(() => []),
    readFallbackList(admin),
  ]);

  if (
    tableExistingBiz.length > 0 ||
    fallbackItems.some((r) => r.businessId === input.businessId && r.status === "pending")
  ) {
    throw new Error("You already have a pending Manual GCash request awaiting verification.");
  }

  if (
    tableExistingRef.length > 0 ||
    fallbackItems.some(
      (r) =>
        normalizeGcashReference(r.referenceNumber) === normalizedRef &&
        (r.status === "pending" || r.status === "approved"),
    )
  ) {
    throw new Error("This GCash reference number has already been submitted.");
  }

  const nowIso = new Date().toISOString();
  const insertRow = {
    business_id: input.businessId,
    submitted_by_user_id: input.userId,
    submitter_name: submitterName,
    submitter_email: submitterEmail,
    plan_slug: MANUAL_GCASH_PROMO_SLUG,
    amount_php: MANUAL_GCASH_PRICE_PHP,
    currency: "PHP",
    term_months: MANUAL_GCASH_TERM_MONTHS,
    reference_number: normalizedRef,
    receipt_path: trimmedPath,
    status: "pending",
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data: inserted, error: insertErr } = await admin
    .from("manual_payment_requests")
    .insert(insertRow)
    .select("*")
    .single();

  if (!insertErr && inserted) {
    const signedUrl = await createSignedReceiptUrl(admin, trimmedPath, input.businessId);
    const record = mapRowToRecord(inserted, {
      businessName,
      submitterName,
      submitterEmail,
      receiptPreviewUrl: signedUrl,
    });
    await safeRecordEventAndAudit(admin, {
      businessId: input.businessId,
      userId: input.userId,
      eventType: "manual_payment.submitted",
      requestId: record.id,
      payload: {
        request_id: record.id,
        reference_number: normalizedRef,
        amount_php: MANUAL_GCASH_PRICE_PHP,
        plan_slug: MANUAL_GCASH_PROMO_SLUG,
      },
    });
    return record;
  }

  if (insertErr) {
    if (String(insertErr.code ?? "") === "23505") {
      throw new Error("This GCash reference number has already been submitted.");
    }
    if (!isMissingManualPaymentsTableError(insertErr)) {
      throw new Error(insertErr.message);
    }
  }

  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `mgc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const fallbackRecord: ManualPaymentRequestRecord = {
    id,
    businessId: input.businessId,
    businessName,
    submittedByUserId: input.userId,
    submitterName,
    submitterEmail,
    planSlug: MANUAL_GCASH_PROMO_SLUG,
    amountPhp: MANUAL_GCASH_PRICE_PHP,
    currency: "PHP",
    termMonths: MANUAL_GCASH_TERM_MONTHS,
    referenceNumber: normalizedRef,
    receiptPath: trimmedPath,
    receiptPreviewUrl: await createSignedReceiptUrl(admin, trimmedPath, input.businessId),
    status: "pending",
    rejectionReason: null,
    reviewedByUserId: null,
    reviewedAt: null,
    activatedPeriodStart: null,
    activatedPeriodEnd: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await writeFallbackList(admin, [fallbackRecord, ...fallbackItems], input.userId);
  await safeRecordEventAndAudit(admin, {
    businessId: input.businessId,
    userId: input.userId,
    eventType: "manual_payment.submitted",
    requestId: fallbackRecord.id,
    payload: {
      request_id: fallbackRecord.id,
      reference_number: normalizedRef,
      amount_php: MANUAL_GCASH_PRICE_PHP,
      plan_slug: MANUAL_GCASH_PROMO_SLUG,
    },
  });
  return fallbackRecord;
}

export async function getLatestManualGcashPaymentForBusiness(
  admin: AdminClient,
  businessId: string,
): Promise<ManualPaymentRequestRecord | null> {
  const [tableRes, fallbackItems] = await Promise.all([
    admin
      .from("manual_payment_requests")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(1)
      .then((res: any) => {
        if (res.error) {
          if (isMissingManualPaymentsTableError(res.error)) return [];
          throw new Error(res.error.message);
        }
        return res.data ?? [];
      }),
    readFallbackList(admin),
  ]);

  const candidates = [
    ...(Array.isArray(tableRes) ? tableRes.map((r: any) => mapRowToRecord(r)) : []),
    ...fallbackItems.filter((r) => r.businessId === businessId),
  ];

  const sorted = sortManualPaymentsNewestFirst(candidates);
  const latest = sorted[0] ?? null;
  if (!latest) return null;

  const receiptPreviewUrl = await createSignedReceiptUrl(admin, latest.receiptPath, businessId);
  return {
    ...latest,
    receiptPreviewUrl,
  };
}

export async function listManualPaymentsForAdmin(admin: AdminClient): Promise<{
  items: ManualPaymentRequestRecord[];
  counts: ManualPaymentSummaryCounts;
}> {
  const [{ data: rows, error }, fallbackItems, { data: businesses }, { data: profiles }] =
    await Promise.all([
      admin
        .from("manual_payment_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      readFallbackList(admin),
      admin.from("businesses").select("id, name"),
      admin.from("profiles").select("id, full_name, email"),
    ]);

  if (error && !isMissingManualPaymentsTableError(error)) {
    throw new Error(error.message);
  }

  const bizNameMap = new Map<string, string>(
    (businesses ?? []).map((b: any) => [String(b.id), String(b.name ?? "—")]),
  );
  const profMap = new Map<string, { full_name: string | null; email: string | null }>(
    (profiles ?? []).map((p: any) => [
      String(p.id),
      {
        full_name: (p.full_name as string | null) ?? null,
        email: (p.email as string | null) ?? null,
      },
    ]),
  );

  const tableRecords = (Array.isArray(rows) ? rows : []).map((row: any) => {
    const bizId = String(row.business_id ?? "");
    const userId = row.submitted_by_user_id ? String(row.submitted_by_user_id) : "";
    const prof = userId ? profMap.get(userId) : undefined;
    return mapRowToRecord(row, {
      businessName: bizNameMap.get(bizId) ?? row.business_name ?? "—",
      submitterName: row.submitter_name ?? prof?.full_name ?? null,
      submitterEmail: row.submitter_email ?? prof?.email ?? null,
    });
  });

  const hydratedFallback = fallbackItems.map((item) => {
    const prof = item.submittedByUserId ? profMap.get(item.submittedByUserId) : undefined;
    return {
      ...item,
      businessName: bizNameMap.get(item.businessId) ?? item.businessName ?? "—",
      submitterName: item.submitterName ?? prof?.full_name ?? null,
      submitterEmail: item.submitterEmail ?? prof?.email ?? null,
    };
  });

  const seen = new Set<string>();
  const merged: ManualPaymentRequestRecord[] = [];
  for (const item of [...tableRecords, ...hydratedFallback]) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  const sorted = sortManualPaymentsNewestFirst(merged);
  const withSignedUrls = await Promise.all(
    sorted.map(async (item) => ({
      ...item,
      receiptPreviewUrl: await createSignedReceiptUrl(admin, item.receiptPath, item.businessId),
    })),
  );

  return {
    items: withSignedUrls,
    counts: computeManualPaymentCounts(withSignedUrls),
  };
}

export async function getAdminPendingManualPaymentCount(admin: AdminClient): Promise<number> {
  try {
    const [{ count, error }, fallbackItems] = await Promise.all([
      admin
        .from("manual_payment_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      readFallbackList(admin),
    ]);
    const tablePending = !error && typeof count === "number" ? count : 0;
    const fallbackPending = fallbackItems.filter((item) => item.status === "pending").length;
    return tablePending + fallbackPending;
  } catch {
    return 0;
  }
}

export type ManualPaymentReviewDeps = {
  now?: Date;
  resolvePlan?: (admin: AdminClient, slug: string) => Promise<any>;
  upsertSubscription?: (admin: AdminClient, input: any) => Promise<any>;
};

export async function reviewManualGcashPaymentByAdmin(
  admin: AdminClient,
  actorUserId: string,
  input: {
    requestId: string;
    decision: "approved" | "rejected";
    rejectionReason?: string;
  },
  deps: ManualPaymentReviewDeps = {},
): Promise<ManualPaymentRequestRecord> {
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();

  // Locate target row in primary table first, then fallback store.
  const { data: dbRow, error: dbFetchErr } = await admin
    .from("manual_payment_requests")
    .select("*")
    .eq("id", input.requestId)
    .maybeSingle();

  if (dbFetchErr && !isMissingManualPaymentsTableError(dbFetchErr)) {
    throw new Error(dbFetchErr.message);
  }

  let source: "table" | "fallback" = "table";
  let existing: ManualPaymentRequestRecord | null = dbRow ? mapRowToRecord(dbRow) : null;
  let fallbackItems: ManualPaymentRequestRecord[] = [];

  if (!existing) {
    fallbackItems = await readFallbackList(admin);
    existing = fallbackItems.find((item) => item.id === input.requestId) ?? null;
    if (existing) source = "fallback";
  }

  if (!existing) {
    throw new Error("Manual payment request not found.");
  }

  if (existing.status !== "pending") {
    throw new Error(`This payment request has already been ${existing.status}.`);
  }

  if (input.decision === "rejected") {
    const cleanReason = (input.rejectionReason ?? "").trim();
    if (cleanReason.length < 3) {
      throw new Error("Enter a rejection reason so the shop owner knows what to fix.");
    }
    const cappedReason = cleanReason.slice(0, 500);

    if (source === "table") {
      const { data: updatedRows, error: updErr } = await admin
        .from("manual_payment_requests")
        .update({
          status: "rejected",
          rejection_reason: cappedReason,
          reviewed_by_user_id: actorUserId,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", existing.id)
        .eq("status", "pending")
        .select("*");
      if (updErr) throw new Error(updErr.message);
      const updated = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
      if (!updated) {
        throw new Error("This payment request has already been reviewed.");
      }
      await safeRecordEventAndAudit(admin, {
        businessId: existing.businessId,
        userId: actorUserId,
        eventType: "manual_payment.rejected",
        requestId: existing.id,
        payload: {
          request_id: existing.id,
          reference_number: existing.referenceNumber,
          reason: cappedReason,
        },
      });
      return mapRowToRecord(updated, {
        receiptPreviewUrl: await createSignedReceiptUrl(
          admin,
          existing.receiptPath,
          existing.businessId,
        ),
      });
    }

    const updatedRecord: ManualPaymentRequestRecord = {
      ...existing,
      status: "rejected",
      rejectionReason: cappedReason,
      reviewedByUserId: actorUserId,
      reviewedAt: nowIso,
      updatedAt: nowIso,
    };
    await writeFallbackList(
      admin,
      fallbackItems.map((item) => (item.id === existing.id ? updatedRecord : item)),
      actorUserId,
    );
    await safeRecordEventAndAudit(admin, {
      businessId: existing.businessId,
      userId: actorUserId,
      eventType: "manual_payment.rejected",
      requestId: existing.id,
      payload: {
        request_id: existing.id,
        reference_number: existing.referenceNumber,
        reason: cappedReason,
      },
    });
    return {
      ...updatedRecord,
      receiptPreviewUrl: await createSignedReceiptUrl(
        admin,
        existing.receiptPath,
        existing.businessId,
      ),
    };
  }

  // Approve decision: calculate 12-month period, lock row pending -> approved, activate subscription & ledger.
  const { data: currentSub } = await admin
    .from("subscriptions")
    .select("id, status, current_period_end, plan_id")
    .eq("business_id", existing.businessId)
    .maybeSingle();

  const period = computeManualApprovalPeriod(now, currentSub ?? null);
  const startIso = period.start.toISOString();
  const endIso = period.end.toISOString();

  let claimedTableRow: Record<string, any> | null = null;
  if (source === "table") {
    const { data: claimedRows, error: claimErr } = await admin
      .from("manual_payment_requests")
      .update({
        status: "approved",
        rejection_reason: null,
        reviewed_by_user_id: actorUserId,
        reviewed_at: nowIso,
        activated_period_start: startIso,
        activated_period_end: endIso,
        updated_at: nowIso,
      })
      .eq("id", existing.id)
      .eq("status", "pending")
      .select("*");
    if (claimErr) throw new Error(claimErr.message);
    claimedTableRow = Array.isArray(claimedRows) ? claimedRows[0] : claimedRows;
    if (!claimedTableRow) {
      throw new Error("This payment request has already been reviewed.");
    }
  }

  const revertTableClaim = async () => {
    if (source !== "table") return;
    await admin
      .from("manual_payment_requests")
      .update({
        status: "pending",
        reviewed_by_user_id: null,
        reviewed_at: null,
        activated_period_start: null,
        activated_period_end: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("status", "approved");
  };

  try {
    const resolvePlan =
      deps.resolvePlan ??
      (async (a: AdminClient, slug: string) => {
        const { resolveOrSeedAllAccessPlan } = await import("@/lib/billing.server");
        return resolveOrSeedAllAccessPlan(a, slug);
      });
    const upsertSub =
      deps.upsertSubscription ??
      (async (a: AdminClient, opts: any) => {
        const { upsertBusinessSubscription } = await import("@/lib/billing.server");
        return upsertBusinessSubscription(a, opts);
      });

    const plan = await resolvePlan(admin, MANUAL_GCASH_PROMO_SLUG);
    if (!plan) {
      throw new Error("Could not resolve the 1-Year All-Access plan.");
    }

    const updatedSub = await upsertSub(admin, {
      businessId: existing.businessId,
      planSlug: MANUAL_GCASH_PROMO_SLUG,
      status: "active",
      currentPeriodStart: startIso,
      currentPeriodEnd: endIso,
      provider: "gcash_manual",
      testMode: false,
    });

    const last4 = existing.referenceNumber.slice(-4);
    if (updatedSub?.id) {
      await admin
        .from("subscriptions")
        .update({
          payment_method_type: "gcash_manual",
          payment_method_brand: "gcash_manual",
          payment_method_last4: last4,
        })
        .eq("id", updatedSub.id);
    }

    const externalId = `manual_gcash:${existing.id}`;
    const invoiceNum = `MGC-${existing.referenceNumber.slice(-8)}`;
    const description = `Philippines Early Adopter Promo (1 Year Full Access) · GCash Ref ${existing.referenceNumber}`;

    const { data: invRow, error: invErr } = await admin
      .from("billing_invoices")
      .upsert(
        {
          business_id: existing.businessId,
          subscription_id: updatedSub?.id ?? null,
          external_invoice_id: externalId,
          invoice_number: invoiceNum,
          amount: MANUAL_GCASH_PRICE_PHP,
          currency: "PHP",
          status: "paid",
          paid_at: nowIso,
          description,
        },
        { onConflict: "external_invoice_id" },
      )
      .select("id")
      .maybeSingle();
    if (invErr) throw new Error(invErr.message);

    const { data: payRow, error: payErr } = await admin
      .from("subscription_payments")
      .upsert(
        {
          business_id: existing.businessId,
          subscription_id: updatedSub?.id ?? null,
          paymongo_payment_id: externalId,
          invoice_id: invRow?.id ?? null,
          amount: MANUAL_GCASH_PRICE_PHP,
          currency: "PHP",
          status: "paid",
          paid_at: nowIso,
          method_brand: "gcash_manual",
          method_last4: last4,
          description,
        },
        { onConflict: "paymongo_payment_id" },
      )
      .select("id")
      .maybeSingle();
    if (payErr) throw new Error(payErr.message);

    try {
      const { recordCommissionForPayment, setReferralStatus } =
        await import("@/lib/affiliate.server");
      await setReferralStatus(admin, existing.businessId, "active");
      if (updatedSub?.id) {
        await recordCommissionForPayment(admin, {
          businessId: existing.businessId,
          subscriptionId: updatedSub.id,
          paymentId: payRow?.id ?? null,
          invoiceId: invRow?.id ?? null,
          collectedAmount: MANUAL_GCASH_PRICE_PHP,
          currency: "PHP",
          externalReference: externalId,
          cycleKey: externalId,
          sourceType: "payment",
        });
      }
    } catch {
      // Affiliate ledger sync is best-effort
    }

    if (source === "fallback") {
      const updatedRecord: ManualPaymentRequestRecord = {
        ...existing,
        status: "approved",
        rejectionReason: null,
        reviewedByUserId: actorUserId,
        reviewedAt: nowIso,
        activatedPeriodStart: startIso,
        activatedPeriodEnd: endIso,
        updatedAt: nowIso,
      };
      await writeFallbackList(
        admin,
        fallbackItems.map((item) => (item.id === existing.id ? updatedRecord : item)),
        actorUserId,
      );
      await safeRecordEventAndAudit(admin, {
        businessId: existing.businessId,
        subscriptionId: updatedSub?.id ?? null,
        userId: actorUserId,
        eventType: "manual_payment.approved",
        requestId: existing.id,
        payload: {
          request_id: existing.id,
          reference_number: existing.referenceNumber,
          amount_php: MANUAL_GCASH_PRICE_PHP,
          period_start: startIso,
          period_end: endIso,
        },
      });
      return {
        ...updatedRecord,
        receiptPreviewUrl: await createSignedReceiptUrl(
          admin,
          existing.receiptPath,
          existing.businessId,
        ),
      };
    }

    await safeRecordEventAndAudit(admin, {
      businessId: existing.businessId,
      subscriptionId: updatedSub?.id ?? null,
      userId: actorUserId,
      eventType: "manual_payment.approved",
      requestId: existing.id,
      payload: {
        request_id: existing.id,
        reference_number: existing.referenceNumber,
        amount_php: MANUAL_GCASH_PRICE_PHP,
        period_start: startIso,
        period_end: endIso,
      },
    });

    return mapRowToRecord(claimedTableRow!, {
      receiptPreviewUrl: await createSignedReceiptUrl(
        admin,
        existing.receiptPath,
        existing.businessId,
      ),
    });
  } catch (err) {
    await revertTableClaim().catch(() => undefined);
    throw err;
  }
}
