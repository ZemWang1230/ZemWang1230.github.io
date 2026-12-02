import assert from "node:assert/strict";
import { accessSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { projects } from "../lib/experience.ts";
import { formatDisplayDate } from "../lib/articles.ts";
import { articleImagePath, renderMarkdown } from "../lib/markdown.ts";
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
let sampleImage;
for (const slug of slugs) {
  const body = page("articles", slug);
  assert.ok(body.includes('class="article-body"'), `Missing article body: ${slug}`);
  for (const [image] of body.matchAll(/<img\b[^>]*>/g)) {
    const src = image.match(/\bsrc="(\/articles\/[^"]+)"/)?.[1];
    const path = articleImagePath(src);
    if (!path) continue;
    sampleImage ??= { src: src.split(/[?#]/, 1)[0], slug };
    accessSync(join(root, "articles", path));
    assert.match(image, /\bwidth="[1-9]\d*"/, "Missing article image width: " + src);
    assert.match(image, /\bheight="[1-9]\d*"/, "Missing article image height: " + src);
  }
}
if (sampleImage) {
  const other = slugs.find((slug) => slug !== sampleImage.slug) ?? "preview";
  const { html } = await renderMarkdown(other, `![Diagram](<${sampleImage.src}?v=2#detail>)`);
  assert.match(html, /<img\b[^>]*\bwidth="[1-9]\d*"[^>]*\bheight="[1-9]\d*"/);
}
assert.equal(articleImagePath("/articles/%2e%2e/example.png"), null);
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
const avif = JSON.parse(readFileSync(join(root, "opening/avif-sources.json"), "utf8"));
const mobileRooms = JSON.parse(readFileSync(join(root, "opening/room-portraits.json"), "utf8"));
for (const key of ["window", "approach", "orbit", "phone-window", "phone-orbit"]) {
  assert.ok(
    opening[key]?.width > 0 && opening[key]?.height > 0,
    "Missing opening art dimensions: " + key,
  );
  for (const size of ["720", "1280", "full"])
    accessSync(join(root, "opening", key + "-" + size + ".webp"));
  accessSync(join(root, "opening", key + "-fallback.jpg"));
  accessSync(join(root, "opening/masks", key + ".png"));
  assert.ok(avif[key].includes(opening[key].width), "Missing full-resolution AVIF: " + key);
  for (const w of avif[key]) accessSync(join(root, "opening", key + "-" + w + ".avif"));
}
for (const variant of ["wide", "phone"])
  for (const size of ["720", "full"])
    accessSync(join(root, "opening", "sky-" + variant + "-" + size + ".webp"));
for (const name of [
  "window-edge",
  "registered-approach",
  "registered-approach-edge",
  "registered-orbit",
  "registered-phone-orbit",
  "phone-window-edge",
]) {
  accessSync(join(root, "opening/masks", name + ".png"));
}
for (const { id } of projects) {
  assert.ok(mobileRooms[id]?.width >= 1170, "Missing 3x portrait interior: " + id);
  for (const suffix of ["720.webp", "full.webp", "fallback.jpg"])
    accessSync(join(root, "opening", id + "-room-phone-" + suffix));
}
// In the portrait plate the far-side rail disappears behind the blue limb.
// These cloud patches on either side used to contain two blunt ends of a truss.
const portraitMatte = join(root, "opening/masks/registered-phone-orbit.png");
const { width, height } = await sharp(portraitMatte).metadata();
for (const [x, y, w, h] of [
  [0.73, 0.47, 0.07, 0.012],
  [0.2, 0.469, 0.06, 0.017],
]) {
  const alpha = await sharp(portraitMatte)
    .extract({
      left: Math.floor(x * width),
      top: Math.floor(y * height),
      width: Math.floor(w * width),
      height: Math.floor(h * height),
    })
    .extractChannel("alpha")
    .raw()
    .toBuffer();
  assert.ok(!alpha.some((v) => v > 12), "Rear portrait truss extends onto the near side of the planet");
}
assert.ok(home.includes("/opening/window-"), "Opening artwork missing from initial HTML");
console.log(
  `Static export verified: ${slugs.length} articles, taxonomy routes, search index and ${projects.length} stations.`,
);
