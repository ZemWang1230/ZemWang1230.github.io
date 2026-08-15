/**
 * Copy article image folders into public/articles so static export
 * (and GitHub Pages) can serve them as regular files.
 *
 * Usage: npm run sync:article-images
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.cwd();
const articlesDir = path.join(root, "content/articles");
const publicDir = path.join(root, "public/articles");
const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);

function emptyDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyImageTree(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "." || entry.name === ".." || entry.name.includes("\0")) continue;

    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyImageTree(from, to);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!ALLOWED_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    fs.copyFileSync(from, to);
  }
}

export function syncArticleImages(slug) {
  if (!fs.existsSync(articlesDir)) {
    emptyDir(publicDir);
    return;
  }

  const slugs = slug
    ? [slug]
    : fs
        .readdirSync(articlesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);

  if (!slug) emptyDir(publicDir);

  for (const name of slugs) {
    copyImageTree(path.join(articlesDir, name, "images"), path.join(publicDir, name));
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  syncArticleImages(process.argv[2]);
  console.log("Synced article images to public/articles");
}
