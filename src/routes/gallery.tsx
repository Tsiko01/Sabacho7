import { Await, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Expand } from "lucide-react";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { FloatingButtons } from "@/components/site/FloatingButtons";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import type { LightboxItem } from "@/components/site/Lightbox";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/lib/i18n";
import { isFileNameAlt, resolveImage, type ResolvedImage } from "@/lib/images";
import { GALLERY_CATEGORIES, galleryQueryOptions, type GalleryCategory, type GalleryData } from "@/lib/gallery";
import { computeLayout, rowAlignedCount, spreadWide, type GalleryLayout } from "@/lib/gallery-layout";
import { Schema } from "@/components/seo/Schema";
import { BreadcrumbSchema } from "@/components/seo/BreadcrumbSchema";
import { buildWebPageSchema } from "@/lib/seo";

export const Route = createFileRoute("/gallery")({
  head: () => ({
    meta: [
      { title: "Gallery | SABACHO Marani" },
      { name: "description", content: "Photographs from Sabacho Marani — the cellar, the garden, the Supra table, and the light of Kakheti." },
      { name: "keywords", content: "Sabacho Marani photos, Kakheti winery gallery, Georgian wine cellar photos, Sabacho garden, Georgian supra table" },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Gallery | SABACHO Marani" },
      { property: "og:description", content: "A visual journey through our Georgian family marani." },
      { property: "og:url", content: "https://www.sabacho.ge/gallery" },
      { property: "og:type", content: "website" },
      { name: "twitter:title", content: "Gallery | SABACHO Marani" },
      { name: "twitter:description", content: "A visual journey through our Georgian family marani." },
    ],
    links: [{ rel: "canonical", href: "https://www.sabacho.ge/gallery" }],
  }),
  // Not awaited: the page shell (header, title, filters) streams to the browser immediately and
  // the photo grid follows in the SAME HTML response as soon as Supabase answers — the server no
  // longer holds back the first paint, and the photos still arrive without a client round trip.
  loader: ({ context }) => ({
    gallery: context.queryClient.ensureQueryData(galleryQueryOptions).catch((): GalleryData | null => null),
  }),
  component: GalleryPage,
});

const Lightbox = lazy(() => import("@/components/site/Lightbox"));
const preloadLightbox = () => void import("@/components/site/Lightbox");

/** Tiles rendered at first; more are revealed (row-aligned) as the visitor scrolls. */
const PAGE_SIZE = 30;
/** Tiles that can be above the fold: loaded eagerly (the first two with high priority). */
const EAGER_TILES = 4;
/** Ratio assumed for photos whose size is not stored yet (most uploads are phone portraits). */
const UNKNOWN_RATIO = 3 / 4;

type Filter = "all" | GalleryCategory;
type Item = LightboxItem & { category: string | null };

function ratioOf(image: ResolvedImage): number {
  return image.width && image.height ? image.width / image.height : UNKNOWN_RATIO;
}

function GalleryPage() {
  const { t } = useI18n();
  const { gallery } = Route.useLoaderData();

  return (
    <div className="bg-background text-foreground min-h-screen">
      <Header />
      <main className="pt-24 md:pt-32 pb-24 px-6 md:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-3 mb-4">
              <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
              <span className="text-[10px] uppercase tracking-[0.5em] text-gold">Gallery</span>
              <span className="h-px w-8 bg-gold/60" aria-hidden="true" />
            </div>
            <h1 className="font-serif text-5xl md:text-6xl lg:text-7xl font-light">{t("gallery.title")}</h1>
            <p className="mt-4 text-muted-foreground max-w-xl mx-auto text-sm md:text-base">{t("gallery.subtitle")}</p>
          </div>
          <Suspense fallback={<GalleryFallback />}>
            <Await promise={gallery}>{(initial) => <GalleryBody initial={initial} />}</Await>
          </Suspense>
        </div>
      </main>
      <Footer />
      <FloatingButtons />
      <BreadcrumbSchema items={[{ name: "Home", item: "/", position: 1 }, { name: "Gallery", item: "/gallery", position: 2 }]} />
      <Schema schema={buildWebPageSchema("Gallery | SABACHO Marani", "Photographs from Sabacho Marani — the cellar, the garden, the Supra table, and the light of Kakheti.", "/gallery")} />
    </div>
  );
}

