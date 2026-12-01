import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

/**
 * Privacy-friendly page-view collector (see supabase/migrations/*_site_analytics.sql).
 *
 * The browser sends one tiny beacon per page view (and one with loading metrics when the tab is
 * hidden). The IP address is used only to compute a salted, day-scoped hash inside the database
 * and is never stored. Bots are ignored. Always answers 204 — analytics must never break a page.
 */

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(
  /\/$/,
  "",
);
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOT =
  /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pagespeed|monitor|curl|wget|python|axios|node-fetch|go-http/i;
const SEARCH = /(^|\.)(google|bing|yandex|duckduckgo|yahoo|baidu|ecosia|naver|seznam)\./i;
const SOCIAL =
  /(^|\.)(facebook|fb|instagram|t|x|twitter|tiktok|youtube|youtu|linkedin|pinterest|whatsapp|telegram|t\.me|vk|reddit)\.|^(t\.co|l\.facebook\.com|lm\.facebook\.com|m\.facebook\.com)$/i;

const noContent = () =>
  new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

function classify(referrerHost: string | null, utm: string | null): string {
  if (utm) return "campaign";
  if (!referrerHost) return "direct";
  if (SEARCH.test(referrerHost)) return "search";
  if (SOCIAL.test(referrerHost)) return "social";
  return "referral";
}

async function rpc(fn: string, body: Record<string, unknown>) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: SUPABASE_KEY },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}

export const Route = createFileRoute("/api/track")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const ua = request.headers.get("user-agent") ?? "";
          if (!ua || BOT.test(ua)) return noContent();
          const raw = await request.text();
          if (raw.length > 2000) return noContent();
          const data = JSON.parse(raw) as Record<string, unknown>;
          const id = String(data.id ?? "");
          if (!UUID.test(id)) return noContent();

          if (data.type === "vitals") {
            const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
            await rpc("record_page_vitals", {
              p_id: id,
              p_lcp: n(data.lcp) === null ? null : Math.round(n(data.lcp)!),
              p_fcp: n(data.fcp) === null ? null : Math.round(n(data.fcp)!),
              p_ttfb: n(data.ttfb) === null ? null : Math.round(n(data.ttfb)!),
              p_cls: n(data.cls),
            });
            return noContent();
          }

          const path = String(data.path ?? "").slice(0, 300);
          if (!path.startsWith("/") || path.startsWith("/admin") || path.startsWith("/api"))
            return noContent();
          const own = new URL(request.url).hostname.replace(/^www\./, "");
          let referrerHost: string | null = null;
          try {
            if (typeof data.referrer === "string" && data.referrer) {
              const h = new URL(data.referrer).hostname.replace(/^www\./, "");
              if (h && h !== own) referrerHost = h;
            }
          } catch {
            /* invalid referrer */
          }
          const utm =
            typeof data.utm === "string" && data.utm ? data.utm.slice(0, 60).toLowerCase() : null;
          const ip =
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            request.headers.get("x-real-ip") ||
            request.headers.get("cf-connecting-ip") ||
            "";
          const country = (
            request.headers.get("x-vercel-ip-country") ||
            request.headers.get("cf-ipcountry") ||
            ""
          ).toUpperCase();
          const device = /ipad|tablet|(android(?!.*mobile))/i.test(ua)
            ? "tablet"
            : /mobi|iphone|android/i.test(ua)
              ? "mobile"
              : "desktop";

          await rpc("record_page_view", {
            p_id: id,
            p_path: path,
            p_ip: ip,
            p_ua: ua,
            p_source: classify(referrerHost, utm),
            p_referrer_host: referrerHost,
            p_utm_source: utm,
            p_lang: typeof data.lang === "string" ? data.lang : null,
            p_device: device,
            p_country: /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null,
            p_is_entry: data.entry === true,
          });
        } catch {
          /* never fail the page */
        }
        return noContent();
      },
    },
  },
});
