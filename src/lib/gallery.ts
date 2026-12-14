import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchPublicMediaMap, type MediaMap } from "@/lib/gallery-media";

export const GALLERY_CATEGORIES = ["yard", "night", "marani", "wine"] as const;
export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

export type GalleryRow = {
  id: string;
  image_url: string;
  alt: string | null;
  category: string | null;
};
export type GalleryData = { rows: GalleryRow[]; media: MediaMap };

/**
 * Public gallery: active rows + optimized-variant metadata, fetched in parallel.
 * Used by the route loader (so the page is server-rendered WITH its <img> tags)
 * and by the component (client cache, admin invalidation).
 */
export const galleryQueryOptions = queryOptions({
  queryKey: ["gallery"],
  queryFn: async (): Promise<GalleryData> => {
    const [rowsRes, media] = await Promise.all([
      supabase
        .from("gallery_images")
        .select("id, image_url, alt, category")
        .eq("active", true)
        .order("sort_order")
        .order("created_at"),
      // Missing/failed metadata must never break the gallery — it only means "use originals".
      fetchPublicMediaMap().catch(() => ({}) as MediaMap),
    ]);
    if (rowsRes.error) throw rowsRes.error;
    return { rows: (rowsRes.data ?? []) as GalleryRow[], media };
  },
  staleTime: 5 * 60_000,
});
