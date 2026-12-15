/**
 * Display sizes for post media via `next/image`.
 *
 * UploadThing hosts files on a CDN but does not offer URL-based transforms
 * (no `?w=` / WebP params). Next.js image optimization is the intended path:
 * it fetches the original from UT and serves a resized AVIF/WebP.
 *
 * `sizes` tells the browser which CSS width the image will occupy so Next
 * can pick an appropriate `w=` from its image pipeline.
 */
export type MediaImageVariant = "grid" | "feed" | "modal" | "thumb";

export const MEDIA_IMAGE = {
  /** Explore / profile / home grid tiles (~1/3–1/4 of a column). */
  grid: {
    sizes: "(max-width: 640px) 33vw, (max-width: 1024px) 25vw, 240px",
    quality: 70,
  },
  /** Home feed carousel (column ~640px max). */
  feed: {
    sizes: "(max-width: 640px) 100vw, 640px",
    quality: 75,
  },
  /** Post detail modal (larger viewing). */
  modal: {
    sizes: "(max-width: 768px) 100vw, min(90vw, 1080px)",
    quality: 85,
  },
  /** Tiny sidebar / search result thumbs. */
  thumb: {
    sizes: "120px",
    quality: 65,
  },
} as const satisfies Record<
  MediaImageVariant,
  { sizes: string; quality: number }
>;

/** True when Next can safely optimize this remote URL. */
export function isOptimizableMediaUrl(src: string): boolean {
  if (!src || typeof src !== "string") return false;
  const t = src.trim();
  if (!t) return false;
  if (t.startsWith("data:") || t.startsWith("blob:")) return false;
  if (t.startsWith("//")) return true;
  try {
    const u = new URL(t);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return t.startsWith("/");
  }
}
