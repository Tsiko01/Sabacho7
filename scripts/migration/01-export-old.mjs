// Step 1 — read-only backup of the old (Lovable Cloud) project: table rows + every storage file.
// Never writes to the old project. Re-runnable: files already downloaded with the right size are skipped.
import fs from "node:fs";
import path from "node:path";
import { OLD, BACKUP, env, req, listAll, signIn, sha256, writeJson } from "./lib.mjs";

const stamp = new Date().toISOString();
let token = null, adminUser = null;
if (env.OLD_ADMIN_EMAIL && env.OLD_ADMIN_PASSWORD) {
  const s = await signIn(OLD.url, OLD.key, env.OLD_ADMIN_EMAIL, env.OLD_ADMIN_PASSWORD);
  token = s.access_token; adminUser = { id: s.user.id, email: s.user.email, created_at: s.user.created_at };
  const isAdmin = await req(OLD.url, OLD.key, "/rest/v1/rpc/has_role", { token, method: "POST", body: { _user_id: s.user.id, _role: "admin" } });
  console.log(`signed in to old project as ${s.user.email} (admin: ${isAdmin})`);
  if (!isAdmin) throw new Error("This account is not an admin on the old project — bookings cannot be exported with it.");
} else console.log("No OLD_ADMIN_EMAIL/PASSWORD → exporting public data only (no bookings, no hidden rows).");

const tables = { gallery_images: "sort_order.asc,created_at.asc", site_content: "key.asc", faqs: "sort_order.asc", bookings: "created_at.asc", user_roles: "created_at.asc", tastings: "sort_order.asc" }; // tastings: backup only (table no longer used by the site)
const data = {};
for (const [t, order] of Object.entries(tables)) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await req(OLD.url, OLD.key, `/rest/v1/${t}?select=*&order=${order}`, { token, headers: { Range: `${from}-${from + 999}` } });
    rows.push(...page); if (page.length < 1000) break;
  }
  data[t] = rows;
  console.log(`  ${t}: ${rows.length} rows`);
}
const dataDir = path.join(BACKUP, "data");
writeJson(path.join(dataDir, "export.json"), { exported_at: stamp, source: OLD.url, as_admin: !!token, admin_user: adminUser, tables: data });

// Storage
const files = await listAll(OLD.url, OLD.key, "gallery", token);
console.log(`storage: ${files.length} objects, ${(files.reduce((s, f) => s + (f.size || 0), 0) / 1048576).toFixed(1)} MB`);
const store = path.join(BACKUP, "storage", "gallery");
let downloaded = 0, skipped = 0;
for (const f of files) {
  const dest = path.join(store, ...f.path.split("/"));
  if (fs.existsSync(dest) && fs.statSync(dest).size === f.size) { f.sha256 = await sha256(fs.readFileSync(dest)); skipped++; continue; }
  const r = await req(OLD.url, OLD.key, `/storage/v1/object/authenticated/gallery/${f.path.split("/").map(encodeURIComponent).join("/")}`, { token, raw: true });
  if (!r.ok) throw new Error(`download ${f.path} → ${r.status} ${await r.text()}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (f.size != null && buf.length !== f.size) throw new Error(`size mismatch ${f.path}: ${buf.length} vs ${f.size}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  f.sha256 = await sha256(buf); downloaded++;
}
writeJson(path.join(BACKUP, "storage", "manifest.json"), { exported_at: stamp, bucket: "gallery", files });
console.log(`storage backup: ${downloaded} downloaded, ${skipped} already present → ${store}`);
