import { forwardRef, type CSSProperties, type ImgHTMLAttributes } from "react";
import { resolveImage, srcSetOf, type ResolvedImage } from "@/lib/images";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "width" | "height" | "alt"> & {
  /** A path/URL (resolved through the manifest) or an already-resolved image. */
  src: string | ResolvedImage | null | undefined;
  alt: string;
  /** Rendered width hint, e.g. "(min-width: 768px) 50vw, 100vw". Required for good srcset choices. */
  sizes: string;
  /**
   * Above-the-fold / LCP image: loads eagerly with high fetch priority. React SSR then also
   * emits a matching `<link rel="preload" imagesrcset>` in <head>.
   * Everything else is lazy-loaded (and therefore NOT preloaded by React).
   */
  priority?: boolean;
  /** Drop srcset candidates wider than this (keeps HTML small where big variants can never be chosen). */
  maxWidth?: number;
  /** Paint the tiny blurred preview behind the image while it downloads (default: true). */
  placeholder?: boolean;
};

export const OptimizedImage = forwardRef<HTMLImageElement, Props>(function OptimizedImage(
  { src, alt, sizes, priority = false, maxWidth, placeholder = true, loading, decoding, fetchPriority, style, ...rest },
  ref,
) {
  const image = typeof src === "string" ? resolveImage(src) : src;
  if (!image) return null;

  const bg: CSSProperties | undefined =
    placeholder && image.lqip
      ? { backgroundImage: `url("${image.lqip}")`, backgroundSize: "cover", backgroundPosition: "center" }
      : undefined;

  return (
    <img
      ref={ref}
      src={image.src}
      srcSet={srcSetOf(image, maxWidth)}
      sizes={image.candidates.length ? sizes : undefined}
      width={image.width}
      height={image.height}
      alt={alt}
      loading={priority ? "eager" : (loading ?? "lazy")}
      decoding={decoding ?? (priority ? undefined : "async")}
      fetchPriority={priority ? "high" : fetchPriority}
      style={bg ? { ...bg, ...style } : style}
      {...rest}
    />
  );
});
