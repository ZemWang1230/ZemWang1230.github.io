import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Pages caches public files independently. Give the photographs, rails and masks
// a common revision so a returning reader always receives a matching set.
const artwork = createHash("sha256");
for (const dir of ["public/opening", "public/opening/masks", "public/orbit"]) {
  for (const name of readdirSync(dir)
    .filter((file) => /\.(avif|webp|jpg|png)$/.test(file))
    .sort()) {
    artwork.update(join(dir, name)).update(readFileSync(join(dir, name)));
  }
}
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_ORBIT_ART_REVISION: artwork.digest("hex").slice(0, 12) },
  outputFileTracingRoot: process.cwd(),
  output: "export",
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
};

export default nextConfig;
