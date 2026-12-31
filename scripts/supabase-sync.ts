import fs from "node:fs";
import path from "node:path";
import { inspectSupabaseEnv } from "@/lib/supabase-sync";
import { runSupabaseSyncAndRestore } from "@/lib/supabase-recovery.server";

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

function parseArgs(argv: string[]) {
  let apply = false;
  let checkEnvOnly = false;
  let skipUsers = false;
  let backupBucket: string | undefined;
  let backupFile: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") apply = true;
    else if (arg === "--check-env") checkEnvOnly = true;
    else if (arg === "--skip-users") skipUsers = true;
    else if (arg === "--bucket" && argv[i + 1]) {
      backupBucket = argv[++i];
    } else if (arg === "--file" && argv[i + 1]) {
      backupFile = argv[++i];
    }
  }
  return { apply, checkEnvOnly, skipUsers, backupBucket, backupFile };
}

async function main() {
  loadDotEnvIfPresent();
  const opts = parseArgs(process.argv.slice(2));
  const envReport = inspectSupabaseEnv(process.env);

  console.log("=== Supabase Connection Check ===");
  console.log(`Project ID : ${envReport.projectId ?? "(not set)"}`);
  console.log(`URL        : ${envReport.url ?? "(not set)"}`);
  console.log(
    `Client Key : ${envReport.clientKeyConfigured ? "configured" : "MISSING/PLACEHOLDER"}`,
  );
  console.log(`Admin Key  : ${envReport.serviceRoleConfigured ? "configured" : "MISSING"}`);
  console.log(`Skip Users : ${opts.skipUsers ? "YES (old accounts excluded)" : "NO"}`);

  if (opts.checkEnvOnly) {
    process.exit(envReport.adminReady && envReport.clientReady ? 0 : 1);
  }

  if (!envReport.adminReady) {
    console.error(
      `\nBlocked: Cannot run database or storage sync because required server keys are missing (${envReport.missing.join(", ")}).`,
    );
    console.error(
      "Add your real SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SERVICE_ROLE_KEY to .env or environment secrets, then re-run.",
    );
    process.exit(1);
  }

  const result = await runSupabaseSyncAndRestore({
    apply: opts.apply,
    backupBucket: opts.backupBucket,
    backupFile: opts.backupFile,
    skipUsers: opts.skipUsers,
  });

  console.log(`\n=== Live Backend Audit (${result.mode.toUpperCase()}) ===`);
  console.table(result.auditBefore.counts);

  console.log("\n=== Integrity Issues Detected (Before) ===");
  const issueSummary = Object.fromEntries(
    Object.entries(result.auditBefore.issues).map(([k, v]) => [k, v.length]),
  );
  console.table(issueSummary);

  if (result.backupFilesLoaded.length > 0) {
    console.log("\nStorage backup files loaded:", result.backupFilesLoaded.join(", "));
  } else {
    console.log("\nNo backup files loaded from Storage (running relational sync check only).");
  }

  if (result.plan.conflicts.length > 0) {
    console.log("\nMerge conflicts / ID remappings:");
    for (const c of result.plan.conflicts) console.log(` - ${c}`);
  }

  if (result.warnings.length > 0) {
    console.log("\nWarnings:");
    for (const w of result.warnings) console.log(` - ${w}`);
  }

  if (result.mode === "apply") {
    console.log("\n=== Applied Repairs & Backup Merge ===");
    console.table(result.applied);
    if (result.auditAfter) {
      console.log(`\nPost-sync health: ${result.auditAfter.healthy ? "HEALTHY" : "NEEDS REVIEW"}`);
    }
  } else {
    console.log("\n=== Planned Changes (Dry Run) ===");
    console.table({
      authUsersToCreate: result.plan.authUsersToCreate.length,
      profilesToUpsert: result.plan.profilesToUpsert.length,
      businessesToInsert: result.plan.businessesToInsert.length,
      businessesToPatch: result.plan.businessesToPatch.length,
      membershipsToInsert: result.plan.membershipsToInsert.length,
      settingsToInsert: result.plan.settingsToInsert.length,
      complianceToInsert: result.plan.complianceToInsert.length,
      onboardingToInsert: result.plan.onboardingToInsert.length,
      warehousesToInsert: result.plan.warehousesToInsert.length,
      subscriptionsToInsert: result.plan.subscriptionsToInsert.length,
      allowlistToInsert: result.plan.allowlistToInsert.length,
      platformAdminsToInsert: result.plan.platformAdminsToInsert.length,
      affiliateApplicationsToInsert: result.plan.affiliateApplicationsToInsert.length,
      affiliatePartnersToInsert: result.plan.affiliatePartnersToInsert.length,
      productsToInsert: result.plan.productsToInsert.length,
      expensesToInsert: result.plan.expensesToInsert.length,
    });
    console.log(
      opts.skipUsers
        ? "\nDry run complete (old users excluded). Re-run with `npm run db:sync:skip-users -- --apply` to apply changes."
        : "\nDry run complete. Re-run with `npm run db:sync:apply` (or add `--skip-users`) to apply changes.",
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
