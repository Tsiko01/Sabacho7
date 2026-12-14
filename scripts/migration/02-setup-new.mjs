// Step 2 — create the database structure in the NEW project (baseline + analytics migrations),
// record them as applied for the Supabase CLI, and set the auth redirect URLs.
// Needs SUPABASE_ACCESS_TOKEN in .env.migration.local. Safe to re-run (all SQL is idempotent).
import fs from "node:fs";
import path from "node:path";
import { NEW, ROOT, env, ref, mgmt as api, sql } from "./lib.mjs";

const REF = ref(NEW.url);
const TOKEN = env.SUPABASE_ACCESS_TOKEN;
if (!TOKEN) throw new Error("SUPABASE_ACCESS_TOKEN is missing in .env.migration.local");

const MIGRATIONS = ["20261130000000_sabacho_baseline.sql", "20261201090000_site_analytics.sql", "20261202090000_protect_hidden_gallery_media.sql"];
const project = await fetch(`https://api.supabase.com/v1/projects/${REF}`, { headers: { authorization: `Bearer ${TOKEN}` } }).then((r) => r.json());
console.log(`project: ${project.name} (${REF}), region ${project.region}, status ${project.status}`);

for (const file of MIGRATIONS) {
  const body = fs.readFileSync(path.join(ROOT, "supabase", "migrations", file), "utf8");
  await sql(body);
  console.log(`applied ${file}`);
}
// Mark as applied so `supabase db push` later only runs newer migrations.
await sql(`
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
  insert into supabase_migrations.schema_migrations (version, name) values
    ${MIGRATIONS.map((f) => `('${f.slice(0, 14)}', '${f.slice(15, -4)}')`).join(",")}
  on conflict (version) do nothing;`);

const tables = await sql(`select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by 1`);
console.log("public tables:", tables.map((x) => `${x.t}${x.rls ? " (RLS on)" : " (RLS OFF!)"}`).join(", "));
const pol = await sql(`select tablename, count(*)::int n from pg_policies where schemaname in ('public','storage') group by 1 order by 1`);
console.log("policies:", pol.map((p) => `${p.tablename}:${p.n}`).join(", "));
const bucket = await sql(`select id, public from storage.buckets where id='gallery'`);
console.log("bucket:", JSON.stringify(bucket));

// Auth: e-mail links (password reset, confirmations) must point at the real site, not localhost.
const site = (env.VITE_SITE_URL || "https://www.sabacho.ge").replace(/\/$/, "");
const apex = site.replace("://www.", "://");
const allow = [`${site}/**`, `${apex}/**`, "http://localhost:8080/**"];
try {
  const auth = await api("/config/auth");
  await api("/config/auth", { method: "PATCH", body: JSON.stringify({ site_url: site, uri_allow_list: [...new Set([...(auth.uri_allow_list || "").split(",").filter(Boolean), ...allow])].join(",") }) });
  console.log(`auth: site_url=${site}, redirect allow-list updated (signup ${auth.disable_signup ? "disabled" : "enabled"}, email confirm ${auth.mailer_autoconfirm ? "off" : "on"})`);
} catch (e) {
  if (!/auth_config/.test(e.message)) throw e;
  console.log(`MANUAL STEP — the access token has no auth-config permission. In Supabase → Authentication → URL Configuration set:\n  Site URL: ${site}\n  Redirect URLs: ${allow.join("  ")}`);
}
