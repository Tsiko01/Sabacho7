/**
 * SABACHO admin UI kit — small, consistent building blocks on top of shadcn/ui.
 * Everything here renders inside the admin theme (see `html.admin-theme` in styles.css).
 */
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { fmtNumber } from "@/lib/admin/format";

// ── Page header ──────────────────────────────────────────────────────────────
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="admin-rise mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-primary/90">
            {eyebrow}
          </div>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-[28px]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ── Panel (card) ─────────────────────────────────────────────────────────────
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        "admin-rise min-w-0 rounded-xl border border-border bg-card/80 shadow-[0_1px_0_0_oklch(1_0_0/0.04)_inset,0_20px_40px_-24px_oklch(0_0_0/0.6)]",
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-foreground">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

// ── Stat card ────────────────────────────────────────────────────────────────
export function Delta({ value, inverse = false }: { value: number | null; inverse?: boolean }) {
  if (value === null)
    return <span className="text-[11px] text-muted-foreground">no earlier data</span>;
  const good = inverse ? value < 0 : value > 0;
  const flat = Math.abs(value) < 0.5;
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        flat
          ? "bg-muted text-muted-foreground"
          : good
            ? "bg-[var(--admin-success)]/12 text-[var(--admin-success)]"
            : "bg-destructive/12 text-destructive",
      )}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {Math.abs(value).toFixed(Math.abs(value) < 10 ? 1 : 0)}%
    </span>
  );
}

export function StatCard({
  label,
  value,
  icon,
  delta,
  hint,
  loading,
  unavailable,
  accent,
  footer,
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  delta?: number | null;
  hint?: string;
  loading?: boolean;
  /** Metric is not being collected (different from a real zero). */
  unavailable?: string;
  accent?: boolean;
  footer?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "admin-rise group relative overflow-hidden rounded-xl border bg-card/80 p-4 transition-colors",
        accent ? "border-primary/30" : "border-border hover:border-primary/20",
      )}
    >
      {accent && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-primary/10 blur-2xl"
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span className="grid h-7 w-7 place-items-center rounded-md border border-border bg-background/40 text-muted-foreground [&_svg]:h-3.5 [&_svg]:w-3.5">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        {loading ? (
          <Skeleton className="h-8 w-24 bg-muted" />
        ) : unavailable ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help text-2xl font-semibold tracking-tight text-muted-foreground/70">
                Not tracked
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-64 border border-border bg-popover text-popover-foreground">
              {unavailable}
            </TooltipContent>
          </Tooltip>
        ) : (
          <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
            {value}
          </span>
        )}
        {!loading && !unavailable && delta !== undefined && <Delta value={delta} />}
      </div>
      {(hint || footer) && (
        <div className="mt-2 text-[11px] text-muted-foreground">{footer ?? hint}</div>
      )}
    </div>
  );
}

// ── Empty state ──────────────────────────────────────────────────────────────
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 py-12 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mb-4 grid h-11 w-11 place-items-center rounded-full border border-border bg-muted/50 text-muted-foreground [&_svg]:h-5 [&_svg]:w-5">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// ── Status badge ─────────────────────────────────────────────────────────────
const STATUS_STYLE: Record<string, string> = {
  pending:
    "border-[var(--admin-warning)]/30 bg-[var(--admin-warning)]/10 text-[var(--admin-warning)]",
  confirmed:
    "border-[var(--admin-success)]/30 bg-[var(--admin-success)]/10 text-[var(--admin-success)]",
  cancelled: "border-destructive/30 bg-destructive/10 text-destructive",
};
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
        STATUS_STYLE[status] ?? "border-border text-muted-foreground",
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

/** Horizontal bar list (top pages, sources, languages …). */
export function BarList({
  items,
  valueLabel,
  empty = "No data in this period",
}: {
  items: { name: ReactNode; value: number; hint?: string }[];
  valueLabel?: string;
  empty?: string;
}) {
  if (items.length === 0)
    return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-1.5" aria-label={valueLabel}>
      {items.map((it, i) => (
        <li
          key={i}
          className="relative flex items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-1.5 text-sm"
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 rounded-md bg-primary/10"
            style={{ width: `${(it.value / max) * 100}%` }}
          />
          <span className="relative min-w-0 truncate text-foreground/90">{it.name}</span>
          <span className="relative shrink-0 tabular-nums text-muted-foreground">
            {fmtNumber(it.value)}
            {it.hint && (
              <span className="ml-1.5 text-[11px] text-muted-foreground/70">{it.hint}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
