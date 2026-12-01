import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, Footprints, Inbox, Layers, MousePointerClick, Percent, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarList, EmptyState, PageHeader, Panel, StatCard } from "@/components/admin/kit";
import { fmtNumber, fmtPct, pctChange } from "@/lib/admin/format";
import { BookingTrendChart, DonutChart, LegendList, TrafficChart } from "@/components/admin/charts";
import { bucketize, type Granularity } from "@/lib/admin/chart-data";
import { DateRangePicker } from "@/components/admin/DateRangePicker";
import { AnalyticsSetup } from "@/components/admin/AnalyticsSetup";
import {
  analyticsQuery,
  AnalyticsNotInstalled,
  LANGUAGE_NAME,
  PAGE_NAME,
  presetRange,
  rangeDayKeys,
  rangeDays,
  SOURCE_NAME,
  type DateRange,
} from "@/lib/admin/analytics";
import {
  bookingsByDay,
  bookingsQuery,
  countByStatus,
  experienceCounts,
  experienceLabel,
  inRange,
} from "@/lib/admin/bookings";

export const Route = createFileRoute("/_authenticated/admin/analytics")({
  component: AnalyticsPage,
});

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "oklch(0.6 0.02 75)",
];
const flag = (cc: string) =>
  /^[A-Z]{2}$/.test(cc)
    ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0)))
    : "";
const countryName = (cc: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(cc) ?? cc;
  } catch {
    return cc;
  }
};

