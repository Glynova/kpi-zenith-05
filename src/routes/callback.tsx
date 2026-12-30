import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";

/**
 * Alias route preventing /callback redirects from falling through to the
 * dynamic /$username referral route and rendering "Nothing found".
 */
export const Route = createFileRoute("/callback")({
  ssr: false,
  component: CallbackAliasRedirect,
});

function CallbackAliasRedirect() {
  useEffect(() => {
    const target = `/auth/callback${window.location.search}${window.location.hash}`;
    window.location.replace(target);
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center gap-3 bg-background px-5 text-sm text-muted-foreground">
      <Loader2 className="size-5 animate-spin" /> Completing sign-in…
    </div>
  );
}
