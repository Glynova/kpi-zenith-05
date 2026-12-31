import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  classifySupabaseServiceRoleKey,
  EXPECTED_SUPABASE_PROJECT_ID,
  extractSupabaseProjectId,
  readServerSupabaseEnv,
} from "@/lib/env";
import {
  buildReadinessReport,
  CORE_CHECK_RPCS,
  EXTRA_APP_TABLES,
  extractSchemaNamesFromTypes,
  REQUIRED_STORAGE_BUCKETS,
} from "@/lib/supabase-readiness";

function loadDotEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function discoverExposedSchemaViaOpenApi(
  url: string,
  serviceRoleKey: string,
): Promise<{ tables: Set<string>; rpcs: Set<string> } | null> {
  const baseUrl = url.replace(/\/+$/, "");
  const res = await fetch(`${baseUrl}/rest/v1/`, {
    method: "GET",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      Accept: "application/openapi+json",
    },
  });
  if (!res.ok) return null;
  const spec = (await res.json()) as { paths?: Record<string, unknown> };
  const paths = spec.paths ?? {};
  const tables = new Set<string>();
  const rpcs = new Set<string>();
  for (const p of Object.keys(paths)) {
    if (p.startsWith("/rpc/")) {
      const fnName = p.slice("/rpc/".length).trim();
      if (fnName) rpcs.add(fnName);
    } else if (p.startsWith("/") && p.length > 1 && !p.includes("/", 1)) {
      tables.add(p.slice(1));
    }
  }
  return { tables, rpcs };
}

async function main() {
  loadDotEnvIfPresent();
  const { url, serviceRoleKey } = readServerSupabaseEnv();
  const keyKind = classifySupabaseServiceRoleKey(serviceRoleKey);

  console.log("=== Daraven Supabase Readiness Audit (Read-Only, Non-Secret) ===");
  if (!url || !serviceRoleKey) {
    const missing = [
      ...(!url ? ["SUPABASE_URL"] : []),
      ...(!serviceRoleKey ? ["SUPABASE_SERVICE_ROLE_KEY"] : []),
    ];
    console.error(`Blocked: Missing required server secret(s): ${missing.join(", ")}.`);
    console.error("Add them to .env (local CLI) or Settings > Secrets, then re-run.");
    process.exit(1);
  }
  if (keyKind === "publishable_mistake") {
    console.error(
      "Blocked: SUPABASE_SERVICE_ROLE_KEY looks like a publishable or anon key. Replace it with the server secret key.",
    );
    process.exit(1);
  }

  const projectId = extractSupabaseProjectId(url);
  console.log(
    `Target Project : ${projectId ?? "(custom host)"} (expected: ${EXPECTED_SUPABASE_PROJECT_ID})`,
  );
  console.log(`Key Type       : ${keyKind}`);

  const typesPath = path.resolve(process.cwd(), "src/integrations/supabase/types.ts");
  const typesSource = fs.readFileSync(typesPath, "utf8");
  const parsed = extractSchemaNamesFromTypes(typesSource);
  const expectedTables = [...new Set([...parsed.tables, ...EXTRA_APP_TABLES])];
  const expectedRpcs = [...new Set([...parsed.functions, ...CORE_CHECK_RPCS])];

  // 1. Discover tables & RPCs safely via PostgREST OpenAPI spec (no row reads, no RPC executions)
  const openApi = await discoverExposedSchemaViaOpenApi(url, serviceRoleKey);
  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const presentTables = new Set<string>(openApi?.tables ?? []);
  const presentRpcs = new Set<string>(openApi?.rpcs ?? []);

  // Fallback per-table head check if OpenAPI spec is disabled
  if (!openApi) {
    console.log("OpenAPI spec unavailable; falling back to head-only table checks...");
    for (const tbl of expectedTables) {
      const { error } = await admin.from(tbl).select("*", { head: true, count: "exact" });
      if (!error) {
        presentTables.add(tbl);
      }
    }
  }

  // 2. Check storage buckets (metadata only)
  const { data: buckets, error: bucketErr } = await admin.storage.listBuckets();
  if (bucketErr) {
    console.error(`Storage bucket check failed: ${bucketErr.message}`);
    process.exit(1);
  }
  const presentBuckets = (buckets ?? []).map((b) => b.id);

  const report = buildReadinessReport({
    targetUrl: url,
    expectedTables,
    presentTables,
    expectedRpcs,
    presentRpcs,
    presentBuckets,
  });

  console.log("\n=== Summary ===");
  console.table({
    tables: `${report.tables.presentCount} / ${report.tables.expectedCount}`,
    rpcs: openApi
      ? `${report.rpcs.presentCount} / ${report.rpcs.expectedCount}`
      : "OpenAPI unavailable",
    storageBuckets: `${report.buckets.presentCount} / ${REQUIRED_STORAGE_BUCKETS.length}`,
  });

  if (report.buckets.missing.length > 0) {
    console.log("\nMissing Storage Buckets:");
    for (const b of report.buckets.missing) console.log(` - ${b}`);
  }

  if (report.tables.missing.length > 0) {
    console.log(`\nMissing Tables (${report.tables.missing.length}):`);
    for (const t of report.tables.missing) console.log(` - ${t}`);
  }

  if (openApi && report.rpcs.missing.length > 0) {
    console.log(`\nMissing RPC Functions (${report.rpcs.missing.length}):`);
    for (const fn of report.rpcs.missing) console.log(` - ${fn}`);
  }

  console.log("\n=== Historical SQL Groups Absent from Repository Snapshot ===");
  for (const grp of report.absentHistoricalGroups) {
    console.log(` - ${grp.prefix} (${grp.area}): ${grp.examples.join(", ")}`);
  }

  console.log(
    report.readyForCoreApp
      ? "\nStatus: CORE SCHEMA & STORAGE READY."
      : "\nStatus: ACTION REQUIRED — apply supabase/migrations/ to provision missing tables/buckets.",
  );
  process.exit(report.readyForCoreApp ? 0 : 2);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Readiness check failed.");
  process.exit(1);
});
