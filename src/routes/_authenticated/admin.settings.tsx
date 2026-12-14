import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Languages,
  Loader2,
  LogOut,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader, Panel } from "@/components/admin/kit";
import { ANALYTICS_MIGRATION } from "@/components/admin/AnalyticsSetup";
import { analyticsQuery, AnalyticsNotInstalled, presetRange } from "@/lib/admin/analytics";
import { LANGS } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [saving, setSaving] = useState(false);
  const range = useMemo(() => presetRange("today"), []);
  const analytics = useQuery(analyticsQuery(range));
  const installed = analytics.isSuccess;

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error("Use at least 8 characters");
    if (pw !== pw2) return toast.error("The passwords do not match");
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setSaving(false);
    if (error) return toast.error(error.message);
    setPw("");
    setPw2("");
    toast.success("Password changed");
  }
  async function signOut(scope: "local" | "global") {
    await supabase.auth.signOut({ scope });
    navigate({ to: "/admin/login" });
  }

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Settings"
        description="Your administrator account and how the admin console is set up."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Account" description="Signed-in administrator">
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-background/30 p-3">
              <span className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-muted text-sm font-semibold uppercase text-primary">
                {(user?.email ?? "A").slice(0, 1)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{user?.email}</div>
                <div className="text-xs text-muted-foreground">
                  Administrator · last sign-in{" "}
                  {user?.last_sign_in_at
                    ? new Date(user.last_sign_in_at).toLocaleString("en-GB")
                    : "—"}
                </div>
              </div>
            </div>
            <form onSubmit={changePassword} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <KeyRound className="h-4 w-4 text-primary" /> Change password
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pw1" className="text-xs text-muted-foreground">
                    New password
                  </Label>
                  <Input
                    id="pw1"
                    type="password"
                    autoComplete="new-password"
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                    className="border-border bg-background/40"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pw2" className="text-xs text-muted-foreground">
                    Repeat
                  </Label>
                  <Input
                    id="pw2"
                    type="password"
                    autoComplete="new-password"
                    value={pw2}
                    onChange={(e) => setPw2(e.target.value)}
                    className="border-border bg-background/40"
                  />
                </div>
              </div>
              <Button type="submit" size="sm" disabled={saving || !pw}>
                {saving && <Loader2 className="animate-spin" />} Update password
              </Button>
            </form>
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button
                variant="outline"
                size="sm"
                className="border-border"
                onClick={() => signOut("local")}
              >
                <LogOut /> Sign out
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => signOut("global")}
              >
                <LogOut /> Sign out on all devices
              </Button>
            </div>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Website analytics" description="First-party, cookie-less visit counting">
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                {analytics.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : installed ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--admin-success)]" />
                ) : (
                  <XCircle className="h-4 w-4 text-[var(--admin-warning)]" />
                )}
                <span className="font-medium">
                  {analytics.isPending
                    ? "Checking…"
                    : installed
                      ? "Active — visits are being recorded"
                      : analytics.error instanceof AnalyticsNotInstalled
                        ? "Not installed yet"
                        : "Unavailable"}
                </span>
              </div>
              {!installed && !analytics.isPending && (
                <p className="text-muted-foreground">
                  Apply{" "}
                  <code className="rounded bg-muted px-1.5 text-[12px] text-foreground">
                    {ANALYTICS_MIGRATION}
                  </code>{" "}
                  to the database (supabase db push, or Supabase → SQL Editor).
                </p>
              )}
              <ul className="space-y-1.5 text-muted-foreground">
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--admin-success)]" />{" "}
                  No cookies and no identifiers stored on visitors' devices
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--admin-success)]" />{" "}
                  IP addresses are never stored — only a salted, daily-changing hash
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--admin-success)]" />{" "}
                  Do-Not-Track / Global Privacy Control respected; bots and admin pages ignored
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--admin-success)]" />{" "}
                  Readable only by administrators (checked in the database)
                </li>
              </ul>
            </div>
          </Panel>
          <Panel title="Website" description="Public site configuration">
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <Languages className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <div className="font-medium">Languages</div>
                  <div className="text-muted-foreground">
                    {LANGS.map((l) => l.label).join(" · ")} — visitors' choice is remembered and the
                    page is rendered in it from the first byte.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button asChild variant="outline" size="sm" className="border-border">
                  <a href="/" target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Website
                  </a>
                </Button>
                <Button asChild variant="outline" size="sm" className="border-border">
                  <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Sitemap
                  </a>
                </Button>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
