// Compatibility shim replacing the legacy Lovable Cloud OAuth broker
// with native Supabase Auth OAuth.

import { supabase } from "../supabase/client";

type SignInOptions = {
  redirect_uri?: string;
  extraParams?: Record<string, string>;
};

export type NativeOAuthResult = {
  error: Error | null;
  redirected?: true;
  tokens?: { access_token: string; refresh_token: string };
};

export const lovable = {
  auth: {
    signInWithOAuth: async (
      provider: "google" | "apple" | "microsoft" | "lovable",
      opts?: SignInOptions,
    ): Promise<NativeOAuthResult> => {
      try {
        if (provider === "lovable") {
          return {
            error: new Error("Legacy Lovable sign-in has been retired. Use email or Google."),
          };
        }
        const supabaseProvider = provider === "microsoft" ? "azure" : provider;
        const { scopes, ...queryParams } = opts?.extraParams ?? {};
        const { error } = await supabase.auth.signInWithOAuth({
          provider: supabaseProvider,
          options: {
            redirectTo: opts?.redirect_uri,
            ...(scopes ? { scopes } : {}),
            ...(Object.keys(queryParams).length > 0 ? { queryParams } : {}),
          },
        });

        if (error) {
          return { error: new Error(error.message || "Could not start OAuth sign-in.") };
        }

        return { error: null, redirected: true };
      } catch (e) {
        return { error: e instanceof Error ? e : new Error(String(e)) };
      }
    },
  },
};
