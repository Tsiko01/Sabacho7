// Step 3 — bring the NEW project up to date with the latest backup (migration-backup/) of the old one.
// Safe to run any number of times, before and after the switch-over.
//
//   1. admin account (same e-mail + password as on the old project) + admin role
//   2. storage: upload files that are missing; files already present are skipped; every backed-up file
//      is then verified byte-for-byte (SHA-256)
//   3. rows (bookings, gallery, FAQs, site content):
//        • missing in the new project            → inserted with original id + timestamps
//        • changed on the old project after the  → updated (only the changed row, and only if the
//          new project's copy was last written      new project's copy has not been edited since it
//          earlier                                  was read — see "Protection" below)
//        • identical                              → left alone
//        • newer in the new project               → kept, listed for review (never overwritten)
//        • only in the new project                → kept, listed (never deleted)
//   4. gallery_media (optimized-version metadata): merged entry by entry — new entries added, entries
//      re-optimized on the old project replaced, everything else in the new project kept.
//
// Protection
//   • Nothing is ever deleted: no DELETE request exists in this script; storage uploads use x-upsert:false.
//   • An update is sent only when the old row's updated_at is LATER than the new row's updated_at, and the
//     request is conditional on the new row still having the updated_at it had when it was read
//     (`updated_at=eq.<value>`). If anyone changed it in between, the update matches 0 rows and is reported.
//   • Storage files that exist in both projects with different sizes abort the run BEFORE anything is
//     written (pre-flight), as do references to files that are not in the backup.
//   • Signed image URLs are re-issued only for rows/entries that are new or whose file changed.
//
// No secret key is used: the admin account is created through normal Supabase Auth sign-up, confirmed and
// given the admin role with SQL via the Management API (SUPABASE_ACCESS_TOKEN, database write), and all
// data is written as that admin through the regular APIs and RLS policies. Never touches the old project.
//
// Usage: node scripts/migration/03-import-new.mjs [--dry-run] [--allow-public-only]
//   --dry-run   read both sides, print exactly what would change, write nothing.
//   --expect-plan migration-backup/import-plan.json   abort before writing unless the plan equals the reviewed one.
import fs from "node:fs";
import path from "node:path";
import { NEW, OLD, BACKUP, env, req, listAll, signIn, sql, sha256, readJson, writeJson } from "./lib.mjs";

const DRY = process.argv.includes("--dry-run");
const TEN_YEARS = 60 * 60 * 24 * 365 * 10;
const exp = readJson(path.join(BACKUP, "data", "export.json"));
const manifest = readJson(path.join(BACKUP, "storage", "manifest.json"));
const T = exp.tables;
if (!exp.as_admin && !process.argv.includes("--allow-public-only"))
  throw new Error("The backup was made without the old admin login, so it has no bookings or hidden rows. Run 01-export-old.mjs with OLD_ADMIN_EMAIL/PASSWORD first (or pass --allow-public-only).");
console.log(`${DRY ? "DRY RUN — nothing will be written. " : ""}Backup of the old project taken at ${exp.exported_at}`);
const report = { at: new Date().toISOString(), dry_run: DRY, backup_taken: exp.exported_at };

// ── 1. Admin account ───────────────────────────────────────────────────────────────────────
const adminEmail = (exp.admin_user?.email || env.OLD_ADMIN_EMAIL || "").trim();
if (!adminEmail || !env.OLD_ADMIN_PASSWORD) throw new Error("OLD_ADMIN_EMAIL and OLD_ADMIN_PASSWORD are required.");
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const findUser = async () => (await sql(`select id, email_confirmed_at from auth.users where lower(email) = lower(${q(adminEmail)})`))[0] || null;
let user = await findUser();
if (!user) {
  if (DRY) throw new Error("The admin account does not exist in the new project yet — a dry run cannot read admin-only data. Run without --dry-run once.");
  await req(NEW.url, NEW.key, "/auth/v1/signup", { method: "POST", body: { email: adminEmail, password: env.OLD_ADMIN_PASSWORD } });
  user = await findUser();
  if (!user) throw new Error("sign-up did not create the admin account");
  console.log("admin account created through Supabase Auth sign-up");
} else console.log("admin account already exists");
if (!DRY) {
  // confirm the address (the owner already proved it on the old project) and grant the admin role — both no-ops when already done
  await sql(`update auth.users set email_confirmed_at = now() where id = ${q(user.id)} and email_confirmed_at is null;
    insert into public.user_roles (user_id, role) values (${q(user.id)}, 'admin') on conflict (user_id, role) do nothing;`);
}
const session = await signIn(NEW.url, NEW.key, adminEmail, env.OLD_ADMIN_PASSWORD);
const isAdmin = await req(NEW.url, NEW.key, "/rest/v1/rpc/has_role", { token: session.access_token, method: "POST", body: { _user_id: session.user.id, _role: "admin" } });
if (session.user.id !== user.id || isAdmin !== true) throw new Error("admin sign-in / role check failed on the new project");
console.log("admin sign-in on the new project: OK (role admin)");
report.admin = { new_user_id: user.id, old_user_id: exp.admin_user?.id ?? null, signed_in: true, has_admin_role: true };
const otherOld = (T.user_roles || []).filter((r) => r.user_id !== exp.admin_user?.id);
if (otherOld.length) console.log(`NOTE: ${otherOld.length} other role row(s) on the old project belong to accounts whose e-mail/password are unknown — not recreated.`);
const TOKEN = session.access_token;
const s = (p, opts = {}) => req(NEW.url, NEW.key, p, { ...opts, token: TOKEN });
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

