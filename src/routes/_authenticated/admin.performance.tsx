import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Info } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState, PageHeader, Panel } from "@/components/admin/kit";
import { fmtNumber } from "@/lib/admin/format";
import { DateRangePicker } from "@/components/admin/DateRangePicker";
import { AnalyticsSetup } from "@/components/admin/AnalyticsSetup";
import {
  analyticsQuery,
  AnalyticsNotInstalled,
  PAGE_NAME,
  presetRange,
  vitalRating,
  VITAL_THRESHOLDS,
  type DateRange,
} from "@/lib/admin/analytics";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/performance")({
  component: PerformancePage,
});

type Metric = keyof typeof VITAL_THRESHOLDS;
const METRICS: { key: Metric; label: string; description: string; unit: "ms" | "" }[] = [
  {
    key: "lcp",
    label: "Largest Contentful Paint",
    description: "When the main image or heading is visible",
    unit: "ms",
  },
  {
    key: "fcp",
    label: "First Contentful Paint",
    description: "When anything first appears",
    unit: "ms",
  },
  {
    key: "ttfb",
    label: "Server response",
    description: "Time to first byte from the server",
    unit: "ms",
  },
  {
    key: "cls",
    label: "Layout stability",
    description: "How much the page jumps while loading",
    unit: "",
  },
];
const fmt = (v: number | null, unit: "ms" | "") =>
  v === null || v === undefined
    ? "—"
    : unit === "ms"
      ? v >= 1000
        ? `${(v / 1000).toFixed(2)} s`
        : `${Math.round(v)} ms`
      : v.toFixed(3);
const RATING = {
  good: { label: "Good", cls: "text-[var(--admin-success)] bg-[var(--admin-success)]/12" },
  warn: { label: "Needs work", cls: "text-[var(--admin-warning)] bg-[var(--admin-warning)]/12" },
  poor: { label: "Poor", cls: "text-destructive bg-destructive/12" },
};

function PerformancePage() {
  const [range, setRange] = useState<DateRange>(() => presetRange("30d"));
  const q = useQuery(analyticsQuery(range));
  const notInstalled = q.error instanceof AnalyticsNotInstalled;
  const all = q.data?.vitals_all;
  const value = (m: Metric) => (all ? (all[`${m}_p75` as const] as number | null) : null);

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Performance"
        description="How fast the website really loads for your visitors — measured in their browsers (75th percentile, Google's Core Web Vitals method)."
        actions={<DateRangePicker value={range} onChange={setRange} />}
      />
      {notInstalled && (
        <div className="mb-4">
          <AnalyticsSetup />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS.map((m) => {
          const v = value(m.key);
          const r = vitalRating(m.key, v);
          return (
            <div key={m.key} className="admin-rise rounded-xl border border-border bg-card/80 p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {m.label}
                {r && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                      RATING[r].cls,
                    )}
                  >
                    {RATING[r].label}
                  </span>
                )}
              </div>
              {q.isPending ? (
                <Skeleton className="mt-3 h-8 w-24 bg-muted" />
              ) : (
                <div
                  className={cn(
                    "mt-3 text-[28px] font-semibold leading-none tracking-tight tabular-nums",
                    !v && "text-muted-foreground/70 text-2xl",
                  )}
                >
                  {notInstalled ? "Not tracked" : v === null ? "No data" : fmt(v, m.unit)}
                </div>
              )}
              <div className="mt-2 text-[11px] text-muted-foreground">
                {m.description} · good ≤ {fmt(VITAL_THRESHOLDS[m.key][0], m.unit)}
              </div>
            </div>
          );
        })}
      </div>

      <Panel
        className="mt-4"
        title="By page"
        description={
          all
            ? `${fmtNumber(all.samples)} measured page loads in this period`
            : "Measured page loads"
        }
        bodyClassName="p-0"
      >
        {q.isPending ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full bg-muted" />
            ))}
          </div>
        ) : notInstalled || !q.data?.vitals.length ? (
          <EmptyState
            className="m-5"
            icon={<Gauge />}
            title={notInstalled ? "Not tracked yet" : "No measurements in this period"}
            description="Each visit's loading speed is measured automatically once analytics is on."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="pl-5 text-xs">Page</TableHead>
                <TableHead className="text-right text-xs">Loads</TableHead>
                {METRICS.map((m) => (
                  <TableHead key={m.key} className="text-right text-xs">
                    {m.key.toUpperCase()}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.vitals.map((row) => (
                <TableRow key={row.path} className="border-border">
                  <TableCell className="pl-5 font-medium">
                    {PAGE_NAME[row.path] ?? row.path}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {fmtNumber(Number(row.samples))}
                  </TableCell>
                  {METRICS.map((m) => {
                    const v = row[`${m.key}_p75` as const] as number | null;
                    const r = vitalRating(m.key, v);
                    return (
                      <TableCell key={m.key} className="text-right tabular-nums">
                        <span className={cn("rounded px-1.5 py-0.5", r && RATING[r].cls)}>
                          {fmt(v, m.unit)}
                        </span>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Measured on real visits (landing pages only) and sent when the visitor leaves the page;
        visitors with Do-Not-Track are not measured. Thresholds: Google Core Web Vitals.
      </p>
    </>
  );
}
