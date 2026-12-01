-- ─────────────────────────────────────────────────────────────────────────────
-- First-party, privacy-friendly website analytics for the admin dashboard.
--
--  • No cookies and no stored IP addresses. A visitor is identified only by a SHA-256 hash of
--    (secret salt + calendar day + IP + user-agent), computed inside the database. The salt is
--    unreadable by any API role and the day is part of the hash, so a visitor cannot be followed
--    across days and the raw IP never reaches a table.
--  • The website (anon role) can ONLY call record_page_view / record_page_vitals — it has no
--    access to the table itself. Reading is restricted to admins (has_role), checked in SQL.
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.analytics_salt (
  id boolean primary key default true check (id),
  salt text not null
);
insert into public.analytics_salt (salt)
values (encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;
alter table public.analytics_salt enable row level security;
revoke all on public.analytics_salt from anon, authenticated;

create table if not exists public.page_views (
  id uuid primary key,
  created_at timestamptz not null default now(),
  path text not null,
  source text not null default 'direct',      -- direct | search | social | referral | campaign
  referrer_host text,
  utm_source text,
  lang text,
  device text,                                 -- mobile | tablet | desktop
  country text,
  visitor_hash text not null,
  is_entry boolean not null default false,     -- first page of a visit
  lcp_ms integer,
  fcp_ms integer,
  ttfb_ms integer,
  cls real
);
create index if not exists page_views_created_at_idx on public.page_views (created_at);
create index if not exists page_views_visitor_idx on public.page_views (visitor_hash, created_at);
alter table public.page_views enable row level security;
revoke all on public.page_views from anon, authenticated;
grant select on public.page_views to authenticated;
drop policy if exists "admins read page views" on public.page_views;
create policy "admins read page views" on public.page_views
  for select to authenticated using (public.has_role(auth.uid(), 'admin'));

-- Record one page view (called by the site's /api/track endpoint).
create or replace function public.record_page_view(
  p_id uuid, p_path text, p_ip text, p_ua text, p_source text, p_referrer_host text,
  p_utm_source text, p_lang text, p_device text, p_country text, p_is_entry boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_salt text;
begin
  if p_path is null or length(p_path) > 300 or left(p_path, 1) <> '/' or p_path like '/admin%' then
    return;
  end if;
  select salt into v_salt from public.analytics_salt where id;
  insert into public.page_views (id, path, source, referrer_host, utm_source, lang, device, country, visitor_hash, is_entry)
  values (
    p_id,
    p_path,
    case when p_source in ('direct', 'search', 'social', 'referral', 'campaign') then p_source else 'direct' end,
    left(p_referrer_host, 120),
    left(p_utm_source, 60),
    case when p_lang in ('en', 'ka', 'ru', 'uk') then p_lang else null end,
    case when p_device in ('mobile', 'tablet', 'desktop') then p_device else null end,
    case when p_country ~ '^[A-Z]{2}$' then p_country else null end,
    encode(extensions.digest(v_salt || current_date::text || coalesce(p_ip, '') || coalesce(p_ua, ''), 'sha256'), 'hex'),
    coalesce(p_is_entry, false)
  )
  on conflict (id) do nothing;
end;
$$;

-- Attach real-user loading metrics to a view recorded in the last hour.
create or replace function public.record_page_vitals(p_id uuid, p_lcp integer, p_fcp integer, p_ttfb integer, p_cls real)
returns void
language sql security definer set search_path = public as $$
  update public.page_views set
    lcp_ms = case when p_lcp between 0 and 60000 then p_lcp end,
    fcp_ms = case when p_fcp between 0 and 60000 then p_fcp end,
    ttfb_ms = case when p_ttfb between 0 and 60000 then p_ttfb end,
    cls = case when p_cls between 0 and 10 then p_cls end
  where id = p_id and lcp_ms is null and created_at > now() - interval '1 hour';
$$;

revoke all on function public.record_page_view(uuid, text, text, text, text, text, text, text, text, text, boolean) from public;
revoke all on function public.record_page_vitals(uuid, integer, integer, integer, real) from public;
grant execute on function public.record_page_view(uuid, text, text, text, text, text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.record_page_vitals(uuid, integer, integer, integer, real) to anon, authenticated;

-- One round trip with everything the Analytics page needs for a date range (admins only).
create or replace function public.admin_analytics(p_from timestamptz, p_to timestamptz, p_tz text default 'Asia/Tbilisi')
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_len interval := p_to - p_from;
  v_result jsonb;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with v as (
    select * from public.page_views where created_at >= p_from and created_at < p_to
  ),
  prev as (
    select * from public.page_views where created_at >= p_from - v_len and created_at < p_from
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'views', count(*),
        'visitors', count(distinct visitor_hash),
        'visits', count(*) filter (where is_entry),
        'tracked_since', (select min(created_at) from public.page_views)
      ) from v),
    'previous', (select jsonb_build_object(
        'views', count(*), 'visitors', count(distinct visitor_hash), 'visits', count(*) filter (where is_entry)
      ) from prev),
    'daily', coalesce((select jsonb_agg(d order by d.day) from (
        select to_char(date_trunc('day', created_at at time zone p_tz), 'YYYY-MM-DD') as day,
               count(*) as views, count(distinct visitor_hash) as visitors, count(*) filter (where is_entry) as visits
        from v group by 1) d), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(x) from (
        select path, count(*) as views, count(distinct visitor_hash) as visitors
        from v group by path order by count(*) desc limit 12) x), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(x) from (
        select source, count(*) as visits from v where is_entry group by source order by count(*) desc) x), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(x) from (
        select coalesce(utm_source, referrer_host) as name, count(*) as visits from v
        where is_entry and coalesce(utm_source, referrer_host) is not null
        group by 1 order by count(*) desc limit 10) x), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(x) from (
        select coalesce(lang, 'unknown') as lang, count(distinct visitor_hash) as visitors from v group by 1 order by 2 desc) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(x) from (
        select coalesce(device, 'unknown') as device, count(distinct visitor_hash) as visitors from v group by 1 order by 2 desc) x), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(x) from (
        select country, count(distinct visitor_hash) as visitors from v where country is not null group by 1 order by 2 desc limit 10) x), '[]'::jsonb),
    'vitals', coalesce((select jsonb_agg(x) from (
        select path, count(*) as samples,
               percentile_cont(0.75) within group (order by lcp_ms) as lcp_p75,
               percentile_cont(0.75) within group (order by fcp_ms) as fcp_p75,
               percentile_cont(0.75) within group (order by ttfb_ms) as ttfb_p75,
               percentile_cont(0.75) within group (order by cls) as cls_p75
        from v where lcp_ms is not null group by path order by count(*) desc limit 12) x), '[]'::jsonb),
    'vitals_all', (select jsonb_build_object(
        'samples', count(*),
        'lcp_p75', percentile_cont(0.75) within group (order by lcp_ms),
        'fcp_p75', percentile_cont(0.75) within group (order by fcp_ms),
        'ttfb_p75', percentile_cont(0.75) within group (order by ttfb_ms),
        'cls_p75', percentile_cont(0.75) within group (order by cls)
      ) from v where lcp_ms is not null)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_analytics(timestamptz, timestamptz, text) from public;
grant execute on function public.admin_analytics(timestamptz, timestamptz, text) to authenticated;
