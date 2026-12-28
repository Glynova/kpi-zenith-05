import { describe, expect, it, vi } from "vitest";

import {
  ensureDefaultLegalEntityFromBusiness,
  ensurePrimaryEmploymentsForEmployees,
  planDefaultLegalEntitySync,
  resolveDefaultLocaleForCountry,
  sanitizeBcp47Locale,
  sanitizeIsoCountryCode,
  sanitizeIsoCurrencyCode,
} from "@/lib/payroll-entity-autosync";

describe("payroll-entity-autosync helpers", () => {
  it("sanitizes ISO country, currency, and BCP-47 locale while rejecting XX sentinel", () => {
    expect(sanitizeIsoCountryCode("ph")).toBe("PH");
    expect(sanitizeIsoCountryCode("XX")).toBeNull();
    expect(sanitizeIsoCountryCode("USA")).toBeNull();
    expect(sanitizeIsoCountryCode("")).toBeNull();

    expect(sanitizeIsoCurrencyCode("php")).toBe("PHP");
    expect(sanitizeIsoCurrencyCode("PH")).toBeNull();

    expect(sanitizeBcp47Locale("en-PH")).toBe("en-PH");
    expect(sanitizeBcp47Locale("invalid locale!")).toBeNull();

    expect(resolveDefaultLocaleForCountry("PH")).toBe("en-PH");
    expect(resolveDefaultLocaleForCountry("JP")).toBe("ja-JP");
    expect(resolveDefaultLocaleForCountry("KE")).toBe("en-KE");
    expect(resolveDefaultLocaleForCountry("XX")).toBeNull();
  });

  it("plans creation of DEFAULT entity when none exist", () => {
    const plan = planDefaultLegalEntitySync([], {
      businessId: "biz-1",
      legalName: "Mabuhay Bakery",
      countryCode: "ph",
      currencyCode: "php",
    });
    expect(plan).toEqual({
      action: "create",
      payload: {
        business_id: "biz-1",
        code: "DEFAULT",
        legal_name: "Mabuhay Bakery",
        country_code: "PH",
        currency_code: "PHP",
        locale: "en-PH",
        is_default: true,
      },
    });
  });

  it("skips creating when business name is empty and omits XX country sentinel", () => {
    expect(
      planDefaultLegalEntitySync([], {
        businessId: "biz-1",
        legalName: "   ",
        countryCode: "PH",
        currencyCode: "PHP",
      }),
    ).toEqual({ action: "noop" });

    expect(
      planDefaultLegalEntitySync([], {
        businessId: "biz-1",
        legalName: "Global Goods",
        countryCode: "XX",
        currencyCode: "USD",
      }),
    ).toEqual({
      action: "create",
      payload: {
        business_id: "biz-1",
        code: "DEFAULT",
        legal_name: "Global Goods",
        country_code: null,
        currency_code: "USD",
        locale: null,
        is_default: true,
      },
    });
  });

  it("only fills blank fields and never overwrites a confirmed payroll country", () => {
    const plan = planDefaultLegalEntitySync(
      [
        {
          id: "ent-1",
          business_id: "biz-1",
          code: "DEFAULT",
          legal_name: "Confirmed SG Entity",
          country_code: "SG",
          currency_code: null,
          locale: null,
          is_default: true,
        },
      ],
      {
        businessId: "biz-1",
        legalName: "Different Shop Name",
        countryCode: "PH",
        currencyCode: "PHP",
      },
    );

    expect(plan).toEqual({
      action: "update",
      entityId: "ent-1",
      patch: {
        currency_code: "PHP",
        // Derived from confirmed SG country, never PH
        locale: "en-SG",
      },
    });
  });

  it("returns noop when default entity is already complete or multi-entity setup is ambiguous", () => {
    expect(
      planDefaultLegalEntitySync(
        [
          {
            id: "ent-1",
            code: "DEFAULT",
            legal_name: "Shop",
            country_code: "PH",
            currency_code: "PHP",
            locale: "en-PH",
            is_default: true,
          },
        ],
        {
          businessId: "biz-1",
          legalName: "Updated Shop",
          countryCode: "US",
          currencyCode: "USD",
        },
      ),
    ).toEqual({ action: "noop" });

    expect(
      planDefaultLegalEntitySync(
        [
          { id: "ent-1", code: "A", legal_name: "A", country_code: null, is_default: false },
          { id: "ent-2", code: "B", legal_name: "B", country_code: null, is_default: false },
        ],
        {
          businessId: "biz-1",
          legalName: "Shop",
          countryCode: "PH",
          currencyCode: "PHP",
        },
      ),
    ).toEqual({ action: "noop" });
  });

  it("silently skips when legal_entities table is missing or caller lacks permission", async () => {
    const missingClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: async () => ({
            data: null,
            error: {
              code: "PGRST205",
              message: "Could not find the table 'public.legal_entities' in the schema cache",
            },
          }),
        }),
      })),
    };
    await expect(
      ensureDefaultLegalEntityFromBusiness(missingClient, {
        businessId: "biz-1",
        legalName: "Shop",
        countryCode: "PH",
        currencyCode: "PHP",
      }),
    ).resolves.toEqual({ status: "skipped_missing_table" });

    const forbiddenClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
        insert: () => ({
          select: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: "42501", message: "new row violates row-level security policy" },
            }),
          }),
        }),
      })),
    };
    await expect(
      ensureDefaultLegalEntityFromBusiness(forbiddenClient, {
        businessId: "biz-1",
        legalName: "Shop",
        countryCode: "PH",
        currencyCode: "PHP",
      }),
    ).resolves.toEqual({ status: "skipped_permission" });
  });

  it("creates, updates, and treats concurrent unique conflict as already_synced", async () => {
    const insertedPayloads: unknown[] = [];
    const createClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
        insert: (payload: unknown) => {
          insertedPayloads.push(payload);
          return {
            select: () => ({
              maybeSingle: async () => ({ data: { id: "ent-new" }, error: null }),
            }),
          };
        },
      })),
    };
    const created = await ensureDefaultLegalEntityFromBusiness(createClient, {
      businessId: "biz-1",
      legalName: "Sunrise Cafe",
      countryCode: "PH",
      currencyCode: "PHP",
    });
    expect(created).toEqual({ status: "created", entityId: "ent-new" });
    expect(insertedPayloads).toHaveLength(1);

    const raceClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
        insert: () => ({
          select: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: "23505", message: "duplicate key value violates unique constraint" },
            }),
          }),
        }),
      })),
    };
    await expect(
      ensureDefaultLegalEntityFromBusiness(raceClient, {
        businessId: "biz-1",
        legalName: "Sunrise Cafe",
        countryCode: "PH",
        currencyCode: "PHP",
      }),
    ).resolves.toEqual({ status: "already_synced" });

    const patches: unknown[] = [];
    const updateClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: async () => ({
            data: [
              {
                id: "ent-1",
                business_id: "biz-1",
                code: "DEFAULT",
                legal_name: "Sunrise Cafe",
                country_code: null,
                currency_code: null,
                locale: null,
                is_default: true,
              },
            ],
            error: null,
          }),
        }),
        update: (patch: unknown) => {
          patches.push(patch);
          return {
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          };
        },
      })),
    };
    const updated = await ensureDefaultLegalEntityFromBusiness(updateClient, {
      businessId: "biz-1",
      legalName: "Sunrise Cafe",
      countryCode: "SG",
      currencyCode: "SGD",
    });
    expect(updated).toEqual({
      status: "updated",
      entityId: "ent-1",
      updatedFields: ["country_code", "currency_code", "locale"],
    });
    expect(patches).toEqual([{ country_code: "SG", currency_code: "SGD", locale: "en-SG" }]);
  });
});

