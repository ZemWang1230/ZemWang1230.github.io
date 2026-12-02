import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import yaml from "js-yaml";
import { composeOpening, sphericalSky } from "./compose-opening.mjs";

const opening = yaml.safeLoad(await readFile("config.yaml", "utf8")).opening;
const quality = opening.avifQuality;
if (!Number.isInteger(quality) || quality < 1 || quality > 100)
  throw Error("config.yaml: invalid opening.avifQuality");
const art = JSON.parse(await readFile("public/opening/plates.json", "utf8"));
const provenancePath = "design/opening/provenance.json";
const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
const skyRecords = "design/opening/compositing/provenance.json";
const composition = JSON.parse(await readFile(skyRecords, "utf8"));
const skies = {};
for (const backplate of composition.cleanBackplates) {
  const layout = backplate.layout,
    scene = layout === "wide" ? "orbit" : "phone-orbit";
  const sky = await sphericalSky(layout, art[scene], opening.planet[scene], backplate.sourceLimb);
  skies[layout] = sky;
  backplate.sphericalDelivery =
    "Rectify the atmosphere to the horizontal source radius before encoding; preserve the distant stars and sun.";
  backplate.rearSource = "design/opening/registered/rear-" + scene + ".png";
  backplate.rearFiles = [];
  for (const file of backplate.files) {
    const bytes = await sharp(sky)
      .resize({ width: file.size[0] })
      .webp({ quality: file.quality, effort: 5 })
      .toBuffer();
    await writeFile(file.path, bytes);
    file.bytes = bytes.length;
    file.sha256 = createHash("sha256").update(bytes).digest("hex");
    const path = file.path.replace("/sky-", "/rear-");
    const rear = await sharp(backplate.rearSource)
      .resize({ width: file.size[0] })
      .webp({ quality: file.quality, alphaQuality: 100, effort: 5 })
      .toBuffer();
    await writeFile(path, rear);
    backplate.rearFiles.push({
      path,
      size: file.size,
      bytes: rear.length,
      sha256: createHash("sha256").update(rear).digest("hex"),
    });
  }
}
const manifest = {};
const proof = {};
for (const [key, { width, height }] of Object.entries(art)) {
  const registered = ["approach", "orbit", "phone-orbit"].includes(key);
  const master = registered
    ? await composeOpening(
        key,
        { width, height },
        opening.planet,
        skies[key.startsWith("phone-") ? "phone" : "wide"],
      )
    : join("design/opening", key + ".png");
  const meta = await sharp(master).metadata();
  if (meta.width !== width || meta.height !== height)
    throw Error("Opening master and manifest disagree: " + key);
  const widths = key.startsWith("phone-") ? [720, 832, 900, 1280, width] : [960, 1440, 1920, width];
  manifest[key] = [...new Set(widths.filter((w) => w <= width))].sort((a, b) => a - b);
  proof[key] = [];
  if (registered) {
    const record = provenance.assets.find((entry) => entry.key === key);
    record.deliveryForeground = "design/opening/registered/" + key + ".png";
    record.deliveryBackdrop =
      "design/opening/compositing/sky-" + (key.startsWith("phone-") ? "phone" : "wide") + ".png";
    for (const rendition of record.browserFiles) {
      const picture = sharp(master).resize({ width: rendition.width });
      const bytes =
        rendition.format.toLowerCase() === "webp"
          ? await picture.webp({ quality: rendition.quality, effort: 5 }).toBuffer()
          : await picture.jpeg({ quality: rendition.quality, progressive: true }).toBuffer();
      await writeFile(rendition.path, bytes);
      rendition.bytes = bytes.length;
      rendition.sha256 = createHash("sha256").update(bytes).digest("hex");
    }
  }
  for (const w of manifest[key]) {
    const file = key + "-" + w + ".avif";
    const bytes = await sharp(master)
      .resize({ width: w, withoutEnlargement: true })
      .avif({ quality, effort: 5, chromaSubsampling: "4:4:4" })
      .toBuffer();
    await writeFile(join("public/opening", file), bytes);
    proof[key].push({
      file,
      width: w,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  console.log("Encoded", key, manifest[key].join(", "));
}
await writeFile("public/opening/avif-sources.json", JSON.stringify(manifest, null, 2) + "\n");
await writeFile(provenancePath, JSON.stringify(provenance, null, 2) + "\n");
await writeFile(skyRecords, JSON.stringify(composition, null, 2) + "\n");
await writeFile(
  "design/opening/avif-delivery.json",
  JSON.stringify(
    { quality, effort: 5, chromaSubsampling: "4:4:4", versions: sharp.versions, files: proof },
    null,
    2,
  ) + "\n",
);
