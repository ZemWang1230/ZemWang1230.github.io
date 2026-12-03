import assert from "node:assert/strict";
import { accessSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkOrbitGeometry } from "./check-orbit-geometry.mjs";
import { projects } from "../lib/experience.ts";
import { formatDisplayDate } from "../lib/articles.ts";
import { articleImagePath, renderMarkdown } from "../lib/markdown.ts";
import { openingSettings } from "../lib/orbit-config.ts";
import { cameraPlanes, cameraShot, planetPose } from "../lib/opening-camera.ts";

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
    for (const layer of ["sky", "rear"])
      accessSync(join(root, "opening", layer + "-" + variant + "-" + size + ".webp"));
for (const name of [
  "window-edge",
  "registered-approach",
  "registered-approach-edge",
  "registered-orbit",
  "registered-phone-orbit",
  "front-orbit",
  "front-phone-orbit",
  "front-approach",
  "front-approach-edge",
  "front-window-edge",
  "front-phone-window-edge",
  "phone-window-edge",
]) {
  accessSync(join(root, "opening/masks", name + ".png"));
}
for (const { id } of projects) {
  assert.ok(mobileRooms[id]?.width >= 1170, "Missing 3x portrait interior: " + id);
  for (const suffix of ["720.webp", "full.webp", "fallback.jpg"])
    accessSync(join(root, "opening", id + "-room-phone-" + suffix));
}
const cameraDetails = JSON.parse(readFileSync(join(root, "opening/detail-frames.json"), "utf8"));
for (const key of ["front-phone-detail", "rear-wide-detail", "rear-phone-detail"]) {
  const detail = cameraDetails[key];
  assert.ok(detail.bbox[2] > 0 && detail.bbox[3] > 0 && detail.nativeFrame.every((n) => n > 0));
  for (const width of detail.widths) accessSync(join(root, "opening", key + "-" + width + ".webp"));
}
for (const width of [720, 1280, 1920, 3072])
  accessSync(join(root, "opening", "earth-" + width + ".webp"));
for (const [w, h, two] of [
  [1440, 900, false],
  [1503, 731, false],
  [390, 844, true],
  [844, 390, true],
  [667, 375, true],
  [568, 320, true],
]) {
  const mast = w <= 700 ? 59 : 66;
  const planes = cameraPlanes(w, h, w <= 700 && w <= h, openingSettings.landmarks, mast);
  const state = (p) => {
    const shot = cameraShot(planes, p, two),
      bg = planetPose(planes, openingSettings.planet, shot),
      r = (bg.diameter * bg.scale) / 2;
    return [
      bg.x + r,
      bg.y + r,
      r,
      shot.ring.x + planes.wide.pinX * shot.ring.scale,
      shot.ring.y + planes.wide.pinY * shot.ring.scale,
    ];
  };
  let previous = Infinity;
  const [, cy, radius] = state(1);
  assert.ok(cy - radius > mast + 6 && cy + radius < h - 6, "Fixed chrome clipped the circular silhouette at the reveal");
  for (let i = 0; i <= 200; i++) {
    const radius = state(i / 200)[2];
    assert.ok(radius <= previous + 0.001, "Globe reversed its pullback");
    previous = radius;
    if (!two) {
      const normal = cameraShot(planes, i / 200, false, false);
      const missingMid = cameraShot(planes, i / 200, true, false);
      assert.deepEqual(normal.ring, missingMid.ring, "A late exposure changed the physical camera");
      assert.deepEqual(
        planetPose(planes, openingSettings.planet, normal),
        planetPose(planes, openingSettings.planet, missingMid),
        "A late exposure moved the planet",
      );
    }
  }
  if (!two) {
    const t = cameraShot(planes, 0, false).split,
      dt = 0.0001,
      site = state(t),
      before = state(t - dt),
      after = state(t + dt);
    for (let i = 0; i < site.length; i++)
      assert.ok(
        Math.abs(after[i] - site[i] - (site[i] - before[i])) / dt < 2,
        "Camera velocity jumps at the middle exposure",
      );
  }
}
await checkOrbitGeometry(root);
assert.match(home, /\/opening\/phone-window-\d+\.avif\?v=[0-9a-f]{12}/, "Unversioned opening art");
assert.match(atlas, /\/orbit\/ring-720\.webp\?v=[0-9a-f]{12}/, "Unversioned star map");
assert.ok(home.includes("/opening/window-"), "Opening artwork missing from initial HTML");
console.log(
  `Static export verified: ${slugs.length} articles, taxonomy routes, search index and ${projects.length} stations.`,
);
