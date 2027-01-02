export const REGISTER_OVERRIDE_MIGRATION_MESSAGE =
  "Per-register MIN, S/N, and PTU overrides require the latest database update (20261222000100_z_reading_reconciliation_and_sequence.sql). Store-wide defaults already save cleanly in Store & Tax Setup.";

export const MISSING_COMPLIANCE_TABLE_WARNING =
  "Shop created, but public.business_compliance is not installed yet. Run docs/database/repair-compliance-foundation.sql in Supabase SQL Editor to enable full compliance and receipt metadata.";

export const MISSING_ADMIN_TABLE_WARNING =
  "Admin portal tables are not installed yet in Supabase. Run docs/database/repair-admin-foundation.sql in Supabase SQL Editor to enable admin access and reload the schema cache.";

export const PRODUCTS_MIGRATION_MESSAGE =
  "Your Supabase database is missing canonical columns on public.products (such as is_purchasable or consumption_mode). Run supabase/migrations/20261231000300_sync_full_products_schema_parity.sql in Supabase SQL Editor and reload the schema cache.";

/**
 * Strict allowlist of optional made-from and extended item columns on `public.products`
 * that may be safely omitted when saving against an older/stale PostgREST schema cache.
 * Core required columns (id, business_id, name, selling_price, cost_price, stock, status)
 * are intentionally excluded.
 */
export const OPTIONAL_PRODUCT_SCHEMA_COLUMNS = [
  "consumption_mode",
  "output_quantity",
  "labor_hours",
  "labor_rate",
  "overhead_per_unit",
  "item_type",
  "item_subtype",
  "costing_method",
  "track_stock",
  "last_purchase_cost",
  "default_tax_type",
  "bundle_fixed_price",
  "has_bom",
  "has_variants",
  "image_urls",
  "negative_stock_mode",
  "is_purchasable",
  "is_sellable",
  "inventory_model",
  "product_type",
  "average_cost",
  "track_serial",
  "track_batch",
  "track_expiry",
  "track_warranty",
  "default_location_id",
  "image_url",
  "min_stock",
  "reorder_level",
  "reorder_quantity",
  "tax_rate",
  "barcode",
  "description",
  "brand",
  "category_id",
  "supplier_id",
  "variant_options",
] as const;

const OPTIONAL_Z_READING_REGISTER_COLUMNS = new Set([
  "machine_id_no",
  "serial_number",
  "pos_ptu_no",
]);

function readErrorParts(error: unknown): { code: string; message: string } {
  if (!error || typeof error !== "object") {
    return { code: "", message: String(error ?? "") };
  }
  const rec = error as Record<string, unknown>;
  const parts = [rec.message, rec.details, rec.hint]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");
  return {
    code: typeof rec.code === "string" ? rec.code : "",
    message: parts || String(error),
  };
}

/**
 * Extracts the missing column name from PostgREST schema-cache errors (PGRST204)
 * or PostgreSQL undefined-column errors (42703).
 */
