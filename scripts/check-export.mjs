import assert from "node:assert/strict";
import { accessSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { projects } from "../lib/experience.ts";
import { formatDisplayDate } from "../lib/articles.ts";
import "../lib/orbit-config.ts";

const root = join(process.cwd(), "out");
assert.equal(formatDisplayDate("2025-01-22T00:44:00+08:00"), "January 22, 2025");
const page = (...segments) => readFileSync(join(root, ...segments, "index.html"), "utf8");
const home = page();
const atlas = page("experience");
const search = JSON.parse(readFileSync(join(root, "search-index.json"), "utf8"));
const slugs = readdirSync("content/articles", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
assert.deepEqual(
  search.articles.map((item) => item.slug).sort(),
  slugs.sort(),
  "Search index and articles disagree",
);
for (const slug of slugs) {
  const body = page("articles", slug);
  assert.ok(body.includes('class="article-body"'), `Missing article body: ${slug}`);
  for (const match of body.matchAll(/<img\b[^>]*?src="(\/articles\/[^"]+)"/g)) {
    accessSync(join(root, decodeURIComponent(match[1])));
  }
}
for (const dir of ["articles", "archives", "tags", "series"]) page(dir);
for (const dir of ["tags", "series"]) for (const item of search[dir]) page(dir, item.name);
for (const project of projects) {
  assert.ok(home.includes(`id="project-${project.id}"`), `Missing home station: ${project.id}`);
  assert.ok(home.includes(`href="/experience/#${project.id}"`), `Missing station link: ${project.id}`);
  assert.ok(atlas.includes(`data-station="${project.id}"`), `Missing map station: ${project.id}`);
}
for (const scene of ["hull", "ring", ...projects.flatMap((p) => [p.id + "-port", p.id + "-room"])]) {
  for (const size of ["720", "1280", "full"]) accessSync(join(root, "orbit", `${scene}-${size}.webp`));
}
for (const scene of ["hull-portrait", "ring-portrait"]) {
  for (const size of ["720", "full"]) accessSync(join(root, "orbit", `${scene}-${size}.webp`));
}
for (const scene of [
  "hull",
  "ring",
  "hull-portrait",
  "ring-portrait",
  ...projects.flatMap((p) => [p.id + "-port", p.id + "-room"]),
]) {
  accessSync(join(root, "orbit", scene + "-fallback.jpg"));
}
accessSync(join(root, ".nojekyll"));
const opening = JSON.parse(readFileSync(join(root, "opening/plates.json"), "utf8"));
for (const key of ["window", "approach", "orbit", "phone-window", "phone-orbit"]) {
  assert.ok(
    opening[key]?.width > 0 && opening[key]?.height > 0,
    "Missing opening art dimensions: " + key,
  );
  for (const size of ["720", "1280", "full"])
    accessSync(join(root, "opening", key + "-" + size + ".webp"));
  accessSync(join(root, "opening", key + "-fallback.jpg"));
}
assert.ok(home.includes("/opening/window-"), "Opening artwork missing from initial HTML");
console.log(
  `Static export verified: ${slugs.length} articles, taxonomy routes, search index and ${projects.length} stations.`,
);
