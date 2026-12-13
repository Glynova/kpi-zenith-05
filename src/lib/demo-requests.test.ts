/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";

import {
  computeDemoRequestCounts,
  formatDemoPlanLabel,
  isDemoEmailValid,
  normalizeDemoSourcePage,
} from "@/lib/demo-requests";
import {
  getAdminDemoRequestCounts,
  listDemoRequestsForAdmin,
  submitDemoRequestRecord,
  updateDemoRequestByAdmin,
} from "@/lib/demo-requests.server";

type FakeDbOptions = {
  tableMissing?: boolean;
};

function createFakeAdminClient(options: FakeDbOptions = {}) {
  const demoTableRows: any[] = [];
  const platformSettings = new Map<string, any>();

  const missingError = {
    code: "42P01",
    message: 'relation "public.demo_requests" does not exist',
  };

  return {
    from(table: string) {
      if (table === "demo_requests") {
        return {
          insert(payload: any) {
            return {
              select() {
                return {
                  async single() {
                    if (options.tableMissing) return { data: null, error: missingError };
                    const row = {
                      id: `row-${demoTableRows.length + 1}`,
                      ...payload,
                    };
                    demoTableRows.push(row);
                    return { data: row, error: null };
                  },
                };
              },
            };
          },
          select() {
            return {
              order() {
                return {
                  async limit(limitCount: number) {
                    if (options.tableMissing) return { data: null, error: missingError };
                    const sorted = [...demoTableRows]
                      .sort(
                        (a, b) =>
                          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
                      )
                      .slice(0, limitCount);
                    return { data: sorted, error: null };
                  },
                };
              },
            };
          },
          update(patch: any) {
            return {
              eq(_col: string, id: string) {
                return {
                  select() {
                    return {
                      async maybeSingle() {
                        if (options.tableMissing) return { data: null, error: missingError };
                        const idx = demoTableRows.findIndex((r) => r.id === id);
                        if (idx === -1) return { data: null, error: null };
                        demoTableRows[idx] = { ...demoTableRows[idx], ...patch };
                        return { data: demoTableRows[idx], error: null };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }

      if (table === "platform_settings") {
        return {
          select() {
            return {
              eq(_col: string, key: string) {
                return {
                  async maybeSingle() {
                    return {
                      data: platformSettings.has(key) ? { value: platformSettings.get(key) } : null,
                      error: null,
                    };
                  },
                };
              },
            };
          },
          async upsert(payload: any) {
            platformSettings.set(payload.key, payload.value);
            return { error: null };
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
  };
}

describe("demo-requests validation and formatting", () => {
  it("normalizes source pages and rejects untrusted paths", () => {
    expect(normalizeDemoSourcePage("/")).toBe("/");
    expect(normalizeDemoSourcePage("/website")).toBe("/website");
    expect(normalizeDemoSourcePage("/website?utm=abc#demo")).toBe("/website");
    expect(normalizeDemoSourcePage("/evil/path")).toBe("/");
  });

  it("validates email syntax and formats All-Access plan labels", () => {
    expect(isDemoEmailValid("Owner@Company.com")).toBe(true);
    expect(isDemoEmailValid("not-an-email")).toBe(false);
    expect(formatDemoPlanLabel("all_access_1y")).toContain("1 Year");
    expect(formatDemoPlanLabel(null)).toContain("1 Month");
  });
});

describe("demo-requests server persistence", () => {
  it("records repeat submissions as separate newest-first rows and updates status/notes", async () => {
    const admin = createFakeAdminClient({ tableMissing: false });

    const first = await submitDemoRequestRecord(admin, {
      email: "Founder@Acme.ph",
      sourcePage: "/",
      selectedPlanSlug: "all_access_1m",
    });

    await new Promise((r) => setTimeout(r, 5));

    const second = await submitDemoRequestRecord(admin, {
      email: "founder@acme.ph",
      sourcePage: "/website",
      selectedPlanSlug: "all_access_1y",
    });

    expect(first.id).not.toBe(second.id);
    expect(second.email).toBe("founder@acme.ph");
    expect(second.sourcePage).toBe("/website");
    expect(second.selectedPlanSlug).toBe("all_access_1y");

    const listed = await listDemoRequestsForAdmin(admin);
    expect(listed.items).toHaveLength(2);
    expect(listed.items[0].id).toBe(second.id);
    expect(listed.counts).toEqual({
      total: 2,
      newCount: 2,
      scheduledCount: 0,
      completedCount: 0,
    });

    const updated = await updateDemoRequestByAdmin(admin, "admin-1", {
      id: second.id,
      status: "scheduled",
      notes: "Booked Thursday 2 PM walkthrough.",
    });

    expect(updated.status).toBe("scheduled");
    expect(updated.notes).toBe("Booked Thursday 2 PM walkthrough.");

    const counts = await getAdminDemoRequestCounts(admin);
    expect(counts).toEqual({ total: 2, newCount: 1 });
  });

  it("persists seamlessly into platform_settings fallback when demo_requests table is missing", async () => {
    const admin = createFakeAdminClient({ tableMissing: true });

    const created = await submitDemoRequestRecord(admin, {
      email: "ops@merchant.com",
      sourcePage: "/website",
      selectedPlanSlug: "all_access_5y",
    });

    const listed = await listDemoRequestsForAdmin(admin);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0].email).toBe("ops@merchant.com");
    expect(listed.items[0].selectedPlanSlug).toBe("all_access_5y");

    const updated = await updateDemoRequestByAdmin(admin, "admin-2", {
      id: created.id,
      status: "completed",
      notes: "Demo completed and onboarded.",
    });

    expect(updated.status).toBe("completed");
    expect(computeDemoRequestCounts((await listDemoRequestsForAdmin(admin)).items)).toEqual({
      total: 1,
      newCount: 0,
      scheduledCount: 0,
      completedCount: 1,
    });
  });
});