// ── 2. Pre-flight: compare both sides, decide everything before writing anything ───────────
const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SIGNED_IN = (base) => new RegExp(`^${escapeRe(base)}/storage/v1/object/(?:sign|public|authenticated)/gallery/([^?#]+)`);
const OLD_SIGNED = SIGNED_IN(OLD.url), NEW_SIGNED = SIGNED_IN(NEW.url);
const LOVABLE_ASSET = /^\/__l5e\/assets-v1\/[^/]+\/([^/]+)$/;
const pathIn = (re, url) => { const m = typeof url === "string" && url.match(re); if (!m) return null; try { return decodeURIComponent(m[1]); } catch { return m[1]; } };
const oldPath = (url) => pathIn(OLD_SIGNED, url);
/** Project-independent form of a value: storage URLs (either project) → "storage:<path>", Lovable assets → /photos/<file>. */
const norm = (v) => JSON.parse(JSON.stringify(v ?? null), (_, x) => {
  if (typeof x !== "string") return x;
  const p = pathIn(OLD_SIGNED, x) ?? pathIn(NEW_SIGNED, x);
  if (p) return `storage:${p}`;
  const l = x.match(LOVABLE_ASSET);
  return l ? `/photos/${l[1]}` : x;
});
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const ts = (v) => (v ? Date.parse(v) : 0);

// storage
const existing = new Map((await listAll(NEW.url, NEW.key, "gallery", TOKEN)).map((f) => [f.path, f]));
const toUpload = [], sizeConflicts = [];
for (const f of manifest.files) {
  const have = existing.get(f.path);
  if (!have) toUpload.push(f);
  else if (have.size !== f.size) sizeConflicts.push(`${f.path} (new project ${have.size} B, backup ${f.size} B)`);
}
if (sizeConflicts.length)
  throw new Error(`Nothing was written. These files exist in both projects with different contents — resolve them manually:\n  ${sizeConflicts.join("\n  ")}`);
const available = new Set([...existing.keys(), ...manifest.files.map((f) => f.path)]);

// rows
const TABLES = {
  bookings: { id: "id", fields: ["name", "email", "phone", "booking_date", "booking_time", "guests", "experience", "message", "status", "language"] },
  gallery_images: { id: "id", fields: ["image_url", "alt", "category", "sort_order", "active"] },
  faqs: { id: "id", fields: ["question", "question_ka", "question_ru", "question_uk", "answer", "answer_ka", "answer_ru", "answer_uk", "sort_order", "active"] },
  site_content: { id: "key", fields: ["value"], skip: (r) => r.key === "gallery_media" }, // merged separately (section 4)
};
const pick = (row, fields) => Object.fromEntries(fields.map((f) => [f, row[f]]));
const plans = {};
for (const [table, cfg] of Object.entries(TABLES)) {
  const oldRows = (T[table] || []).filter((r) => !cfg.skip?.(r));
  const newRows = (await s(`/rest/v1/${table}?select=*`)).filter((r) => !cfg.skip?.(r));
  const newById = new Map(newRows.map((r) => [r[cfg.id], r]));
  const p = { insert: [], update: [], unchanged: 0, keptNewer: [], onlyInNew: [] };
  for (const o of oldRows) {
    const n = newById.get(o[cfg.id]);
    if (!n) p.insert.push(o);
    else if (same(pick(o, cfg.fields), pick(n, cfg.fields))) p.unchanged++;
    else if (ts(o.updated_at) > ts(n.updated_at)) p.update.push({ o, n, changed: cfg.fields.filter((f) => !same(o[f], n[f])) });
    else p.keptNewer.push({ id: o[cfg.id], old_updated_at: o.updated_at, new_updated_at: n.updated_at });
  }
  const oldIds = new Set(oldRows.map((r) => r[cfg.id]));
  p.onlyInNew = newRows.filter((r) => !oldIds.has(r[cfg.id])).map((r) => r[cfg.id]);
  plans[table] = p;
}

