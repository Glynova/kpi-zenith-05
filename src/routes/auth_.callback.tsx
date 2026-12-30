import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";

function CallbackHandler() {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const finish = async () => {
      if (!isSupabaseConfigured()) {
        void navigate({ to: "/auth", replace: true });
        return;
      }
      const otp = parseCallbackOtpParams(window.location.search);
      if (otp) {
        await supabase.auth
          .verifyOtp({ token_hash: otp.tokenHash, type: otp.type })
          .catch(() => {});
      }
      const dest = await postAuthDestination().catch(() => "/auth" as const);
      if (active) void navigate({ to: dest, replace: true });
    };
    void finish();
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5">
      <ShopLoadingState label="Completing sign in..." />
    </div>
  );
}

export const Route = createFileRoute("/auth_/callback")({
  component: CallbackHandler,
});
