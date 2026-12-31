import { describe, expect, it } from "vitest";
import {
  auditBackendState,
  BACKUPS_BUCKET,
  extractBucketObjectPath,
  inspectSupabaseEnv,
  parseBackupManifest,
  pickBusinessLogoCandidate,
  planBackupMerge,
  PRODUCT_IMAGES_BUCKET,
  validateStorageObjectPath,
  type BackendSnapshot,
} from "./supabase-sync";

function emptySnapshot(): BackendSnapshot {
  return {
    authUsers: [],
    profiles: [],
    businesses: [],
    userBusinesses: [],
    businessSettings: [],
    businessCompliance: [],
    businessOnboarding: [],
    warehouses: [],
    subscriptions: [],
    subscriptionPlans: [{ id: "plan-pro", slug: "pro", trial_days: 14 }],
    platformAdminAllowlist: [],
    platformAdmins: [],
    affiliateApplications: [],
    affiliatePartners: [],
    affiliateReferrals: [],
    affiliateCommissions: [],
    affiliatePayouts: [],
    products: [],
    expenses: [],
    storageBuckets: [
      { id: PRODUCT_IMAGES_BUCKET, name: PRODUCT_IMAGES_BUCKET },
      { id: BACKUPS_BUCKET, name: BACKUPS_BUCKET },
    ],
    productImageObjects: [],
    backupObjects: [],
  };
}