describe("ensurePrimaryEmploymentsForEmployees", () => {
  it("creates a default legal entity and primary employment for employees missing one", async () => {
    const insertedEntities: unknown[] = [];
    const insertedEmployments: unknown[] = [];

    const client = {
      from: vi.fn((table: string) => {
        if (table === "employments") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [{ id: "emp-row-existing", employee_id: "emp-1", is_primary: true }],
                  error: null,
                }),
              }),
            }),
            insert: (payload: unknown) => {
              insertedEmployments.push(payload);
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: { id: "emp-row-new" }, error: null }),
                }),
              };
            },
          };
        }
        if (table === "legal_entities") {
          return {
            select: () => ({
              eq: async () => ({ data: [], error: null }),
            }),
            insert: (payload: unknown) => {
              insertedEntities.push(payload);
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: { id: "ent-created" }, error: null }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    };

    const result = await ensurePrimaryEmploymentsForEmployees(client, {
      businessId: "biz-1",
      employeeIds: ["emp-1", "emp-2"],
      legalName: "",
      countryCode: "ph",
      currencyCode: "php",
    });

    expect(result).toEqual({
      employmentIdByEmployeeId: {
        "emp-1": "emp-row-existing",
        "emp-2": "emp-row-new",
      },
      createdCount: 1,
      status: "ready",
    });
    expect(insertedEntities).toHaveLength(1);
    expect(insertedEntities[0]).toMatchObject({
      business_id: "biz-1",
      code: "DEFAULT",
      legal_name: "Workspace Legal Entity",
      country_code: "PH",
      currency_code: "PHP",
      is_default: true,
    });
    expect(insertedEmployments).toEqual([
      {
        business_id: "biz-1",
        employee_id: "emp-2",
        legal_entity_id: "ent-created",
        work_country: "PH",
        tax_residency: "PH",
        pay_frequency: "semi_monthly",
        is_primary: true,
      },
    ]);
  });

  it("reuses concurrent primary employment on 23505 conflict and skips on permission error", async () => {
    const conflictClient = {
      from: vi.fn((table: string) => {
        if (table === "employments") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { id: "emp-row-race" }, error: null }),
                    }),
                  }),
                }),
              }),
            }),
            insert: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: { code: "23505", message: "duplicate key" },
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({ data: [{ id: "ent-1", is_default: true }], error: null }),
          }),
        };
      }),
    };

    await expect(
      ensurePrimaryEmploymentsForEmployees(conflictClient, {
        businessId: "biz-1",
        employeeIds: ["emp-2"],
        countryCode: "XX",
      }),
    ).resolves.toEqual({
      employmentIdByEmployeeId: { "emp-2": "emp-row-race" },
      createdCount: 0,
      status: "ready",
    });

    const forbiddenClient = {
      from: vi.fn((table: string) => {
        if (table === "employments") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
              }),
            }),
            insert: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: { code: "42501", message: "row-level security" },
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({ data: [{ id: "ent-1", is_default: true }], error: null }),
          }),
        };
      }),
    };

    await expect(
      ensurePrimaryEmploymentsForEmployees(forbiddenClient, {
        businessId: "biz-1",
        employeeIds: ["emp-2"],
        countryCode: "PH",
      }),
    ).resolves.toEqual({
      employmentIdByEmployeeId: {},
      createdCount: 0,
      status: "skipped_permission",
    });
  });
});
