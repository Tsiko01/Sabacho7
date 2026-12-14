import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import { Analytics } from "@vercel/analytics/react";

import appCss from "../styles.css?url";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { Toaster } from "sonner";
import { OrganizationSchema } from "@/components/seo/OrganizationSchema";
import { BookingChoice } from "@/components/site/BookingChoice";
import { buildCanonical } from "@/lib/seo";
import { getInitialLang } from "@/lib/lang";
import { trackPageView } from "@/lib/analytics-client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebPage",
            name: "404 - Page Not Found | SABACHO Marani",
            description: "The page you're looking for doesn't exist or has been moved.",
            url: buildCanonical("/404"),
          }),
        }}
      />
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // The visitor's language (cookie) — read the same way on the server and in the browser, so the
  // page is rendered in the right language from the first byte.
  beforeLoad: () => ({ lang: getInitialLang() }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "SABACHO Marani — Georgian Wine Experience in Kakheti" },
      {
        name: "description",
        content:
          "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience.",
      },
      {
        name: "keywords",
        content:
          "Sabacho, Georgian wine, Kakheti winery, wine tasting Georgia, qvevri wine, Georgian supra, Kakheti wine tour, Sabacho Marani, private wine cellar",
      },
      { name: "robots", content: "index, follow" },
      { name: "author", content: "Sabacho Marani" },
      { name: "creator", content: "Sabacho Marani" },
      { name: "publisher", content: "Sabacho Marani" },
      { name: "referrer", content: "strict-origin-when-cross-origin" },
      { name: "theme-color", content: "#0a0a0a" },
      { name: "color-scheme", content: "dark" },
      { name: "format-detection", content: "telephone=yes, address=yes" },
      ...(import.meta.env.VITE_GOOGLE_VERIFICATION
        ? [{ name: "google-site-verification", content: import.meta.env.VITE_GOOGLE_VERIFICATION }]
        : []),
      { property: "og:title", content: "SABACHO Marani — Georgian Wine Experience in Kakheti" },
      {
        property: "og:description",
        content:
          "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://www.sabacho.ge" },
      // 1200×630 social preview made from a real Sabacho photograph (public/og-image.jpg,
      // regenerate with scripts/make-og-image.mjs) — the old 796 KB square logo was declared
      // as 1200×630 and got cropped/rejected by Facebook and others.
      { property: "og:image", content: "https://www.sabacho.ge/og-image.jpg" },
      { property: "og:image:secure_url", content: "https://www.sabacho.ge/og-image.jpg" },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "The Sabacho family wine cellar in Kakheti, Georgia" },
      { property: "og:locale", content: "en_GE" },
      { property: "og:site_name", content: "SABACHO Marani" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "SABACHO Marani — Georgian Wine Experience in Kakheti" },
      {
        name: "twitter:description",
        content:
          "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience.",
      },
      { name: "twitter:image", content: "https://www.sabacho.ge/og-image.jpg" },
      { name: "twitter:image:alt", content: "The Sabacho family wine cellar in Kakheti, Georgia" },
      { name: "twitter:site", content: "@sabacho_marani" },
      { name: "twitter:creator", content: "@sabacho_marani" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon-32x32.png", type: "image/png" },
      { rel: "shortcut icon", href: "/favicon.ico" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const { lang } = Route.useRouteContext();
  return (
    <html lang={lang} className="dark">
      <head>
        <HeadContent />
        {/* Self-hosted fonts (Inter, Cormorant Garamond) — ~1KB CSS; woff2 files load lazily via font-display:swap */}
        <link rel="stylesheet" href="/fonts/fonts.css" />
        {/* No global image preload here: pages mark their own LCP image with `priority`, and React
            SSR emits a responsive <link rel="preload" imagesrcset> only on the page that needs it. */}
        {/* Google Analytics 4 — loaded async to avoid blocking rendering */}
        {import.meta.env.VITE_GA_ID && (
          <>
            <script
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${import.meta.env.VITE_GA_ID}',{page_path:window.location.pathname});`,
              }}
            />
            <script
              async
              src={`https://www.googletagmanager.com/gtag/js?id=${import.meta.env.VITE_GA_ID}`}
            />
          </>
        )}
      </head>
      <body>
        {children}
        <Analytics />
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient, lang } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const firstRender = useRef(true);

  // First-party, cookie-less page-view analytics for the admin dashboard (no-op on /admin).
  useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!import.meta.env.VITE_GA_ID || typeof window === "undefined") return;
    const gtag = (window as Window & { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtag !== "function") return;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    gtag("config", import.meta.env.VITE_GA_ID, { page_path: pathname });
  }, [pathname]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider initialLang={lang}>
          <OrganizationSchema />
          <Outlet />
          <BookingChoice />
          <Toaster theme="dark" position="top-center" richColors />
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