describe("supabase-sync", () => {
  it("detects placeholder keys vs configured live keys", () => {
    const unconfigured = inspectSupabaseEnv({
      SUPABASE_PROJECT_ID: "pjbnnblwmwnijfhgqyeq",
      SUPABASE_URL: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_placeholder",
      SUPABASE_SERVICE_ROLE_KEY: "",
      VITE_SUPABASE_URL: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_placeholder",
    });
    expect(unconfigured.clientReady).toBe(false);
    expect(unconfigured.adminReady).toBe(false);
    expect(unconfigured.missing).toEqual([
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
    ]);

    const configured = inspectSupabaseEnv({
      SUPABASE_PROJECT_ID: "pjbnnblwmwnijfhgqyeq",
      SUPABASE_URL: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_abc",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_live_xyz",
      VITE_SUPABASE_URL: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_abc",
    });
    expect(configured.clientReady).toBe(true);
    expect(configured.adminReady).toBe(true);
    expect(configured.projectIdFromUrl).toBe("pjbnnblwmwnijfhgqyeq");
    expect(configured.matchesExpectedProject).toBe(true);
    expect(configured.projectMismatch).toBe(false);
    expect(configured.missing).toEqual([]);

    const mismatched = inspectSupabaseEnv({
      SUPABASE_PROJECT_ID: "pjbnnblwmwnijfhgqyeq",
      SUPABASE_URL: "https://otherproj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_abc",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_live_xyz",
      VITE_SUPABASE_URL: "https://otherproj.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_abc",
    });
    expect(mismatched.projectIdFromUrl).toBe("otherproj");
    expect(mismatched.matchesExpectedProject).toBe(false);
    expect(mismatched.projectMismatch).toBe(true);
  });

  it("validates storage object paths against path traversal", () => {
    expect(validateStorageObjectPath("biz-1/item-photo.jpg")).toBe("biz-1/item-photo.jpg");
    expect(validateStorageObjectPath("snapshots/2026-12-05.json")).toBe(
      "snapshots/2026-12-05.json",
    );
    expect(validateStorageObjectPath("../etc/passwd")).toBeNull();
    expect(validateStorageObjectPath("biz-1/../../secret")).toBeNull();
    expect(validateStorageObjectPath("/leading-slash.jpg")).toBeNull();
    expect(validateStorageObjectPath("biz-1\\bad.jpg")).toBeNull();
    expect(validateStorageObjectPath("")).toBeNull();
  });

  it("normalizes bucket-prefixed paths and Supabase Storage URLs cleanly", () => {
    expect(extractBucketObjectPath("product-images/b1/logo-123.png")).toBe("b1/logo-123.png");
    expect(
      extractBucketObjectPath(
        "https://pjbnnblwmwnijfhgqyeq.supabase.co/storage/v1/object/public/product-images/b1/logo%20main.png?t=1",
      ),
    ).toBe("b1/logo main.png");
    expect(extractBucketObjectPath("https://cdn.example.com/external-logo.png")).toBeNull();
  });

  it("selects business logo candidates while excluding product and expense assets", () => {
    const candidate = pickBusinessLogoCandidate({
      businessId: "b1",
      objectPaths: [
        "b1/product-latte.jpg",
        "b1/receipt-01.png",
        "b1/logo-abc.png",
        "b2/logo-other.png",
      ],
      excludedPaths: ["product-images/b1/product-latte.jpg", "b1/receipt-01.png"],
    });
    expect(candidate).toBe("b1/logo-abc.png");

    // Sole unclaimed root image falls back cleanly
    expect(
      pickBusinessLogoCandidate({
        businessId: "b1",
        objectPaths: ["b1/product-a.jpg", "b1/unlabeled-store.webp"],
        excludedPaths: ["b1/product-a.jpg"],
      }),
    ).toBe("b1/unlabeled-store.webp");

    // Ambiguous multiple unclaimed non-logo images do not guess blindly
    expect(
      pickBusinessLogoCandidate({
        businessId: "b1",
        objectPaths: ["b1/orphan-1.jpg", "b1/orphan-2.jpg"],
        excludedPaths: [],
      }),
    ).toBeNull();
  });

  it("audits relational links, admin/partner gaps, and storage references", () => {
    const snap = emptySnapshot();
    snap.storageBuckets = []; // Missing both buckets
    snap.authUsers = [{ id: "u1", email: "owner@shop.ph" }];
    snap.businesses = [
      { id: "b1", name: "Kape Co", created_by: "u1", logo_url: "b1/missing-logo.png" },
    ];
    snap.platformAdminAllowlist = [{ email: "owner@shop.ph" }];
    snap.affiliateApplications = [
      { id: "app1", user_id: "u1", email: "owner@shop.ph", full_name: "Owner", status: "approved" },
    ];
    snap.products = [
      {
        id: "p1",
        business_id: "b1",
        image_url: "b1/missing.jpg",
        image_urls: ["https://cdn.test/ok.png"],
      },
    ];

    const audit = auditBackendState(snap);
    expect(audit.healthy).toBe(false);
    expect(audit.issues.authUsersWithoutProfile).toHaveLength(1);
    expect(audit.issues.businessesMissingOwner).toHaveLength(1);
    expect(audit.issues.businessesMissingSettings).toHaveLength(1);
    expect(audit.issues.businessesMissingCompliance).toHaveLength(1);
    expect(audit.issues.businessesMissingWarehouse).toHaveLength(1);
    expect(audit.issues.allowlistedAdminsMissingRole).toHaveLength(1);
    expect(audit.issues.approvedAffiliatesMissingPartner).toHaveLength(1);
    expect(audit.issues.missingStorageBuckets).toEqual([PRODUCT_IMAGES_BUCKET, BACKUPS_BUCKET]);
    expect(audit.issues.brokenMediaRefs).toEqual([
      { table: "products", id: "p1", businessId: "b1", path: "b1/missing.jpg" },
      { table: "businesses", id: "b1", businessId: "b1", path: "b1/missing-logo.png" },
    ]);
  });

  it("parses JSON and CSV storage backups", () => {
    const jsonManifest = parseBackupManifest(
      JSON.stringify({
        profiles: [{ id: "u1", email: "a@b.com", full_name: "Alice" }],
        businesses: [{ id: "b1", name: "Shop A", created_by: "u1" }],
      }),
      "snapshot.json",
    );
    expect(jsonManifest.profiles).toHaveLength(1);
    expect(jsonManifest.businesses).toHaveLength(1);

    const csvManifest = parseBackupManifest(
      "id,email,full_name\nu2,bob@shop.ph,Bob",
      "profiles-backup.csv",
    );
    expect(csvManifest.profiles).toHaveLength(1);
    expect(csvManifest.profiles[0].email).toBe("bob@shop.ph");
  });

  it("plans non-destructive merge, restores storage logos, and remaps IDs by email/slug", () => {
    const live = emptySnapshot();
    live.authUsers = [
      { id: "live-u1", email: "Owner@Shop.ph", user_metadata: { full_name: "Live Owner" } },
    ];
    live.profiles = [{ id: "live-u1", email: "owner@shop.ph", full_name: "Live Owner" }];
    live.businesses = [
      {
        id: "live-b1",
        name: "Live Shop Name",
        slug: "kape-co",
        created_by: "live-u1",
        country: "PH",
      },
      {
        id: "live-b2",
        name: "Storage Shop",
        slug: "storage-shop",
        created_by: "live-u1",
        country: "PH",
      },
    ];
    live.productImageObjects = ["live-b2/logo-restored.png", "live-b2/item-only.jpg"];
    live.products = [{ id: "p-b2", business_id: "live-b2", image_url: "live-b2/item-only.jpg" }];
    live.userBusinesses = [
      { id: "ub1", user_id: "live-u1", business_id: "live-b1", role: "owner", status: "active" },
      { id: "ub2", user_id: "live-u1", business_id: "live-b2", role: "owner", status: "active" },
    ];
    live.businessSettings = [{ business_id: "live-b1" }, { business_id: "live-b2" }];
    live.businessCompliance = [{ business_id: "live-b1" }, { business_id: "live-b2" }];
    live.businessOnboarding = [{ business_id: "live-b1" }, { business_id: "live-b2" }];
    live.warehouses = [
      { id: "w1", business_id: "live-b1", is_active: true },
      { id: "w2", business_id: "live-b2", is_active: true },
    ];
    live.subscriptions = [
      { id: "s1", business_id: "live-b1", plan_id: "plan-pro" },
      { id: "s2", business_id: "live-b2", plan_id: "plan-pro" },
    ];
    live.platformAdminAllowlist = [{ email: "owner@shop.ph" }];

    const backup = parseBackupManifest(
      JSON.stringify({
        auth_users: [
          { id: "old-u1", email: "owner@shop.ph" },
          { id: "old-u2", email: "staff@shop.ph", user_metadata: { full_name: "Staff" } },
        ],
        profiles: [
          { id: "old-u1", email: "owner@shop.ph", avatar_url: "avatars/u1.png" },
          { id: "old-u2", email: "staff@shop.ph", full_name: "Staff" },
        ],
        businesses: [
          {
            id: "old-b1",
            name: "Old Shop Name",
            slug: "kape-co",
            created_by: "old-u1",
            phone: "+63917",
          },
        ],
        user_businesses: [
          { user_id: "old-u2", business_id: "old-b1", role: "cashier", status: "active" },
        ],
        platform_admins: [
          { user_id: "old-u1", role: "superadmin", status: "active" },
          { user_id: "old-u2", role: "admin", status: "active" },
        ],
        products: [
          {
            id: "p-new",
            business_id: "old-b1",
            name: "Iced Latte",
            image_url: "live-b1/latte.jpg",
          },
        ],
      }),
      "backup.json",
    );

    const plan = planBackupMerge(live, backup);
    expect(plan.userIdMap["old-u1"]).toBe("live-u1");
    expect(plan.conflicts.some((conflict) => conflict.includes("old-u1"))).toBe(true);
    expect(plan.conflicts.join("\n")).not.toContain("owner@shop.ph");
    expect(plan.businessIdMap["old-b1"]).toBe("live-b1");
    expect(plan.authUsersToCreate).toEqual([
      { backupId: "old-u2", email: "staff@shop.ph", fullName: "Staff", avatarUrl: null },
    ]);
    // Keeps live business name, patches missing optional phone + Storage-discovered logo
    expect(plan.businessesToInsert).toHaveLength(0);
    expect(plan.businessesToPatch).toEqual([
      { id: "live-b1", phone: "+63917" },
      { id: "live-b2", logo_url: "live-b2/logo-restored.png" },
    ]);
    // Membership and product remapped to live business ID
    expect(plan.membershipsToInsert).toEqual([
      { business_id: "live-b1", user_id: "old-u2", role: "cashier", status: "active" },
    ]);
    expect(plan.productsToInsert).toEqual([
      { id: "p-new", business_id: "live-b1", name: "Iced Latte", image_url: "live-b1/latte.jpg" },
    ]);
    // Allowlisted admin is restored; non-allowlisted admin is rejected with conflict note
    expect(plan.platformAdminsToInsert).toEqual([
      { user_id: "live-u1", role: "superadmin", status: "active" },
    ]);
    expect(plan.conflicts.some((c) => c.includes("old-u2") && c.includes("allowlist"))).toBe(true);
    expect(plan.conflicts.some((c) => c.includes('live="Live Shop Name"'))).toBe(true);
  });

  it("strictly excludes old auth users, profiles, allowlist, and unresolved user-FK rows when skipUsers is true", () => {
    const live = emptySnapshot();
    live.authUsers = [{ id: "new-u1", email: "newowner@shop.ph" }];
    live.businesses = [
      {
        id: "live-b1",
        name: "Live Shop",
        slug: "kape-co",
        created_by: "new-u1",
        country: "PH",
      },
    ];
    live.productImageObjects = ["live-b1/logo-store.png"];
    live.businessSettings = [{ business_id: "live-b1" }];
    live.businessCompliance = [{ business_id: "live-b1" }];
    live.businessOnboarding = [{ business_id: "live-b1" }];
    live.warehouses = [{ id: "w1", business_id: "live-b1", is_active: true }];
    live.subscriptions = [{ id: "s1", business_id: "live-b1", plan_id: "plan-pro" }];

    const backup = parseBackupManifest(
      JSON.stringify({
        auth_users: [
          { id: "old-u1", email: "legacy@old.ph" },
          { id: "old-u2", email: "newowner@shop.ph" },
        ],
        profiles: [
          { id: "old-u1", email: "legacy@old.ph", full_name: "Legacy User" },
          { id: "old-u2", email: "newowner@shop.ph", full_name: "Old Name" },
        ],
        businesses: [
          { id: "old-b1", name: "Live Shop", slug: "kape-co", created_by: "old-u1" },
          { id: "old-b2", name: "Orphan Old Biz", slug: "old-biz", created_by: "old-u1" },
        ],
        user_businesses: [
          { user_id: "old-u1", business_id: "old-b1", role: "owner", status: "active" },
        ],
        platform_admin_allowlist: [{ email: "legacy@old.ph", note: "Old admin" }],
        platform_admins: [{ user_id: "old-u1", role: "superadmin", status: "active" }],
        products: [
          {
            id: "p-1",
            business_id: "old-b1",
            name: "Espresso",
            image_url: "live-b1/espresso.jpg",
          },
        ],
        expenses: [
          {
            id: "e-1",
            business_id: "old-b1",
            amount: 250,
            created_by: "old-u1",
          },
        ],
      }),
      "legacy-backup.json",
    );

    const plan = planBackupMerge(live, backup, { skipUsers: true });

    // Zero old users, profiles, allowlist, platform admins, or owner memberships queued
    expect(plan.authUsersToCreate).toEqual([]);
    expect(plan.profilesToUpsert).toEqual([]);
    expect(plan.allowlistToInsert).toEqual([]);
    expect(plan.platformAdminsToInsert).toEqual([]);
    expect(plan.membershipsToInsert).toEqual([]);
    expect(plan.businessesToInsert).toEqual([]);
    // Never remaps old user by matching email to new user
    expect(plan.userIdMap["old-u2"]).toBeUndefined();

    // Preserves non-user catalog rows and storage-discovered business logo
    expect(plan.productsToInsert).toEqual([
      { id: "p-1", business_id: "live-b1", name: "Espresso", image_url: "live-b1/espresso.jpg" },
    ]);
    expect(plan.expensesToInsert).toEqual([
      { id: "e-1", business_id: "live-b1", amount: 250, created_by: null },
    ]);
    expect(plan.businessesToPatch).toEqual([{ id: "live-b1", logo_url: "live-b1/logo-store.png" }]);
    expect(plan.conflicts.some((c) => c.includes("skipUsers"))).toBe(true);
  });
});
