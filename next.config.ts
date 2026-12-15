import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  /** Avoid scanning the wrong tree when a lockfile exists in a parent folder (e.g. ~/package-lock.json). */
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "150mb",
    },
  },
  images: {
    // Prefer modern formats when the browser supports them (via /_next/image).
    formats: ["image/avif", "image/webp"],
    // Match feed (~640), modal (~1080), and grid (~240–384) request sizes.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.ufs.sh",
        pathname: "/f/**",
      },
      {
        protocol: "https",
        hostname: "utfs.io",
        pathname: "/f/**",
      },
      {
        protocol: "https",
        hostname: "img.clerk.com",
      },
      {
        protocol: "https",
        hostname: "images.clerk.dev",
      },
      {
        protocol: "https",
        hostname: "i.pravatar.cc",
      },
      // Fallback for any other https host (Clerk CDN variants, etc.).
      {
        protocol: "https",
        hostname: "**",
      },
    ],
    unoptimized: false,
  },
};

export default nextConfig;