function FilterBar({ value, counts, onChange, disabled }: { value: Filter; counts: Record<string, number>; onChange: (f: Filter) => void; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as Filter)}
      aria-label={t("gallery.filter_label")}
      disabled={disabled}
      className="mb-12 md:mb-16 flex-wrap gap-2"
    >
      {(["all", ...GALLERY_CATEGORIES] as const).map((c) => (
        <ToggleGroupItem
          key={c}
          value={c}
          className="h-auto min-w-0 gap-2 rounded-full border border-border/60 px-4 py-2 text-[10px] font-normal uppercase tracking-[0.3em] text-muted-foreground transition-colors duration-300 hover:border-gold/60 hover:bg-transparent hover:text-gold focus-visible:ring-gold data-[state=on]:border-gold data-[state=on]:bg-gold data-[state=on]:text-black disabled:opacity-100"
        >
          {c === "all" ? t("gallery.all") : t(`gallery.filter.${c}`)}
          {/* Fixed width so the pills don't resize when the counts arrive. */}
          <span className="inline-block min-w-[2ch] text-left tabular-nums tracking-normal opacity-60">{counts[c] ?? ""}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function GalleryBody({ initial }: { initial: GalleryData | null }) {
  const { t } = useI18n();
  const { data, isPending } = useQuery({ ...galleryQueryOptions, initialData: initial ?? undefined });

  const categoryLabel = useCallback(
    (c: string | null) => {
      if (!c) return "";
      const key = `gallery.filter.${c.toLowerCase()}`;
      const label = t(key);
      return label === key ? c : label;
    },
    [t],
  );

  // Photos without stored dimensions (not optimized yet) report their real size once loaded.
  // Updates are batched so several photos finishing together cause one re-layout, not many.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const pending = useRef<Record<string, { width: number; height: number }>>({});
  const flushTimer = useRef<number | undefined>(undefined);
  const onMeasure = useCallback((id: string, width: number, height: number) => {
    if (!width || !height) return;
    pending.current[id] = { width, height };
    if (flushTimer.current !== undefined) return;
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = undefined;
      const batch = pending.current;
      pending.current = {};
      setMeasured((m) => ({ ...m, ...batch }));
    }, 300);
  }, []);
  useEffect(() => () => window.clearTimeout(flushTimer.current), []);

  const items: Item[] = useMemo(() => {
    if (!data) return [];
    return data.rows.flatMap((r) => {
      const resolved = resolveImage(r.image_url, data.media);
      if (!resolved) return [];
      const image = !resolved.width && measured[r.id] ? { ...resolved, ...measured[r.id] } : resolved;
      const label = categoryLabel(r.category);
      const alt = isFileNameAlt(r.alt) ? `Sabacho Marani${label ? ` — ${label}` : ""}` : (r.alt as string);
      return [{ id: r.id, image, alt, caption: label, category: r.category?.toLowerCase() ?? null }];
    });
  }, [data, categoryLabel, measured]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const it of items) if (it.category) c[it.category] = (c[it.category] ?? 0) + 1;
    return c;
  }, [items]);

  const [filter, setFilter] = useState<Filter>("all");
  // After the visitor picks a filter, the newly shown photos fade in (not on first load).
  const [filtered, setFiltered] = useState(false);
  const chooseFilter = (f: Filter) => {
    setFiltered(true);
    setFilter(f);
  };
  const arranged = useMemo(() => {
    const list = filter === "all" ? items : items.filter((i) => i.category === filter);
    return spreadWide(list, (it) => ratioOf(it.image));
  }, [items, filter]);
  const layout = useMemo(() => computeLayout(arranged.map((it) => ratioOf(it.image))), [arranged]);

  const [requested, setRequested] = useState(PAGE_SIZE);
  const visible = rowAlignedCount(layout, arranged.length, requested);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  useEffect(() => {
    setRequested(PAGE_SIZE);
    setOpenIdx(null);
  }, [filter]);

  // Reveal more rows shortly before the visitor reaches the end.
  const sentinel = useRef<HTMLDivElement>(null);
  const hasMore = visible < arranged.length;
  useEffect(() => {
    if (!hasMore || !sentinel.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setRequested(visible + PAGE_SIZE), {
      rootMargin: "1200px 0px",
    });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [hasMore, visible]);

  const [lightboxReady, setLightboxReady] = useState(false);
  const open = (i: number) => {
    setLightboxReady(true);
    setOpenIdx(i);
  };

  return (
    <>
      <FilterBar value={filter} counts={counts} onChange={chooseFilter} />
      {isPending && !data ? (
        <GallerySkeleton />
      ) : arranged.length === 0 ? (
        <div className="text-center text-muted-foreground py-14 text-sm">{t("gallery.empty")}</div>
      ) : (
        <div className="sb-gallery-wrap" onPointerEnter={preloadLightbox}>
          {/* Keyed by filter: a new selection mounts fresh tiles that fade in together. */}
          <JustifiedGrid
            key={filter}
            items={arranged.slice(0, visible)}
            layout={layout}
            animateInitial={filtered}
            onOpen={open}
            onMeasure={onMeasure}
            openLabel={t("gallery.open")}
          />
          {hasMore && (
            <div ref={sentinel} className="mt-10 flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRequested(visible + PAGE_SIZE)}
                className="rounded-full border-gold/50 bg-transparent px-8 text-[10px] uppercase tracking-[0.3em] text-gold hover:bg-gold hover:text-black"
              >
                {t("gallery.more")} · {arranged.length - visible}
              </Button>
            </div>
          )}
        </div>
      )}

      {lightboxReady && (
        <Suspense fallback={null}>
          <Lightbox
            items={arranged}
            index={openIdx}
            onIndexChange={setOpenIdx}
            onClose={() => setOpenIdx(null)}
            returnFocus={(i) => document.querySelector<HTMLElement>(`[data-tile-index="${i}"]`)}
          />
        </Suspense>
      )}
    </>
  );
}

