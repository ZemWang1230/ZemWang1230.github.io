import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import yaml from "js-yaml";
import { composeOpening, photographicSky } from "./compose-opening.mjs";

const settings = yaml.safeLoad(await readFile("config.yaml", "utf8")).opening;
const quality = settings.avifQuality;
if (!Number.isInteger(quality) || quality < 1 || quality > 100)
  throw Error("config.yaml: invalid opening.avifQuality");
const art = JSON.parse(await readFile("public/opening/plates.json", "utf8"));
const provenancePath = "design/opening/provenance.json",
  skyRecords = "design/opening/compositing/provenance.json";
const provenance = JSON.parse(await readFile(provenancePath, "utf8")),
  composition = JSON.parse(await readFile(skyRecords, "utf8"));
const earthPath = "design/opening/photography/earth.png",
  earth = await readFile(earthPath);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function webp(input, width, quality, path) {
  const { data, info } = await sharp(input)
    .resize({ width })
    .webp({ quality, alphaQuality: 100, effort: 5 })
    .toBuffer({ resolveWithObject: true });
  await writeFile(path, data);
  return { path, size: [info.width, info.height], quality, bytes: data.length, sha256: digest(data) };
}

composition.photographicPlanet = {
  source: earthPath,
  credit: "Apollo 17 crew / NASA Johnson Space Center",
  record: "design/opening/photography/source.json",
  files: [],
};
for (const [width, q] of [
  [720, 83],
  [1280, 86],
  [1920, 88],
  [3072, 90],
]) {
  composition.photographicPlanet.files.push(
    await webp(earth, width, q, "public/opening/earth-" + width + ".webp"),
  );
}
const skies = {};
for (const [key, size] of Object.entries(art))
  skies[key] = await photographicSky(size, settings.planet[key], earth);

for (const backplate of composition.cleanBackplates) {
  const layout = backplate.layout,
    scene = layout === "wide" ? "orbit" : "phone-orbit";
  backplate.sphericalDelivery =
    "The current static field is projected from the Apollo photograph, with the sun off camera. The earlier clean painting is retained as historical artwork.";
  backplate.deliverySource = earthPath;
  backplate.rearSource = "design/opening/registered/rear-" + scene + ".png";
  backplate.rearFiles = [];
  for (const file of backplate.files) {
    Object.assign(file, await webp(skies[scene], file.size[0], file.quality, file.path));
    backplate.rearFiles.push(
      await webp(backplate.rearSource, file.size[0], file.quality, file.path.replace("/sky-", "/rear-")),
    );
  }
}

// Crop transparent space before encoding the optical detail levels. A rear girder
// that occupies 150 pixels of height does not need a full-height planetary canvas.
const fabricated = "design/opening/fabricated-ring/",
  registered = "design/opening/registered/";
const rearSpecs = JSON.parse(await readFile(fabricated + "delivery-rear.json", "utf8"));
const overscan = JSON.parse(await readFile(registered + "overscan.json", "utf8"));
const frames = {};
composition.detailRenditions = {};
for (const [prefix, spec, dir] of [
  ["rear-wide-detail", rearSpecs.wide, fabricated],
  ["rear-phone-detail", rearSpecs.phone, fabricated],
  ["front-phone-detail", overscan, registered],
]) {
  const source = await readFile(dir + spec.file),
    native = await sharp(source).metadata();
  if (
    digest(source) !== spec.sha256 ||
    !native.hasAlpha ||
    native.width !== spec.size[0] ||
    native.height !== spec.size[1]
  )
    throw Error("Detail frame differs from its calibrated source: " + prefix);
  const steps = prefix === "front-phone-detail" ? [1024, 2048, 3072] : [720, 1440, 2560, 3840];
  const widths = [...new Set([...steps, native.width].filter((w) => w <= native.width))].sort(
    (a, b) => a - b,
  );
  frames[prefix] = { nativeFrame: spec.nativeFrame, bbox: spec.bbox, widths };
  composition.detailRenditions[prefix] = { source: dir + spec.file, sha256: spec.sha256, files: [] };
  for (const w of widths)
    composition.detailRenditions[prefix].files.push(
      await webp(source, w, w < 1500 ? 85 : 91, "public/opening/" + prefix + "-" + w + ".webp"),
    );
}
await writeFile("public/opening/detail-frames.json", JSON.stringify(frames, null, 2) + "\n");

const manifest = {},
  proof = {};
for (const [key, { width }] of Object.entries(art)) {
  const master = await composeOpening(key, art[key], skies[key]);
  const widths = key.startsWith("phone-") ? [720, 832, 900, 1280, width] : [960, 1440, 1920, width];
  manifest[key] = [...new Set(widths.filter((w) => w <= width))].sort((a, b) => a - b);
  const record = provenance.assets.find((entry) => entry.key === key);
  record.deliveryForeground = "design/opening/registered/" + key + ".png";
  record.deliveryBackdrop = earthPath;
  for (const rendition of record.browserFiles) {
    const picture = sharp(master).resize({ width: rendition.width });
    const bytes =
      rendition.format.toLowerCase() === "webp"
        ? await picture.webp({ quality: rendition.quality, effort: 5 }).toBuffer()
        : await picture.jpeg({ quality: rendition.quality, progressive: true }).toBuffer();
    await writeFile(rendition.path, bytes);
    rendition.bytes = bytes.length;
    rendition.sha256 = digest(bytes);
  }
  proof[key] = [];
  for (const w of manifest[key]) {
    const file = key + "-" + w + ".avif";
    const bytes = await sharp(master)
      .resize({ width: w, withoutEnlargement: true })
      .avif({ quality, effort: 5, chromaSubsampling: "4:4:4" })
      .toBuffer();
    await writeFile("public/opening/" + file, bytes);
    proof[key].push({ file, width: w, bytes: bytes.length, sha256: digest(bytes) });
  }
  console.log("Encoded", key, manifest[key].join(", "));
}
for (const [dest, obj] of [
  ["public/opening/avif-sources.json", manifest],
  [provenancePath, provenance],
  [skyRecords, composition],
  [
    "design/opening/avif-delivery.json",
    { quality, effort: 5, chromaSubsampling: "4:4:4", versions: sharp.versions, files: proof },
  ],
]) {
  await writeFile(dest, JSON.stringify(obj, null, 2) + "\n");
}
