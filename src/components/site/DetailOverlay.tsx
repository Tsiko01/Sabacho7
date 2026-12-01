import { useRef } from "react";
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/site/OptimizedImage";

/**
 * Experience details (Wine Tasting / Georgian Supra) — a bottom sheet on phones, a centred
 * panel on larger screens.
 *
 * Built on the shadcn/Radix Dialog so that, unlike the previous `body.style.overflow` lock:
 *  • the page behind cannot scroll — including iOS Safari touch scrolling,
 *  • scrolling inside the panel never chains into the page (`overscroll-behavior: contain`),
 *  • the panel fits the *visible* viewport (dvh), so its bottom (and the Book button) is always
 *    reachable with the mobile browser toolbar shown,
 *  • the scrollbar width is compensated (no sideways page shift on open/close),
 *  • focus is trapped inside and returned to the card afterwards, without scrolling the page.
 */
export function DetailOverlay({
  open,
  onClose,
  image,
  eyebrow,
  title,
  intro,
  sections,
  onBook,
  bookLabel = "Book Now",
}: {
  open: boolean;
  onClose: () => void;
  image?: string | null;
  eyebrow?: string;
  title: string;
  intro?: string;
  sections?: { label: string; value: string }[];
  onBook?: () => void;
  bookLabel?: string;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const bookAfterClose = useRef(false);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        ref={panel}
        showCloseButton={false}
        overlayClassName="z-[70] bg-black/80 backdrop-blur-md"
        onOpenAutoFocus={(e) => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          // Focus the panel itself rather than its first button, so nothing scrolls inside it.
          e.preventDefault();
          panel.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (bookAfterClose.current) {
            // Run the booking flow only after the panel has fully closed and released the page,
            // so its smooth scroll to the booking form is not fighting the scroll lock.
            bookAfterClose.current = false;
            onBook?.();
            return;
          }
          opener.current?.focus({ preventScroll: true });
        }}
        className="sb-sheet z-[70] left-0 right-0 top-auto bottom-0 flex w-full max-w-4xl translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-3xl border border-gold/30 bg-background p-0 shadow-2xl shadow-black/60 outline-none data-[state=closed]:slide-out-to-bottom-6 data-[state=open]:slide-in-from-bottom-6 sm:left-[50%] sm:right-auto sm:top-[50%] sm:bottom-auto sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-3xl sm:data-[state=closed]:slide-out-to-bottom-0 sm:data-[state=open]:slide-in-from-bottom-0"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 w-11 h-11 rounded-full bg-black/50 backdrop-blur border border-white/20 text-white flex items-center justify-center hover:bg-black/70 hover:border-gold/60 transition"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
        {/* The only scrollable area: contained, momentum scrolling, never chains to the page. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] pb-[env(safe-area-inset-bottom)]">
          {image && (
            <div className="relative w-full h-56 sm:h-72 md:h-96 overflow-hidden">
              <OptimizedImage
                src={image}
                alt={title}
                sizes="(min-width: 944px) 896px, 100vw"
                loading="eager"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
              {eyebrow && (
                <div className="absolute bottom-5 left-6 flex items-center gap-3">
                  <span className="h-px w-8 bg-gold/70" aria-hidden="true" />
                  <span className="text-[10px] uppercase tracking-[0.4em] text-gold">{eyebrow}</span>
                </div>
              )}
            </div>
          )}
          <div className="p-6 md:p-10">
            <DialogTitle className="font-serif text-3xl md:text-5xl leading-tight font-normal tracking-normal text-foreground">{title}</DialogTitle>
            {intro ? (
              <DialogDescription className="mt-4 text-muted-foreground leading-relaxed md:text-lg">{intro}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">{title}</DialogDescription>
            )}
            {sections && sections.length > 0 && (
              <div className="mt-8 grid gap-5 sm:grid-cols-2">
                {sections.map((s, i) => (
                  <div key={i} className="border-t border-border/60 pt-4">
                    <div className="text-[10px] uppercase tracking-[0.3em] text-gold">{s.label}</div>
                    <div className="mt-2 text-sm text-foreground/90 leading-relaxed whitespace-pre-line">{s.value}</div>
                  </div>
                ))}
              </div>
            )}
            {onBook && (
              <div className="mt-10 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    bookAfterClose.current = true;
                    onClose();
                  }}
                  className="flex-1 bg-carrot hover:bg-carrot-hover text-white px-8 py-4 rounded-md text-xs uppercase tracking-[0.3em] font-medium transition-all hover:scale-[1.01] shadow-xl"
                >
                  {bookLabel}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="border border-border hover:border-gold/60 text-foreground px-8 py-4 rounded-md text-xs uppercase tracking-[0.3em]"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
