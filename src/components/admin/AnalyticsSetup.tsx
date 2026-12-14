import { Activity, ShieldCheck } from "lucide-react";

export const ANALYTICS_MIGRATION = "supabase/migrations/20261201090000_site_analytics.sql";

/** Shown instead of traffic numbers until the analytics database objects are installed. */
export function AnalyticsSetup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="admin-rise relative overflow-hidden rounded-xl border border-primary/25 bg-gradient-to-br from-primary/[0.07] via-card/80 to-card/80 p-5">
      <div className="flex items-start gap-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
          <Activity className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 text-sm">
          <h3 className="font-semibold text-foreground">
            Website analytics is not switched on yet
          </h3>
          <p className="mt-1 text-muted-foreground">
            Visitor numbers are shown as <span className="text-foreground">Not tracked</span> — not
            zero — until the analytics tables exist. Booking statistics below are real and already
            work.
          </p>
          {!compact && (
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                Apply the database migration{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-[12px] text-foreground">
                  {ANALYTICS_MIGRATION}
                </code>{" "}
                — run <code className="text-foreground">supabase db push</code>, or paste the file
                into Supabase → SQL Editor → Run.
              </li>
              <li>
                Publish the website. Visits are counted from that moment on (there is no historical
                data to import).
              </li>
            </ol>
          )}
          <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--admin-success)]" aria-hidden="true" />
            Privacy-friendly: no cookies, no stored IP addresses, Do-Not-Track respected.
          </p>
        </div>
      </div>
    </div>
  );
}
