#!/usr/bin/env node
/**
 * Build-time optimizer for the static photos shipped in /public.
 *
 * Generates — WITHOUT touching the originals:
 *   • responsive WebP variants  → public/photos/opt/<name>-<width>.<hash>.webp
 *   • a tiny blurred LQIP (inline data URI) for every photo
 *   • small WebP versions of the logo (the PNG original is ~800 KB)
 *   • web-sized, silent, fast-start H.264 versions of the hero video
 *   • src/lib/image-manifest.ts — the typed manifest the app reads
 *
 * File names contain a content hash, so they are safe to serve with
 * `Cache-Control: immutable` (see vercel.json).
 *
 * Requirements: ffmpeg + ffprobe on PATH (or FFMPEG / FFPROBE env vars).
 * Usage:        node scripts/optimize-images.mjs
 * Re-run whenever a photo in public/photos is added or replaced.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const PHOTOS = path.join(PUBLIC, "photos");
const OUT = path.join(PHOTOS, "opt");
const MANIFEST = path.join(ROOT, "src/lib/image-manifest.ts");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const FFPROBE = process.env.FFPROBE || "ffprobe";

/** Bump to force every variant to be regenerated (changes the hashes). */
const PIPELINE_VERSION = "1";
const WIDTHS = [480, 800, 1200, 1600, 2048];
const QUALITY = 74;
const LQIP_WIDTH = 24;
const LOGO_WIDTHS = [40, 80, 120];
const VIDEO_HEIGHTS = [
  { h: 720, crf: 28 },
  { h: 1080, crf: 26 },
];

fs.mkdirSync(OUT, { recursive: true });
const produced = new Set();

function hashOf(file, extra = "") {
  return createHash("md5")
    .update(fs.readFileSync(file))
    .update(`${PIPELINE_VERSION}|${extra}`)
    .digest("hex")
    .slice(0, 8);
}

function probe(file) {
  const out = execFileSync(FFPROBE, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", file,
  ]).toString().trim();
  const [w, h] = out.split("x").map(Number);
  if (!w || !h) throw new Error(`Could not read dimensions of ${file}`);
  return { w, h };
}

function ffmpeg(args) {
  execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
}

function encodeWebp(input, output, width, quality, { alpha = false } = {}) {
  produced.add(path.basename(output));
  if (fs.existsSync(output)) return;
  ffmpeg([
    "-i", input,
    "-vf", `scale=${width}:-2:flags=lanczos`,
    "-map_metadata", "-1",
    "-c:v", "libwebp", "-quality", String(quality), "-compression_level", "6",
    "-preset", alpha ? "picture" : "photo",
    ...(alpha ? ["-pix_fmt", "yuva420p"] : []),
    "-frames:v", "1", output,
  ]);
}

function lqip(input) {
  const tmp = path.join(OUT, `.lqip-${process.pid}.webp`);
  ffmpeg([
    "-i", input, "-vf", `scale=${LQIP_WIDTH}:-2:flags=area`,
    "-map_metadata", "-1", "-c:v", "libwebp", "-quality", "35", "-frames:v", "1", tmp,
  ]);
  const b64 = fs.readFileSync(tmp).toString("base64");
  fs.rmSync(tmp);
  return `data:image/webp;base64,${b64}`;
}

const manifest = { images: {}, videos: {} };

// ── Photos ────────────────────────────────────────────────────────────────────
const photos = fs.readdirSync(PHOTOS).filter((f) => /\.(webp|jpe?g|png)$/i.test(f)).sort();
for (const file of photos) {
  const input = path.join(PHOTOS, file);
  const { w, h } = probe(input);
  const base = file.replace(/\.[^.]+$/, "");
  const hash = hashOf(input, `${WIDTHS.join(",")}|${QUALITY}`);
  const widths = WIDTHS.filter((x) => x < w);
  if (widths.length === 0 || w <= WIDTHS.at(-1)) widths.push(Math.min(w, WIDTHS.at(-1)));
  const variants = [...new Set(widths)].sort((a, b) => a - b).map((vw) => {
    const name = `${base}-${vw}.${hash}.webp`;
    encodeWebp(input, path.join(OUT, name), vw, QUALITY);
    return { w: vw, src: `/photos/opt/${name}` };
  });
  manifest.images[`/photos/${file}`] = { w, h, lqip: lqip(input), variants };
  const kb = (f) => Math.round(fs.statSync(f).size / 1024);
  console.log(`✓ ${file} ${w}x${h} ${kb(input)}KB → ${variants.map((v) => `${v.w}w:${kb(path.join(PUBLIC, v.src))}KB`).join(" ")}`);
}

// ── Logo ──────────────────────────────────────────────────────────────────────
const logo = path.join(PUBLIC, "logo.png");
if (fs.existsSync(logo)) {
  const { w, h } = probe(logo);
  const hash = hashOf(logo, LOGO_WIDTHS.join(","));
  const variants = LOGO_WIDTHS.map((vw) => {
    const name = `logo-${vw}.${hash}.webp`;
    encodeWebp(logo, path.join(OUT, name), vw, 85, { alpha: true });
    return { w: vw, src: `/photos/opt/${name}` };
  });
  manifest.images["/logo.png"] = { w, h, lqip: "", variants };
  console.log(`✓ logo.png → ${variants.map((v) => v.w).join(", ")}`);
}

// ── Hero video ────────────────────────────────────────────────────────────────
const hero = path.join(PHOTOS, "hero.mp4");
if (fs.existsSync(hero)) {
  const entry = {};
  for (const { h, crf } of VIDEO_HEIGHTS) {
    const hash = hashOf(hero, `${h}|${crf}`);
    const name = `hero-${h}.${hash}.mp4`;
    const output = path.join(OUT, name);
    produced.add(name);
    if (!fs.existsSync(output)) {
      ffmpeg([
        "-i", hero, "-an", "-map_metadata", "-1",
        "-vf", `scale=-2:${h}:flags=lanczos`,
        "-c:v", "libx264", "-preset", "slow", "-crf", String(crf),
        "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output,
      ]);
    }
    entry[h] = `/photos/opt/${name}`;
    console.log(`✓ hero.mp4 → ${h}p ${Math.round(fs.statSync(output).size / 1024)}KB`);
  }
  manifest.videos["/photos/hero.mp4"] = entry;
}

// ── Remove variants that no longer belong to any source ───────────────────────
for (const f of fs.readdirSync(OUT)) {
  if (!produced.has(f)) {
    fs.rmSync(path.join(OUT, f));
    console.log(`– removed stale ${f}`);
  }
}

// ── Manifest ──────────────────────────────────────────────────────────────────
const ts = `// AUTO-GENERATED by scripts/optimize-images.mjs — do not edit by hand.
// Re-run \`node scripts/optimize-images.mjs\` after adding or replacing photos in /public/photos.

export type ImageVariant = { w: number; src: string };
export type ManifestImage = { w: number; h: number; lqip: string; variants: ImageVariant[] };

export const IMAGE_MANIFEST: Record<string, ManifestImage> = ${JSON.stringify(manifest.images, null, 2)};

export const VIDEO_MANIFEST: Record<string, Record<number, string>> = ${JSON.stringify(manifest.videos, null, 2)};
`;
fs.writeFileSync(MANIFEST, ts);
console.log(`\nManifest written to ${path.relative(ROOT, MANIFEST)}`);
