/**
 * Admin-side gallery storage operations.
 *
 * Originals are ALWAYS uploaded unchanged and never deleted. Optimized variants are
 * separate files under `variants/…` in the same bucket and can always be regenerated.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  GALLERY_BUCKET,
  SIGNED_URL_TTL,
  fetchMediaMap,
  mediaKey,
  storageRef,
  updateMediaMap,
  variantPath,
  type MediaEntry,
} from "@/lib/gallery-media";
import { processImage, UnsupportedImageError, type ProcessedImage } from "@/lib/image-processing";

/** File names are unique (timestamp + random), so objects can be cached for a year. */
const CACHE_SECONDS = "31536000";

function bucket() {
  return supabase.storage.from(GALLERY_BUCKET);
}

/** Sign many paths in ONE request; returns full URLs + bare tokens in input order. */
async function signPaths(paths: string[]): Promise<{ url: string; token: string }[]> {
  const { data, error } = await bucket().createSignedUrls(paths, SIGNED_URL_TTL);
  if (error || !data) throw error ?? new Error("Could not create signed URLs");
  return paths.map((p) => {
    const hit = data.find((d) => d.path === p) ?? data[paths.indexOf(p)];
    if (!hit || hit.error || !hit.signedUrl) throw new Error(hit?.error ?? `Could not sign ${p}`);
    return { url: hit.signedUrl, token: new URL(hit.signedUrl).searchParams.get("token") ?? "" };
  });
}

async function uploadVariants(dir: string, processed: ProcessedImage): Promise<MediaEntry> {
  const base = { dir, ext: processed.ext };
  const paths = processed.variants.map((v) => variantPath(base, v.width));
  const results = await Promise.all(
    processed.variants.map((v, i) =>
      bucket().upload(paths[i], v.blob, {
        contentType: processed.mime,
        cacheControl: CACHE_SECONDS,
        upsert: true,
      }),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw failed.error;
  const signed = await signPaths(paths);
  return {
    w: processed.width,
    h: processed.height,
    lqip: processed.lqip,
    dir,
    ext: processed.ext,
    v: Object.fromEntries(processed.variants.map((v, i) => [String(v.width), signed[i].token])),
    at: new Date().toISOString(),
  };
}

export async function nextSortOrder(): Promise<number> {
  const { data } = await supabase
    .from("gallery_images")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.sort_order ?? 0) + 1;
}

export type UploadResult = { optimized: boolean };

/**
 * Upload one photo: original (unchanged) + WebP variants in parallel, one batch signing
 * request, metadata saved BEFORE the row is inserted so it appears already optimized.
 */
export async function uploadGalleryPhoto(
  file: File,
  opts: {
    category: string;
    sortOrder: number;
    onStage?: (stage: "optimizing" | "uploading") => void;
  },
): Promise<UploadResult> {
  opts.onStage?.("optimizing");
  let processed: ProcessedImage | null = null;
  try {
    processed = await processImage(file, file.name);
  } catch (e) {
    // A photo the browser cannot even decode would be broken on the website too.
    if (e instanceof UnsupportedImageError) throw e;
    console.warn("[gallery] optimization failed, uploading original only", e);
  }

  opts.onStage?.("uploading");
  const stem = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ext = (file.name.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const originalPath = `${stem}.${ext}`;

  const [orig, entry] = await Promise.all([
    bucket().upload(originalPath, file, {
      contentType: file.type || undefined,
      cacheControl: CACHE_SECONDS,
    }),
    processed ? uploadVariants(`variants/${stem}`, processed) : Promise.resolve(null),
  ]);
  if (orig.error) throw orig.error;

  const [{ url }] = await signPaths([originalPath]);
  let optimized = false;
  if (entry) {
    try {
      await updateMediaMap((items) => void (items[`${GALLERY_BUCKET}/${originalPath}`] = entry));
      optimized = true;
    } catch (e) {
      console.warn("[gallery] could not save variant metadata; the photo will use its original", e);
    }
  }

  const { error } = await supabase
    .from("gallery_images")
    .insert({ image_url: url, alt: null, category: opts.category, sort_order: opts.sortOrder });
  if (error) throw error;
  return { optimized };
}

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Generate variants for an image that is already in the gallery (backfill).
 * The original is downloaded once in the admin's browser and left untouched.
 */
export async function optimizeExisting(url: string): Promise<void> {
  const key = mediaKey(url);
  if (!key) return; // local /photos images use the build-time manifest
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`Could not download the original (HTTP ${res.status})`);
  const processed = await processImage(await res.blob(), key);
  const ref = storageRef(url);
  const stem =
    ref && ref.bucket === GALLERY_BUCKET
      ? ref.path.replace(/\.[^./]+$/, "")
      : `external/${await shortHash(key)}`;
  const entry = await uploadVariants(`variants/${stem}`, processed);
  await updateMediaMap((items) => void (items[key] = entry));
}

/** After a row is deleted: remove its generated variants if no other row uses the same original. */
export async function cleanupVariants(url: string): Promise<void> {
  const key = mediaKey(url);
  if (!key) return;
  const entry = (await fetchMediaMap())[key];
  if (!entry) return;
  const ref = storageRef(url);
  const query = supabase.from("gallery_images").select("id", { count: "exact", head: true });
  const { count, error } = ref
    ? await query.like("image_url", `%/${ref.bucket}/${ref.path}?%`)
    : await query.eq("image_url", url);
  if (error || (count ?? 0) > 0) return;
  await bucket().remove(Object.keys(entry.v).map((w) => variantPath(entry, w)));
  await updateMediaMap((items) => void delete items[key]);
}

/**
 * Run `fn` over `items` with at most `limit` in flight (CPU work overlaps network work).
 * `shouldStop` is checked before each new item, so a run can be stopped between photos.
 */
export async function runPool<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
  shouldStop: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !shouldStop()) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

