-- Hidden gallery photos must not be viewable by visitors.
--
-- `site_content.gallery_media` holds the signed URLs of every photo's web-optimized versions,
-- including photos the admin has hidden. Visitors therefore no longer read that row directly;
-- they get the media map through public_gallery_media(), which returns only the entries of
-- photos that are visible (active) in the gallery. Admins keep full access through the
-- "admins manage site content" policy. Every other site_content row stays publicly readable.

DROP POLICY IF EXISTS "public read site content" ON public.site_content;
CREATE POLICY "public read site content" ON public.site_content
  FOR SELECT TO anon, authenticated
  USING (key <> 'gallery_media');

CREATE OR REPLACE FUNCTION public.public_gallery_media()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  FROM public.site_content sc
  CROSS JOIN LATERAL jsonb_each(coalesce(sc.value -> 'items', '{}'::jsonb)) AS e(key, value)
  WHERE sc.key = 'gallery_media'
    AND EXISTS (
      SELECT 1
      FROM public.gallery_images g
      WHERE g.active
        AND (
          g.image_url = e.key
          OR (
            e.key LIKE 'gallery/%'
            AND (
              strpos(g.image_url, '/gallery/' || substr(e.key, 9) || '?') > 0
              OR strpos(g.image_url, '/gallery/' || replace(replace(substr(e.key, 9), '%', '%25'), ' ', '%20') || '?') > 0
            )
          )
        )
    )
$$;

REVOKE EXECUTE ON FUNCTION public.public_gallery_media() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_gallery_media() TO anon, authenticated, service_role;
