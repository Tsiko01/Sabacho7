/**
 * Gallery arrangement — modelled on the buxrissaxli.ge gallery.
 *
 * A grid of uniform cells (4 columns on desktop, 3 on tablets, 2 on phones) with consistent
 * gaps, where every 9th photo (positions 0, 9, 18 …) is a featured 2 × 2 tile. On desktop this
 * forms a repeating 3-row block — one large photo with four small ones beside it, then a full
 * row of four — so the rhythm is identical from the first photo to the last.
 *
 * Adapted for SABACHO:
 *  • featured slots are given to wide (landscape) photographs, so the widest shots get the most
 *    space and lose the least to cropping; everything else keeps the admin's sort order;
 *  • a featured tile near the end is only used when enough photos follow to fill the space
 *    beside it, so the pattern never leaves a hole;
 *  • every photo opens uncropped in the lightbox.
 */

/** width / height at or above which a photo counts as "wide". */
export const WIDE_RATIO = 1.2;
/** A featured (2 × 2) tile opens every N photos. */
export const FEATURE_EVERY = 9;

export type Breakpoint = "sm" | "md" | "lg";
/** Small cells that sit beside a featured tile before the next full row: 4 cols → 4, 3 cols → 2, 2 cols → 0. */
const BESIDE_FEATURE: Record<Breakpoint, number> = { lg: 4, md: 2, sm: 0 };

/**
 * Move a wide photo into every featured slot (when one is available) and keep everything else in
 * the admin's order. Just enough wide photos are held back from small cells to fill the featured
 * slots still to come, so the last blocks get a landscape too.
 */
export function arrangeForPattern<T>(items: T[], ratioOf: (item: T) => number): T[] {
  const n = items.length;
  const queue = [...items];
  const isWide = (it: T) => ratioOf(it) >= WIDE_RATIO;
  const out: T[] = [];
  for (let i = 0; i < n; i++) {
    let pick = 0;
    if (i % FEATURE_EVERY === 0) {
      const wide = queue.findIndex(isWide);
      if (wide >= 0) pick = wide;
    } else {
      const featureSlotsLeft = Math.floor((n - 1) / FEATURE_EVERY) - Math.floor(i / FEATURE_EVERY);
      const wideLeft = queue.filter(isWide).length;
      if (wideLeft <= featureSlotsLeft) {
        const narrow = queue.findIndex((it) => !isWide(it));
        if (narrow >= 0) pick = narrow;
      }
    }
    out.push(queue.splice(pick, 1)[0]);
  }
  return out;
}

/** Breakpoints at which the photo at `index` is shown as a featured 2 × 2 tile. */
export function featuredAt(index: number, total: number): Breakpoint[] {
  if (index % FEATURE_EVERY !== 0) return [];
  const following = Math.min(FEATURE_EVERY - 1, total - 1 - index);
  return (["sm", "md", "lg"] as const).filter((bp) => following >= BESIDE_FEATURE[bp]);
}

/** `sizes` for a cell (container ≈ 100vw − 64px from 768px, − 48px on phones; max 1280px). */
export function cellSizes(featured: Breakpoint[]): string {
  const f = (bp: Breakpoint) => featured.includes(bp);
  return [
    `(min-width: 1344px) ${f("lg") ? 640 : 316}px`,
    `(min-width: 944px) calc((100vw - 64px) / ${f("lg") ? 2 : 4})`,
    `(min-width: 648px) calc((100vw - 64px) * ${f("md") ? "0.67" : "0.34"})`,
    `calc((100vw - 48px) / ${f("sm") ? 1 : 2})`,
  ].join(", ");
}