export type StorageFile = {
  name: string;
  size: number;
  created: string;
  etag?: string;
  mimetype?: string;
};

/**
 * Original files at the root of the gallery bucket that no gallery row references (hidden rows
 * included — admins can read them). Read-only: nothing is ever deleted here.
 */
export async function findUnreferencedFiles(
  rowUrls: string[],
): Promise<{ unused: (StorageFile & { duplicateOf?: string })[]; total: number }> {
  const { data, error } = await bucket().list("", {
    limit: 1000,
    sortBy: { column: "name", order: "asc" },
  });
  if (error) throw error;
  const files: StorageFile[] = (data ?? [])
    .filter((o) => o.id) // folders (variants/, …) have no id
    .map((o) => {
      const meta = (o.metadata ?? {}) as { size?: number; eTag?: string; mimetype?: string };
      return {
        name: o.name,
        size: meta.size ?? 0,
        created: o.created_at ?? "",
        etag: meta.eTag,
        mimetype: meta.mimetype,
      };
    });
  const used = new Set(
    rowUrls
      .map((u) => storageRef(u))
      .filter((r) => r?.bucket === GALLERY_BUCKET)
      .map((r) => r!.path),
  );
  const usedEtags = new Map(
    files.filter((f) => used.has(f.name) && f.etag).map((f) => [f.etag!, f.name]),
  );
  const unused = files
    .filter((f) => !used.has(f.name))
    .map((f) => ({ ...f, duplicateOf: f.etag ? usedEtags.get(f.etag) : undefined }));
  return { unused, total: files.length };
}

/** Size / type / upload date of every original at the bucket root (one request). */
export async function listOriginals(): Promise<Map<string, StorageFile>> {
  const { data, error } = await bucket().list("", {
    limit: 1000,
    sortBy: { column: "name", order: "asc" },
  });
  if (error) throw error;
  return new Map(
    (data ?? [])
      .filter((o) => o.id)
      .map((o) => {
        const meta = (o.metadata ?? {}) as { size?: number; eTag?: string; mimetype?: string };
        return [
          o.name,
          {
            name: o.name,
            size: meta.size ?? 0,
            created: o.created_at ?? "",
            etag: meta.eTag,
            mimetype: meta.mimetype,
          },
        ];
      }),
  );
}

/** Generated web versions of one photo (width + size), read from its variants folder. */
export async function listVariants(
  dir: string,
): Promise<{ width: number; size: number; name: string }[]> {
  const { data, error } = await bucket().list(dir, { limit: 100 });
  if (error) throw error;
  return (data ?? [])
    .filter((o) => o.id)
    .map((o) => ({
      name: o.name,
      width: Number.parseInt(o.name, 10),
      size: ((o.metadata ?? {}) as { size?: number }).size ?? 0,
    }))
    .filter((v) => v.width > 0)
    .sort((a, b) => a.width - b.width);
}