function AnalyticsPage() {
  const [range, setRange] = useState<DateRange>(() => presetRange("30d"));
  const days = rangeDays(range);
  const [granularity, setGranularity] = useState<Granularity>("day");
  const effective: Granularity =
    granularity === "month" && days < 45
      ? "week"
      : granularity === "week" && days < 10
        ? "day"
        : granularity;

  const analytics = useQuery(analyticsQuery(range));
  const notInstalled = analytics.error instanceof AnalyticsNotInstalled;
  const a = analytics.data;
  const bookingsQ = useQuery(bookingsQuery);
  const prevFrom = new Date(range.from.getTime() - (range.to.getTime() - range.from.getTime()));
  const bookings = useMemo(
    () => (bookingsQ.data ?? []).filter((b) => inRange(b.created_at, range.from, range.to)),
    [bookingsQ.data, range],
  );
  const prevBookings = (bookingsQ.data ?? []).filter((b) =>
    inRange(b.created_at, prevFrom, range.from),
  );
  const keys = useMemo(() => rangeDayKeys(range), [range]);

  const traffic = useMemo(() => {
    const byDay = new Map(
      (a?.daily ?? []).map((d) => [d.day, { views: d.views, visitors: d.visitors }]),
    );
    return bucketize(keys, byDay, effective, { views: 0, visitors: 0 });
  }, [a, keys, effective]);
  const bookingTrend = useMemo(() => {
    const byDay = new Map(
      [...bookingsByDay(bookings)].map(([k, v]) => [
        k,
        { confirmed: v.confirmed, pending: v.pending, cancelled: v.cancelled },
      ]),
    );
    return bucketize(keys, byDay, effective, { confirmed: 0, pending: 0, cancelled: 0 });
  }, [bookings, keys, effective]);

  const status = countByStatus(bookings);
  const experiences = experienceCounts(bookings);
  const conversion =
    a && a.totals.visitors > 0 ? (bookings.length / a.totals.visitors) * 100 : null;
  const prevConversion =
    a && a.previous.visitors > 0 ? (prevBookings.length / a.previous.visitors) * 100 : null;
  const notTracked = notInstalled
    ? "Website analytics is not installed yet — see the card above."
    : undefined;
  const loadingA = analytics.isPending;
  const sources = (a?.sources ?? []).map((s, i) => ({
    key: s.source,
    label: SOURCE_NAME[s.source] ?? s.source,
    value: Number(s.visits),
    color: PALETTE[i % PALETTE.length],
  }));
  const devices = (a?.devices ?? []).map((d, i) => ({
    key: d.device,
    label: d.device[0].toUpperCase() + d.device.slice(1),
    value: Number(d.visitors),
    color: PALETTE[i % PALETTE.length],
  }));

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Analytics"
        description="Website traffic and booking performance. Every figure comes from real visits and real booking requests."
        actions={<DateRangePicker value={range} onChange={setRange} />}
      />

      {notInstalled && (
        <div className="mb-4">
          <AnalyticsSetup />
        </div>
      )}
      {analytics.error && !notInstalled && (
        <p className="mb-4 text-sm text-destructive">
          Analytics could not be loaded: {(analytics.error as Error).message}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard
          label="Visitors"
          icon={<Users />}
          value={fmtNumber(a?.totals.visitors)}
          delta={a ? pctChange(a.totals.visitors, a.previous.visitors) : null}
          loading={loadingA}
          unavailable={notTracked}
          hint="Unique per day"
        />
        <StatCard
          label="Page views"
          icon={<Eye />}
          value={fmtNumber(a?.totals.views)}
          delta={a ? pctChange(a.totals.views, a.previous.views) : null}
          loading={loadingA}
          unavailable={notTracked}
        />
        <StatCard
          label="Visits"
          icon={<Footprints />}
          value={fmtNumber(a?.totals.visits)}
          delta={a ? pctChange(a.totals.visits, a.previous.visits) : null}
          loading={loadingA}
          unavailable={notTracked}
          hint="Arrivals on the site"
        />
        <StatCard
          label="Pages per visit"
          icon={<Layers />}
          value={a && a.totals.visits > 0 ? (a.totals.views / a.totals.visits).toFixed(1) : "—"}
          loading={loadingA}
          unavailable={notTracked}
        />
        <StatCard
          label="Booking requests"
          icon={<Inbox />}
          value={fmtNumber(bookings.length)}
          delta={pctChange(bookings.length, prevBookings.length)}
          loading={bookingsQ.isPending}
          hint={`${status.confirmed} confirmed`}
        />
        <StatCard
          accent
          label="Request conversion"
          icon={<Percent />}
          value={fmtPct(conversion)}
          delta={
            conversion !== null && prevConversion !== null
              ? pctChange(conversion, prevConversion)
              : null
          }
          loading={loadingA || bookingsQ.isPending}
          unavailable={notTracked}
          hint="Requests per 100 visitors"
        />
      </div>

      <Panel
        className="mt-4"
        title="Website traffic"
        description={
          a?.totals.tracked_since
            ? `Tracked since ${new Date(a.totals.tracked_since).toLocaleDateString("en-GB")}`
            : "Visitors and page views over time"
        }
        actions={
          <Tabs value={granularity} onValueChange={(v) => setGranularity(v as Granularity)}>
            <TabsList className="h-8 bg-muted/60">
              <TabsTrigger value="day" className="h-6 px-2.5 text-xs">
                Day
              </TabsTrigger>
              <TabsTrigger value="week" className="h-6 px-2.5 text-xs" disabled={days < 10}>
                Week
              </TabsTrigger>
              <TabsTrigger value="month" className="h-6 px-2.5 text-xs" disabled={days < 45}>
                Month
              </TabsTrigger>
            </TabsList>
          </Tabs>
        }
      >
        {loadingA ? (
          <Skeleton className="h-[280px] w-full bg-muted" />
        ) : notInstalled ? (
          <EmptyState
            icon={<Eye />}
            title="No traffic data yet"
            description="This chart fills in automatically once analytics is switched on."
            className="h-[280px]"
          />
        ) : (
          <TrafficChart data={traffic} height={280} />
        )}
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Most visited pages" description="Page views in the selected period">
          {loadingA ? (
            <ListSkeleton />
          ) : notInstalled ? (
            <NotTracked />
          ) : (
            <BarList
              items={(a?.pages ?? []).map((p) => ({
                name: PAGE_NAME[p.path] ?? p.path,
                value: Number(p.views),
                hint: `${fmtNumber(Number(p.visitors))} visitors`,
              }))}
            />
          )}
        </Panel>
        <Panel title="Traffic sources" description="Where visits come from">
          {loadingA ? (
            <ListSkeleton />
          ) : notInstalled ? (
            <NotTracked />
          ) : sources.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No visits in this period
            </p>
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
              <DonutChart data={sources} centerLabel="visits" height={180} />
              <div className="space-y-4">
                <LegendList items={sources} />
                {(a?.referrers.length ?? 0) > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                      Top referrers
                    </div>
                    <BarList
                      items={a!.referrers
                        .slice(0, 5)
                        .map((r) => ({ name: r.name, value: Number(r.visits) }))}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Visitor language" description="Language the site was viewed in">
          {loadingA ? (
            <ListSkeleton />
          ) : notInstalled ? (
            <NotTracked />
          ) : (
            <BarList
              items={(a?.languages ?? []).map((l) => ({
                name: LANGUAGE_NAME[l.lang] ?? l.lang,
                value: Number(l.visitors),
              }))}
            />
          )}
        </Panel>
        <Panel title="Devices" description="Visitors by device type">
          {loadingA ? (
            <ListSkeleton />
          ) : notInstalled ? (
            <NotTracked />
          ) : devices.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No visits in this period
            </p>
          ) : (
            <div className="space-y-4">
              <DonutChart data={devices} centerLabel="visitors" height={160} />
              <LegendList items={devices} />
            </div>
          )}
        </Panel>
        <Panel title="Countries" description="Visitors by country">
          {loadingA ? (
            <ListSkeleton />
          ) : notInstalled ? (
            <NotTracked />
          ) : (
            <BarList
              items={(a?.countries ?? []).map((c) => ({
                name: `${flag(c.country)}  ${countryName(c.country)}`,
                value: Number(c.visitors),
              }))}
              empty="No country data in this period (provided by the hosting platform)"
            />
          )}
        </Panel>
      </div>

      <div className="mb-3 mt-10 flex items-center gap-2">
        <MousePointerClick className="h-4 w-4 text-primary" aria-hidden="true" />
        <h2 className="text-sm font-semibold">Bookings</h2>
        <span className="text-xs text-muted-foreground">Requests made in the selected period</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Booking trend" description="Requests by status" className="lg:col-span-2">
          {bookingsQ.isPending ? (
            <Skeleton className="h-[240px] w-full bg-muted" />
          ) : (
            <BookingTrendChart data={bookingTrend} />
          )}
        </Panel>
        <Panel title="Status" description="Outcome of these requests">
          {bookings.length === 0 && !bookingsQ.isPending ? (
            <EmptyState icon={<Inbox />} title="No requests in this period" className="h-[240px]" />
          ) : (
            <div className="space-y-4">
              <DonutChart
                height={170}
                centerLabel="requests"
                data={[
                  {
                    key: "confirmed",
                    label: "Confirmed",
                    value: status.confirmed,
                    color: "var(--admin-success)",
                  },
                  {
                    key: "pending",
                    label: "Pending",
                    value: status.pending,
                    color: "var(--admin-warning)",
                  },
                  {
                    key: "cancelled",
                    label: "Cancelled",
                    value: status.cancelled,
                    color: "var(--chart-2)",
                  },
                ]}
              />
              <p className="text-center text-xs text-muted-foreground">
                Confirmation rate{" "}
                <span className="font-medium text-foreground">
                  {fmtPct(bookings.length ? (status.confirmed / bookings.length) * 100 : null, 0)}
                </span>
              </p>
            </div>
          )}
        </Panel>
      </div>
      <Panel
        className="mt-4"
        title="Most popular experiences"
        description="Requests and guests per experience"
      >
        <BarList
          items={experiences.map((e) => ({
            name: experienceLabel(e.key === "unspecified" ? null : e.key),
            value: e.requests,
            hint: `${e.guests} guests`,
          }))}
          empty="No requests in this period"
        />
      </Panel>
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-7 w-full bg-muted" />
      ))}
    </div>
  );
}
function NotTracked() {
  return <p className="py-6 text-center text-sm text-muted-foreground">Not tracked yet</p>;
}
