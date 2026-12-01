import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { localImage } from "@/lib/images";
import { IMAGES } from "@/lib/assets";

const LOGIN_PHOTO = localImage(IMAGES.cellarTable)?.src ?? IMAGES.cellarTable;

export const Route = createFileRoute("/admin/login")({
  ssr: false,
  head: () => ({ meta: [{ title: "Admin — Sabacho" }, { name: "robots", content: "noindex" }] }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Admin look (scoped; removed when leaving the page).
  useEffect(() => {
    document.documentElement.classList.add("admin-theme");
    return () => document.documentElement.classList.remove("admin-theme");
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const { data: isAdmin } = await supabase.rpc("has_role", {
          _user_id: data.session.user.id,
          _role: "admin",
        });
        if (isAdmin) navigate({ to: "/admin" });
      }
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/admin/login` },
        });
        if (error) throw error;
        if (!data.session) {
          toast.success("Check your email to confirm, then sign in.");
          setMode("signin");
          return;
        }
        const { data: claimed } = await supabase.rpc("claim_admin_if_first_user");
        if (!claimed) {
          toast.error("Admin already exists — contact the owner.");
          await supabase.auth.signOut();
          return;
        }
        toast.success("Admin account created.");
        navigate({ to: "/admin" });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error("No user");
        const { data: isAdmin } = await supabase.rpc("has_role", {
          _user_id: user.id,
          _role: "admin",
        });
        if (!isAdmin) {
          await supabase.auth.signOut();
          throw new Error("Not an admin account.");
        }
        toast.success("Welcome");
        navigate({ to: "/admin" });
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-background text-foreground lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-border lg:block">
        <img
          src={LOGIN_PHOTO}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-60"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-background/10" />
        <div className="relative flex h-full flex-col justify-between p-10">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-[oklch(0.86_0.11_85)] to-[oklch(0.68_0.12_70)] text-sm font-bold text-[oklch(0.18_0.02_70)]">
              S
            </span>
            <span className="text-sm font-semibold tracking-[0.18em]">SABACHO</span>
          </Link>
          <div className="max-w-md">
            <p className="text-2xl font-semibold leading-snug tracking-tight">
              Bookings, analytics, photos and content — one calm place to run the marani.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">Sabacho Marani · Kakheti, Georgia</p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="text-sm font-semibold tracking-[0.18em] text-primary">SABACHO</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === "signup" ? "Create the admin account" : "Welcome back"}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {mode === "signup" ? t("admin.signup_hint") : "Sign in to the SABACHO admin console."}
          </p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-email" className="text-xs text-muted-foreground">
                {t("admin.email")}
              </Label>
              <Input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-10 border-border bg-card/60"
                autoComplete="email"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-password" className="text-xs text-muted-foreground">
                {t("admin.password")}
              </Label>
              <Input
                id="admin-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 border-border bg-card/60"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            </div>
            <Button type="submit" disabled={loading} className="h-10 w-full">
              {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
              {mode === "signup" ? "Create account" : t("admin.signin")}
            </Button>
          </form>
          <button
            type="button"
            onClick={() => setMode((m) => (m === "signin" ? "signup" : "signin"))}
            className="mt-5 w-full text-center text-xs text-muted-foreground hover:text-foreground"
          >
            {mode === "signin" ? t("admin.signup_hint") : "← Back to sign in"}
          </button>
        </div>
      </div>
    </div>
  );
}
