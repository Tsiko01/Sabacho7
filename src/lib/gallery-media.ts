/**
 * Optimized-variant metadata for images stored in Supabase Storage.
 *
 * WHY THIS EXISTS
 * Admin uploads are raw camera files (3000×4000 px, 3–9 MB JPEGs) in the private
 * `gallery` bucket. Rendering them directly is what made the gallery and the admin
 * panel slow. When an image is uploaded (or "optimized" from the admin panel) the
 * browser generates resized WebP variants which are stored NEXT TO the untouched
 * original, under `variants/<name>/<width>.webp`.
 *
 * The metadata (intrinsic size, blur placeholder, signed-URL tokens for every
 * variant) is kept in the existing `site_content` key/value table under the key
 * `gallery_media`. `site_content` is already publicly readable and admin-writable,
 * so no database schema change is needed.
 *
 * Variant URLs are long-lived signed URLs (same 10-year policy the app already uses
 * for originals), so every visitor gets byte-identical URLs → browser and CDN caching
 * work across visits.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

export const GALLERY_BUCKET = "gallery";
export const GALLERY_MEDIA_KEY = "gallery_media";
/** 10 years — identical to the lifetime used for the original uploads. */
export const SIGNED_URL_TTL = 60 * 60 * 24 * 365 * 10;
/** Variant widths generated for every uploaded photo. */
export const VARIANT_WIDTHS = [480, 960, 1600, 2400] as const;

export type MediaEntry = {
  /** Intrinsic width / height of the original (after EXIF orientation). */
  w: number;
  h: number;
  /** Tiny inline blurred preview (data URI). */
  lqip?: string;
  /** Folder (inside the gallery bucket) that holds the variants. */
  dir: string;
  /** width → signed-URL token for `${dir}/${width}.webp` */
  v: Record<string, string>;
  /** Extension of the variant files ("webp", or "jpg" when the browser could not encode WebP). */
  ext?: string;
  /** When the variants were generated (ISO). */
  at?: string;
};
export type MediaMap = Record<string, MediaEntry>;

type StoredValue = { version: 1; items: MediaMap };

function supabaseUrl(): string {
  const fromVite = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const fromNode = typeof process !== "undefined" ? process.env?.SUPABASE_URL : undefined;
  return (fromVite || fromNode || "").replace(/\/$/, "");
}

const STORAGE_URL_RE =
  /\/storage\/v1\/(?:object|render\/image)\/(?:sign|public|authenticated)\/([^/?#]+)\/([^?#]+)/;

/** Bucket + object path of a Supabase Storage URL, or null for any other URL. */
export function storageRef(
  url: string | null | undefined,
): { bucket: string; path: string } | null {
  if (!url) return null;
  const m = url.match(STORAGE_URL_RE);
  if (!m) return null;
  try {
    return { bucket: m[1], path: decodeURIComponent(m[2]) };
  } catch {
    return { bucket: m[1], path: m[2] };
  }
}

/**
 * Stable key identifying the source image of a gallery row.
 * Storage images → "gallery/<path>" (independent of the signed token).
 * External http(s) images → the URL itself. Local /photos paths → null (they use the build manifest).
 */
export function mediaKey(url: string | null | undefined): string | null {
  if (!url) return null;
  const ref = storageRef(url);
  if (ref) return `${ref.bucket}/${ref.path}`;
  if (/^https?:\/\//i.test(url)) return url;
  return null;
}

export function variantPath(
  entry: Pick<MediaEntry, "dir" | "ext">,
  width: number | string,
): string {
  return `${entry.dir}/${width}.${entry.ext ?? "webp"}`;
}

/** Public, cacheable URL of one variant. */
export function variantUrl(entry: MediaEntry, width: number | string): string {
  const token = entry.v[String(width)];
  return `${supabaseUrl()}/storage/v1/object/sign/${GALLERY_BUCKET}/${variantPath(entry, width)}?token=${encodeURIComponent(token)}`;
}

export function variantWidths(entry: MediaEntry): number[] {
  return Object.keys(entry.v)
    .map(Number)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
}

export async function fetchMediaMap(): Promise<MediaMap> {
  const { data, error } = await supabase
    .from("site_content")
    .select("value")
    .eq("key", GALLERY_MEDIA_KEY)
    .maybeSingle();
  if (error) throw error;
  const value = data?.value as unknown as Partial<StoredValue> | null;
  return value?.items && typeof value.items === "object" ? value.items : {};
}

/**
 * Media map for the PUBLIC gallery: only entries of visible (active) photos, so hidden photos'
 * web versions are never handed to visitors. Served by the `public_gallery_media()` database
 * function; the raw `gallery_media` row is readable by admins only.
 */
export async function fetchPublicMediaMap(): Promise<MediaMap> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("public_gallery_media");
  if (error) throw error;
  return data && typeof data === "object" ? (data as MediaMap) : {};
}

// Writes are serialized inside this tab so concurrent uploads never overwrite each other.
let writeChain: Promise<unknown> = Promise.resolve();

/** Read-modify-write of the media map (always merges into the latest stored version). */
export function updateMediaMap(mutate: (items: MediaMap) => void): Promise<void> {
  const run = writeChain.then(async () => {
    const items = await fetchMediaMap();
    mutate(items);
    const value: StoredValue = { version: 1, items };
    const { error } = await supabase
      .from("site_content")
      .upsert({ key: GALLERY_MEDIA_KEY, value: value as unknown as Json }, { onConflict: "key" });
    if (error) throw error;
  });
  writeChain = run.catch(() => undefined);
  return run;
}
