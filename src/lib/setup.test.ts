/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

import {
  deriveOnboardingTaxSummary,
  extractErrorMessage,
  generateBusinessUuid,
  insertBusinessMinimalWithMembership,
  isServerSetupUnavailableError,
  isTriggerNullUserIdError,
} from "@/lib/setup-helpers";
import { MISSING_COMPLIANCE_TABLE_WARNING } from "@/lib/schema-cache-fallback";
import { performServerShopSetup } from "@/lib/setup.server";
import { createDefaultBusinessTaxProfile } from "@/lib/tax/packs";
import { loadBusinessTaxWorkspace, saveBusinessTaxProfileWithClient } from "@/lib/tax/service";

interface MockClientOptions {
  membershipRole?: string | null;
  existingExtra?: Record<string, unknown> | null;
  existingWarehouse?: boolean;
  seedRpcError?: unknown;
  failTaxStatusWithoutTin?: boolean;
  rejectExtendedTaxStatusCheck?: boolean;
  rejectNonLegacyInvoiceTitleCheck?: boolean;
  complianceUpsertError?: { code: string; message: string };
}

function createMockAdminClient(options: MockClientOptions = {}) {
  const calls: Array<{ table: string; op: string; payload?: any }> = [];
  const storedTaxProfiles = new Map<string, any>();
  const storedCompliance = new Map<string, any>();

  const makeChain = (table: string) => {
    const state: {
      op: "select" | "insert" | "update" | "upsert";
      payload?: any;
      filters: Record<string, unknown>;
    } = {
      op: "select",
      filters: {},
    };

    const resolveResult = async (): Promise<{ data: any; error: any }> => {
      if (state.op === "insert") {
        calls.push({ table, op: "insert", payload: state.payload });
        if (table === "businesses") {
          return { data: { id: "biz-created-1" }, error: null };
        }
        return { data: state.payload, error: null };
      }

      if (state.op === "update") {
        calls.push({ table, op: "update", payload: state.payload });
        return { data: null, error: null };
      }

      if (state.op === "upsert") {
        calls.push({ table, op: "upsert", payload: state.payload });
        if (table === "business_tax_profiles") {
          const payload = state.payload as Record<string, any>;
          if (
            options.failTaxStatusWithoutTin &&
            payload.tax_status === "vat_registered" &&
            !payload.tin
          ) {
            return {
              data: null,
              error: {
                code: "P0001",
                message: "A valid TIN is required for VAT-registered tax status.",
              },
            };
          }
          if (
            options.rejectExtendedTaxStatusCheck &&
            [
              "non_gst",
              "gst_registered",
              "sales_tax_registered",
              "not_collecting",
              "not_registered",
            ].includes(String(payload.tax_status))
          ) {
            return {
              data: null,
              error: {
                code: "23514",
                message:
                  'new row for relation "business_tax_profiles" violates check constraint "business_tax_profiles_tax_status_check"',
              },
            };
          }
          storedTaxProfiles.set(String(payload.business_id), payload);
        }
        if (table === "business_compliance") {
          if (options.complianceUpsertError) {
            return { data: null, error: options.complianceUpsertError };
          }
          const payload = state.payload as Record<string, any>;
          if (
            options.rejectNonLegacyInvoiceTitleCheck &&
            payload.invoice_title !== undefined &&
            !["SALES INVOICE", "OFFICIAL RECEIPT", "THIS SERVES AS YOUR SALES INVOICE"].includes(
              String(payload.invoice_title),
            )
          ) {
            return {
              data: null,
              error: {
                code: "23514",
                message:
                  'new row for relation "business_compliance" violates check constraint "business_compliance_invoice_title_check"',
              },
            };
          }
          storedCompliance.set(String(payload.business_id), payload);
        }
        return { data: null, error: null };
      }

      // SELECT
      if (table === "user_businesses") {
        if (options.membershipRole === undefined || options.membershipRole === null) {
          return { data: null, error: null };
        }
        return { data: { role: options.membershipRole }, error: null };
      }
      if (table === "business_settings") {
        return {
          data: options.existingExtra !== undefined ? { extra: options.existingExtra } : null,
          error: null,
        };
      }
      if (table === "warehouses") {
        return {
          data: options.existingWarehouse ? [{ id: "wh-1" }] : [],
          error: null,
        };
      }
      if (table === "subscriptions") {
        return { data: null, error: null };
      }
      if (table === "subscription_plans") {
        return {
          data: {
            id: "plan-1m",
            slug: "all_access_1m",
            trial_days: 14,
            status: "active",
          },
          error: null,
        };
      }
      if (table === "businesses") {
        return { data: [], error: null };
      }
      if (table === "business_tax_profiles") {
        const bizId = String(state.filters.business_id ?? "");
        const stored = bizId ? storedTaxProfiles.get(bizId) : undefined;
        return { data: stored ? [stored] : [], error: null };
      }
      return { data: [], error: null };
    };

    const chain: any = {
      select() {
        return chain;
      },
      insert(payload: any) {
        state.op = "insert";
        state.payload = payload;
        return chain;
      },
      update(payload: any) {
        state.op = "update";
        state.payload = payload;
        return chain;
      },
      upsert(payload: any) {
        state.op = "upsert";
        state.payload = payload;
        return chain;
      },
      eq(col: string, val: unknown) {
        state.filters[col] = val;
        return chain;
      },
      neq() {
        return chain;
      },
      in() {
        return chain;
      },
      order() {
        return chain;
      },
      limit() {
        return chain;
      },
      maybeSingle() {
        return resolveResult();
      },
      single() {
        return resolveResult();
      },
      then(onFulfilled: any, onRejected: any) {
        return resolveResult().then(onFulfilled, onRejected);
      },
    };

    return chain;
  };

  return {
    calls,
    storedTaxProfiles,
    storedCompliance,
    client: {
      from: (table: string) => makeChain(table),
      rpc: vi.fn(async () => {
        if (options.seedRpcError) throw options.seedRpcError;
        return { data: null, error: null };
      }),
    },
  };
}