/**
 * One-time reveal for tiles entering the viewport (fade + slight rise + settle from 97 % scale).
 * Tiles already on screen at load are left untouched (no flash, no delayed first paint); with
 * `animateInitial` (after a filter change) the visible tiles fade in with a short stagger.
 * A single IntersectionObserver, no scroll listeners, transform/opacity only.
 */
function useReveal(root: React.RefObject<HTMLElement | null>, animateInitial: boolean, itemCount: number) {
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // New tiles, plus tiles still waiting from a previous run (e.g. after "show more").
    const tiles = Array.from(el.querySelectorAll<HTMLElement>('.sb-tile:not([data-reveal]), .sb-tile[data-reveal="hidden"]'));
    if (tiles.length === 0) return;

    const show = (tile: HTMLElement, delay: number) => {
      tile.style.setProperty("--reveal-delay", `${delay}ms`);
      tile.dataset.reveal = "in";
    };
    const io = new IntersectionObserver(
      (entries) => {
        let n = 0;
        for (const entry of entries) {
          const tile = entry.target as HTMLElement;
          if (entry.isIntersecting && tile.dataset.reveal === "hidden") {
            show(tile, Math.min(n++, 5) * 70);
            io.unobserve(tile);
          }
        }
      },
      { threshold: 0.12 },
    );

    const vh = window.innerHeight;
    const now: HTMLElement[] = [];
    for (const tile of tiles) {
      if (tile.dataset.reveal === "hidden") {
        io.observe(tile);
        continue;
      }
      const rect = tile.getBoundingClientRect();
      const inView = rect.top < vh && rect.bottom > 0;
      if (inView && !animateInitial) {
        tile.dataset.reveal = "done";
        continue;
      }
      tile.dataset.reveal = "hidden";
      const img = tile.querySelector("img");
      if (img && !img.complete) {
        img.dataset.img = "pending";
        const done = () => (img.dataset.img = "loaded");
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
      if (inView) now.push(tile);
      else io.observe(tile);
    }
    let raf = 0;
    if (now.length) raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => now.forEach((tile, k) => show(tile, Math.min(k, 8) * 60)))));
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [root, animateInitial, itemCount]);
}

