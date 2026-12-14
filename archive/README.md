# Archive — inactive Lovable references (not used by the website)

Kept for audit/recovery only. Nothing in the application imports or requests anything from here.

## lovable-asset-pointers/
Metadata files Lovable created when the original photos were uploaded to its asset CDN
(`/__l5e/assets-v1/...`). The website serves these photos from `public/photos/` instead.

| File | Local copy in `public/photos/` |
|---|---|
| cellar-table, garden-day, garden-lantern, garden-path, gazebo-night, lamp-night, marani-interior | identical size |
| cellar-bottles.webp, garden-pomegranate.webp, hero.mp4 | **different** — the local files are later replacements; the older Lovable versions exist only on Lovable's CDN (download them from the Lovable editor if you want to keep them) |

See also `supabase/lovable-history/` (the old database migrations) and `scripts/migration/`
(the one-off Lovable Cloud → Supabase migration tools, which only *read* from the old project).
