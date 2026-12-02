import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";

const files = [
  "app/layout.tsx",
  "app/page.tsx",
  "app/globals.css",
  "app/articles/page.tsx",
  "app/archives/page.tsx",
  "app/series/page.tsx",
  "app/tags/page.tsx",
  "app/experience/page.tsx",
  "components/ExperienceField.tsx",
  "lib/experience.ts",
  "components/OrbitOpening.tsx",
  "components/OpeningPlate.tsx",
  "components/useReadingPosition.ts",
  "components/OrbitPicture.tsx",
  "components/StationEntry.tsx",
  "app/orbit.css",
  "app/reading.css",
  "components/SiteDrawer.tsx",
  "components/SiteIcon.tsx",
  "components/SiteSearch.tsx",
  "components/SocialLinks.tsx",
  "lib/search.ts",
  "lib/search-index.ts",
  "lib/site-icons.ts",
  "scripts/write-search-index.mjs",
  "components/ContentShell.tsx",
  "components/ScrollToTop.tsx",
  "components/ArticleList.tsx",
  "components/ArticleToc.tsx",
  "components/ArticleBody.tsx",
  "lib/orbit-config.ts",
  "lib/opening-camera.ts",
  "public/opening/plates.json",
  "public/opening/avif-sources.json",
  "public/opening/room-portraits.json",
  "config.yaml",
  "lib/articles.ts",
  "lib/markdown.ts",
  "public/fonts/geist-latin.woff2",
  "public/favicon.ico",
  "next.config.ts",
  "tsconfig.json",
  "public/.nojekyll",
  ".github/workflows/nextjs.yml",
  "scripts/new-article.mjs",
  "scripts/sync-article-images.mjs",
];

for (const file of files) readFileSync(file);
JSON.parse(readFileSync("package.json", "utf8"));

const articlesDir = "content/articles";
if (!existsSync(articlesDir)) {
  throw new Error("Missing content/articles");
}

const slugs = readdirSync(articlesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

if (slugs.length === 0) {
  throw new Error("No articles found under content/articles");
}

for (const slug of slugs) {
  const indexPath = path.join(articlesDir, slug, "index.md");
  if (!existsSync(indexPath)) {
    throw new Error(`Missing ${indexPath}`);
  }
  readFileSync(indexPath);
}

console.log(`Next.js project structure is valid (${slugs.length} articles).`);
