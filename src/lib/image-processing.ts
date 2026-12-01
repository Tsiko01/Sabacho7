/**
 * Browser-side image optimization for the admin panel (no server, no new dependencies).
 *
 * Takes an original photo (File/Blob), and produces resized WebP variants plus a tiny
 * blurred preview. The original is never modified — callers upload it unchanged.
 */
import { VARIANT_WIDTHS } from "@/lib/gallery-media";

export class UnsupportedImageError extends Error {
  constructor(name: string) {
    super(`"${name}" can't be read by this browser. HEIC/HEIF photos must be exported as JPEG first.`);
    this.name = "UnsupportedImageError";
  }
}

export type ProcessedImage = {
  width: number;
  height: number;
  lqip: string;
  ext: "webp" | "jpg";
  mime: "image/webp" | "image/jpeg";
  variants: { width: number; blob: Blob }[];
};

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function context(canvas: AnyCanvas) {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

function encode(canvas: AnyCanvas, type: string, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    (canvas as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error("Encoding failed"))), type, quality),
  );
}

let webpSupport: Promise<boolean> | null = null;
/** Safari can decode WebP but cannot encode it from a canvas — detect and fall back to JPEG. */
function canEncodeWebp(): Promise<boolean> {
  if (!webpSupport) {
    // OffscreenCanvas.convertToBlob() throws unless a rendering context exists — draw first.
    const probe = makeCanvas(2, 2);
    context(probe).fillRect(0, 0, 2, 2);
    webpSupport = encode(probe, "image/webp", 0.8)
      .then((b) => b.type === "image/webp")
      .catch(() => false);
  }
  return webpSupport;
}

async function decode(blob: Blob, name: string): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close() };
    } catch {
      /* fall back to <img>, which also honours EXIF orientation */
    }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new UnsupportedImageError(name);
  }
  if (!img.naturalWidth) {
    URL.revokeObjectURL(url);
    throw new UnsupportedImageError(name);
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Widths to generate for an image of the given width (never upscales). Originals narrower
 * than the largest standard width also get a full-width variant, so the lightbox can still
 * show them at full resolution without falling back to the original file.
 */
export function targetWidths(originalWidth: number): number[] {
  const list: number[] = VARIANT_WIDTHS.filter((w) => w < originalWidth);
  const largest = VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1];
  if (originalWidth <= largest) list.push(originalWidth);
  return list;
}

/**
 * Generate WebP (or JPEG on Safari) variants, largest first, each one resampled from the
 * previous step so every reduction is ≤ ~2× (much sharper than one big downscale).
 */
export async function processImage(blob: Blob, name = "image"): Promise<ProcessedImage> {
  const decoded = await decode(blob, name);
  try {
    const webp = await canEncodeWebp();
    const mime = webp ? "image/webp" : "image/jpeg";
    const ext = webp ? "webp" : "jpg";
    const { width, height } = decoded;
    const widths = targetWidths(width).sort((a, b) => b - a);

    let source: CanvasImageSource = decoded.source;
    let sourceW = width;
    let sourceH = height;
    const variants: { width: number; blob: Blob }[] = [];
    for (const w of widths) {
      // Halve in steps when the jump is large, for clean downsampling.
      while (sourceW / w > 2.2) {
        const hw = Math.round(sourceW / 2);
        const hh = Math.round(sourceH / 2);
        const step = makeCanvas(hw, hh);
        context(step).drawImage(source, 0, 0, hw, hh);
        source = step;
        sourceW = hw;
        sourceH = hh;
      }
      const h = Math.max(1, Math.round((height / width) * w));
      const canvas = makeCanvas(w, h);
      context(canvas).drawImage(source, 0, 0, w, h);
      variants.push({ width: w, blob: await encode(canvas, mime, w <= 960 ? 0.78 : 0.8) });
      source = canvas;
      sourceW = w;
      sourceH = h;
    }

    const lw = 24;
    const lh = Math.max(1, Math.round((height / width) * lw));
    const tiny = makeCanvas(lw, lh);
    context(tiny).drawImage(source, 0, 0, lw, lh);
    const lqip = await blobToDataUrl(await encode(tiny, mime, 0.4));

    return { width, height, lqip, ext, mime, variants: variants.sort((a, b) => a.width - b.width) };
  } finally {
    decoded.release();
  }
}
