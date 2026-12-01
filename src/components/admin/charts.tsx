import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { fmtNumber } from "@/lib/admin/format";

const axis = { tickLine: false, axisLine: false, tickMargin: 8, fontSize: 11 } as const;

export function TrafficChart({
  data,
  height = 260,
}: {
  data: { label: string; views: number; visitors: number }[];
  height?: number;
}) {
  const config = {
    views: { label: "Page views", color: "var(--chart-1)" },
    visitors: { label: "Visitors", color: "var(--chart-2)" },
  } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <AreaChart data={data} margin={{ left: -12, right: 8, top: 8 }}>
        <defs>
          {(["views", "visitors"] as const).map((k) => (
            <linearGradient key={k} id={`fill-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={`var(--color-${k})`} stopOpacity={0.35} />
              <stop offset="95%" stopColor={`var(--color-${k})`} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="oklch(1 0 0 / 0.06)" />
        <XAxis dataKey="label" {...axis} minTickGap={24} />
        <YAxis {...axis} allowDecimals={false} width={44} />
        <ChartTooltip
          cursor={{ stroke: "oklch(1 0 0 / 0.15)" }}
          content={<ChartTooltipContent indicator="dot" />}
        />
        <Area
          dataKey="views"
          type="monotone"
          stroke="var(--color-views)"
          strokeWidth={2}
          fill="url(#fill-views)"
        />
        <Area
          dataKey="visitors"
          type="monotone"
          stroke="var(--color-visitors)"
          strokeWidth={2}
          fill="url(#fill-visitors)"
        />
        <ChartLegend content={<ChartLegendContent />} />
      </AreaChart>
    </ChartContainer>
  );
}

export function BookingTrendChart({
  data,
  height = 240,
}: {
  data: { label: string; confirmed: number; pending: number; cancelled: number }[];
  height?: number;
}) {
  const config = {
    confirmed: { label: "Confirmed", color: "var(--admin-success)" },
    pending: { label: "Pending", color: "var(--admin-warning)" },
    cancelled: { label: "Cancelled", color: "var(--chart-2)" },
  } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={data} margin={{ left: -12, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="oklch(1 0 0 / 0.06)" />
        <XAxis dataKey="label" {...axis} minTickGap={24} />
        <YAxis {...axis} allowDecimals={false} width={36} />
        <ChartTooltip cursor={{ fill: "oklch(1 0 0 / 0.04)" }} content={<ChartTooltipContent />} />
        <Bar
          dataKey="confirmed"
          stackId="s"
          fill="var(--color-confirmed)"
          radius={[0, 0, 0, 0]}
          maxBarSize={28}
        />
        <Bar dataKey="pending" stackId="s" fill="var(--color-pending)" maxBarSize={28} />
        <Bar
          dataKey="cancelled"
          stackId="s"
          fill="var(--color-cancelled)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <ChartLegend content={<ChartLegendContent />} />
      </BarChart>
    </ChartContainer>
  );
}

export function DonutChart({
  data,
  centerLabel,
  height = 220,
}: {
  data: { key: string; label: string; value: number; color: string }[];
  centerLabel: string;
  height?: number;
}) {
  const config = Object.fromEntries(
    data.map((d) => [d.key, { label: d.label, color: d.color }]),
  ) as ChartConfig;
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <ChartContainer
      config={config}
      className="mx-auto aspect-square w-full"
      style={{ maxHeight: height }}
    >
      <PieChart>
        <ChartTooltip content={<ChartTooltipContent nameKey="key" hideLabel />} />
        <Pie
          data={data}
          dataKey="value"
          nameKey="key"
          innerRadius="62%"
          outerRadius="88%"
          strokeWidth={2}
          stroke="var(--card)"
          paddingAngle={total > 0 ? 2 : 0}
        >
          {data.map((d) => (
            <Cell key={d.key} fill={d.color} />
          ))}
          <Label
            content={({ viewBox }) =>
              viewBox && "cx" in viewBox ? (
                <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                  <tspan
                    x={viewBox.cx}
                    y={viewBox.cy}
                    className="fill-foreground text-2xl font-semibold"
                  >
                    {fmtNumber(total)}
                  </tspan>
                  <tspan
                    x={viewBox.cx}
                    y={(viewBox.cy ?? 0) + 20}
                    className="fill-muted-foreground text-[11px]"
                  >
                    {centerLabel}
                  </tspan>
                </text>
              ) : null
            }
          />
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

export function LegendList({
  items,
}: {
  items: { label: string; value: number; color: string }[];
}) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  return (
    <ul className="space-y-2 text-sm">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-sm"
            style={{ background: i.color }}
            aria-hidden="true"
          />
          <span className="flex-1 truncate text-foreground/90">{i.label}</span>
          <span className="tabular-nums text-muted-foreground">{fmtNumber(i.value)}</span>
          <span className="w-10 text-right text-[11px] tabular-nums text-muted-foreground/70">
            {Math.round((i.value / total) * 100)}%
          </span>
        </li>
      ))}
    </ul>
  );
}