function JustifiedGrid({
  items,
  layout,
  animateInitial,
  onOpen,
  onMeasure,
  openLabel,
}: {
  items: Item[];
  layout: GalleryLayout;
  animateInitial: boolean;
  onOpen: (i: number) => void;
  onMeasure: (id: string, w: number, h: number) => void;
  openLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useReveal(ref, animateInitial, items.length);
  return (
    <div ref={ref} className="sb-justified">
      {items.map((item, i) => (
        <GalleryTile
          key={item.id}
          item={item}
          index={i}
          geometry={layout.tiles[i]}
          onOpen={() => onOpen(i)}
          onMeasure={onMeasure}
          openLabel={openLabel}
        />
      ))}
    </div>
  );
}

function GalleryTile({
  item,
  index,
  geometry,
  onOpen,
  onMeasure,
  openLabel,
}: {
  item: Item;
  index: number;
  geometry: GalleryLayout["tiles"][number];
  onOpen: () => void;
  onMeasure: (id: string, w: number, h: number) => void;
  openLabel: string;
}) {
  const known = Boolean(item.image.width && item.image.height);
  // A server-rendered <img> may finish loading before hydration, when React's onLoad can no
  // longer fire — read the size directly in that case.
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = imgRef.current;
    if (!known && el?.complete && el.naturalWidth) onMeasure(item.id, el.naturalWidth, el.naturalHeight);
  }, [known, item.id, onMeasure]);

  return (
    <figure className="sb-tile" style={geometry.style}>
      <button
        type="button"
        onClick={onOpen}
        onFocus={preloadLightbox}
        data-tile-index={index}
        aria-label={`${openLabel}: ${item.alt}`}
        className="sb-tile-btn group relative block h-full w-full overflow-hidden rounded-md bg-secondary/40 text-left outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <OptimizedImage
          ref={imgRef}
          src={item.image}
          alt={item.alt}
          sizes={geometry.sizes}
          maxWidth={1600}
          priority={index < 2}
          loading={index < EAGER_TILES ? "eager" : "lazy"}
          onLoad={known ? undefined : (e) => onMeasure(item.id, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/5 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100 group-focus-visible:opacity-100" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 translate-y-2 opacity-0 transition-all duration-500 ease-out group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
          <span className="font-serif text-lg leading-none text-gold">No. {String(index + 1).padStart(2, "0")}</span>
          {item.caption && <span className="text-[9px] uppercase tracking-[0.35em] text-white/85">{item.caption}</span>}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/40 text-white opacity-0 backdrop-blur-md transition-opacity duration-500 group-hover:opacity-100">
          <Expand className="h-4 w-4" />
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-md ring-1 ring-inset ring-white/5 transition-colors duration-500 group-hover:ring-gold/45" />
      </button>
    </figure>
  );
}

const SKELETON_RATIOS = [0.75, 1.5, 0.75, 0.75, 1.5, 0.75, 0.75, 1.5, 0.75, 0.75];

function GallerySkeleton() {
  const layout = useMemo(() => computeLayout(SKELETON_RATIOS), []);
  return (
    <div className="sb-gallery-wrap" aria-hidden="true">
      <div className="sb-justified">
        {SKELETON_RATIOS.map((_, i) => (
          <div key={i} className="sb-tile" style={layout.tiles[i].style}>
            <Skeleton className="h-full w-full rounded-md bg-gold/10" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Streaming placeholder: same filter bar footprint and a skeleton grid, so nothing jumps. */
function GalleryFallback() {
  return (
    <>
      <FilterBar value="all" counts={{}} onChange={() => {}} disabled />
      <GallerySkeleton />
    </>
  );
}
