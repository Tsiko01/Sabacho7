# Lovable Cloud migration history (reference only)

These are the migrations that built the original database on the Lovable Cloud project
(`werapajswcfepfxipqwi`). They are **not** applied to the independent project.

The independent Supabase project (`tpmkrcyasjalznnzlavn`) is created from
`supabase/migrations/` instead:

1. `20261130000000_sabacho_baseline.sql` — the same final schema, consolidated and without seed rows
   (the real content is copied from the old project by `scripts/migration/`), with admin-only
   storage access.
2. `20261201090000_site_analytics.sql` — first-party analytics.

Note: the old project never ran `20261018090000_…` (it still has an unused `tastings` table).
