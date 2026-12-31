import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link, useRouter } from "@tanstack/react-router";
import { AlertCircle } from "lucide-react";

type RouteErrorFallbackProps = ErrorComponentProps & {
  homeTo?: "/dashboard" | "/admin" | "/affiliate" | "/";
  homeLabel?: string;
};

export function RouteErrorFallback({
  reset,
  homeTo = "/dashboard",
  homeLabel = "Go to dashboard",
}: RouteErrorFallbackProps) {
  const router = useRouter();

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center justify-center py-12 text-center">
      <div className="w-full rounded-[14px] border border-border bg-card p-6 shadow-xs sm:p-8">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-[10px] bg-destructive/12 text-destructive">
          <AlertCircle className="size-5" aria-hidden="true" />
        </div>
        <h2 className="font-display text-lg font-bold text-foreground">Could not load this page</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          A temporary error interrupted this screen. Try again or return home.
        </p>
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => {
              void router.invalidate();
              reset();
            }}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            Try again
          </button>
          <Link
            to={homeTo}
            className="inline-flex h-10 items-center justify-center rounded-[10px] border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-muted/60"
          >
            {homeLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