export function extractMissingSchemaColumn(error: unknown): string | null {
  const { code, message } = readErrorParts(error);
  if (!message) return null;

  // PostgREST: "Could not find the 'pos_serial_no' column of 'business_compliance' in the schema cache"
  const postgrestMatch = message.match(/could not find the ['"]?([a-zA-Z0-9_]+)['"]? column/i);
  if (postgrestMatch?.[1]) {
    return postgrestMatch[1];
  }

  // PostgreSQL: column "pos_serial_no" of relation "business_compliance" does not exist
  const pgQuotedMatch = message.match(
    /column ["']([a-zA-Z0-9_]+)["'](?: of relation .+)? does not exist/i,
  );
  if (pgQuotedMatch?.[1] && (code === "42703" || /does not exist/i.test(message))) {
    return pgQuotedMatch[1];
  }

  // PostgreSQL unquoted: column business_compliance.pos_serial_no does not exist
  const pgUnquotedMatch = message.match(
    /column (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+) does not exist/i,
  );
  if (pgUnquotedMatch?.[1] && (code === "42703" || /schema cache/i.test(message))) {
    return pgUnquotedMatch[1];
  }

  return null;
}

export function isMissingSchemaColumnError(error: unknown): boolean {
  const { code, message } = readErrorParts(error);
  return (
    code === "PGRST204" ||
    code === "42703" ||
    extractMissingSchemaColumn(error) !== null ||
    /schema cache/i.test(message)
  );
}

export function isMissingZReadingRegisterColumnError(error: unknown): boolean {
  const col = extractMissingSchemaColumn(error);
  return col !== null && OPTIONAL_Z_READING_REGISTER_COLUMNS.has(col);
}

function normalizeTableName(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase();
  const dot = trimmed.lastIndexOf(".");
  return dot >= 0 ? trimmed.slice(dot + 1) : trimmed;
}

/**
 * Extracts the missing table name from PostgREST schema-cache errors (PGRST205)
 * or PostgreSQL undefined-table errors (42P01).
 */
export function extractMissingSchemaTable(error: unknown): string | null {
  const { code, message } = readErrorParts(error);
  if (!message) return null;

  // PostgREST: "Could not find the table 'public.legal_entities' in the schema cache"
  const postgrestMatch = message.match(/could not find the table ['"]?([a-zA-Z0-9_.-]+)['"]?/i);
  if (postgrestMatch?.[1]) {
    return normalizeTableName(postgrestMatch[1]);
  }

  // PostgreSQL: relation "public.legal_entities" does not exist
  // Skip column-missing messages like: column "x" of relation "y" does not exist
  if (!/\bcolumn\b.+\bof relation\b/i.test(message)) {
    const pgRelationMatch = message.match(/relation ['"]?([a-zA-Z0-9_.-]+)['"]? does not exist/i);
    if (pgRelationMatch?.[1] && (code === "42P01" || /does not exist/i.test(message))) {
      return normalizeTableName(pgRelationMatch[1]);
    }
  }

  return null;
}

/**
 * Detects whether an error indicates a missing database table in PostgREST (PGRST205)
 * or PostgreSQL (42P01), optionally scoped to a specific table name.
 */
export function isMissingSchemaTableError(error: unknown, tableName?: string): boolean {
  if (!error) return false;
  const { code } = readErrorParts(error);
  const extracted = extractMissingSchemaTable(error);

  if (tableName) {
    const expected = normalizeTableName(tableName);
    if (extracted !== null) {
      return extracted === expected;
    }
    return code === "PGRST205" || code === "42P01";
  }

  return extracted !== null || code === "PGRST205" || code === "42P01";
}

/**
 * Detects whether an error indicates a missing database RPC function in PostgREST (PGRST202)
 * or PostgreSQL (42883), optionally scoped to a specific function name.
 */
export function isMissingSchemaRpcError(error: unknown, functionName?: string): boolean {
  if (!error) return false;
  const { code, message } = readErrorParts(error);
  const lower = message.toLowerCase();

  if (functionName) {
    const fn = functionName.trim().toLowerCase().replace(/^public\./, "");
    const mentionsFn =
      lower.includes(`public.${fn}`) ||
      lower.includes(`function ${fn}`) ||
      lower.includes(`'${fn}'`) ||
      lower.includes(`"${fn}"`);
    if (mentionsFn) {
      return (
        code === "PGRST202" ||
        code === "42883" ||
        /could not find the function|does not exist|schema cache/i.test(message)
      );
    }
  }

  return (
    code === "PGRST202" ||
    code === "42883" ||
    /could not find the function/i.test(message) ||
    /function\s+.+\s+does not exist/i.test(message)
  );
}

/**
 * Retries a Supabase insert/upsert/update by removing only the exact column(s)
 * reported missing from the PostgREST schema cache (bounded retry loop).
 */
export async function executeWithMissingColumnFallback<
  T extends Record<string, unknown>,
  TResult = unknown,
>(
  initialPayload: T,
  run: (payload: Record<string, unknown>) => PromiseLike<{ data?: TResult; error: unknown }>,
  options?: {
    allowedColumnsToStrip?: readonly string[];
    maxRetries?: number;
  },
): Promise<{
  data: TResult | undefined;
  error: unknown;
  strippedColumns: string[];
}> {
  const allowlist = options?.allowedColumnsToStrip ? new Set(options.allowedColumnsToStrip) : null;
  const maxRetries = Math.max(1, options?.maxRetries ?? 6);
  const currentPayload: Record<string, unknown> = { ...initialPayload };
  const strippedColumns: string[] = [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await run(currentPayload);
    if (!res.error) {
      return { data: res.data, error: null, strippedColumns };
    }

    const missingCol = extractMissingSchemaColumn(res.error);
    const canStrip =
      missingCol !== null &&
      Object.prototype.hasOwnProperty.call(currentPayload, missingCol) &&
      (!allowlist || allowlist.has(missingCol)) &&
      attempt < maxRetries;

    if (!canStrip) {
      return { data: res.data, error: res.error, strippedColumns };
    }

    delete currentPayload[missingCol];
    strippedColumns.push(missingCol);
  }

  return { data: undefined, error: null, strippedColumns };
}
