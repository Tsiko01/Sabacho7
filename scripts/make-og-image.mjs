#!/usr/bin/env node
/**
 * Builds public/og-image.jpg — the 1200×630 social-media preview (Facebook, WhatsApp, X…)
 * from a real Sabacho photograph with a discreet wordmark.
 *
 * Requirements: ffmpeg on PATH (or FFMPEG env var) and a serif TTF/OTF font.
 * Usage:  node scripts/make-og-image.mjs [photo] [font]
 *   photo  default: public/photos/cellar-table.webp
 *   font   default: $OG_FONT or C:/Windows/Fonts/GARA.TTF (Garamond)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const photo = path.resolve(ROOT, process.argv[2] ?? "public/photos/cellar-table.webp");
const font = process.argv[3] ?? process.env.OG_FONT ?? "C:/Windows/Fonts/GARA.TTF";
const out = path.join(ROOT, "public/og-image.jpg");
if (!fs.existsSync(font)) throw new Error(`Font not found: ${font} (pass one as the 2nd argument or set OG_FONT)`);

// ffmpeg filter escaping for a Windows path (C:/…) inside fontfile='…'
const f = font.replace(/\\/g, "/").replace(/:/g, "\\:");
const gold = "0xD4A847";
const ivory = "0xF2EDE4";
const filter = [
  "[0:v]scale=1200:630:force_original_aspect_ratio=increase:flags=lanczos,crop=1200:630:0:(ih-630)/2,format=rgba[bg]",
  // dark warm gradient from the left (for the text) plus a little at the bottom
  "color=c=black@1:s=1200x630,format=rgba,geq=r=8:g=6:b=4:a='255*min(0.9\\,0.92*pow(max(0\\,1-X/800)\\,1.15)+0.25*pow(Y/630\\,2))'[grad]",
  "[bg][grad]overlay=0:0:format=auto,format=rgb24," +
    `drawtext=fontfile='${f}':text='S A B A C H O':fontcolor=${gold}:fontsize=96:x=72:y=210,` +
    `drawbox=x=76:y=330:w=64:h=2:color=${gold}@0.95:t=fill,` +
    `drawtext=fontfile='${f}':text='MARANI  ·  KAKHETI, GEORGIA':fontcolor=${ivory}:fontsize=30:x=76:y=356,` +
    `drawtext=fontfile='${f}':text='Family wine cellar · Tastings · Georgian Supra':fontcolor=${ivory}@0.78:fontsize=26:x=76:y=404`,
].join(";");

execFileSync(process.env.FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", photo, "-filter_complex", filter, "-frames:v", "1", "-q:v", "3", out], {
  stdio: "inherit",
});
console.log(`✓ ${path.relative(ROOT, out)} (${Math.round(fs.statSync(out).size / 1024)} KB, 1200×630)`);
