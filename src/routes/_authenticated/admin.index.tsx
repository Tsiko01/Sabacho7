import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarClock,
  Eye,
  Images,
  Inbox,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader, Panel, StatCard, StatusBadge } from "@/components/admin/kit";
import { fmtDate, fmtNumber, fmtRelative, pctChange } from "@/lib/admin/format";
import { DonutChart, LegendList, TrafficChart } from "@/components/admin/charts";
import { AnalyticsSetup } from "@/components/admin/AnalyticsSetup";
import {
  analyticsQuery,
  AnalyticsNotInstalled,
  presetRange,
  rangeDayKeys,
} from "@/lib/admin/analytics";
import { bookingsQuery, countByStatus, experienceLabel, inRange } from "@/lib/admin/bookings";
import { fetchMediaMap, mediaKey } from "@/lib/gallery-media";
import { resolveImage } from "@/lib/images";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: Dashboard,
});

function greeting() {
  const h = new Date().getHours();
  return h < 5
    ? "Good night"
    : h < 12
      ? "Good morning"
      : h < 18
        ? "Good afternoon"
        : "Good evening";
}

function Dashboard() {
  const range = useMemo(() => presetRange("30d"), []);
  const prevFrom = useMemo(
    () => new Date(range.from.getTime() - (range.to.getTime() - range.from.getTime())),
    [range],
  );
  const analytics = useQuery(analyticsQuery(range));
  const notInstalled = analytics.error instanceof AnalyticsNotInstalled;
  const bookings = useQuery(bookingsQuery);
  const all = bookings.data ?? [];

  const inPeriod = all.filter((b) => inRange(b.created_at, range.from, range.to));
  const inPrev = all.filter((b) => inRange(b.created_at, prevFrom, range.from));
  const statusAll = countByStatus(all);
  const today = new Date().toISOString().slice(0, 10);
  const in14 = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const upcoming = all
    .filter((b) => b.booking_date >= today && b.booking_date <= in14 && b.status !== "cancelled")
    .sort((a, b) =>
      (a.booking_date + (a.booking_time ?? "")).localeCompare(
        b.booking_date + (b.booking_time ?? ""),
      ),
    );

  const traffic = useMemo(() => {
    const byDay = new Map((analytics.data?.daily ?? []).map((d) => [d.day, d]));
    return rangeDayKeys(range).map((k) => {
      const d = byDay.get(k);
      return {
        label: new Date(`${k}T00:00:00`).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
        }),
        views: d?.views ?? 0,
        visitors: d?.visitors ?? 0,
      };
    });
  }, [analytics.data, range]);

  const gallery = useQuery({
    queryKey: ["admin-dashboard-gallery"],
    queryFn: async () => {
      const [rows, media] = await Promise.all([
        supabase.from("gallery_images").select("image_url, active"),
        fetchMediaMap().catch(() => ({})),
      ]);
      const list = rows.data ?? [];
      const pending = list.filter(
        (r) => mediaKey(r.image_url) && !resolveImage(r.image_url, media)?.optimized,
      ).length;
      return { total: list.length, active: list.filter((r) => r.active).length, pending };
    },
    staleTime: 60_000,
  });

  const a = analytics.data;
  const visitorsDelta = a ? pctChange(a.totals.visitors, a.previous.visitors) : null;
  const viewsDelta = a ? pctChange(a.totals.views, a.previous.views) : null;
  const notTracked = notInstalled
    ? "Website analytics is not installed yet — see the setup card below."
    : undefined;

  return (
    <>
      <PageHeader
        eyebrow={new Date().toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
        title={`${greeting()}.`}
        description="Here is how SABACHO is doing over the last 30 days."
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="border-border bg-card/60">
              <Link to="/admin/gallery" search={{ upload: true }}>
                <Upload aria-hidden="true" /> Upload photos
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/admin/analytics">
                Analytics <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Visitors"
          icon={<Users />}
          value={fmtNumber(a?.totals.visitors)}
          delta={visitorsDelta}
          loading={analytics.isPending}
          unavailable={notTracked}
          hint="Last 30 days, counted per day"
        />
        <StatCard
          label="Page views"
          icon={<Eye />}
          value={fmtNumber(a?.totals.views)}
          delta={viewsDelta}
          loading={analytics.isPending}
          unavailable={notTracked}
          hint="Last 30 days"
        />
        <StatCard
          label="Booking requests"
          icon={<Inbox />}
          value={fmtNumber(inPeriod.length)}
          delta={pctChange(inPeriod.length, inPrev.length)}
          loading={bookings.isPending}
          hint={`${countByStatus(inPeriod).confirmed} confirmed in the last 30 days`}
        />
        <StatCard
          accent
          label="Awaiting your reply"
          icon={<CalendarClock />}
          value={fmtNumber(statusAll.pending)}
          loading={bookings.isPending}
          footer={
            <Link
              to="/admin/bookings"
              search={{ status: "pending" }}
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              Review pending <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          }
        />
      </div>

      {notInstalled && (
        <div className="mt-4">
          <AnalyticsSetup />
        </div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel
          title="Website traffic"
          description="Daily visitors and page views, last 30 days"
          className="xl:col-span-2"
        >
          {analytics.isPending ? (
            <Skeleton className="h-[260px] w-full bg-muted" />
          ) : notInstalled ? (
            <EmptyState
              icon={<Eye />}
              title="No traffic data yet"
              description="The chart fills in automatically once analytics is switched on."
              className="h-[260px]"
            />
          ) : (
            <TrafficChart data={traffic} />
          )}
        </Panel>
        <Panel title="Booking status" description="All requests to date">
          {bookings.isPending ? (
            <Skeleton className="h-[220px] w-full bg-muted" />
          ) : all.length === 0 ? (
            <EmptyState icon={<Inbox />} title="No bookings yet" className="h-[220px]" />
          ) : (
            <div className="space-y-4">
              <DonutChart
                centerLabel="requests"
                data={[
                  {
                    key: "confirmed",
                    label: "Confirmed",
                    value: statusAll.confirmed,
                    color: "var(--admin-success)",
                  },
                  {
                    key: "pending",
                    label: "Pending",
                    value: statusAll.pending,
                    color: "var(--admin-warning)",
                  },
                  {
                    key: "cancelled",
                    label: "Cancelled",
                    value: statusAll.cancelled,
                    color: "var(--chart-2)",
                  },
                ]}
              />
              <LegendList
                items={[
                  { label: "Confirmed", value: statusAll.confirmed, color: "var(--admin-success)" },
                  { label: "Pending", value: statusAll.pending, color: "var(--admin-warning)" },
                  { label: "Cancelled", value: statusAll.cancelled, color: "var(--chart-2)" },
                ]}
              />
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel
          title="Upcoming visits"
          description="Next 14 days (pending and confirmed)"
          bodyClassName="p-0"
          actions={
            <Button asChild variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground">
              <Link to="/admin/bookings">All bookings</Link>
            </Button>
          }
        >
          {upcoming.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              Nothing scheduled in the next two weeks.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {upcoming.slice(0, 6).map((b) => (
                <li key={b.id}>
                  <Link
                    to="/admin/bookings"
                    search={{ booking: b.id }}
                    className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-accent/50"
                  >
                    <div className="grid w-11 shrink-0 place-items-center rounded-lg border border-border bg-background/40 py-1 text-center leading-tight">
                      <span className="text-[10px] uppercase text-muted-foreground">
                        {fmtDate(b.booking_date, { month: "short" })}
                      </span>
                      <span className="text-base font-semibold tabular-nums">
                        {new Date(b.booking_date).getDate()}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{b.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {experienceLabel(b.experience)} · {b.guests} guest
                        {b.guests === 1 ? "" : "s"}
                        {b.booking_time ? ` · ${b.booking_time.slice(0, 5)}` : ""}
                      </div>
                    </div>
                    <StatusBadge status={b.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Latest requests"
          description="Most recent booking requests"
          bodyClassName="p-0"
          className="xl:col-span-2"
        >
          {bookings.isPending ? (
            <div className="space-y-2 p-5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full bg-muted" />
              ))}
            </div>
          ) : all.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              When guests reserve through the site, their requests appear here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {all.slice(0, 6).map((b) => (
                <li key={b.id}>
                  <Link
                    to="/admin/bookings"
                    search={{ booking: b.id }}
                    className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 transition-colors hover:bg-accent/50 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{b.name}</div>
                      <div className="truncate text-xs text-muted-foreground">{b.email}</div>
                    </div>
                    <div className="hidden text-xs text-muted-foreground sm:block">
                      {experienceLabel(b.experience)}
                      <div>
                        {fmtDate(b.booking_date)} · {b.guests} guests
                      </div>
                    </div>
                    <div className="hidden text-xs text-muted-foreground sm:block">
                      {fmtRelative(b.created_at)}
                    </div>
                    <StatusBadge status={b.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Gallery photos"
          icon={<Images />}
          value={fmtNumber(gallery.data?.active)}
          loading={gallery.isPending}
          hint={gallery.data ? `${gallery.data.total - gallery.data.active} hidden` : undefined}
        />
        <StatCard
          label="Web-optimized photos"
          icon={<Sparkles />}
          value={
            gallery.data
              ? `${gallery.data.total - gallery.data.pending} / ${gallery.data.total}`
              : "—"
          }
          loading={gallery.isPending}
          footer={
            gallery.data && gallery.data.pending > 0 ? (
              <Link
                to="/admin/gallery"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {gallery.data.pending} still full-size — optimize{" "}
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : (
              "All photos are served as fast WebP versions"
            )
          }
        />
        <StatCard
          label="Guests requested"
          icon={<Users />}
          value={fmtNumber(inPeriod.reduce((s, b) => s + (b.guests ?? 0), 0))}
          loading={bookings.isPending}
          hint="Across all requests, last 30 days"
        />
      </div>
      {analytics.error && !notInstalled && (
        <p className="mt-4 text-sm text-destructive">
          Analytics could not be loaded: {(analytics.error as Error).message}
        </p>
      )}
    </>
  );
}
