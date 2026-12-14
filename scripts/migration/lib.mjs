// Shared helpers for the one-off Lovable Cloud → independent Supabase migration.
// Credentials are read from .env (public keys) and .env.migration.local (private, git-ignored).
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../..");
export const BACKUP = path.join(ROOT, "migration-backup");

function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => /^\s*[A-Z0-9_]+\s*=/.test(l)).map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
  );
}
export const env = { ...readEnv(path.join(ROOT, ".env")), ...readEnv(path.join(ROOT, ".env.migration.local")) };

export const OLD = {
  url: (env.OLD_SUPABASE_URL || "https://werapajswcfepfxipqwi.supabase.co").replace(/\/$/, ""),
  key: env.OLD_SUPABASE_PUBLISHABLE_KEY || "",
};
export const NEW = {
  url: (env.NEW_SUPABASE_URL || "https://tpmkrcyasjalznnzlavn.supabase.co").replace(/\/$/, ""),
  key: env.NEW_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_RTOXH3BRcP4U8tZBBaLRMQ_hLV05fKu",
  secret: env.NEW_SUPABASE_SECRET_KEY || "",
};
export const ref = (url) => new URL(url).hostname.split(".")[0];

/** Headers for a Supabase key (publishable/secret keys are not JWTs → no Bearer unless a user token is given). */
export function headers(key, token, extra = {}) {
  return { apikey: key, ...(token ? { authorization: `Bearer ${token}` } : key.startsWith("sb_") ? {} : { authorization: `Bearer ${key}` }), ...extra };
}

export async function req(base, key, p, { token, method = "GET", body, headers: h = {}, raw = false } = {}) {
  const r = await fetch(base + p, { method, headers: headers(key, token, { ...(body && !(body instanceof Uint8Array) && !(body instanceof Buffer) ? { "content-type": "application/json" } : {}), ...h }), body: body && typeof body === "object" && !(body instanceof Uint8Array) && !(body instanceof Buffer) ? JSON.stringify(body) : body });
  if (raw) return r;
  const text = await r.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!r.ok) throw Object.assign(new Error(`${method} ${p} → ${r.status} ${text.slice(0, 300)}`), { status: r.status, json });
  return json;
}

/** Recursively list every object in a bucket. */
export async function listAll(base, key, bucket, token, prefix = "") {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await req(base, key, `/storage/v1/object/list/${bucket}`, { token, method: "POST", body: { prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } } });
    for (const e of page) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...(await listAll(base, key, bucket, token, p)));
      else out.push({ path: p, size: e.metadata?.size ?? null, mimetype: e.metadata?.mimetype ?? null, cacheControl: e.metadata?.cacheControl ?? null, created_at: e.created_at });
    }
    if (page.length < 1000) break;
  }
  return out;
}

export async function signIn(base, key, email, password) {
  const r = await req(base, key, "/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  return r;
}

export const sha256 = async (buf) => Buffer.from(await crypto.subtle.digest("SHA-256", buf)).toString("hex");
export const writeJson = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); };
export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Supabase Management API for the NEW project (needs SUPABASE_ACCESS_TOKEN). */
export async function mgmt(p, init = {}) {
  if (!env.SUPABASE_ACCESS_TOKEN) throw new Error("SUPABASE_ACCESS_TOKEN is missing in .env.migration.local");
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref(NEW.url)}${p}`, { ...init, headers: { authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "content-type": "application/json", ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${init.method || "GET"} ${p} → ${r.status} ${t.slice(0, 400)}`);
  return t ? JSON.parse(t) : null;
}
export const sql = (query) => mgmt("/database/query", { method: "POST", body: JSON.stringify({ query }) });

/** Secret key of the NEW project: from .env.migration.local, or fetched with the access token. Never printed. */
export async function newSecret() {
  if (NEW.secret) return NEW.secret;
  const keys = await mgmt("/api-keys?reveal=true");
  const k = keys.find((x) => x.type === "secret" && x.api_key && !x.api_key.includes("·")) || keys.find((x) => x.name === "service_role" && x.api_key);
  if (!k) throw new Error("Could not obtain a secret key for the new project — add NEW_SUPABASE_SECRET_KEY to .env.migration.local");
  return k.api_key;
}
if (ref(NEW.url) === ref(OLD.url)) throw new Error("NEW and OLD project are the same — refusing to run.");
