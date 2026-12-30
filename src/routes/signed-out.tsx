import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { PrimaryButton } from "@/components/shop-ui";

export const Route = createFileRoute("/signed-out")({
  component: SignedOutPage,
});

function SignedOutPage() {
  const navigate = useNavigate();

  return (
    <div className="public-jakarta flex min-h-screen items-center justify-center bg-background px-5 py-10 sm:px-8">
      <div className="w-full max-w-sm rounded-[28px] bg-card p-8 text-center shadow-xs ring-1 ring-border">
        <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-secondary text-primary">
          <LogOut className="size-7" />
        </div>
        <h1 className="mt-5 font-display text-[2rem] font-bold leading-tight text-foreground md:text-[3rem]">
          You are signed out
        </h1>
        <p className="mt-2 text-base text-muted-foreground">
          See you next shift. Your shop data stays saved.
        </p>
        <div className="mt-6">
          <PrimaryButton onClick={() => navigate({ to: "/auth" })}>Sign back in</PrimaryButton>
        </div>
      </div>
    </div>
  );
}
