import { Await, createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { ChevronRight, Star, Sparkles, Wine, Utensils, Check } from "lucide-react";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { FloatingButtons } from "@/components/site/FloatingButtons";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import type { LightboxItem } from "@/components/site/Lightbox";
import { BookingForm } from "@/components/site/BookingForm";
import { DetailOverlay } from "@/components/site/DetailOverlay";
import { WhatsAppBookingOption } from "@/components/site/BookingChoice";
import { openBookingChoice } from "@/lib/whatsapp";
import { HERO_VIDEO_SOURCES, HERO_FALLBACK, IMAGES } from "@/lib/assets";
import { localImage } from "@/lib/images";
import { useI18n, pickLang } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import { SOCIALS, EMAIL, PHONE, PHONE_INTL } from "@/lib/constants";
import { Schema } from "@/components/seo/Schema";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";
import { buildWebPageSchema } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Georgian Wine Experience in Kakheti | SABACHO Marani" },
      { name: "description", content: "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience." },
      { name: "keywords", content: "Sabacho, Georgian wine, Kakheti winery, wine tasting Georgia, qvevri wine, Georgian supra, Kakheti wine tour, Sabacho Marani, private wine cellar" },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Georgian Wine Experience in Kakheti | SABACHO Marani" },
      { property: "og:description", content: "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience." },
      { property: "og:url", content: "https://www.sabacho.ge/" },
      { property: "og:type", content: "website" },
      { name: "twitter:title", content: "Georgian Wine Experience in Kakheti | SABACHO Marani" },
      { name: "twitter:description", content: "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience." },
    ],
    links: [{ rel: "canonical", href: "https://www.sabacho.ge/" }],
  }),
  // Streamed (not awaited): the page renders immediately and the FAQ arrives in the same HTML
  // response. Previously it was fetched only after hydration, so ~600px of content appeared
  // above the booking section after load and pushed the page down under the reader.
  loader: ({ context }) => ({
    faqs: context.queryClient.ensureQueryData(faqQueryOptions).catch((): FaqRow[] | null => null),
  }),
  component: Index,
});

function Index() {
  return (
    <div className="bg-background text-foreground">
      <Header />
      <main>
        <Hero />
        <About />
        <Experiences />
        <Testimonials />
        <FAQ />
        <BookSection />
        <ContactStrip />
      </main>
      <Footer />
      <FloatingButtons />
      <BreadcrumbSchema items={[{ name: "Home", item: "/", position: 1 }]} />
      <Schema schema={buildWebPageSchema("SABACHO Marani — Georgian Wine Experience in Kakheti", "Private Georgian winery in Kakheti. Wine tasting, Supra feasts, Chacha and aged Cognac. Reserve your Sabacho experience.", "/")} />
    </div>
  );
}

type NetworkInformationLike = { saveData?: boolean; effectiveType?: string };