describe("extractErrorMessage", () => {
  it("extracts messages from Error, Postgrest plain objects, and strings", () => {
    expect(extractErrorMessage(new Error("Boom"), "fallback")).toBe("Boom");
    expect(
      extractErrorMessage(
        {
          code: "42501",
          message: 'new row violates row-level security policy for table "businesses"',
          details: "policy check failed",
        },
        "fallback",
      ),
    ).toBe(
      'new row violates row-level security policy for table "businesses" (policy check failed)',
    );
    expect(extractErrorMessage("Plain string failure", "fallback")).toBe("Plain string failure");
    expect(extractErrorMessage(null, "Could not save shop setup.")).toBe(
      "Could not save shop setup.",
    );
  });
});

describe("generateBusinessUuid & isServerSetupUnavailableError", () => {
  it("generates RFC 4122 v4 UUIDs and recognizes missing server env errors", () => {
    const id = generateBusinessUuid();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

    expect(
      isServerSetupUnavailableError(
        new Error(
          "Missing Supabase environment variable(s): SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY. Connect Supabase in Lovable Cloud.",
        ),
      ),
    ).toBe(true);
    expect(isServerSetupUnavailableError({ status: 500, message: "Internal server error" })).toBe(
      true,
    );
    expect(isServerSetupUnavailableError(new Error("Failed to fetch"))).toBe(true);
    expect(isServerSetupUnavailableError(new Error("Unauthorized: Invalid token"))).toBe(true);
    expect(isServerSetupUnavailableError(new Error("Enter your shop name."))).toBe(false);
    expect(
      isServerSetupUnavailableError(
        new Error("Only shop owners and admins can update shop setup."),
      ),
    ).toBe(false);
  });
});

