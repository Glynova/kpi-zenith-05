import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Shield } from "lucide-react";
import { toast } from "sonner";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { supabase } from "@/integrations/supabase/client";
import { amIPlatformAdmin } from "@/lib/billing.functions";

export const Route = createFileRoute("/admin/login")({
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured()) {
      toast.error("Supabase connection is not configured yet.");
      return;
    }
    if (!email.trim() || !password) {
      toast.error("Please enter your staff email and password.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setLoading(false);
      toast.error(error.message);
      return;
    }
    try {
      const check = await amIPlatformAdmin();
      if (!check.isPlatformAdmin) {
        await supabase.auth.signOut();
        setLoading(false);
        toast.error("This account does not have platform admin access.");
        return;
      }
      setLoading(false);
      navigate({ to: "/admin" });
    } catch {
      setLoading(false);
      toast.error("Could not verify admin permissions.");
    }
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Admin sign in" subtitle="For Daraven platform staff only." backTo="/" />
        <form onSubmit={handleLogin} className="space-y-4">
          <GroupCard className="space-y-4 p-5 sm:p-6">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#08122F] text-[#E3B055]">
              <Shield className="size-6" />
            </div>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Staff email"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </GroupCard>
          <PrimaryButton type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Open Admin"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}
