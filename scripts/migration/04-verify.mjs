// Step 4 — verify the NEW project the way the website uses it (publishable key + admin login only).
import path from "node:path";
import { NEW, OLD, BACKUP, env, req, readJson, signIn } from "./lib.mjs";

let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"}  ${m}`); };
const exp = readJson(path.join(BACKUP, "data", "export.json"));
const manifest = readJson(path.join(BACKUP, "storage", "manifest.json"));
const pub = (p, o) => req(NEW.url, NEW.key, p, o);

// Public visitor
const gallery = await pub("/rest/v1/gallery_images?select=*&order=sort_order.asc");
const activeOld = exp.tables.gallery_images.filter((r) => r.active);
ok(gallery.length === activeOld.length, `public gallery rows: ${gallery.length} (old project: ${activeOld.length})`);
ok(JSON.stringify(gallery.map((g) => g.id)) === JSON.stringify(activeOld.map((g) => g.id)), "same photos in the same order");
ok(gallery.every((g) => !/werapajswcfepfxipqwi|__l5e/.test(g.image_url)), "no URL points at the old project or Lovable assets");
const media = { items: await pub("/rest/v1/rpc/public_gallery_media", { method: "POST", body: {} }) };
const re = /\/object\/sign\/gallery\/([^?]+)/;
const hiddenKeys = exp.tables.gallery_images.filter((r) => !r.active).map((r) => r.image_url.match(re)).filter(Boolean).map((m) => "gallery/" + decodeURIComponent(m[1]));
const visibleKeys = activeOld.map((r) => r.image_url.match(re)).filter(Boolean).map((m) => "gallery/" + decodeURIComponent(m[1]));
ok(hiddenKeys.every((k) => !media.items[k]), `public media map contains none of the ${hiddenKeys.length} hidden photos`);
ok(visibleKeys.every((k) => media.items[k]), `public media map covers all ${visibleKeys.length} visible storage photos (${Object.keys(media.items).length} entries)`);
ok((await pub("/rest/v1/site_content?key=eq.gallery_media&select=key")).length === 0, "visitors cannot read the raw media map (with hidden photos' links)");
const urls = [
  ...gallery.map((g) => (g.image_url.startsWith("/") ? null : g.image_url)).filter(Boolean),
  ...Object.values(media?.items || {}).flatMap((e) => Object.entries(e.v).map(([w, t]) => `${NEW.url}/storage/v1/object/sign/gallery/${e.dir.split("/").map(encodeURIComponent).join("/")}/${w}.${e.ext || "webp"}?token=${t}`)),
];
let loaded = 0; const broken = [];
await Promise.all(urls.map(async (u) => { const r = await fetch(u, { headers: { range: "bytes=0-0" } }); (r.ok && /^image\//.test(r.headers.get("content-type") || "")) ? loaded++ : broken.push(`${r.status} ${u.split("?")[0].split("/gallery/")[1]}`); }));
ok(!broken.length, `every gallery image URL loads from the new project: ${loaded}/${urls.length}${broken.length ? " — " + broken.join(", ") : ""}`);
const local = gallery.filter((g) => g.image_url.startsWith("/photos/"));
ok(local.length === 0 || local.every((g) => /^\/photos\/[\w.-]+$/.test(g.image_url)), `${local.length} bundled photos use local /photos paths`);
const faqs = await pub("/rest/v1/faqs?select=*&order=sort_order.asc");
const oldFaqs = exp.tables.faqs.filter((f) => f.active);
const same = (a, b) => ["question", "question_ka", "question_ru", "question_uk", "answer", "answer_ka", "answer_ru", "answer_uk", "sort_order"].every((c) => a[c] === b[c]);
ok(faqs.length === oldFaqs.length && oldFaqs.every((o) => faqs.some((n) => n.id === o.id && same(o, n))), `public FAQs: ${faqs.length}, text identical to the old project in all 4 languages`);
const untranslated = faqs.filter((f) => !(f.question_ka && f.question_ru && f.question_uk));
if (untranslated.length) console.log(`INFO  ${untranslated.length} FAQ(s) had no ka/ru/uk text on the old site either: ${untranslated.map((f) => `"${f.question}"`).join(", ")}`);
const about = (await pub("/rest/v1/site_content?key=eq.about_page&select=value"))[0]?.value;
const oldAbout = exp.tables.site_content.find((r) => r.key === "about_page").value;
ok(JSON.stringify(about) === JSON.stringify(oldAbout), `About page content identical (${Object.keys(about || {}).length} fields incl. translations)`);
const sc = await pub("/rest/v1/site_content?select=key");
ok(sc.length === exp.tables.site_content.length - 1, `public site content entries: ${sc.map((x) => x.key).join(", ")}`);
let denied = await req(NEW.url, NEW.key, "/rest/v1/bookings?select=id").then((r) => r.length === 0, () => true);
ok(denied, "visitors cannot read bookings");
denied = await req(NEW.url, NEW.key, "/rest/v1/page_views?select=id").then(() => false, () => true);
ok(denied, "visitors cannot read analytics data");
const list = await req(NEW.url, NEW.key, "/storage/v1/object/list/gallery", { method: "POST", body: { prefix: "", limit: 10 } }).catch(() => []);
ok(list.length === 0, "visitors cannot list the storage bucket");
const orig = manifest.files.find((f) => !f.path.startsWith("variants/"));
const direct = await fetch(`${NEW.url}/storage/v1/object/authenticated/gallery/${orig.path}`, { headers: { apikey: NEW.key } });
ok(!direct.ok, `visitors cannot download originals directly (${direct.status})`);

// Admin
if (env.OLD_ADMIN_EMAIL && env.OLD_ADMIN_PASSWORD) {
  const s = await signIn(NEW.url, NEW.key, env.OLD_ADMIN_EMAIL, env.OLD_ADMIN_PASSWORD);
  ok(!!s.access_token, `admin can sign in to the new project with the existing e-mail + password`);
  const t = s.access_token;
  ok((await req(NEW.url, NEW.key, "/rest/v1/rpc/has_role", { token: t, method: "POST", body: { _user_id: s.user.id, _role: "admin" } })) === true, "account has the admin role");
  const b = await req(NEW.url, NEW.key, "/rest/v1/bookings?select=id,status", { token: t });
  ok(b.length >= exp.tables.bookings.length && exp.tables.bookings.every((x) => b.some((y) => y.id === x.id)), `admin sees all bookings: ${b.length} (backup: ${exp.tables.bookings.length})`);
  const g = await req(NEW.url, NEW.key, "/rest/v1/gallery_images?select=*", { token: t });
  ok(g.length === exp.tables.gallery_images.length, `admin sees all gallery rows incl. hidden: ${g.length}`);
  const sca = await req(NEW.url, NEW.key, "/rest/v1/site_content?select=key,value", { token: t });
  ok(exp.tables.site_content.every((o) => sca.some((n) => n.key === o.key)) && sca.length === exp.tables.site_content.length, `admin reads all ${sca.length} content entries`);
  const fullMedia = sca.find((x) => x.key === "gallery_media")?.value?.items || {};
  ok(Object.keys(fullMedia).length === Object.keys(exp.tables.site_content.find((x) => x.key === "gallery_media").value.items).length, `admin media map complete (${Object.keys(fullMedia).length} entries incl. hidden photos)`);
  const ob = exp.tables.bookings; const nb = await req(NEW.url, NEW.key, "/rest/v1/bookings?select=*", { token: t });
  const bcols = ["name", "email", "phone", "booking_date", "booking_time", "guests", "experience", "message", "status", "language"];
  ok(ob.every((o) => { const n = nb.find((x) => x.id === o.id); return n && bcols.every((c) => o[c] === n[c]) && Date.parse(o.created_at) === Date.parse(n.created_at); }), "every booking identical to the old project (all fields, status, created_at)");
  const og = exp.tables.gallery_images;
  ok(og.every((o) => { const n = g.find((x) => x.id === o.id); return n; }), "every gallery row present with its original id");
  const files = await req(NEW.url, NEW.key, "/storage/v1/object/list/gallery", { token: t, method: "POST", body: { prefix: "", limit: 1000 } });
  ok(files.length > 0, `admin can list storage (${files.length} root entries)`);
  const a = await req(NEW.url, NEW.key, "/rest/v1/rpc/admin_analytics", { token: t, method: "POST", body: { p_from: new Date(Date.now() - 864e5).toISOString(), p_to: new Date().toISOString() } });
  ok(a && a.totals && typeof a.totals.views === "number", `analytics dashboard query works (views in last 24h: ${a?.totals?.views})`);
} else console.log("SKIP  admin checks (no OLD_ADMIN_EMAIL/PASSWORD)");
console.log(fails ? `\n${fails} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exitCode = fails ? 1 : 0;