describe("insertBusinessMinimalWithMembership", () => {
  it("inserts businesses without chaining .select() so un-migrated SELECT RLS does not block creation", async () => {
    const ops: Array<{ table: string; op: string; payload?: any }> = [];
    const client = {
      from(table: string) {
        let mode: "select" | "insert" = "select";
        let selected = false;
        const chain: any = {
          insert(row: any) {
            mode = "insert";
            ops.push({ table, op: "insert", payload: row });
            return chain;
          },
          select() {
            selected = true;
            if (table === "businesses" && mode === "insert") {
              throw new Error('new row violates row-level security policy for table "businesses"');
            }
            return chain;
          },
          eq() {
            return chain;
          },
          maybeSingle: async () => {
            if (table === "user_businesses") {
              return { data: { id: "trigger-created-mem-1" }, error: null };
            }
            return { data: null, error: null };
          },
          then(onFulfilled: any, onRejected: any) {
            const res =
              mode === "insert" && selected && table === "businesses"
                ? {
                    data: null,
                    error: {
                      code: "42501",
                      message: 'new row violates row-level security policy for table "businesses"',
                    },
                  }
                : { data: null, error: null };
            return Promise.resolve(res).then(onFulfilled, onRejected);
          },
        };
        return chain;
      },
    };

    const bizId = await insertBusinessMinimalWithMembership(client, "user-123", {
      name: "Second Branch",
      type: "retail",
      country: "PH",
      currency: "PHP",
      timezone: "Asia/Manila",
      address: "Cebu",
    });

    expect(bizId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      table: "businesses",
      op: "insert",
      payload: {
        id: bizId,
        name: "Second Branch",
        created_by: "user-123",
      },
    });
  });

  it("inserts owner membership when trigger has not created one and tolerates 23505 races", async () => {
    const insertedTables: string[] = [];
    const client = {
      from(table: string) {
        const chain: any = {
          insert() {
            insertedTables.push(table);
            if (table === "user_businesses") {
              return Promise.resolve({
                data: null,
                error: { code: "23505", message: "duplicate key value violates unique constraint" },
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          select() {
            return chain;
          },
          eq() {
            return chain;
          },
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return chain;
      },
    };

    const bizId = await insertBusinessMinimalWithMembership(client, "user-123", {
      name: "Third Shop",
      type: "cafe",
      country: "SG",
      currency: "SGD",
      timezone: "Asia/Singapore",
      address: null,
    });

    expect(bizId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(insertedTables).toEqual(["businesses", "user_businesses"]);
  });
});

describe("deriveOnboardingTaxSummary", () => {
  it("derives tax rate, inclusivity, and compliance flags for supported country packs", () => {
    expect(deriveOnboardingTaxSummary("PH", "vat_registered")).toEqual({
      taxName: "VAT",
      taxRate: 12,
      taxInclusive: true,
      isPhVat: true,
      complianceVatType: "vat",
    });
    expect(deriveOnboardingTaxSummary("PH", "exempt")).toEqual({
      taxName: "Tax",
      taxRate: 0,
      taxInclusive: false,
      isPhVat: false,
      complianceVatType: "vat_exempt",
    });
    expect(deriveOnboardingTaxSummary("SG", "gst_registered")).toEqual({
      taxName: "GST",
      taxRate: 9,
      taxInclusive: true,
      isPhVat: false,
      complianceVatType: "non_vat",
    });
    expect(deriveOnboardingTaxSummary("US", "sales_tax_registered").taxName).toBe("Sales tax");
    expect(deriveOnboardingTaxSummary("XX", "not_registered")).toEqual({
      taxName: "Tax",
      taxRate: 0,
      taxInclusive: false,
      isPhVat: false,
      complianceVatType: "non_vat",
    });
  });
});

describe("performServerShopSetup", () => {
  it("creates a new shop, assigns owner membership, preserves defaults, and succeeds without TIN on VAT setup", async () => {
    const mock = createMockAdminClient({
      seedRpcError: new Error("permission denied for function seed_business_defaults"),
    });

    const res = await performServerShopSetup(mock.client, "user-1", "owner@example.com", {
      dbType: "retail",
      shopName: "Manila Goods",
      country: "PH",
      countryName: "Philippines",
      packCountryCode: "PH",
      taxStatus: "vat_registered",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Makati",
      multiShop: false,
      createNew: true,
    });

    expect(res).toEqual({ businessId: "biz-created-1", createdNew: true });
    expect(mock.calls.find((c) => c.table === "businesses" && c.op === "insert")).toBeTruthy();
    expect(
      mock.calls.find((c) => c.table === "user_businesses" && c.op === "upsert")?.payload,
    ).toMatchObject({
      business_id: "biz-created-1",
      user_id: "user-1",
      role: "owner",
    });
    expect(
      mock.calls.find((c) => c.table === "warehouses" && c.op === "insert")?.payload,
    ).toMatchObject({
      business_id: "biz-created-1",
      name: "Manila Goods",
      is_default: true,
    });
    expect(
      mock.calls.find((c) => c.table === "business_onboarding" && c.op === "upsert")?.payload,
    ).toMatchObject({
      business_id: "biz-created-1",
      completed: true,
    });

    const savedProfile = mock.storedTaxProfiles.get("biz-created-1");
    expect(savedProfile?.tax_status).toBe("vat_registered");
    expect(savedProfile?.tin).toBeNull();
  });

  it("rejects updates to an existing business when the caller is not an owner or admin", async () => {
    const mock = createMockAdminClient({ membershipRole: "cashier" });

    await expect(
      performServerShopSetup(mock.client, "user-2", "cashier@example.com", {
        dbType: "retail",
        shopName: "Hijack Attempt",
        country: "PH",
        countryName: "Philippines",
        packCountryCode: "PH",
        taxStatus: "non_vat",
        currencyCode: "PHP",
        timezone: "Asia/Manila",
        city: "Manila",
        multiShop: false,
        createNew: false,
        businessId: "biz-existing-1",
      }),
    ).rejects.toThrow("Only shop owners and admins can update shop setup.");
  });

  it("updates an existing shop for owners and preserves prior business_settings.extra flags", async () => {
    const mock = createMockAdminClient({
      membershipRole: "owner",
      existingExtra: { tour_completed: true, custom_flag: "keep-me" },
      existingWarehouse: true,
    });

    const res = await performServerShopSetup(mock.client, "user-1", "owner@example.com", {
      dbType: "cafe",
      shopName: "Brew Lab",
      country: "SG",
      countryName: "Singapore",
      packCountryCode: "SG",
      taxStatus: "gst_registered",
      currencyCode: "SGD",
      timezone: "Asia/Singapore",
      city: "Singapore",
      multiShop: true,
      createNew: false,
      businessId: "biz-existing-1",
    });

    expect(res).toEqual({ businessId: "biz-existing-1", createdNew: false });
    expect(
      mock.calls.find((c) => c.table === "business_settings" && c.op === "upsert")?.payload?.extra,
    ).toEqual({
      tour_completed: true,
      custom_flag: "keep-me",
    });
    expect(mock.calls.find((c) => c.table === "warehouses" && c.op === "insert")).toBeUndefined();
  });

  it("recovers cleanly on un-migrated DB constraints without inventing fake TIN placeholders", async () => {
    const phMock = createMockAdminClient({ failTaxStatusWithoutTin: true });
    await performServerShopSetup(phMock.client, "user-1", "owner@example.com", {
      dbType: "retail",
      shopName: "Makati Shop",
      country: "PH",
      countryName: "Philippines",
      packCountryCode: "PH",
      taxStatus: "vat_registered",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Makati",
      multiShop: false,
      createNew: true,
    });

    const storedPh = phMock.storedTaxProfiles.get("biz-created-1");
    expect(storedPh?.tax_status).toBe("other");
    expect(storedPh?.tin).toBeNull();
    expect(storedPh?.eis_config?.pendingOnboardingTaxStatus).toBe("vat_registered");

    const sgMock = createMockAdminClient({ rejectExtendedTaxStatusCheck: true });
    const sgProfile = createDefaultBusinessTaxProfile("biz-sg-1", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      legalEntityName: "SG GST Shop",
      registeredAddress: "Orchard",
    });
    await saveBusinessTaxProfileWithClient(sgMock.client, sgProfile, null, "owner@example.com", {
      currencyCode: "SGD",
      timezone: "Asia/Singapore",
    });

    const storedSg = sgMock.storedTaxProfiles.get("biz-sg-1");
    expect(storedSg?.tax_status).toBe("other");
    expect(storedSg?.eis_config?.pendingOnboardingTaxStatus).toBe("gst_registered");
  });

  it("restores pendingOnboardingTaxStatus transparently in loadBusinessTaxWorkspace", async () => {
    const mock = createMockAdminClient({ failTaxStatusWithoutTin: true });
    await performServerShopSetup(mock.client, "user-1", "owner@example.com", {
      dbType: "retail",
      shopName: "Makati Shop",
      country: "PH",
      countryName: "Philippines",
      packCountryCode: "PH",
      taxStatus: "vat_registered",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Makati",
      multiShop: false,
      createNew: true,
    });

    const workspace = await loadBusinessTaxWorkspace("biz-created-1", mock.client);
    expect(workspace.profile.taxStatus).toBe("vat_registered");
    expect(workspace.profile.tin).toBe("");
  });

  it("falls back to authenticated userClient minimal insert when un-migrated handle_new_business fails with 23502 null user_id", async () => {
    expect(
      isTriggerNullUserIdError({
        code: "23502",
        message:
          'null value in column "user_id" of relation "user_businesses" violates not-null constraint',
      }),
    ).toBe(true);

    const adminMock = createMockAdminClient();
    const origFrom = adminMock.client.from;
    adminMock.client.from = (table: string) => {
      const chain = origFrom(table);
      if (table === "businesses") {
        const origInsert = chain.insert.bind(chain);
        chain.insert = (payload: any) => {
          origInsert(payload);
          return {
            select: () => ({
              single: async () => ({
                data: null,
                error: {
                  code: "23502",
                  message:
                    'null value in column "user_id" of relation "user_businesses" violates not-null constraint',
                },
              }),
            }),
          };
        };
      }
      return chain;
    };

    const userOps: string[] = [];
    const userClient = {
      from(table: string) {
        const chain: any = {
          insert() {
            userOps.push(`insert:${table}`);
            return Promise.resolve({ data: null, error: null });
          },
          select() {
            return chain;
          },
          eq() {
            return chain;
          },
          maybeSingle: async () => ({ data: { id: "mem-from-trigger" }, error: null }),
        };
        return chain;
      },
    };

    const res = await performServerShopSetup(
      adminMock.client,
      "user-1",
      "owner@example.com",
      {
        dbType: "retail",
        shopName: "Second Branch",
        country: "PH",
        countryName: "Philippines",
        packCountryCode: "PH",
        taxStatus: "non_vat",
        currencyCode: "PHP",
        timezone: "Asia/Manila",
        city: "Cebu",
        multiShop: false,
        createNew: true,
      },
      userClient,
    );

    expect(res.createdNew).toBe(true);
    expect(res.businessId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(userOps).toEqual(["insert:businesses"]);
    expect(
      adminMock.calls.find((c) => c.table === "business_onboarding" && c.op === "upsert")?.payload,
    ).toMatchObject({
      business_id: res.businessId,
      completed: true,
    });
  });

  it("applies safe default invoice_title and recovers cleanly from legacy business_compliance_invoice_title_check", async () => {
    const sgMock = createMockAdminClient({ rejectNonLegacyInvoiceTitleCheck: true });
    await performServerShopSetup(sgMock.client, "user-1", "owner@example.com", {
      dbType: "retail",
      shopName: "Orchard Mart",
      country: "SG",
      countryName: "Singapore",
      packCountryCode: "SG",
      taxStatus: "gst_registered",
      currencyCode: "SGD",
      timezone: "Asia/Singapore",
      city: "Singapore",
      multiShop: false,
      createNew: true,
    });

    expect(sgMock.storedTaxProfiles.get("biz-created-1")?.invoice_template_config?.title).toBe(
      "Tax invoice",
    );
    expect(sgMock.storedCompliance.get("biz-created-1")?.invoice_title).toBe("SALES INVOICE");

    const xxMock = createMockAdminClient();
    const blankTitleProfile = createDefaultBusinessTaxProfile("biz-xx-1", {
      countryCode: "XX",
      taxStatus: "vat_registered",
      legalEntityName: "Global Co",
      invoiceTemplateConfig: {
        title: "   ",
        showVatBreakdown: true,
      },
    });
    await saveBusinessTaxProfileWithClient(
      xxMock.client,
      blankTitleProfile,
      null,
      "owner@example.com",
      {
        currencyCode: "USD",
        timezone: "UTC",
      },
    );

    expect(xxMock.storedCompliance.get("biz-xx-1")?.invoice_title).toBe("Invoice");
  });

  it("completes onboarding with a warning when public.business_compliance is missing from the schema cache", async () => {
    const missingMock = createMockAdminClient({
      complianceUpsertError: {
        code: "PGRST205",
        message: "Could not find the table 'public.business_compliance' in the schema cache",
      },
    });

    const res = await performServerShopSetup(missingMock.client, "user-1", "owner@example.com", {
      dbType: "retail",
      shopName: "Fresh Shop",
      country: "PH",
      countryName: "Philippines",
      packCountryCode: "PH",
      taxStatus: "non_vat",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Manila",
      multiShop: false,
      createNew: true,
    });

    expect(res.businessId).toBe("biz-created-1");
    expect(res.warnings).toEqual([MISSING_COMPLIANCE_TABLE_WARNING]);
    expect(missingMock.storedTaxProfiles.has("biz-created-1")).toBe(true);
    expect(
      missingMock.calls.some((c) => c.table === "business_onboarding" && c.op === "upsert"),
    ).toBe(true);
  });

  it("still throws non-missing-table errors on public.business_compliance during onboarding", async () => {
    const forbiddenMock = createMockAdminClient({
      complianceUpsertError: {
        code: "42501",
        message: "permission denied for table business_compliance",
      },
    });

    await expect(
      performServerShopSetup(forbiddenMock.client, "user-1", "owner@example.com", {
        dbType: "retail",
        shopName: "Blocked Shop",
        country: "PH",
        countryName: "Philippines",
        packCountryCode: "PH",
        taxStatus: "non_vat",
        currencyCode: "PHP",
        timezone: "Asia/Manila",
        city: "Manila",
        multiShop: false,
        createNew: true,
      }),
    ).rejects.toThrow("permission denied for table business_compliance");
  });
});