// gallery_media merge
const oldMediaRow = T.site_content.find((r) => r.key === "gallery_media");
const newMediaRow = (await s("/rest/v1/site_content?key=eq.gallery_media&select=*"))[0] || null;
const oldItems = oldMediaRow?.value?.items || {}, newItems = newMediaRow?.value?.items || {};
const variantPaths = (e) => Object.keys(e.v || {}).map((w) => `${e.dir}/${w}.${e.ext || "webp"}`);
const media = { add: [], replace: [], unchanged: 0, keptNewer: [], onlyInNew: Object.keys(newItems).filter((k) => !(k in oldItems)) };
for (const [k, e] of Object.entries(oldItems)) {
  const n = newItems[k];
  if (!n) media.add.push(k);
  else if (same({ ...e, v: Object.keys(e.v) }, { ...n, v: Object.keys(n.v) })) media.unchanged++;
  else if (ts(e.at) > ts(n.at)) media.replace.push(k);
  else media.keptNewer.push(k);
}

// every file the planned writes will point at must exist (in the new bucket or in the backup)
const needSigning = new Set();
for (const o of plans.gallery_images.insert) { const p = oldPath(o.image_url); if (p) needSigning.add(p); }
for (const { o, n } of plans.gallery_images.update) { const p = oldPath(o.image_url); if (p && p !== pathIn(NEW_SIGNED, n.image_url)) needSigning.add(p); }
for (const { o } of [...plans.site_content.insert.map((o) => ({ o })), ...plans.site_content.update])
  JSON.stringify(o.value, (_, v) => { const p = oldPath(v); if (p) needSigning.add(p); return v; });
for (const k of [...media.add, ...media.replace]) variantPaths(oldItems[k]).forEach((p) => needSigning.add(p));
const missingFiles = [...needSigning].filter((p) => !available.has(p));
if (missingFiles.length)
  throw new Error(`Nothing was written. Rows refer to files that are neither in the new bucket nor in the backup:\n  ${missingFiles.join("\n  ")}`);

// ── plan summary (ids only — no personal data) ──────────────────────────────────────────────
console.log(`\nPLAN`);
console.log(`  storage: ${toUpload.length} to upload (${(toUpload.reduce((a, f) => a + f.size, 0) / 1048576).toFixed(1)} MB), ${manifest.files.length - toUpload.length} already present${toUpload.length ? ": " + toUpload.map((f) => f.path).join(", ") : ""}`);
for (const [table, p] of Object.entries(plans)) {
  console.log(`  ${table}: ${p.insert.length} insert, ${p.update.length} update, ${p.unchanged} unchanged, ${p.keptNewer.length} newer in new project (kept), ${p.onlyInNew.length} only in new project (kept)`);
  for (const r of p.insert) console.log(`      + ${r[TABLES[table].id]}`);
  for (const u of p.update) console.log(`      ~ ${u.o[TABLES[table].id]}  changed: ${u.changed.join(", ")}`);
  for (const k of p.keptNewer) console.log(`      ! ${k.id}  differs, but the new project's copy is newer (${k.new_updated_at} > ${k.old_updated_at}) — kept, please review`);
  for (const id of p.onlyInNew) console.log(`      = ${id}  exists only in the new project — kept`);
}
console.log(`  gallery_media: ${media.add.length} add, ${media.replace.length} replace (re-optimized on the old project), ${media.unchanged} unchanged, ${media.keptNewer.length} newer in new project (kept), ${media.onlyInNew.length} only in new project (kept)`);
for (const k of media.add) console.log(`      + ${k}`);
for (const k of media.replace) console.log(`      ~ ${k}`);
console.log(`  signed URLs to issue: ${needSigning.size}`);
report.plan = {
  storage_upload: toUpload.map((f) => f.path),
  ...Object.fromEntries(Object.entries(plans).map(([t, p]) => [t, { insert: p.insert.map((r) => r[TABLES[t].id]), update: p.update.map((u) => ({ id: u.o[TABLES[t].id], changed: u.changed })), unchanged: p.unchanged, kept_newer: p.keptNewer, only_in_new: p.onlyInNew }])),
  gallery_media: media,
};
// --expect-plan <file>: refuse to write unless the plan is exactly the one reviewed in a dry run
const expIdx = process.argv.indexOf("--expect-plan");
if (expIdx > -1) {
  const saved = readJson(path.resolve(process.argv[expIdx + 1] || ""));
  const canon = (x) => JSON.stringify(JSON.parse(JSON.stringify(x)));
  if (saved.backup_taken !== exp.exported_at || canon(saved.plan) !== canon(report.plan))
    throw new Error("Nothing was written. The current plan differs from the reviewed dry-run plan — run --dry-run again and review it.");
  console.log("plan matches the reviewed dry-run plan exactly");
}
if (DRY) {
  writeJson(path.join(BACKUP, "import-plan.json"), report);
  console.log("\nDRY RUN finished — nothing was written. Plan saved to migration-backup/import-plan.json");
  process.exit(0);
}

