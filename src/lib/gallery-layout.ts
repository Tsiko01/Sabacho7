/**
 * Art-directed justified gallery layout.
 *
 * Every row spans the full width and every photo keeps its true aspect ratio: inside a row,
 * each photo's width is proportional to its width/height ratio, so all photos in the row share
 * one height. Wide photographs therefore automatically get more horizontal space, and there are
 * no holes between tiles — by construction, not by luck.
 *
 * Where the rows break is decided by a small dynamic-programming optimizer (per breakpoint) that
 *  • keeps row heights close to a target (no tiny strips, no giant single portraits),
 *  • places a "hero row" roughly every third row — larger photos for rhythm, preferably a
 *    landscape (desktop: a large landscape beside a portrait, or three large portraits;
 *    tablet: a full-width landscape or two large portraits; phone: a full-width landscape),
 *  • never produces a row that would have to be shrunk and centred (empty space on the sides).
 * Wide photos are also spread evenly through the sequence, so every part of the gallery has a
 * wide focal point instead of all landscapes clustering at the top.
 *
 * The output is plain CSS (percentage widths per breakpoint via container queries), so the
 * server renders the final layout: no measuring, no JavaScript layout, no layout shift.
 */
import type { CSSProperties } from "react";

/** width / height at or above which a photo counts as "wide". */
export const WIDE_RATIO = 1.2;

export type BreakpointId = "sm" | "md" | "lg";

export type LayoutConfig = {
  /** Container width (px) this breakpoint's targets are tuned for. */
  refWidth: number;
  /** Gap between tiles in px — must match the CSS for `.sb-justified`. */
  gap: number;
  /** Target sum of width/height ratios of a standard row (≈ refWidth / row height). */
  rowAspect: number;
  /** Target ratio sum of a hero row (bigger row height → more prominence). */
  heroAspect: number;
  maxPerRow: number;
  /** A row that would be taller than this is shrunk and centred — the optimizer avoids that. */
  maxRowHeight: number;
  /** Aim for a hero row every N rows. */
  heroEvery: number;
  /** Most photos a hero row may hold (a landscape + companion, or a trio of large portraits). */
  heroMaxItems: number;
  /** How strongly hero rows are preferred. */
  heroReward: number;
};

/** Container widths: sm < 600 ≤ md < 880 ≤ lg (see `.sb-justified` in styles.css). */
export const LAYOUTS: Record<BreakpointId, LayoutConfig> = {
  sm: { refWidth: 360, gap: 6, rowAspect: 1.55, heroAspect: 1.5, maxPerRow: 3, maxRowHeight: 460, heroEvery: 3, heroMaxItems: 1, heroReward: 1.2 },
  md: { refWidth: 760, gap: 10, rowAspect: 2.5, heroAspect: 1.5, maxPerRow: 4, maxRowHeight: 720, heroEvery: 3, heroMaxItems: 2, heroReward: 2 },
  lg: { refWidth: 1240, gap: 14, rowAspect: 3.6, heroAspect: 2.2, maxPerRow: 5, maxRowHeight: 680, heroEvery: 3, heroMaxItems: 3, heroReward: 1.2 },
};
const ORDER: BreakpointId[] = ["sm", "md", "lg"];

export type Row = { start: number; end: number; hero: boolean };

/**
 * Spread wide photos evenly through the sequence while keeping the admin's sort order within
 * each group (wide / not wide). The first photo stays first unless it is the only kind.
 */
export function spreadWide<T>(items: T[], ratioOf: (item: T) => number): T[] {
  const wide: number[] = [];
  const other: number[] = [];
  items.forEach((it, i) => (ratioOf(it) >= WIDE_RATIO ? wide : other).push(i));
  if (wide.length === 0 || other.length === 0) return items;
  const n = items.length;
  const pos = new Float64Array(n);
  wide.forEach((i, k) => (pos[i] = ((k + 0.5) * n) / wide.length));
  other.forEach((i, k) => (pos[i] = ((k + 0.25) * n) / other.length));
  return items
    .map((_, i) => i)
    .sort((a, b) => pos[a] - pos[b] || a - b)
    .map((i) => items[i]);
}

