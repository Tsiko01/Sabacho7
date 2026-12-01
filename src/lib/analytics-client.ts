/**
 * Website analytics beacon (browser side). One small request per page view, sent when the
 * browser is idle, plus — for the landing page only — real-user loading metrics when the tab is
 * hidden. No cookies, no localStorage, no identifiers on the device. Skipped entirely when the
 * visitor has Do-Not-Track or Global Privacy Control enabled, and on admin pages.
 */

const ENDPOINT = "/api/track";
let isFirstView = true;

function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

function send(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  // text/plain keeps it a "simple" request (no CORS preflight); sendBeacon survives page unload.
  if (!navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: "text/plain" }))) {
    fetch(ENDPOINT, {
      method: "POST",
      body,
      keepalive: true,
      headers: { "content-type": "text/plain" },
    }).catch(() => {});
  }
}

const idle = (fn: () => void) =>
  typeof (window as { requestIdleCallback?: unknown }).requestIdleCallback === "function"
    ? window.requestIdleCallback(fn, { timeout: 3000 })
    : window.setTimeout(fn, 1200);

export function trackPageView(path: string): void {
  if (typeof window === "undefined" || path.startsWith("/admin") || optedOut()) return;
  const entry = isFirstView;
  isFirstView = false;
  const id = crypto.randomUUID();
  const params = new URLSearchParams(window.location.search);
  idle(() =>
    send({
      id,
      path,
      lang: document.documentElement.lang,
      entry,
      referrer: entry ? document.referrer : "",
      utm: entry ? (params.get("utm_source") ?? "") : "",
    }),
  );
  if (entry) collectVitals(id);
}

function collectVitals(id: string) {
  const vitals: { lcp?: number; fcp?: number; ttfb?: number; cls: number } = { cls: 0 };
  try {
    new PerformanceObserver((list) => {
      const last = list.getEntries().at(-1);
      if (last) vitals.lcp = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        if (e.name === "first-contentful-paint") vitals.fcp = e.startTime;
    }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!e.hadRecentInput) vitals.cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    const nav = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    if (nav) vitals.ttfb = nav.responseStart;
  } catch {
    return; // older browsers: no metrics
  }
  let sent = false;
  const flush = (force = false) => {
    if (sent || vitals.lcp === undefined || (!force && document.visibilityState !== "hidden"))
      return;
    sent = true;
    send({ type: "vitals", id, ...vitals, cls: Math.round(vitals.cls * 1000) / 1000 });
  };
  document.addEventListener("visibilitychange", () => flush());
  window.addEventListener("pagehide", () => flush(true));
}