// ── 3. Storage: upload missing files, then verify every backed-up file (SHA-256) ───────────
for (const f of toUpload) {
  const buf = fs.readFileSync(path.join(BACKUP, "storage", "gallery", ...f.path.split("/")));
  await s(`/storage/v1/object/gallery/${enc(f.path)}`, { method: "POST", body: buf, headers: { "content-type": f.mimetype || "application/octet-stream", "cache-control": f.cacheControl || "max-age=3600", "x-upsert": "false" } });
}
console.log(`\nstorage: ${toUpload.length} uploaded, ${manifest.files.length - toUpload.length} already present`);
const after = new Map((await listAll(NEW.url, NEW.key, "gallery", TOKEN)).map((f) => [f.path, f]));
let verified = 0; const bad = [];
for (const f of manifest.files) {
  const n = after.get(f.path);
  if (!n || n.size !== f.size) { bad.push(`${f.path}: ${n ? `size ${n.size}≠${f.size}` : "missing"}`); continue; }
  const r = await req(NEW.url, NEW.key, `/storage/v1/object/authenticated/gallery/${enc(f.path)}`, { token: TOKEN, raw: true });
  const h = await sha256(Buffer.from(await r.arrayBuffer()));
  if (h !== f.sha256) bad.push(`${f.path}: checksum differs`); else verified++;
}
if (bad.length) throw new Error(`storage verification failed (no rows were written yet):\n  ${bad.join("\n  ")}`);
console.log(`storage verified: ${verified}/${manifest.files.length} backed-up files identical (SHA-256); new bucket holds ${after.size} objects`);
report.storage = { uploaded: toUpload.length, verified, bucket_objects: after.size };

// ── 4. Signed URLs — only for what is new or whose file changed ────────────────────────────
const tokens = new Map();
const todo = [...needSigning];
for (let i = 0; i < todo.length; i += 100) {
  const res = await s("/storage/v1/object/sign/gallery", { method: "POST", body: { expiresIn: TEN_YEARS, paths: todo.slice(i, i + 100) } });
  for (const r of res) {
    if (r.error || !r.signedURL) throw new Error(`could not sign ${r.path}: ${r.error}`);
    tokens.set(r.path, new URL(r.signedURL, NEW.url).searchParams.get("token"));
  }
}
const newUrl = (p) => `${NEW.url}/storage/v1/object/sign/gallery/${enc(p)}?token=${tokens.get(p)}`;
/** Old-project value → value for the new project (keeps the new project's own URL when the file is unchanged). */
const rewrite = (v, keep) => JSON.parse(JSON.stringify(v ?? null), (_, x) => {
  if (typeof x !== "string") return x;
  const p = oldPath(x);
  if (p) return keep && pathIn(NEW_SIGNED, keep) === p ? keep : newUrl(p);
  const l = x.match(LOVABLE_ASSET);
  return l ? `/photos/${l[1]}` : x;
});
const toNew = (table, o, n) => {
  if (table === "gallery_images") return { ...o, image_url: rewrite(o.image_url, n?.image_url) };
  if (table === "site_content") return { ...o, value: rewrite(o.value) };
  return o;
};
console.log(`signed URLs issued: ${tokens.size}`);

