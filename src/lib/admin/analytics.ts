import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type RangePreset = "today" | "7d" | "30d" | "90d" | "custom";
export type DateRange = { preset: RangePreset; from: Date; to: Date };

export const PRESET_LABEL: Record<RangePreset, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  custom: "Custom range",
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** [from, to) in local days; `to` is exclusive (start of the day after the last day). */
export function presetRange(preset: Exclude<RangePreset, "custom">): DateRange {
  const tomorrow = addDays(startOfDay(new Date()), 1);
  const days = preset === "today" ? 1 : preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  return { preset, from: addDays(tomorrow, -days), to: tomorrow };
}
export function customRange(from: Date, toInclusive: Date): DateRange {
  return { preset: "custom", from: startOfDay(from), to: addDays(startOfDay(toInclusive), 1) };
}
export const rangeDays = (r: DateRange) =>
  Math.round((r.to.getTime() - r.from.getTime()) / 86400000);
/** Every local day in the range as YYYY-MM-DD (for zero-filled series). */
export function rangeDayKeys(r: DateRange): string[] {
  const keys: string[] = [];
  for (let d = r.from; d < r.to; d = addDays(d, 1)) keys.push(dayKey(d));
  return keys;
}
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type AnalyticsData = {
  totals: { views: number; visitors: number; visits: number; tracked_since: string | null };
  previous: { views: number; visitors: number; visits: number };
  daily: { day: string; views: number; visitors: number; visits: number }[];
  pages: { path: string; views: number; visitors: number }[];
  sources: { source: string; visits: number }[];
  referrers: { name: string; visits: number }[];
  languages: { lang: string; visitors: number }[];
  devices: { device: string; visitors: number }[];
  countries: { country: string; visitors: number }[];
  vitals: {
    path: string;
    samples: number;
    lcp_p75: number | null;
    fcp_p75: number | null;
    ttfb_p75: number | null;
    cls_p75: number | null;
  }[];
  vitals_all: {
    samples: number;
    lcp_p75: number | null;
    fcp_p75: number | null;
    ttfb_p75: number | null;
    cls_p75: number | null;
  };
};

/** Thrown when the analytics database objects are not installed yet (migration not applied). */
export class AnalyticsNotInstalled extends Error {
  constructor() {
    super("Website analytics is not installed yet.");
    this.name = "AnalyticsNotInstalled";
  }
}

export function analyticsQuery(range: DateRange) {
  return queryOptions({
    queryKey: ["admin-analytics", range.from.toISOString(), range.to.toISOString()],
    queryFn: async (): Promise<AnalyticsData> => {
      const { data, error } = await (
        supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
      )("admin_analytics", {
        p_from: range.from.toISOString(),
        p_to: range.to.toISOString(),
        p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Tbilisi",
      });
      if (error) {
        if (
          error.code === "PGRST202" ||
          error.code === "42883" ||
          /could not find the function|does not exist/i.test(error.message)
        )
          throw new AnalyticsNotInstalled();
        throw new Error(error.message);
      }
      return data as AnalyticsData;
    },
    staleTime: 60_000,
    retry: (count, err) => !(err instanceof AnalyticsNotInstalled) && count < 2,
  });
}

export const LANGUAGE_NAME: Record<string, string> = {
  en: "English",
  ka: "ქართული (Georgian)",
  ru: "Русский (Russian)",
  uk: "Українська (Ukrainian)",
  unknown: "Unknown",
};
export const SOURCE_NAME: Record<string, string> = {
  direct: "Direct / bookmarks",
  search: "Search engines",
  social: "Social media",
  referral: "Other websites",
  campaign: "Campaigns (UTM)",
};
export const PAGE_NAME: Record<string, string> = {
  "/": "Home",
  "/gallery": "Gallery",
  "/about": "About",
  "/contact": "Contact",
};

/** Google's Core Web Vitals thresholds (good / needs improvement). */
export const VITAL_THRESHOLDS = {
  lcp: [2500, 4000],
  fcp: [1800, 3000],
  ttfb: [800, 1800],
  cls: [0.1, 0.25],
} as const;
export function vitalRating(
  metric: keyof typeof VITAL_THRESHOLDS,
  v: number | null,
): "good" | "warn" | "poor" | null {
  if (v === null || v === undefined) return null;
  const [good, warn] = VITAL_THRESHOLDS[metric];
  return v <= good ? "good" : v <= warn ? "warn" : "poor";
}
