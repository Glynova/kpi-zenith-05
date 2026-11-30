/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type PublicSchema = Database["public"];
export type TableName = keyof PublicSchema["Tables"];
export type RpcName = keyof PublicSchema["Functions"];

export type TypedRow<T extends TableName> = PublicSchema["Tables"][T]["Row"];
export type TypedInsert<T extends TableName> = PublicSchema["Tables"][T]["Insert"];
export type TypedUpdate<T extends TableName> = PublicSchema["Tables"][T]["Update"];

/** Strongly-typed Supabase client backed by generated `Database` schema types. */
export const typedDb: SupabaseClient<Database> = supabase;

/** Typed wrapper around `typedDb.rpc` so argument and return types are checked at compile time. */
export function callRpc<F extends RpcName>(
  fn: F,
  ...args: PublicSchema["Functions"][F]["Args"] extends never
    ? []
    : [args: PublicSchema["Functions"][F]["Args"]]
) {
  const [params] = args;
  return typedDb.rpc(fn, params as never);
}

/**
 * Loosely-typed data client retained only for generic dynamic-table screens
 * such as ResourcePage while callers migrate to `typedDb`.
 */
export const db = supabase as any;

export type Row = Record<string, any>;
