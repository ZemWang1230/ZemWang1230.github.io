import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import yaml from "js-yaml";

const quality = yaml.safeLoad(await readFile("config.yaml", "utf8")).opening.avifQuality;
if (!Number.isInteger(quality) || quality < 1 || quality > 100)
  throw Error("config.yaml: invalid opening.avifQuality");
const art = JSON.parse(await readFile("public/opening/plates.json", "utf8"));
const manifest = {};
const proof = {};
for (const [key, { width, height }] of Object.entries(art)) {
  const master = join("design/opening", key + ".png");
  const meta = await sharp(master).metadata();
  if (meta.width !== width || meta.height !== height)
    throw Error("Opening master and manifest disagree: " + key);
  const widths = key.startsWith("phone-") ? [720, 832, 900, 1280, width] : [960, 1440, 1920, width];
  manifest[key] = [...new Set(widths.filter((w) => w <= width))].sort((a, b) => a - b);
  proof[key] = [];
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
await writeFile(
  "design/opening/avif-delivery.json",
  JSON.stringify(
    { quality, effort: 5, chromaSubsampling: "4:4:4", versions: sharp.versions, files: proof },
    null,
    2,
  ) + "\n",
);