function Hero() {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoOk, setVideoOk] = useState(true);
  const [videoReady, setVideoReady] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Respect data-saver / very slow connections / reduced-motion: keep the still poster.
    const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
    const slow = conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "");
    if (slow || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVideoOk(false);
      return;
    }
    // 720p (1.5 MB) on phones, 1080p (3.9 MB) elsewhere — instead of the 8.7 MB original.
    const src = window.matchMedia("(max-width: 767px)").matches ? HERO_VIDEO_SOURCES.mobile : HERO_VIDEO_SOURCES.desktop;
    let cancelled = false;
    let idle: number | undefined;
    let timer: number | undefined;
    const start = () => {
      if (cancelled) return;
      video.src = src;
      video.load();
      video.play().catch(() => setVideoOk(false));
    };
    // Start well after the page has loaded and gone idle: setting up the media pipeline costs
    // main-thread time, and doing it during start-up showed up as extra blocking time. The
    // animated poster is on screen meanwhile.
    const hasIdleCallback = typeof (window as { requestIdleCallback?: unknown }).requestIdleCallback === "function"; // not in Safari
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (hasIdleCallback) idle = window.requestIdleCallback(start, { timeout: 2000 });
        else start();
      }, 2500);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    // Don't decode video frames while the hero is scrolled out of view.
    const io = new IntersectionObserver(([entry]) => {
      if (!video.src) return;
      if (entry.isIntersecting) video.play().catch(() => {});
      else video.pause();
    });
    if (video.parentElement) io.observe(video.parentElement);
    return () => {
      cancelled = true;
      io.disconnect();
      window.removeEventListener("load", schedule);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return (
    <section className="relative h-screen min-h-[640px] w-full overflow-hidden" aria-label="Hero banner">
      <div className="absolute inset-0">
        {/* Static poster is the LCP element: responsive WebP, high priority, auto-preloaded by React SSR */}
        <OptimizedImage
          src={HERO_FALLBACK}
          alt="Sabacho at night"
          sizes="100vw"
          priority
          className={`w-full h-full object-cover animate-kenburns transition-opacity duration-700 ${videoReady ? "opacity-0" : "opacity-100"}`}
        />
        {videoOk && (
          <video
            ref={videoRef}
            muted
            loop
            playsInline
            preload="none"
            aria-hidden="true"
            onError={() => setVideoOk(false)}
            onCanPlay={() => setVideoReady(true)}
            className={`absolute inset-0 w-full h-full object-cover animate-kenburns transition-opacity duration-700 ${videoReady ? "opacity-100" : "opacity-0"}`}
            style={{ aspectRatio: "16/9" }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-black/80" />
      </div>

      <div className="relative z-10 h-full flex flex-col justify-center items-center text-center px-6">
        <div className="animate-fadeup">
          <div className="flex items-center justify-center gap-3 mb-6">
            <span className="h-px w-10 bg-gold/60" aria-hidden="true" />
            <span className="text-[10px] uppercase tracking-[0.5em] text-gold">Kakheti · Georgia</span>
            <span className="h-px w-10 bg-gold/60" aria-hidden="true" />
          </div>
          <h1 className="font-serif text-white text-5xl sm:text-7xl md:text-8xl lg:text-9xl font-medium leading-[0.95] drop-shadow-2xl tracking-[0.08em]">
            SABACHO
          </h1>
          <p className="mt-6 font-serif text-2xl md:text-3xl text-gold italic tracking-wide font-medium">
            Georgian Heritage
          </p>
          <p className="mt-4 text-sm md:text-base text-white/80 max-w-xl mx-auto leading-relaxed">
            {t("hero.subtitle")}
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center">
            <a href="#book" className="border border-white/70 hover:border-gold hover:bg-gold/10 text-white px-8 py-3.5 rounded-md text-xs uppercase tracking-[0.3em] font-medium transition-all hover:scale-[1.03] backdrop-blur">
              {t("cta.book")}
            </a>
            <a href="#experiences" className="bg-carrot hover:bg-carrot-hover text-white px-8 py-3.5 rounded-md text-xs uppercase tracking-[0.3em] font-medium transition-all hover:scale-[1.03] shadow-2xl shadow-black/40">
              {t("cta.view_experiences")}
            </a>
          </div>
        </div>
      </div>

      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/50 z-10">
        <div className="flex flex-col items-center gap-2 animate-pulse">
          <span className="text-[10px] uppercase tracking-[0.3em]">Scroll</span>
          <div className="w-px h-8 bg-white/40" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}

function SectionHeading({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: string }) {
  return (
    <div className="text-center max-w-2xl mx-auto mb-14">
      {eyebrow && (
        <div className="flex items-center justify-center gap-3 mb-4">
          <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
          <span className="text-[10px] uppercase tracking-[0.5em] text-gold">{eyebrow}</span>
          <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
        </div>
      )}
      <h2 className="font-serif text-4xl md:text-5xl lg:text-6xl font-light leading-[1.05]">{title}</h2>
      {subtitle && <p className="mt-4 text-muted-foreground max-w-xl mx-auto text-sm md:text-base leading-relaxed">{subtitle}</p>}
    </div>
  );
}

const HomeLightbox = lazy(() => import("@/components/site/Lightbox"));
const preloadLightbox = () => void import("@/components/site/Lightbox");
/** Each About photo is ~300 px wide on desktop and ~half the screen on phones. */
const ABOUT_SIZES = "(min-width: 1280px) 300px, (min-width: 768px) 24vw, 45vw";

function About() {
  const { t } = useI18n();
  const photos = useMemo(
    () =>
      [
        { src: IMAGES.cellarBottles, alt: "Sabacho marani interior" },
        { src: IMAGES.buxari, alt: "Cellar table" },
        { src: IMAGES.gardenPomegranate, alt: "Garden" },
      ].flatMap((p): LightboxItem[] => {
        const image = localImage(p.src);
        return image ? [{ id: p.src, image, alt: p.alt }] : [];
      }),
    [],
  );
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [lightboxReady, setLightboxReady] = useState(false);
  const openLightbox = (i: number) => {
    setLightboxReady(true);
    setLightbox(i);
  };
  return (
    <section id="about" className="relative py-24 md:py-32 px-6 md:px-8" aria-label={t("nav.about")}>
      <div className="max-w-7xl mx-auto grid gap-14 md:grid-cols-2 items-center">
        <div className="relative order-2 md:order-1" onPointerEnter={preloadLightbox}>
          <div className="grid grid-cols-2 items-start gap-5 md:gap-6">
            <button
              type="button"
              onClick={() => openLightbox(0)}
              aria-label="View Sabacho marani interior in full size"
              className="block self-start p-0 m-0 bg-transparent border-0 text-left cursor-pointer translate-y-[-38px]"
            >
              <OptimizedImage
                src={IMAGES.cellarBottles}
                alt="Sabacho marani interior"
                sizes={ABOUT_SIZES}
                className="rounded-lg w-full aspect-[3/4] object-cover"
              />
            </button>

            <div className="flex flex-col gap-5 md:gap-6">
              <button
                type="button"
                onClick={() => openLightbox(1)}
                aria-label="View Cellar table in full size"
                className="block p-0 m-0 bg-transparent border-0 text-left cursor-pointer"
              >
                <OptimizedImage
                  src={IMAGES.buxari}
                  alt="Cellar table"
                  sizes={ABOUT_SIZES}
                  className="rounded-lg w-full aspect-[4/5] object-cover"
                />
              </button>

              <button
                type="button"
                onClick={() => openLightbox(2)}
                aria-label="View Garden in full size"
                className="block p-0 m-0 bg-transparent border-0 text-left cursor-pointer"
              >
                <OptimizedImage
                  src={IMAGES.gardenPomegranate}
                  alt="Garden"
                  sizes={ABOUT_SIZES}
                  className="rounded-lg w-full aspect-[4/5] object-cover"
                />
              </button>
            </div>
          </div>
          <div className="absolute bottom-4 left-4 hidden md:block glass rounded-lg px-5 py-3">
            <div className="font-serif text-2xl text-gold">Sabacho</div>
            <div className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">Est. Kakheti</div>
          </div>
        </div>
        <div className="order-1 md:order-2">
          <div className="flex items-center gap-3 mb-4">
            <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
            <span className="text-[10px] uppercase tracking-[0.5em] text-gold">{t("nav.about")}</span>
          </div>
          <h2 className="font-serif text-4xl md:text-5xl lg:text-6xl font-light leading-[1.05]">{t("about.title")}</h2>
          <p className="mt-6 text-muted-foreground leading-relaxed">{t("about.body")}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Badge>{t("about.badge_years")}</Badge>
            <Badge>{t("about.badge_qvevri")}</Badge>
            <Badge>{t("about.badge_kakheti")}</Badge>
          </div>
          <div className="mt-8">
            <Link to="/about" className="inline-flex items-center gap-2 text-gold hover:brightness-125 text-xs uppercase tracking-[0.3em] border-b border-gold/40 pb-1">
              {t("cta.read_story")} <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
      {lightboxReady && (
        <Suspense fallback={null}>
          <HomeLightbox
            items={photos}
            index={lightbox}
            onIndexChange={setLightbox}
            onClose={() => setLightbox(null)}
            showThumbnails={false}
            footer={
              <Link to="/gallery" className="inline-flex items-center gap-2 text-white hover:text-gold text-xs uppercase tracking-[0.3em] border-b border-white/40 pb-1">
                {t("cta.view_gallery")} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            }
          />
        </Suspense>
      )}
    </section>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="border border-gold/40 text-gold px-3 py-1.5 rounded-full text-[11px] uppercase tracking-[0.2em]">{children}</span>;
}

function Experiences() {
  const { t } = useI18n();
  const [open, setOpen] = useState<null | "wine" | "supra">(null);
  const scrollToBook = () => document.getElementById("book")?.scrollIntoView({ behavior: "smooth" });
  return (
    <section id="experiences" className="relative py-24 md:py-32 px-6 md:px-8 bg-secondary/30" aria-label={t("exp.title")}>
      <div className="max-w-7xl mx-auto">
        <SectionHeading eyebrow={t("exp.eyebrow")} title={t("exp.subtitle")} />
        <div className="grid gap-6 md:grid-cols-2">
          <ExperienceCard
            image={IMAGES.cellarChacha}
            title={t("exp.wine.title")}
            items={[t("exp.wine.i1"), t("exp.wine.i2"), t("exp.wine.i3"), t("exp.wine.i4")]}
            icon={<Wine className="w-5 h-5" aria-hidden="true" />}
            price={t("exp.wine.price")}
            onOpen={() => setOpen("wine")}
          />
          <ExperienceCard
            image={IMAGES.georgianSufra}
            title={t("exp.supra.title")}
            items={[t("exp.supra.i1"), t("exp.supra.i2"), t("exp.supra.i3"), t("exp.supra.i4")]}
            icon={<Utensils className="w-5 h-5" aria-hidden="true" />}
            price={t("exp.supra.price")}
            onOpen={() => setOpen("supra")}
          />
        </div>

        <div className="mt-8 relative overflow-hidden rounded-2xl border border-gold/40 bg-gradient-to-br from-gold/10 via-background to-background p-8 md:p-12">
          <div className="absolute -top-16 -right-16 w-64 h-64 rounded-full bg-gold/10 blur-3xl" aria-hidden="true" />
          <div className="relative flex flex-col md:flex-row md:items-center gap-6">
            <Sparkles className="w-10 h-10 text-gold shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <h3 className="font-serif text-3xl md:text-4xl text-gold">{t("exp.private.title")}</h3>
              <p className="mt-3 text-muted-foreground leading-relaxed max-w-2xl">{t("exp.private.body")}</p>
            </div>
            <a href="#book" data-booking-experience="private" onClick={(e) => { e.preventDefault(); scrollToBook(); }} className="shrink-0 border border-gold hover:bg-gold hover:text-black text-gold px-6 py-3 rounded-md text-xs uppercase tracking-[0.25em] transition-all cursor-pointer">
              {t("cta.reserve")}
            </a>
          </div>
        </div>
      </div>

      <DetailOverlay
        open={open === "wine"}
        onClose={() => setOpen(null)}
        eyebrow={t("exp.wine.title")}
        image={IMAGES.cellarChacha}
        title={t("exp.wine.title")}
        intro="A guided journey through our family cellar — from qvevri to bottle. Traditional Kakhetian wines, aged Chacha, and 10-year Cognac, poured slowly and paired with warm Georgian snacks."
        sections={[
          { label: "From", value: t("exp.wine.price") },
          { label: "Duration", value: "60–90 minutes" },
          { label: "What you'll taste", value: `• ${t("exp.wine.i1")}\n• ${t("exp.wine.i2")}\n• ${t("exp.wine.i3")}\n• ${t("exp.wine.i4")}` },
          { label: "Atmosphere", value: "Candlelit stone cellar, hand-carved wooden table, family host guiding every pour." },
          { label: "Private option", value: "Reserve in advance to make the evening yours alone — with wines chosen specially for your group." },
        ]}
        onBook={() => { scrollToBook(); openBookingChoice("wine"); }}
        bookLabel={t("cta.book_wine")}
      />

      <DetailOverlay
        open={open === "supra"}
        onClose={() => setOpen(null)}
        eyebrow={t("exp.supra.title")}
        image={IMAGES.georgianSufra}
        title={t("exp.supra.title")}
        intro="The Supra is not a dinner — it is Georgia at its table. A tamada leads the toasts, the wine keeps pouring, and stories become part of the meal. You do not simply eat and drink; you are welcomed into a family."
        sections={[
          { label: "From", value: t("exp.supra.price") },
          { label: "Duration", value: "2.5 – 3 hours" },
          { label: "Experience", value: `• ${t("exp.supra.i1")}\n• ${t("exp.supra.i2")}\n• ${t("exp.supra.i3")}\n• ${t("exp.supra.i4")}` },
          { label: "Georgian hospitality", value: "Toasts to peace, to family, to guests — a tradition that turns strangers into friends by the end of the evening." },
          { label: "The table", value: "Home-cooked Kakhetian dishes made by the family, served under the vine-covered gazebo or in the marani." },
        ]}
        onBook={() => { scrollToBook(); openBookingChoice("supra"); }}
        bookLabel={t("cta.book_supra")}
      />
    </section>
  );
}

function ExperienceCard({ image, title, items, icon, price, onOpen }: { image: string; title: string; items: string[]; icon: React.ReactNode; price?: string; onOpen?: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group text-left relative overflow-hidden rounded-2xl border border-border/60 bg-card hover:border-gold/60 transition-all"
      aria-label={`${title} — ${items.join(", ")}`}
    >
      <div className="aspect-[16/10] overflow-hidden">
        <OptimizedImage
          src={image}
          alt={title}
          sizes="(min-width: 1280px) 628px, (min-width: 768px) 48vw, 92vw"
          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <span className="absolute bottom-4 left-6 text-[10px] uppercase tracking-[0.3em] text-white/80 opacity-0 group-hover:opacity-100 transition-opacity">Discover →</span>
      </div>
      <div className="p-6 md:p-8">
          <div className="flex items-center gap-2 text-gold">{icon}<h3 className="font-serif text-2xl md:text-3xl text-foreground">{title}</h3>{price && <span className="ml-auto text-sm font-medium text-gold whitespace-nowrap">{price}</span>}</div>
        <ul className="mt-5 space-y-2">
          {items.map((it, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground"><Check className="w-4 h-4 text-gold mt-0.5 shrink-0" aria-hidden="true" />{it}</li>
          ))}
        </ul>
      </div>
    </button>
  );
}

function Testimonials() {
  const { t } = useI18n();
  const items = [
    { name: "Anna & Marco", country: "Italy", rating: 5, review: "The best evening of our Georgia trip. The family hosted us like their own — cellar tour, unforgettable wine, a Supra that lasted hours." },
    { name: "Daniel Peters", country: "Germany", rating: 5, review: "Authentic in a way you can't fake. The qvevri wine and 10-year cognac were extraordinary. Highly recommend booking the private evening." },
    { name: "Ivanna Kovalenko", country: "Ukraine", rating: 5, review: "Дуже теплий прийом, справжня грузинська гостинність. Вина неймовірні, чача — окрема пісня. Обов'язково повернемось." },
    { name: "Emma R.", country: "United Kingdom", rating: 5, review: "Beautiful garden, candlelit stone cellar, wines with real character. This is what people mean when they say 'Georgian hospitality'." },
  ];
  return (
    <section className="relative py-24 md:py-32 px-6 md:px-8 bg-secondary/30" aria-label={t("testimonials.title")}>
      <div className="max-w-6xl mx-auto">
        <SectionHeading eyebrow={t("reviews.eyebrow")} title={t("testimonials.title")} />
        <div className="grid gap-5 md:grid-cols-2">
          {items.map((r, i) => (
            <div key={i} className="glass-flat rounded-xl p-6">
              <div className="flex gap-1 text-gold mb-3" role="img" aria-label={`Rated ${r.rating} out of 5 stars`}>
                {Array.from({ length: r.rating }).map((_, j) => <Star key={j} className="w-4 h-4 fill-current" aria-hidden="true" focusable="false" />)}
              </div>
              <p className="text-sm text-foreground/90 leading-relaxed italic">"{r.review}"</p>
              <div className="mt-4 text-xs uppercase tracking-[0.2em] text-muted-foreground">{r.name} · {r.country}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

type FaqRow = { id: string; question: string; question_ka: string | null; question_ru: string | null; question_uk: string | null; answer: string; answer_ka: string | null; answer_ru: string | null; answer_uk: string | null; sort_order: number };

const faqQueryOptions = queryOptions({
  queryKey: ["faqs"],
  queryFn: async () => {
    const { data, error } = await supabase.from("faqs").select("*").eq("active", true).order("sort_order");
    if (error) throw error;
    return (data ?? []) as unknown as FaqRow[];
  },
  staleTime: 5 * 60_000,
});

function FAQ() {
  const { faqs } = Route.useLoaderData();
  return (
    <Suspense fallback={<FAQPlaceholder />}>
      <Await promise={faqs}>{(initial) => <FAQContent initial={initial} />}</Await>
    </Suspense>
  );
}

/** Same footprint as the real FAQ (built-in default questions), shown while it streams in. */
function FAQPlaceholder() {
  const { t } = useI18n();
  const items = [1, 2, 3, 4, 5].map((n) => ({ q: t(`faq.q${n}`), a: t(`faq.a${n}`) }));
  return <FAQList items={items} />;
}

function FAQContent({ initial }: { initial: FaqRow[] | null }) {
  const { lang } = useI18n();
  const { data } = useQuery({ ...faqQueryOptions, initialData: initial ?? undefined });
  const items = (data ?? []).map(r => ({
    q: pickLang(r, "question", lang) || r.question,
    a: pickLang(r, "answer", lang) || r.answer,
  }));
  return <FAQList items={items} />;
}

function FAQList({ items }: { items: { q: string; a: string }[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(0);
  if (items.length === 0) return null;
  return (
    <section className="relative py-24 md:py-32 px-6 md:px-8" aria-label={t("faq.title")}>
      <div className="max-w-3xl mx-auto">
        <SectionHeading eyebrow={t("faq.eyebrow")} title={t("faq.title")} />
        <div className="space-y-3">
          {items.map((it, i) => (
            <div key={i} className="border border-border/60 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setOpen(o => o === i ? null : i)}
                className="w-full flex items-center justify-between gap-4 p-5 text-left hover:bg-secondary/50 transition"
                aria-expanded={open === i}
                aria-controls={`faq-answer-${i}`}
              >
                <span className="font-serif text-lg text-foreground">{it.q}</span>
                <ChevronRight className={`w-4 h-4 text-gold transition-transform ${open === i ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
              {open === i && <div id={`faq-answer-${i}`} className="px-5 pb-5 text-sm text-muted-foreground leading-relaxed" role="region" aria-label={it.q}>{it.a}</div>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function BookSection() {
  const { t } = useI18n();
  return (
    <section id="book" className="relative py-24 md:py-32 px-6 md:px-8 bg-secondary/30" aria-label={t("book.title")}>
      <div className="max-w-3xl mx-auto">
        <SectionHeading eyebrow={t("cta.book")} title={t("book.title")} subtitle={t("book.subtitle")} />
        <div className="glass-flat rounded-2xl p-6 md:p-10">
          <BookingForm />
        </div>
        <WhatsAppBookingOption />
      </div>
    </section>
  );
}

function ContactStrip() {
  const { t } = useI18n();
  return (
    <section id="contact" className="relative py-16 md:py-20 px-6 md:px-8" aria-label={t("visit.eyebrow")}>
      <div className="max-w-5xl mx-auto text-center">
        <div className="flex items-center justify-center gap-3 mb-3">
          <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
          <span className="text-[10px] uppercase tracking-[0.5em] text-gold">{t("visit.eyebrow")}</span>
          <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground max-w-xl mx-auto">
          <a href={`tel:${PHONE_INTL}`} className="hover:text-gold" aria-label={`Call us at ${PHONE_INTL}`}>+995 {PHONE}</a> · <a href={`mailto:${EMAIL}`} className="hover:text-gold" aria-label={`Send us an email at ${EMAIL}`}>{EMAIL}</a>
        </p>
        <div className="mt-4 flex items-center justify-center gap-4 text-xs uppercase tracking-[0.2em]">
          <a href={SOCIALS.instagram} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-gold" aria-label="Visit our Instagram page">Instagram</a>
          <span className="text-border" aria-hidden="true">·</span>
          <a href={SOCIALS.facebook} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-gold" aria-label="Visit our Facebook page">Facebook</a>
          <span className="text-border" aria-hidden="true">·</span>
          <a href={SOCIALS.tiktok} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-gold" aria-label="Visit our TikTok page">TikTok</a>
        </div>
        <div className="mt-6">
          <Link to="/contact" className="inline-flex items-center gap-2 text-gold text-xs uppercase tracking-[0.3em] border-b border-gold/40 pb-1 hover:brightness-125">
            {t("cta.contact_info")} <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}