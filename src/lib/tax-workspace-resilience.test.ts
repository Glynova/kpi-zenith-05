/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";

function createQueryBuilder(response: { data: any; error: any } | (() => Promise<any>)) {
  const exec = () => (typeof response === "function" ? response() : Promise.resolve(response));
  const builder: any = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    limit: () => builder,
    then: (onFulfilled: any, onRejected: any) => exec().then(onFulfilled, onRejected),
    catch: (onRejected: any) => exec().catch(onRejected),
  };
  return builder;
}

function createFakeClient(
  tableResponses: Record<string, { data: any; error: any } | (() => Promise<any>)>,
) {
  return {
    from: (table: string) => createQueryBuilder(tableResponses[table] ?? { data: [], error: null }),
  };
}

describe("loadBusinessTaxWorkspace resilience", () => {
  it("keeps Store Profile usable when secondary accounting/history tables fail", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const client = createFakeClient({
        business_tax_profiles: {
          data: [
            {
              id: "prof-1",
              business_id: "biz-1",
              country_code: "PH",
              legal_entity_name: "Harbor Street Bakery",
              tin: "123-456-789",
              tin_branch_code: "000",
              registered_address: "123 Rizal Ave",
              tax_status: "vat_registered",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        },
        journal_entries: {
          data: null,
          error: { code: "42501", message: "permission denied for table journal_entries" },
        },
        journal_lines: () => Promise.reject(new Error("unexpected RLS failure")),
        eis_transmissions: {
          data: null,
          error: { code: "42703", message: "column eis_transmissions.adapter_key does not exist" },
        },
        document_tax_snapshots: {
          data: null,
          error: { code: "42501", message: "permission denied for table document_tax_snapshots" },
        },
        settings_audit_logs: {
          data: null,
          error: { code: "42P01", message: 'relation "settings_audit_logs" does not exist' },
        },
        platform_settings: {
          data: null,
          error: { code: "42501", message: "permission denied for table platform_settings" },
        },
      });

      const workspace = await loadBusinessTaxWorkspace("biz-1", client);
      expect(workspace.profile.legalEntityName).toBe("Harbor Street Bakery");
      expect(workspace.profile.tin).toBe("123-456-789");
      expect(workspace.journalRows).toEqual([]);
      expect(workspace.eisTransmissions).toEqual([]);
      expect(workspace.snapshots).toEqual([]);
      expect(workspace.auditLogs).toEqual([]);
      expect(workspace.degradedTables).toEqual(
        expect.arrayContaining([
          "journal_entries",
          "journal_lines",
          "document_tax_snapshots",
          "platform_settings",
        ]),
      );
      expect(workspace.degradedTables).not.toContain("eis_transmissions");
      expect(workspace.degradedTables).not.toContain("settings_audit_logs");
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("falls back to seeded catalog and default profile when catalog/compliance tables fail", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const client = createFakeClient({
        country_pack_configs: {
          data: null,
          error: { code: "42501", message: "permission denied" },
        },
        tax_regimes: {
          data: null,
          error: { code: "42703", message: "column does not exist" },
        },
        tax_rules: {
          data: null,
          error: { code: "42501", message: "permission denied" },
        },
        businesses: {
          data: null,
          error: { code: "42703", message: 'column "currency" does not exist' },
        },
        business_compliance: {
          data: null,
          error: { code: "42501", message: "permission denied" },
        },
        business_tax_profiles: { data: [], error: null },
      });

      const workspace = await loadBusinessTaxWorkspace("biz-empty", client);
      expect(workspace.profile.businessId).toBe("biz-empty");
      expect(workspace.countryPacks.length).toBeGreaterThan(0);
      expect(workspace.regimes.length).toBeGreaterThan(0);
      expect(workspace.rules.length).toBeGreaterThan(0);
      expect(workspace.degradedTables).toEqual(
        expect.arrayContaining(["country_pack_configs", "tax_rules", "business_compliance"]),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("surfaces core business_tax_profiles errors so the UI can show a retry state", async () => {
    const client = createFakeClient({
      business_tax_profiles: {
        data: null,
        error: { code: "42501", message: "permission denied for table business_tax_profiles" },
      },
    });

    await expect(loadBusinessTaxWorkspace("biz-err", client)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("emits sanitized degradedDetails with friendly labels and safe codes", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const client = createFakeClient({
        business_tax_profiles: { data: [], error: null },
        journal_entries: {
          data: null,
          error: { code: "42501", message: "permission denied for table journal_entries" },
        },
        document_tax_snapshots: () => Promise.reject(new Error("document_tax_snapshots timed out")),
      });

      const workspace = await loadBusinessTaxWorkspace("biz-diag", client);
      expect(workspace.degradedDetails).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "journal_entries",
            label: "Journal Entries",
            code: "42501",
            category: "permission",
          }),
          expect.objectContaining({
            table: "document_tax_snapshots",
            label: "Tax Snapshots",
            code: "TIMEOUT",
            category: "timeout",
          }),
        ]),
      );
      expect(workspace.degradedTables).not.toContain("secondary_tax_tables");
    } finally {
      warnSpy.mockRestore();
    }
  });
});