// ── 5. Rows ────────────────────────────────────────────────────────────────────────────────
report.rows = {};
for (const [table, p] of Object.entries(plans)) {
  const cfg = TABLES[table];
  const res = { inserted: 0, updated: 0, skipped_changed_meanwhile: [] };
  if (p.insert.length) {
    const rows = p.insert.map((o) => toNew(table, o));
    for (let i = 0; i < rows.length; i += 500)
      await s(`/rest/v1/${table}?on_conflict=${cfg.id}`, { method: "POST", body: rows.slice(i, i + 500), headers: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
    res.inserted = rows.length;
  }
  for (const { o, n } of p.update) {
    const body = pick(toNew(table, o, n), cfg.fields);
    const done = await s(`/rest/v1/${table}?${cfg.id}=eq.${encodeURIComponent(o[cfg.id])}&updated_at=eq.${encodeURIComponent(n.updated_at)}`, { method: "PATCH", body, headers: { Prefer: "return=representation" } });
    if (Array.isArray(done) && done.length === 1) res.updated++;
    else res.skipped_changed_meanwhile.push(o[cfg.id]);
  }
  report.rows[table] = res;
  console.log(`  ${table}: ${res.inserted} inserted, ${res.updated} updated${res.skipped_changed_meanwhile.length ? `, ${res.skipped_changed_meanwhile.length} NOT updated because they changed in the new project meanwhile: ${res.skipped_changed_meanwhile.join(", ")}` : ""}`);
}

// ── 6. gallery_media merge ─────────────────────────────────────────────────────────────────
const signedEntry = (e) => ({ ...e, v: Object.fromEntries(Object.keys(e.v).map((w) => [w, tokens.get(`${e.dir}/${w}.${e.ext || "webp"}`)])) });
if (media.add.length || media.replace.length) {
  const merged = { ...newItems };
  for (const k of [...media.add, ...media.replace]) merged[k] = signedEntry(oldItems[k]);
  const value = { ...(newMediaRow?.value || {}), version: 1, items: merged };
  if (newMediaRow) {
    const done = await s(`/rest/v1/site_content?key=eq.gallery_media&updated_at=eq.${encodeURIComponent(newMediaRow.updated_at)}`, { method: "PATCH", body: { value }, headers: { Prefer: "return=representation" } });
    if (!Array.isArray(done) || done.length !== 1) throw new Error("gallery_media changed in the new project while this script ran — nothing merged; run the script again.");
  } else {
    await s("/rest/v1/site_content?on_conflict=key", { method: "POST", body: { key: "gallery_media", value }, headers: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
  }
  console.log(`  gallery_media: ${media.add.length} added, ${media.replace.length} replaced, ${Object.keys(newItems).length - media.replace.length} kept → ${Object.keys(merged).length} entries`);
} else console.log("  gallery_media: nothing to merge");
report.gallery_media = { added: media.add, replaced: media.replace, kept_newer: media.keptNewer, only_in_new: media.onlyInNew };

// ── 7. Final check: every old row/entry is present, and every applied change matches the old data ──
const problems = [];
for (const [table, cfg] of Object.entries(TABLES)) {
  const now = new Map((await s(`/rest/v1/${table}?select=*`)).map((r) => [r[cfg.id], r]));
  for (const o of (T[table] || []).filter((r) => !cfg.skip?.(r))) {
    const n = now.get(o[cfg.id]);
    if (!n) { problems.push(`${table} ${o[cfg.id]}: missing`); continue; }
    const wasWritten = plans[table].insert.includes(o) || plans[table].update.some((u) => u.o === o && !report.rows[table].skipped_changed_meanwhile.includes(o[cfg.id]));
    if (wasWritten && !same(pick(o, cfg.fields), pick(n, cfg.fields))) problems.push(`${table} ${o[cfg.id]}: differs from the old project after writing`);
  }
}
const finalItems = (await s("/rest/v1/site_content?key=eq.gallery_media&select=value"))[0]?.value?.items || {};
for (const k of Object.keys(oldItems)) if (!finalItems[k]) problems.push(`gallery_media ${k}: missing`);
for (const k of Object.keys(newItems)) if (!finalItems[k]) problems.push(`gallery_media ${k}: an existing entry was lost`);
if (problems.length) throw new Error(`final check failed:\n  ${problems.join("\n  ")}`);
console.log("final check: every old row and media entry is present; every applied change matches the old project");
writeJson(path.join(BACKUP, "import-report.json"), report);
console.log("done → migration-backup/import-report.json");
