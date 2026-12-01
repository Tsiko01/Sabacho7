import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { srcSetOf, variantAtLeast, type ResolvedImage } from "@/lib/images";

export type LightboxItem = {
  id: string;
  image: ResolvedImage;
  alt: string;
  /** Short label shown in the top bar (e.g. the category). */
  caption?: string;
};

type Props = {
  items: LightboxItem[];
  /** Index of the open item, or null when closed. */
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  footer?: ReactNode | ((item: LightboxItem, index: number) => ReactNode);
  /** Thumbnail filmstrip on tablet/desktop (default: true when there is more than one item). */
  showThumbnails?: boolean;
  /**
   * Element to focus after closing, given the index that was being viewed (e.g. that photo's
   * tile). Falls back to whatever was focused when the lightbox opened.
   */
  returnFocus?: (index: number) => HTMLElement | null | undefined;
};

const TOP_BAR = 64;
const FILMSTRIP = 92;

function useViewport() {
  const [vp, setVp] = useState(() =>
    typeof window === "undefined" ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight },
  );
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return vp;
}

/** Size of the image frame so the photo is shown whole (object-contain) at its true aspect ratio. */
function frameFor(image: ResolvedImage, vp: { w: number; h: number }, withStrip: boolean) {
  if (!image.width || !image.height) return null;
  const desktop = vp.w >= 768;
  const maxW = vp.w - (desktop ? 176 : 24);
  const maxH = vp.h - TOP_BAR - (withStrip && desktop ? FILMSTRIP : 24) - 16;
  const ratio = image.width / image.height;
  let w = Math.min(maxW, maxH * ratio, image.width);
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

export function Lightbox({ items, index, onIndexChange, onClose, footer, showThumbnails = true, returnFocus }: Props) {
  const { t } = useI18n();
  const vp = useViewport();
  const open = index !== null && items.length > 0;
  // Radix only restores focus to a <Dialog.Trigger>; this lightbox is opened programmatically.
  const openerRef = useRef<HTMLElement | null>(null);

  // Keep the last item rendered while the close animation runs.
  const lastIndex = useRef(0);
  if (index !== null) lastIndex.current = Math.min(index, Math.max(0, items.length - 1));
  const current = Math.min(lastIndex.current, Math.max(0, items.length - 1));
  const item = items[current];
  const total = items.length;
  const withStrip = showThumbnails && total > 1;

  const go = useCallback(
    (delta: number) => {
      if (total < 2) return;
      onIndexChange((current + delta + total) % total);
    },
    [current, total, onIndexChange],
  );

  // Preload the neighbours with the exact candidate the browser will pick for them.
  // Never speculatively download a multi-megabyte original (photos not optimized yet).
  useEffect(() => {
    if (!open || total < 2) return;
    for (const d of [1, -1]) {
      const next = items[(current + d + total) % total];
      if (!next.image.optimized) continue;
      const frame = frameFor(next.image, vp, withStrip);
      const pre = new Image();
      pre.decoding = "async";
      const srcSet = srcSetOf(next.image);
      if (srcSet && frame) {
        pre.sizes = `${frame.w}px`;
        pre.srcset = srcSet;
      }
      pre.src = next.image.src;
    }
  }, [open, current, items, total, vp, withStrip]);

  // Keep the active thumbnail visible in the filmstrip.
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !withStrip) return;
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [open, current, withStrip]);

  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === "Home") { e.preventDefault(); onIndexChange(0); }
    else if (e.key === "End") { e.preventDefault(); onIndexChange(total - 1); }
  };

  if (!item) return null;

  const frame = frameFor(item.image, vp, withStrip);
  const counter = t("gallery.counter").replace("{n}", String(current + 1)).replace("{total}", String(total));
  const footerNode = typeof footer === "function" ? footer(item, current) : footer;
  const navBtn =
    "pointer-events-auto h-11 w-11 rounded-full border border-white/15 bg-black/40 text-white backdrop-blur-md transition-colors hover:border-gold hover:bg-gold hover:text-black focus-visible:ring-2 focus-visible:ring-gold [&_svg]:size-5";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-80 bg-black/95 backdrop-blur-sm"
        onKeyDown={onKeyDown}
        onOpenAutoFocus={() => {
          openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const target = returnFocus?.(current) ?? openerRef.current;
          if (!target) return;
          // Never jump: focus in place, then glide to the photo only if it is off screen.
          target.focus({ preventScroll: true });
          const r = target.getBoundingClientRect();
          if (r.bottom < 0 || r.top > window.innerHeight) {
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
          }
        }}
        className="z-80 inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 border-0 bg-transparent p-0 text-white shadow-none outline-none sm:rounded-none"
      >
        <DialogTitle className="sr-only">{item.alt}</DialogTitle>
        <DialogDescription className="sr-only">{counter}</DialogDescription>

        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between gap-4 px-4 md:px-8" style={{ height: TOP_BAR }}>
          <div className="flex min-w-0 items-baseline gap-4" aria-live="polite">
            <span className="font-serif text-xl tabular-nums text-gold md:text-2xl">
              {String(current + 1).padStart(2, "0")}
              <span className="mx-1.5 text-white/30">/</span>
              <span className="text-white/60">{String(total).padStart(2, "0")}</span>
            </span>
            {item.caption && (
              <span className="truncate text-[10px] uppercase tracking-[0.35em] text-white/60">{item.caption}</span>
            )}
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label={t("gallery.close")} className={navBtn}>
            <X aria-hidden="true" />
          </Button>
        </div>

        {/* Stage */}
        <div
          className="relative flex min-h-0 flex-1 touch-pan-y select-none items-center justify-center px-3 md:px-22"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (swipe.current = null)}
          onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
          {frame ? (
            <div
              key={item.id}
              className="relative overflow-hidden rounded-sm shadow-2xl shadow-black/60 animate-scale-in"
              style={{
                width: frame.w,
                height: frame.h,
                backgroundImage: item.image.lqip ? `url("${item.image.lqip}")` : undefined,
                backgroundSize: "cover",
              }}
            >
              {/* Instant placeholder: the small variant is usually already cached from the grid. */}
              {item.image.optimized && (
                <img src={variantAtLeast(item.image, 480)} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
              )}
              <FullImage image={item.image} alt={item.alt} sizes={`${frame.w}px`} />
            </div>
          ) : (
            <img
              key={item.id}
              src={item.image.src}
              alt={item.alt}
              decoding="async"
              draggable={false}
              className="max-h-full max-w-full rounded-sm object-contain shadow-2xl shadow-black/60 animate-scale-in"
            />
          )}

          {total > 1 && (
            <>
              <Button type="button" variant="ghost" size="icon" onClick={() => go(-1)} aria-label={t("gallery.prev")}
                className={cn(navBtn, "absolute left-2 top-1/2 -translate-y-1/2 md:left-6")}>
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" onClick={() => go(1)} aria-label={t("gallery.next")}
                className={cn(navBtn, "absolute right-2 top-1/2 -translate-y-1/2 md:right-6")}>
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          )}
        </div>

        {footerNode && (
          <div className="flex shrink-0 justify-center px-4 pb-4 md:pb-3">
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/60 px-4 py-2 backdrop-blur">{footerNode}</div>
          </div>
        )}

        {withStrip && (
          <div
            ref={stripRef}
            className="hidden shrink-0 items-center gap-2 overflow-x-auto px-8 pb-4 [scrollbar-width:none] md:flex"
            style={{ height: FILMSTRIP }}
            role="group"
            aria-label={t("gallery.thumbnails")}
          >
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                data-index={i}
                onClick={() => onIndexChange(i)}
                aria-label={`${t("gallery.open")} ${i + 1}`}
                aria-current={i === current ? "true" : undefined}
                className={cn(
                  "relative h-16 w-16 shrink-0 overflow-hidden rounded-sm transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
                  i === current ? "opacity-100 ring-1 ring-gold ring-offset-2 ring-offset-black" : "opacity-40 hover:opacity-80",
                )}
              >
                {it.image.optimized ? (
                  <img
                    src={variantAtLeast(it.image, 480)}
                    srcSet={srcSetOf(it.image, 480)}
                    sizes="64px"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  // No thumbnail exists yet — don't pull a multi-megabyte original into a 64 px slot.
                  <span className="grid h-full w-full place-items-center bg-white/5 font-serif text-sm text-white/50">{i + 1}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FullImage({ image, alt, sizes }: { image: ResolvedImage; alt: string; sizes: string }) {
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true);
  }, []);
  return (
    <img
      ref={ref}
      src={image.src}
      srcSet={srcSetOf(image)}
      sizes={sizes}
      alt={alt}
      decoding="async"
      fetchPriority="high"
      draggable={false}
      onLoad={() => setLoaded(true)}
      className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-500", loaded ? "opacity-100" : "opacity-0")}
    />
  );
}

export default Lightbox;