/** Optimal row breaks for one breakpoint (minimum total cost over all partitions). */
export function partitionRows(ratios: number[], cfg: LayoutConfig): Row[] {
  const n = ratios.length;
  if (n === 0) return [];
  const states = cfg.heroEvery + 2; // rows since the last hero row, capped
  const idx = (i: number, s: number) => i * states + s;
  const cost = new Float64Array((n + 1) * states).fill(Number.POSITIVE_INFINITY);
  const fromI = new Int32Array((n + 1) * states).fill(-1);
  const fromS = new Int8Array((n + 1) * states);
  const wasHero = new Uint8Array((n + 1) * states);
  cost[idx(0, states - 1)] = 0;

  const relax = (j: number, s: number, c: number, i: number, ps: number, hero: boolean) => {
    if (c < cost[idx(j, s)]) {
      cost[idx(j, s)] = c;
      fromI[idx(j, s)] = i;
      fromS[idx(j, s)] = ps;
      wasHero[idx(j, s)] = hero ? 1 : 0;
    }
  };

  for (let i = 0; i < n; i++) {
    for (let s = 0; s < states; s++) {
      const base = cost[idx(i, s)];
      if (!Number.isFinite(base)) continue;
      let sum = 0;
      let wide = 0;
      for (let k = 1; k <= cfg.maxPerRow && i + k <= n; k++) {
        const r = ratios[i + k - 1];
        sum += r;
        if (r >= WIDE_RATIO) wide++;
        const j = i + k;
        const height = (cfg.refWidth - (k - 1) * cfg.gap) / sum;
        let common = 0;
        if (k === 1 && ratios[i] < WIDE_RATIO && n > 1) common += 40; // lone portrait row
        if (height > cfg.maxRowHeight) common += 30 + (height / cfg.maxRowHeight - 1) * 30; // would leave side gaps
        // Standard row (a single photo only makes a good standard row when it is wide)
        const lone = k === 1 && wide === 0 ? 6 : 0;
        relax(j, Math.min(s + 1, states - 1), base + common + 12 * Math.log(sum / cfg.rowAspect) ** 2 + lone, i, s, false);
        // Hero row: fewer, larger photos — landscapes preferred
        if (k <= cfg.heroMaxItems) {
          const spacing = s >= cfg.heroEvery - 1 ? 0 : 4;
          const reward = cfg.heroReward + (wide >= 1 ? 0.6 : 0);
          relax(j, 0, base + common + 12 * Math.log(sum / cfg.heroAspect) ** 2 + spacing - reward, i, s, true);
        }
      }
    }
  }

  let s = 0;
  for (let k = 1; k < states; k++) if (cost[idx(n, k)] < cost[idx(n, s)]) s = k;
  const rows: Row[] = [];
  let j = n;
  while (j > 0) {
    const at = idx(j, s);
    const i = fromI[at];
    rows.push({ start: i, end: j, hero: wasHero[at] === 1 });
    s = fromS[at];
    j = i;
  }
  return rows.reverse();
}

export type GalleryLayout = {
  rows: Record<BreakpointId, Row[]>;
  /** Per tile: CSS custom properties (width + centring margins per breakpoint) and `sizes`. */
  tiles: { style: CSSProperties; sizes: string }[];
};

const num = (v: number) => Number(v.toFixed(5));

/** Compute rows for every breakpoint and the CSS each tile needs. */
export function computeLayout(ratios: number[]): GalleryLayout {
  const rows = { sm: [], md: [], lg: [] } as Record<BreakpointId, Row[]>;
  const vars: Record<string, string>[] = ratios.map(() => ({}));
  const fractions: Record<BreakpointId, number>[] = ratios.map(() => ({ sm: 1, md: 1, lg: 1 }));

  ORDER.forEach((bp, b) => {
    const cfg = LAYOUTS[bp];
    const n = b + 1;
    rows[bp] = partitionRows(ratios, cfg);
    for (const row of rows[bp]) {
      const k = row.end - row.start;
      let sum = 0;
      for (let i = row.start; i < row.end; i++) sum += ratios[i];
      const gaps = (k - 1) * cfg.gap;
      // Width of the row if it had to be capped at maxRowHeight (only on unusually wide containers).
      const cappedWidth = sum * cfg.maxRowHeight + gaps;
      for (let i = row.start; i < row.end; i++) {
        const share = ratios[i] / sum;
        const cap = ratios[i] * cfg.maxRowHeight;
        vars[i][`--w${n}`] = `min(calc((100% - ${gaps}px) * ${num(share)} - 0.5px), ${num(cap)}px)`;
        const margin = `max(0px, calc((100% - ${num(cappedWidth)}px) / 2 - 1px))`;
        if (i === row.start) vars[i][`--ml${n}`] = margin;
        if (i === row.end - 1) vars[i][`--mr${n}`] = margin;
        const refFraction = Math.min(share * (cfg.refWidth - gaps), cap) / cfg.refWidth;
        fractions[i][bp] = refFraction;
      }
    }
  });

  const pct = (f: number) => `${Math.max(1, Math.round(f * 1000) / 10)}`;
  const tiles = ratios.map((r, i) => ({
    style: { ...vars[i], aspectRatio: `${num(r)}` } as CSSProperties,
    // Container ≈ 100vw − 64px (≥ 768px viewports) or − 48px (phones); max 1280px.
    sizes: [
      `(min-width: 1344px) ${Math.ceil(fractions[i].lg * 1280)}px`,
      `(min-width: 944px) calc((100vw - 64px) * ${pct(fractions[i].lg)} / 100)`,
      `(min-width: 648px) calc((100vw - 64px) * ${pct(fractions[i].md)} / 100)`,
      `calc((100vw - 48px) * ${pct(fractions[i].sm)} / 100)`,
    ].join(", "),
  }));
  return { rows, tiles };
}

/**
 * Index ≥ `minCount` at which every breakpoint has a row boundary (so a partially rendered
 * gallery never shows a half-filled row). Falls back to the large-screen boundary.
 */
export function rowAlignedCount(layout: GalleryLayout, total: number, minCount: number): number {
  if (minCount >= total) return total;
  const ends = (bp: BreakpointId) => new Set(layout.rows[bp].map((r) => r.end));
  const sm = ends("sm");
  const md = ends("md");
  const lg = ends("lg");
  for (let c = minCount; c <= Math.min(total, minCount + 12); c++) if (sm.has(c) && md.has(c) && lg.has(c)) return c;
  for (let c = minCount; c <= total; c++) if (lg.has(c)) return c;
  return total;
}
